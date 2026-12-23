import type { Request, Response } from 'express';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../errors';
import {
  clearTelegramByChatId,
  createUser,
  deleteUser,
  deleteUserSessions,
  findUserByPhone,
  getUserById,
  listReachableUsers,
  listUsers,
  updateUser,
} from '../database/repository';
import { parsePhoneOrThrow } from '../auth/auth.service';
import { getAdminStatus } from '../services/monitoring.service';
import { triggerManualRun } from '../scheduler';
import { getTelegram, telegramInfo } from '../telegram';
import { broadcastMessage } from '../telegram/messages';
import { describeFilters } from '../services/user-filters';
import { idParamSchema } from '../api/schemas';
import { config } from '../config';
import { logger } from '../utils/logger';
import type { AppUser } from '../types/domain.types';

function adminUser(u: AppUser) {
  return {
    id: u.id,
    phone: u.phone,
    name: u.name,
    active: u.active,
    receivesAdminAlerts: u.receivesAdminAlerts,
    telegramLinked: Boolean(u.telegramChatId),
    telegramUsername: u.telegramUsername,
    telegramLinkedAt: u.telegramLinkedAt,
    filtersSummary: describeFilters(u.filters),
    paused: u.filters.paused,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

function userFromParams(req: Request): AppUser {
  const id = idParamSchema.safeParse(req.params.id);
  if (!id.success) throw new ValidationError('Identifiant invalide');
  const user = getUserById(id.data);
  if (!user) throw new NotFoundError('Utilisateur introuvable');
  return user;
}

export function getAdminMe(_req: Request, res: Response): void {
  res.json({ ok: true });
}

export function getStatusFull(_req: Request, res: Response): void {
  res.json(getAdminStatus());
}

export function getUsers(_req: Request, res: Response): void {
  const bot = telegramInfo();
  res.json({
    users: listUsers().map(adminUser),
    invite: { appUrl: config.publicUrl || null, botUsername: bot.username, botUrl: bot.url },
  });
}

export function postUser(req: Request, res: Response): void {
  const { phone: rawPhone, name } = req.body as { phone: string; name: string };
  const phone = parsePhoneOrThrow(rawPhone);
  if (findUserByPhone(phone)) throw new ConflictError('Ce numéro est déjà autorisé.');
  const user = createUser({ phone, name });
  logger.info('Admin added a user', { userId: user.id });
  res.status(201).json({ user: adminUser(user) });
}

export function patchUser(req: Request, res: Response): void {
  const user = userFromParams(req);
  const body = req.body as Partial<Pick<AppUser, 'name' | 'active' | 'receivesAdminAlerts'>> & {
    phone?: string;
  };
  const patch: Partial<Pick<AppUser, 'name' | 'active' | 'receivesAdminAlerts' | 'phone'>> = {
    name: body.name,
    active: body.active,
    receivesAdminAlerts: body.receivesAdminAlerts,
  };
  if (body.phone !== undefined) {
    const phone = parsePhoneOrThrow(body.phone);
    if (phone !== user.phone) {
      const other = findUserByPhone(phone);
      if (other) throw new ConflictError('Ce numéro est déjà utilisé par un autre compte.');
      patch.phone = phone;
    }
  }
  for (const k of Object.keys(patch) as Array<keyof typeof patch>) {
    if (patch[k] === undefined) delete patch[k];
  }

  const updated = updateUser(user.id, patch) as AppUser;
  // The Telegram chat proved the OLD number: a new number must be verified again.
  if (patch.phone && user.telegramChatId) clearTelegramByChatId(user.telegramChatId);
  if (patch.phone || patch.active === false) deleteUserSessions(user.id);
  res.json({ user: adminUser(getUserById(updated.id) as AppUser) });
}

export function removeUser(req: Request, res: Response): void {
  const user = userFromParams(req);
  deleteUser(user.id);
  logger.info('Admin removed a user', { userId: user.id });
  res.json({ ok: true });
}

export function postUnlinkTelegram(req: Request, res: Response): void {
  const user = userFromParams(req);
  if (user.telegramChatId) clearTelegramByChatId(user.telegramChatId);
  deleteUserSessions(user.id);
  res.json({ user: adminUser(getUserById(user.id) as AppUser) });
}

export async function postScan(_req: Request, res: Response): Promise<void> {
  const run = await triggerManualRun();
  res.status(202).json({ run });
}

export async function postBroadcast(req: Request, res: Response): Promise<void> {
  const telegram = getTelegram();
  if (!telegram) throw new AppError('Telegram n’est pas configuré.', 409, 'TELEGRAM_DISABLED');
  const msg = broadcastMessage((req.body as { message: string }).message);
  const users = listReachableUsers();
  const results = await Promise.allSettled(
    users.map((u) => telegram.sender.send(u.telegramChatId as string, msg.text, msg.options)),
  );
  res.json({
    recipients: users.length,
    delivered: results.filter((r) => r.status === 'fulfilled').length,
  });
}

export async function postTestUser(req: Request, res: Response): Promise<void> {
  const user = userFromParams(req);
  const telegram = getTelegram();
  if (!telegram || !user.telegramChatId) {
    throw new AppError('Cet utilisateur n’a pas relié Telegram.', 409, 'TELEGRAM_NOT_LINKED');
  }
  await telegram.sender.send(
    user.telegramChatId,
    '👋 Message de test envoyé par l’administrateur de CROUS Monitor.',
    {},
    { priority: true },
  );
  res.json({ ok: true });
}
