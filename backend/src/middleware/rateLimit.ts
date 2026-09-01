import rateLimit from 'express-rate-limit';
import { config } from '../config';

const json429 = {
  error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down' },
};

/** Broad protection for the whole API. Disabled in the test env to keep suites fast. */
export const globalLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.GLOBAL_RATE_LIMIT ?? 240),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json429,
  skip: () => config.isTest && process.env.FORCE_RATE_LIMIT !== '1',
});

/** Tighter budget for mutating / expensive admin actions. */
export const adminLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.ADMIN_RATE_LIMIT ?? 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json429,
});
