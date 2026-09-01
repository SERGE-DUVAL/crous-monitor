import { config } from '../config';
import { logger } from '../utils/logger';
import { getConfig, recordNotification } from '../database/repository';
import { matchesFilters } from './filter.service';
import { buildHousingPayload, sendToAll } from './push.service';
import type { NotificationType, ScanEvent } from '../types/domain.types';

export interface NotificationOutcome {
  /** Events that passed the user's filters. */
  matched: number;
  /** Fresh alerts emitted (after dedup) — the meaningful "N notifications" count. */
  notified: number;
  /** Individual push messages accepted by the push service. */
  pushDelivered: number;
}

/**
 * Turn scan events into notifications:
 * 1. drop reappearances if the user disabled them,
 * 2. keep only events matching the active filters,
 * 3. dedupe via `notification(externalId, type)` UNIQUE — never alert twice,
 * 4. fan out to Web Push subscribers.
 */
export async function processScanEvents(events: ScanEvent[]): Promise<NotificationOutcome> {
  const cfg = getConfig();
  const outcome: NotificationOutcome = { matched: 0, notified: 0, pushDelivered: 0 };

  for (const event of events) {
    if (event.type === 'reappeared' && !config.notifyOnReappear) continue;
    if (!matchesFilters(event.housing, cfg)) continue;
    outcome.matched += 1;

    const type: NotificationType = event.type === 'reappeared' ? 'reappeared' : 'new';
    const payload = buildHousingPayload(event.housing, type);

    const isFresh = recordNotification({
      housingId: event.housing.id,
      externalId: event.housing.externalId,
      type,
      title: payload.title,
      body: payload.body,
    });
    if (!isFresh) {
      logger.debug('Notification already emitted, skipping', {
        externalId: event.housing.externalId,
        type,
      });
      continue;
    }

    outcome.notified += 1;
    const push = await sendToAll(payload);
    outcome.pushDelivered += push.sent;

    logger.info('Notification emitted', {
      externalId: event.housing.externalId,
      residence: event.housing.residence,
      city: event.housing.city,
      type,
      pushSent: push.sent,
      pushFailed: push.failed,
      pushPruned: push.pruned,
    });
  }

  return outcome;
}
