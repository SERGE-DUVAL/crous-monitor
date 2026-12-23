import rateLimit from 'express-rate-limit';
import { config } from '../config';

const json429 = {
  error: { code: 'RATE_LIMITED', message: 'Trop de requêtes, réessaie dans un moment.' },
};

/** Limits are off in the test env (fast suites) unless FORCE_RATE_LIMIT=1. */
const skipInTests = () => config.isTest && process.env.FORCE_RATE_LIMIT !== '1';

function limiter(windowMs: number, limit: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: json429,
    skip: skipInTests,
  });
}

/** Broad protection for the whole API. */
export const globalLimiter = limiter(60_000, Number(process.env.GLOBAL_RATE_LIMIT ?? 300));

/** Login: code requests + code checks, per IP (on top of per-number limits). */
export const authLimiter = limiter(15 * 60_000, Number(process.env.AUTH_RATE_LIMIT ?? 30));

/** Admin password attempts, per IP. */
export const adminLoginLimiter = limiter(15 * 60_000, Number(process.env.ADMIN_LOGIN_RATE_LIMIT ?? 10));

/** Expensive admin actions (manual scan, broadcast). */
export const adminActionLimiter = limiter(60_000, Number(process.env.ADMIN_RATE_LIMIT ?? 20));
