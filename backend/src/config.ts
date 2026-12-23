import fs from 'fs';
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

const intInRange = (def: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number(v)))
    .pipe(z.number().int().min(min).max(max));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

/**
 * Search area given as "west,south,east,north" (decimal degrees).
 * The default covers the whole planet so overseas CROUS (Réunion, Antilles,
 * Guyane, Mayotte…) are included — the API accepts it and still answers in one
 * page.
 */
const bboxSchema = z
  .string()
  .optional()
  .transform((v) => {
    const raw = v && v.trim() !== '' ? v : '-180,-90,180,90';
    return raw.split(',').map((s) => Number(s.trim()));
  })
  .pipe(
    z.array(z.number().finite()).length(4, 'CROUS_SEARCH_BBOX must be "west,south,east,north"'),
  )
  .transform(([west, south, east, north]) => ({ west, south, east, north }));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: intInRange(3000, 1, 65535),
  /** Port fallback used by most PaaS (Railway, Render, Fly…). */
  PORT: optionalString,
  /** Password of the /admin page. `API_SECRET` is accepted as a legacy alias. */
  ADMIN_PASSWORD: optionalString,
  API_SECRET: optionalString,
  /** Public URL of the app, used in Telegram messages (e.g. https://crous.example.org). */
  PUBLIC_URL: optionalString,
  /** Set by Railway once a domain is generated (e.g. app-production.up.railway.app). */
  RAILWAY_PUBLIC_DOMAIN: optionalString,
  DATABASE_PATH: optionalString,
  DATABASE_URL: optionalString,
  LOG_DIR: optionalString,
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),
  /** Folder of the built dashboard (served by the API in production). */
  FRONTEND_DIST: optionalString,

  SCRAPER_MODE: z.enum(['live', 'mock']).default('live'),
  CROUS_BASE_URL: z.string().url().default('https://trouverunlogement.lescrous.fr'),
  CROUS_TOOL_ID: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? undefined : Number(v)))
    .pipe(z.number().int().positive().optional()),
  CROUS_SEARCH_BBOX: bboxSchema,
  CROUS_PAGE_SIZE: intInRange(500, 10, 5000),
  /** Minutes between scans during the day. */
  CROUS_CHECK_INTERVAL_MINUTES: intInRange(2, 1, 1440),
  /** Minutes between scans at night (see CROUS_NIGHT_HOURS). */
  CROUS_NIGHT_INTERVAL_MINUTES: intInRange(10, 1, 1440),
  /** Night window "start-end" in hours (e.g. "1-6"), or "off". */
  CROUS_NIGHT_HOURS: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const raw = (v ?? '').trim() || '1-6';
      if (raw === 'off') return null;
      const m = /^(\d{1,2})-(\d{1,2})$/.exec(raw);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 24 || m[1] === m[2]) {
        ctx.addIssue({ code: 'custom', message: 'CROUS_NIGHT_HOURS must look like "1-6" or "off"' });
        return z.NEVER;
      }
      return { start: Number(m[1]), end: Number(m[2]) % 24 };
    }),
  TIMEZONE: z.string().default('Europe/Paris'),
  CROUS_REQUEST_TIMEOUT_MS: intInRange(30_000, 1000, 120_000),
  CROUS_MAX_RETRIES: intInRange(3, 0, 10),
  CROUS_BACKOFF_MAX_MINUTES: intInRange(30, 1, 240),
  CROUS_USER_AGENT: z
    .string()
    .default('CrousMonitor/2.0 (personal housing-availability watcher; one request every 2 minutes)'),
  /** A listing must be missing this many scans in a row before it counts as gone. */
  DISAPPEAR_AFTER_MISSED_SCANS: intInRange(2, 1, 20),

  /** Reverse-geocode residences with geo.api.gouv.fr (official city names). */
  GEO_LOOKUP: z.string().optional(),
  GEO_API_URL: z.string().url().default('https://geo.api.gouv.fr'),

  TELEGRAM_BOT_TOKEN: optionalString,
  TELEGRAM_API_URL: z.string().url().default('https://api.telegram.org'),
  /** Country code assumed for national numbers such as "06 12 34 56 78". */
  DEFAULT_COUNTRY_CODE: z
    .string()
    .regex(/^\d{1,3}$/, 'DEFAULT_COUNTRY_CODE must be 1–3 digits, e.g. 33')
    .default('33'),
  SESSION_DAYS: intInRange(30, 1, 365),
  /** Max listing cards per user and per scan; the rest go in one summary message. */
  TELEGRAM_GROUP_THRESHOLD: intInRange(10, 1, 50),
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

let adminPassword = env.ADMIN_PASSWORD ?? env.API_SECRET;
if (!adminPassword) {
  if (isProd) {
    // eslint-disable-next-line no-console
    console.error('ADMIN_PASSWORD is required in production (it protects the /admin page).');
    process.exit(1);
  }
  adminPassword = 'admin-dev';
  if (!isTest) {
    // eslint-disable-next-line no-console
    console.warn(
      '[config] ADMIN_PASSWORD not set — using the development password "admin-dev". ' +
        'Set ADMIN_PASSWORD before deploying.',
    );
  }
}
if (isProd && adminPassword.length < 12) {
  // eslint-disable-next-line no-console
  console.error('ADMIN_PASSWORD must be at least 12 characters in production.');
  process.exit(1);
}

const databasePath =
  env.DATABASE_PATH ||
  (env.DATABASE_URL ? env.DATABASE_URL.replace(/^file:/, '') : undefined) ||
  path.resolve(process.cwd(), 'data', 'crous-monitor.db');

const publicUrl = (
  env.PUBLIC_URL ??
  (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : isProd ? '' : 'http://localhost:5173')
).replace(/\/+$/, '');

function resolveFrontendDist(): string | null {
  const candidates = env.FRONTEND_DIST
    ? [path.resolve(env.FRONTEND_DIST)]
    : [
        path.resolve(process.cwd(), '../frontend/dist'),
        path.resolve(process.cwd(), 'frontend/dist'),
        path.resolve(__dirname, '../../frontend/dist'),
      ];
  return candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? null;
}

export const config = Object.freeze({
  env: env.NODE_ENV,
  isProd,
  isTest,

  port: env.PORT ? Number(env.PORT) : env.API_PORT,
  adminPassword,
  publicUrl,
  /** Cookies get the Secure flag only when the app is really served over HTTPS. */
  secureCookies: publicUrl.startsWith('https://'),
  sessionDays: env.SESSION_DAYS,
  frontendDist: isTest ? null : resolveFrontendDist(),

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
  nightIntervalMinutes: env.CROUS_NIGHT_INTERVAL_MINUTES,
  nightHours: env.CROUS_NIGHT_HOURS,
  timeZone: env.TIMEZONE,
  backoffMaxMinutes: env.CROUS_BACKOFF_MAX_MINUTES,
  disappearAfterMissedScans: env.DISAPPEAR_AFTER_MISSED_SCANS,

  geo: {
    enabled:
      env.GEO_LOOKUP === undefined || env.GEO_LOOKUP === ''
        ? !isTest
        : /^(1|true|yes|on)$/i.test(env.GEO_LOOKUP),
    apiUrl: env.GEO_API_URL.replace(/\/+$/, ''),
  },

  telegram: {
    token: env.TELEGRAM_BOT_TOKEN ?? null,
    apiUrl: env.TELEGRAM_API_URL.replace(/\/+$/, ''),
    groupThreshold: env.TELEGRAM_GROUP_THRESHOLD,
  },
  defaultCountryCode: env.DEFAULT_COUNTRY_CODE,
});

export type AppConfig = typeof config;

