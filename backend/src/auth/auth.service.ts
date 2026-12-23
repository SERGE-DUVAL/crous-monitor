import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { config } from '../config';
import { logger } from '../utils/logger';
import { AppError, ValidationError } from '../errors';
import {
  consumeLoginCode,
  countLoginCodesSince,
  createLoginCode,
  createSession,
  deleteSession,
  findUserByPhone,
  getActiveLoginCode,
  getLastLoginCode,
  getSession,
  getUserById,
  incrementLoginCodeAttempts,
  touchUserLogin,
  type SessionRow,
} from '../database/repository';
import { getTelegram, telegramInfo } from '../telegram';
import { loginCodeMessage } from '../telegram/messages';
import { normalizePhone } from './phone';
import type { AppUser, SessionKind } from '../types/domain.types';

/**
 * Passwordless login for allowed users:
 *   phone number -> (must be on the admin's list) -> 6-digit code sent to the
 *   Telegram chat linked to that number -> session cookie.
 * Nobody can register themselves, and knowing someone's number is not enough:
 * the code only goes to the Telegram account that proved owning that number.
 */

const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_COOLDOWN_MS = 45 * 1000;
const CODES_PER_HOUR = 6;
const ADMIN_SESSION_HOURS = 12;

export const USER_COOKIE = 'cm_session';
export const ADMIN_COOKIE = 'cm_admin';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function hashCode(userId: number, code: string): string {
  return sha256(`login:${userId}:${code}`);
}

export class TooManyRequestsError extends AppError {
  constructor(message: string, readonly retryAfterSeconds?: number) {
    super(message, 429, 'RATE_LIMITED', retryAfterSeconds ? { retryAfterSeconds } : undefined);
  }
}

export type RequestCodeResult =
  | { status: 'not_allowed' }
  | { status: 'telegram_required'; botUsername: string | null; botUrl: string | null }
  | { status: 'code_sent'; telegramUsername: string | null; resendInSeconds: number }
  | { status: 'unavailable' };

export function parsePhoneOrThrow(input: string): string {
  const phone = normalizePhone(input, config.defaultCountryCode);
  if (!phone) {
    throw new ValidationError('Numéro de téléphone invalide. Exemple : 06 12 34 56 78 ou +225 07 12 34 56 78');
  }
  return phone;
}

export async function requestLoginCode(phoneInput: string): Promise<RequestCodeResult> {
  const phone = parsePhoneOrThrow(phoneInput);
  const user = findUserByPhone(phone);
  if (!user || !user.active) {
    logger.info('Login refused: number not on the allow-list');
    return { status: 'not_allowed' };
  }

  const bot = telegramInfo();
  if (!user.telegramChatId) {
    return { status: 'telegram_required', botUsername: bot.username, botUrl: bot.url };
  }

  const telegram = getTelegram();
  if (!telegram) return { status: 'unavailable' };

  const last = getLastLoginCode(user.id);
  if (last && Date.now() - Date.parse(last.createdAt) < CODE_RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((CODE_RESEND_COOLDOWN_MS - (Date.now() - Date.parse(last.createdAt))) / 1000);
    throw new TooManyRequestsError(`Patiente ${wait} s avant de redemander un code.`, wait);
  }
  const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  if (countLoginCodesSince(user.id, hourAgo) >= CODES_PER_HOUR) {
    throw new TooManyRequestsError('Trop de codes demandés. Réessaie dans une heure.', 3600);
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const codeId = createLoginCode(
    user.id,
    hashCode(user.id, code),
    new Date(Date.now() + CODE_TTL_MS).toISOString(),
  );

  const msg = loginCodeMessage(code);
  try {
    await telegram.sender.send(user.telegramChatId, msg.text, msg.options, { priority: true });
  } catch (err) {
    consumeLoginCode(codeId);
    // The sender unlinks chats that blocked the bot: ask to relink in that case.
    const fresh = getUserById(user.id);
    if (fresh && !fresh.telegramChatId) {
      return { status: 'telegram_required', botUsername: bot.username, botUrl: bot.url };
    }
    logger.error('Login code delivery failed', {
      userId: user.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return { status: 'unavailable' };
  }

  return {
    status: 'code_sent',
    telegramUsername: user.telegramUsername,
    resendInSeconds: CODE_RESEND_COOLDOWN_MS / 1000,
  };
}

export function verifyLoginCode(phoneInput: string, codeInput: string): { user: AppUser; token: string } {
  const phone = parsePhoneOrThrow(phoneInput);
  const code = codeInput.replace(/\s+/g, '');
  const invalid = new ValidationError('Code incorrect ou expiré.');
  if (!/^\d{6}$/.test(code)) throw invalid;

  const user = findUserByPhone(phone);
  if (!user || !user.active) throw invalid;

  const row = getActiveLoginCode(user.id);
  if (!row) throw new ValidationError('Code expiré. Demande un nouveau code.');

  if (row.attempts >= CODE_MAX_ATTEMPTS) {
    consumeLoginCode(row.id);
    throw new TooManyRequestsError('Trop d’essais. Demande un nouveau code.');
  }
  incrementLoginCodeAttempts(row.id);

  if (!safeEqualHex(row.codeHash, hashCode(user.id, code))) {
    if (row.attempts + 1 >= CODE_MAX_ATTEMPTS) consumeLoginCode(row.id);
    throw invalid;
  }

  consumeLoginCode(row.id);
  touchUserLogin(user.id);
  const token = openSession('user', user.id, config.sessionDays * 24 * 3600 * 1000);
  logger.info('User logged in', { userId: user.id });
  return { user, token };
}

export function verifyAdminPassword(password: string): string {
  const ok = safeEqualHex(sha256(`admin:${password}`), sha256(`admin:${config.adminPassword}`));
  if (!ok) {
    logger.warn('Admin login failed');
    throw new AppError('Mot de passe incorrect.', 401, 'UNAUTHORIZED');
  }
  logger.info('Admin logged in');
  return openSession('admin', null, ADMIN_SESSION_HOURS * 3600 * 1000);
}

// --------------------------------------------------------------------------- //
// Sessions
// --------------------------------------------------------------------------- //

export function openSession(kind: SessionKind, userId: number | null, ttlMs: number): string {
  const token = randomBytes(32).toString('base64url');
  createSession({
    tokenHash: sha256(token),
    kind,
    userId,
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  });
  return token;
}

export function resolveSession(token: string | undefined, kind: SessionKind): SessionRow | null {
  if (!token || token.length > 200) return null;
  const session = getSession(sha256(token));
  if (!session || session.kind !== kind) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    deleteSession(session.tokenHash);
    return null;
  }
  return session;
}

export function closeSession(token: string | undefined): void {
  if (token) deleteSession(sha256(token));
}
