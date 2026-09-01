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
  'vapidprivatekey',
  'password',
  'token',
  'auth',
]);

/**
 * Redact secret-looking keys. Mutates the `info` object in place so winston's
 * internal Symbol properties (level/message/splat) are preserved.
 */
const redact = winston.format((info) => {
  const scrub = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        record[key] = SECRET_KEYS.has(key.toLowerCase()) ? '[redacted]' : scrub(record[key]);
      }
    }
    return value;
  };

  for (const key of Object.keys(info)) {
    if (SECRET_KEYS.has(key.toLowerCase())) {
      (info as Record<string, unknown>)[key] = '[redacted]';
    } else {
      (info as Record<string, unknown>)[key] = scrub((info as Record<string, unknown>)[key]);
    }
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
    winston.format.json(),
  ),
  transports,
});
