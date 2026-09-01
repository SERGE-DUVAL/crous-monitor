import { timingSafeEqual } from 'crypto';
import type { RequestHandler } from 'express';
import { config } from '../config';
import { UnauthorizedError } from '../errors';

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Guards administrative endpoints. The client must send
 * `Authorization: Bearer <API_SECRET>`.
 */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token || !safeEqual(token, config.apiSecret)) {
    throw new UnauthorizedError('A valid admin token is required for this action');
  }
  next();
};
