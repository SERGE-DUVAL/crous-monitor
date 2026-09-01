import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

/**
 * Centralised, validated configuration.
 *
 * Every value that could reasonably need tuning is exposed as an environment
 * variable. Parsing happens once, at startup, and the result is frozen so the
 * rest of the codebase never touches `process.env` directly.
 */

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : /^(1|true|yes|on)$/i.test(v)));

const intInRange = (def: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number(v)))
    .pipe(z.number().int().min(min).max(max));

const csv = (def: string[]) =>
  z
    .string()
    .optional()
    .transform((v) =>
      (v === undefined || v === '' ? def : v.split(','))
        .map((s) => s.trim())
        .filter(Boolean),
    );

/** bbox given as "west,south,east,north" (GeoJSON order, decimal degrees). */
const bboxSchema = z
  .string()
  .optional()
  .transform((v) => {
    const raw = v && v.trim() !== '' ? v : '-10,40,15,52';
    const parts = raw.split(',').map((s) => Number(s.trim()));
    return parts;
  })
  .pipe(
    z
      .array(z.number().finite())
      .length(4, 'CROUS_SEARCH_BBOX must be "west,south,east,north"'),
  )
  .transform(([west, south, east, north]) => ({ west, south, east, north }));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: intInRange(3000, 1, 65535),
  API_SECRET: z.string().optional(),
  FRONTEND_URLS: csv(['http://localhost:5173']),
  DATABASE_PATH: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  LOG_DIR: z.string().optional(),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

  SCRAPER_MODE: z.enum(['live', 'mock']).default('live'),
  CROUS_BASE_URL: z
    .string()
    .url()
    .default('https://trouverunlogement.lescrous.fr'),
  CROUS_TOOL_ID: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? undefined : Number(v)))
    .pipe(z.number().int().positive().optional()),
  CROUS_SEARCH_BBOX: bboxSchema,
  CROUS_PAGE_SIZE: intInRange(500, 10, 5000),
  CROUS_CHECK_INTERVAL_MINUTES: intInRange(5, 3, 1440),
  CROUS_REQUEST_TIMEOUT_MS: intInRange(30_000, 1000, 120_000),
  CROUS_MAX_RETRIES: intInRange(3, 0, 10),
  CROUS_BACKOFF_MAX_MINUTES: intInRange(30, 1, 240),
  CROUS_USER_AGENT: z
    .string()
    .default(
      'CrousMonitor/1.0 (+https://github.com/; personal housing-availability watcher)',
    ),

  NOTIFY_ON_REAPPEAR: bool(true),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error(
    'Invalid environment configuration:\n' +
      parsed.error.issues
        .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('\n'),
  );
  process.exit(1);
}

const env = parsed.data;

const isProd = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';

// API secret: required in production, generated-with-warning elsewhere.
let apiSecret = env.API_SECRET;
if (!apiSecret) {
  if (isProd) {
    // eslint-disable-next-line no-console
    console.error('API_SECRET is required in production (admin endpoints).');
    process.exit(1);
  }
  apiSecret = 'dev-insecure-secret';
  if (!isTest) {
    // eslint-disable-next-line no-console
    console.warn(
      '[config] API_SECRET not set — using an insecure development default. ' +
        'Set API_SECRET before deploying.',
    );
  }
}

const databasePath =
  env.DATABASE_PATH ||
  (env.DATABASE_URL ? env.DATABASE_URL.replace(/^file:/, '') : undefined) ||
  path.resolve(process.cwd(), 'data', 'crous-monitor.db');

const vapidConfigured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

export const config = Object.freeze({
  env: env.NODE_ENV,
  isProd,
  isTest,

  port: env.API_PORT,
  apiSecret,
  frontendUrls: env.FRONTEND_URLS,

  databasePath: databasePath === ':memory:' ? ':memory:' : path.resolve(databasePath),
  logDir: path.resolve(env.LOG_DIR || path.resolve(process.cwd(), 'logs')),
  logLevel: env.LOG_LEVEL,

  scraperMode: env.SCRAPER_MODE,
  crous: {
    baseUrl: env.CROUS_BASE_URL.replace(/\/+$/, ''),
    toolId: env.CROUS_TOOL_ID,
    bbox: env.CROUS_SEARCH_BBOX,
    pageSize: env.CROUS_PAGE_SIZE,
    timeoutMs: env.CROUS_REQUEST_TIMEOUT_MS,
    maxRetries: env.CROUS_MAX_RETRIES,
    userAgent: env.CROUS_USER_AGENT,
  },

  checkIntervalMinutes: env.CROUS_CHECK_INTERVAL_MINUTES,
  backoffMaxMinutes: env.CROUS_BACKOFF_MAX_MINUTES,
  notifyOnReappear: env.NOTIFY_ON_REAPPEAR,

  vapid: vapidConfigured
    ? {
        publicKey: env.VAPID_PUBLIC_KEY as string,
        privateKey: env.VAPID_PRIVATE_KEY as string,
        subject: env.VAPID_SUBJECT,
      }
    : null,
});

export type AppConfig = typeof config;
