import type { Request, Response } from 'express';
import { AppError } from '../errors';
import { listHousings, listUserNotifications, setUserFilters } from '../database/repository';
import { describeFilters, matchesUserFilters, normName, sanitizeFilters } from '../services/user-filters';
import { availableMatchesFor } from '../telegram/bot';
import { sendCurrentMatches } from '../services/notification.service';
import { singleAlert } from '../telegram/messages';
import { getTelegram } from '../telegram';
import { searchCities } from '../geo/location';
import { DEPARTMENTS, REGIONS } from '../geo/france.data';
import { citySearchSchema } from '../api/schemas';
import type { AppUser, CityRef } from '../types/domain.types';

function filtersResponse(user: AppUser) {
  return {
    filters: user.filters,
    summary: describeFilters(user.filters),
    matchingNow: availableMatchesFor(user).length,
  };
}

export function getFilters(req: Request, res: Response): void {
  res.json(filtersResponse(req.user as AppUser));
}

export function putFilters(req: Request, res: Response): void {
  const user = req.user as AppUser;
  const filters = sanitizeFilters(req.body);
  const updated = setUserFilters(user.id, filters) as AppUser;
  // Listings already available for the new filters go out on Telegram right away.
  const { alerts } = sendCurrentMatches(updated);
  res.json({ ...filtersResponse(updated), sentNow: alerts });
}

/** How many available listings a draft set of filters would match (before saving). */
export function postFiltersPreview(req: Request, res: Response): void {
  const filters = sanitizeFilters(req.body);
  const matches = listHousings({ status: 'available', sort: 'recent' }).filter((h) =>
    matchesUserFilters(h, filters),
  );
  res.json({ count: matches.length, sample: matches.slice(0, 5), summary: describeFilters(filters) });
}

export function getMyNotifications(req: Request, res: Response): void {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json({ notifications: listUserNotifications((req.user as AppUser).id, limit) });
}

const lastTestAt = new Map<number, number>();

export async function postTestNotification(req: Request, res: Response): Promise<void> {
  const user = req.user as AppUser;
  const telegram = getTelegram();
  if (!telegram || !user.telegramChatId) {
    throw new AppError('Telegram n’est pas relié à ton compte.', 409, 'TELEGRAM_NOT_LINKED');
  }
  const last = lastTestAt.get(user.id) ?? 0;
  if (Date.now() - last < 30_000) {
    throw new AppError('Patiente 30 secondes entre deux tests.', 429, 'RATE_LIMITED');
  }
  lastTestAt.set(user.id, Date.now());
  await telegram.sender.send(
    user.telegramChatId,
    '✅ <b>Test réussi !</b> Les alertes CROUS arriveront ici.\n\n' +
      describeFilters(user.filters).join('\n'),
    {},
    { priority: true },
  );
  // Show what a real alert looks like, with a listing matching their filters.
  const sample = availableMatchesFor(user)[0];
  if (sample) {
    const card = singleAlert(sample, 'current');
    void telegram.sender
      .send(user.telegramChatId, `<i>Exemple d’alerte :</i>\n${card.text}`, card.options, { photo: card.photo })
      .catch(() => undefined);
  }
  res.json({ ok: true });
}

/** City autocomplete: official communes, else cities already seen in listings. */
export async function getCitySearch(req: Request, res: Response): Promise<void> {
  const { q } = citySearchSchema.parse(req.query);
  let cities: CityRef[] = await searchCities(q);
  if (cities.length === 0) {
    const needle = normName(q);
    const seen = new Map<string, CityRef>();
    for (const h of listHousings()) {
      if (normName(h.city).startsWith(needle) && !seen.has(h.cityCode ?? h.city)) {
        seen.set(h.cityCode ?? h.city, { code: h.cityCode, name: h.city, departmentCode: h.departmentCode });
      }
    }
    cities = [...seen.values()].slice(0, 12);
  }
  res.json({ cities });
}

/** Departments and regions, with the number of listings available in each right now. */
export function getPlaces(_req: Request, res: Response): void {
  const byDept = new Map<string, number>();
  const byRegion = new Map<string, number>();
  for (const h of listHousings({ status: 'available' })) {
    if (h.departmentCode) byDept.set(h.departmentCode, (byDept.get(h.departmentCode) ?? 0) + 1);
    if (h.regionCode) byRegion.set(h.regionCode, (byRegion.get(h.regionCode) ?? 0) + 1);
  }
  res.json({
    departments: DEPARTMENTS.map((d) => ({ code: d.code, name: d.name, available: byDept.get(d.code) ?? 0 })),
    regions: REGIONS.map((r) => ({ code: r.code, name: r.name, available: byRegion.get(r.code) ?? 0 })),
  });
}
