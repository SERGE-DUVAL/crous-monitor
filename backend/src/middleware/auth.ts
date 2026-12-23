import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { config } from '../config';
import { AppError, UnauthorizedError } from '../errors';
import { getUserById } from '../database/repository';
import { ADMIN_COOKIE, USER_COOKIE, resolveSession } from '../auth/auth.service';
import type { AppUser } from '../types/domain.types';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AppUser;
  }
}

/** Minimal Cookie header parser (avoids a dependency for two cookies). */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function cookieOptions(maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true, // not readable by JavaScript: an XSS cannot steal the session
    sameSite: 'lax', // not sent on cross-site POSTs
    secure: config.secureCookies,
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setUserCookie(res: Response, token: string): void {
  res.cookie(USER_COOKIE, token, cookieOptions(config.sessionDays * 24 * 3600 * 1000));
}

export function setAdminCookie(res: Response, token: string): void {
  res.cookie(ADMIN_COOKIE, token, cookieOptions(12 * 3600 * 1000));
}

export function clearCookie(res: Response, name: string): void {
  res.clearCookie(name, { ...cookieOptions(0), maxAge: undefined });
}

/** Attaches `req.user` or answers 401. Deactivated users are logged out. */
export const requireUser: RequestHandler = (req, _res, next) => {
  const session = resolveSession(readCookie(req, USER_COOKIE), 'user');
  const user = session?.userId ? getUserById(session.userId) : null;
  if (!user || !user.active) {
    throw new UnauthorizedError('Connecte-toi pour continuer.');
  }
  req.user = user;
  next();
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!resolveSession(readCookie(req, ADMIN_COOKIE), 'admin')) {
    throw new UnauthorizedError('Accès administrateur requis.');
  }
  next();
};

/**
 * CSRF guard: state-changing API calls must be JSON. An HTML form on another
 * site can only send form/text bodies, and a cross-site fetch() with JSON
 * triggers a CORS preflight this API never approves.
 */
export const requireJsonForWrites: RequestHandler = (req, _res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
    throw new AppError('Content-Type must be application/json', 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  next();
};
