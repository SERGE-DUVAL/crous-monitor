import type { Request, Response } from 'express';
import {
  ADMIN_COOKIE,
  USER_COOKIE,
  closeSession,
  requestLoginCode,
  verifyAdminPassword,
  verifyLoginCode,
} from '../auth/auth.service';
import { clearCookie, readCookie, setAdminCookie, setUserCookie } from '../middleware/auth';
import { telegramInfo } from '../telegram';
import type { AppUser } from '../types/domain.types';

/** What the dashboard may know about the logged-in user. */
export function publicUser(u: AppUser) {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    telegramLinked: Boolean(u.telegramChatId),
    telegramUsername: u.telegramUsername,
    filters: u.filters,
    lastLoginAt: u.lastLoginAt,
  };
}

function botPublicInfo() {
  const bot = telegramInfo();
  return { configured: bot.configured, username: bot.username, url: bot.url };
}

export function getAuthConfig(_req: Request, res: Response): void {
  res.json({ bot: botPublicInfo() });
}

export async function postRequestCode(req: Request, res: Response): Promise<void> {
  const result = await requestLoginCode((req.body as { phone: string }).phone);
  res.json(result);
}

export function postVerifyCode(req: Request, res: Response): void {
  const { phone, code } = req.body as { phone: string; code: string };
  const { user, token } = verifyLoginCode(phone, code);
  setUserCookie(res, token);
  res.json({ user: publicUser(user) });
}

export function getMe(req: Request, res: Response): void {
  res.json({ user: publicUser(req.user as AppUser), bot: botPublicInfo() });
}

export function postLogout(req: Request, res: Response): void {
  closeSession(readCookie(req, USER_COOKIE));
  clearCookie(res, USER_COOKIE);
  res.json({ ok: true });
}

export function postAdminLogin(req: Request, res: Response): void {
  const token = verifyAdminPassword((req.body as { password: string }).password);
  setAdminCookie(res, token);
  res.json({ ok: true });
}

export function postAdminLogout(req: Request, res: Response): void {
  closeSession(readCookie(req, ADMIN_COOKIE));
  clearCookie(res, ADMIN_COOKIE);
  res.json({ ok: true });
}
