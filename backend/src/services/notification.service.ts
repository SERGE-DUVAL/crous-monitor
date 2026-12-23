import { config } from '../config';
import { logger } from '../utils/logger';
import {
  insertUserNotification,
  listHousings,
  listReachableUsers,
  recordHousingEvent,
  setUserNotificationStatus,
} from '../database/repository';
import { matchesUserFilters } from './user-filters';
import { getTelegram } from '../telegram';
import { groupedAlert, singleAlert, type AlertKind, type OutgoingMessage } from '../telegram/messages';
import type { AppUser, Housing, ScanEvent, ScanEventType } from '../types/domain.types';

export interface NotificationOutcome {
  /** Listings that became available and were recorded (one per episode). */
  events: number;
  /** (user, listing) pairs that passed a user's filters and were not yet notified. */
  matched: number;
  /** Telegram messages queued (grouped alerts count once). */
  messagesQueued: number;
  /** Users who will receive at least one alert. */
  usersNotified: number;
}

/**
 * Turn scan events into per-user Telegram alerts:
 *  1. record each availability episode once (history);
 *  2. on the very first scan (empty database), stop there: every listing would
 *     look "new", and nobody wants 170 notifications on install;
 *  3. for each active user with a linked Telegram: keep the events matching
 *     their filters and alert types, dedupe per (user, listing, episode);
 *  4. queue one card per listing (up to TELEGRAM_GROUP_THRESHOLD, then one
 *     summary). Delivery is asynchronous: the scan never waits for Telegram.
 */
export async function processScanEvents(
  events: ScanEvent[],
  { baseline = false }: { baseline?: boolean } = {},
): Promise<NotificationOutcome> {
  const outcome: NotificationOutcome = { events: 0, matched: 0, messagesQueued: 0, usersNotified: 0 };

  for (const e of events) {
    if (
      recordHousingEvent({
        housingId: e.housing.id,
        externalId: e.housing.externalId,
        type: e.type,
        episode: e.episode,
      })
    ) {
      outcome.events += 1;
    }
  }

  if (baseline) {
    logger.info(
      `First scan: ${events.length} listing(s) recorded as the baseline, no alerts sent`,
    );
    return outcome;
  }
  if (events.length === 0) return outcome;

  for (const user of listReachableUsers()) {
    const picked = pickForUser(user, events);
    if (picked.length === 0) continue;
    const queued = deliverToUser(
      user,
      picked.map((e) => ({ housing: e.housing, episode: e.episode, type: e.type, kind: e.type })),
    );
    if (queued.alerts === 0) continue;
    outcome.matched += queued.alerts;
    outcome.messagesQueued += queued.messages;
    outcome.usersNotified += 1;
  }

  if (outcome.matched > 0) {
    logger.info(
      `Alerts: ${outcome.matched} listing alert(s) for ${outcome.usersNotified} user(s), ` +
        `${outcome.messagesQueued} Telegram message(s) queued`,
    );
  }
  return outcome;
}

interface Candidate {
  housing: Housing;
  episode: number;
  type: ScanEventType;
  kind: AlertKind;
}

/**
 * Record (dedupe per user + listing + availability episode) and queue the
 * alerts: one card per listing up to the per-scan limit, then a single summary
 * for the rest, so a big batch never floods the chat.
 */
function deliverToUser(user: AppUser, candidates: Candidate[]): { alerts: number; messages: number } {
  const fresh: Array<{ id: number; c: Candidate }> = [];
  for (const c of candidates) {
    const id = insertUserNotification({
      userId: user.id,
      housingId: c.housing.id,
      externalId: c.housing.externalId,
      episode: c.episode,
      type: c.type,
    });
    if (id !== null) fresh.push({ id, c });
  }
  if (fresh.length === 0) return { alerts: 0, messages: 0 };

  const telegram = getTelegram();
  if (!telegram || !user.telegramChatId) {
    setUserNotificationStatus(fresh.map((f) => f.id), 'failed', 'Telegram not configured');
    return { alerts: fresh.length, messages: 0 };
  }

  const limit = config.telegram.groupThreshold;
  const cards = fresh.slice(0, limit);
  const rest = fresh.slice(limit);
  const messages: Array<{ ids: number[]; msg: OutgoingMessage }> = cards.map((f) => ({
    ids: [f.id],
    msg: singleAlert(f.c.housing, f.c.kind),
  }));
  if (rest.length > 0) {
    messages.push({
      ids: rest.map((f) => f.id),
      msg: groupedAlert(
        rest.map((f) => ({ housing: f.c.housing, type: f.c.kind })),
        { alsoCards: cards.length },
      ),
    });
  }

  for (const { ids, msg } of messages) {
    telegram.sender
      .send(user.telegramChatId, msg.text, msg.options, { photo: msg.photo })
      .then(() => setUserNotificationStatus(ids, 'sent'))
      .catch((err: Error) => setUserNotificationStatus(ids, 'failed', err.message.slice(0, 200)));
  }
  return { alerts: fresh.length, messages: messages.length };
}

/**
 * Send a user the listings that are ALREADY available and match their filters,
 * but that they never received (scans only alert on changes). Called when they
 * link Telegram, save their filters or resume alerts. Never sends twice.
 */
export function sendCurrentMatches(user: AppUser): { alerts: number; messages: number } {
  if (user.filters.paused || !user.active || !user.telegramChatId) return { alerts: 0, messages: 0 };
  const matches = listHousings({ status: 'available', sort: 'recent' }).filter((h) =>
    matchesUserFilters(h, user.filters),
  );
  const result = deliverToUser(
    user,
    matches.map((h) => ({
      housing: h,
      episode: h.availabilityEpisode,
      type: h.availabilityEpisode > 1 ? ('reappeared' as const) : ('new' as const),
      kind: 'current' as const,
    })),
  );
  if (result.alerts > 0) {
    logger.info(`Sent ${result.alerts} already-available listing(s) to user ${user.id}`);
  }
  return result;
}

function pickForUser(user: AppUser, events: ScanEvent[]): ScanEvent[] {
  const f = user.filters;
  if (f.paused) return [];
  return events.filter((e) => {
    if (e.type === 'new' && !f.notifyNew) return false;
    if (e.type === 'reappeared' && !f.notifyReappear) return false;
    return matchesUserFilters(e.housing, f);
  });
}
