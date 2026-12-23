import fs from 'fs';
import path from 'path';
import winston from 'winston';
import { config } from '../config';

/**
 * Structured logger.
 *
 * - Human-readable colourised output on the console.
 * - JSON files (`combined.log` / `error.log`) with size-based rotation, so a
 *   24/7 process never fills the disk.
 * - Secret-looking keys are redacted from metadata.
 */

const SECRET_KEYS = new Set([
  'apisecret',
  'api_secret',
  'authorization',
  'privatekey',
  'private_key',
  'adminpassword',
  'admin_password',
  'bottoken',
  'telegram_bot_token',
  'password',
  'token',
  'auth',
]);

/**
 * Redact secret-looking keys. Nested objects are copied, never mutated, so the
 * caller's own objects are left intact; top-level keys are rewritten on `info`
 * itself so winston's internal Symbol properties (level/message/splat) survive.
 */
const redact = winston.format((info) => {
  const scrub = (value: unknown, depth = 0): unknown => {
    if (depth > 6) return value;
    if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
    if (value && typeof value === 'object' && !(value instanceof Error)) {
      const out: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        out[key] = SECRET_KEYS.has(key.toLowerCase()) ? '[redacted]' : scrub(v, depth + 1);
      }
      return out;
    }
    return value;
  };

  const record = info as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    record[key] = SECRET_KEYS.has(key.toLowerCase()) ? '[redacted]' : scrub(record[key]);
  }
  return info;
});

/** Strip bot tokens from any string that might contain a Telegram API URL. */
const hideBotTokens = winston.format((info) => {
  if (typeof info.message === 'string') {
    info.message = info.message.replace(/bot\d+:[A-Za-z0-9_-]{20,}/g, 'bot[redacted]');
  }
  return info;
});

const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.printf((info) => {
    const { level, message, timestamp, stack, ...meta } = info as Record<string, unknown> & {
      level: string;
      message: unknown;
      timestamp?: string;
    };
    let line = `${timestamp ?? ''} [${level}]: ${(stack as string) || String(message)}`;
    const keys = Object.keys(meta).filter((k) => k !== 'service');
    if (keys.length > 0) {
      line += ` ${JSON.stringify(Object.fromEntries(keys.map((k) => [k, meta[k]])))}`;
    }
    return line;
  }),
);

const transports: winston.transport[] = [
  new winston.transports.Console({
    format: consoleFormat,
    silent: process.env.LOG_SILENT === '1',
    handleExceptions: false,
  }),
];

if (!config.isTest) {
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    transports.push(
      new winston.transports.File({
        filename: path.join(config.logDir, 'error.log'),
        level: 'error',
        maxsize: 5 * 1024 * 1024,
        maxFiles: 5,
        tailable: true,
      }),
      new winston.transports.File({
        filename: path.join(config.logDir, 'combined.log'),
        maxsize: 5 * 1024 * 1024,
        maxFiles: 5,
        tailable: true,
      }),
    );
  } catch {
    // Keep console logging even if the log directory is not writable.
  }
}

export const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    redact(),
    hideBotTokens(),
    winston.format.json(),
  ),
  transports,
});
