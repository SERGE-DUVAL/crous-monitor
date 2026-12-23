import { getDb } from '../database';
import {
  countHousings,
  findHousingByExternalId,
  getHousingById,
  insertHousing,
  listActiveHousings,
  nowIso,
  registerMissed,
  updateHousing,
} from '../database/repository';
import { config } from '../config';
import { logger } from '../utils/logger';
import { normalizeItems } from '../scraper/crous.normalizer';
import { getHousingSource } from '../scraper/scraper.factory';
import { resolveLocations } from '../geo/location';
import type { HousingStatus, ScanEvent, ScanResult } from '../types/domain.types';

/**
 * Pull the current CROUS listings and reconcile them with the database.
 *
 * Availability is tracked in *episodes*: every time a listing becomes
 * available — first appearance, back from "unavailable", or back after having
 * disappeared — its episode counter increases and one event is emitted.
 * Notifications are deduplicated per (listing, episode), so:
 *   - a listing that comes back a second, third… time is announced again;
 *   - a listing that stays in the results but switches unavailable -> available
 *     is announced too;
 *   - nothing is announced twice for the same availability.
 *
 * A listing must be absent from {@link config.disappearAfterMissedScans}
 * consecutive scans before it counts as gone, so one truncated CROUS answer
 * cannot trigger a wave of bogus "available again" alerts on the next scan.
 *
 * All writes happen inside a single SQLite transaction.
 */
export async function runScan(): Promise<ScanResult> {
  const source = getHousingSource();
  const { items, toolId, complete } = await source.fetchRawItems();

  const { housings: normalized, skipped } = normalizeItems(items, {
    baseUrl: config.crous.baseUrl,
    toolId,
  });
  if (skipped > 0) logger.warn(`Scan skipped ${skipped} malformed item(s)`);

  // Official commune / department / region (cached; falls back to the address).
  const locations = await resolveLocations(normalized);
  const housings = normalized.map((h, i) => ({ ...h, ...locations[i] }));

  const baseline = countHousings() === 0;
  const seen = new Set(housings.map((h) => h.externalId));
  const events: ScanEvent[] = [];
  let newCount = 0;
  let reappearedCount = 0;
  let updatedCount = 0;
  const when = nowIso();

  const apply = getDb().transaction(() => {
    for (const h of housings) {
      const status: HousingStatus = h.available ? 'available' : 'unavailable';
      const existing = findHousingByExternalId(h.externalId);

      if (!existing) {
        const episode = h.available ? 1 : 0;
        const inserted = insertHousing(
          h,
          { status, availabilityEpisode: episode, lastAvailableAt: h.available ? when : null },
          when,
        );
        if (h.available) {
          newCount += 1;
          events.push({ type: 'new', housing: inserted, episode });
        }
        continue;
      }

      const becameAvailable = h.available && existing.status !== 'available';
      const episode = becameAvailable
        ? existing.availabilityEpisode + 1
        : existing.availabilityEpisode;
      updateHousing(
        h.externalId,
        h,
        {
          status,
          availabilityEpisode: episode,
          lastAvailableAt: becameAvailable ? when : existing.lastAvailableAt,
        },
        when,
      );
      updatedCount += 1;

      if (becameAvailable) {
        const refreshed = getHousingById(existing.id);
        if (!refreshed) continue;
        // First availability ever (e.g. seen "unavailable" until now) counts as new.
        if (episode === 1) newCount += 1;
        else reappearedCount += 1;
        events.push({ type: episode === 1 ? 'new' : 'reappeared', housing: refreshed, episode });
      }
    }

    let disappeared = 0;
    if (complete) {
      for (const h of listActiveHousings()) {
        if (!seen.has(h.externalId) && registerMissed(h.externalId, config.disappearAfterMissedScans, when)) {
          disappeared += 1;
        }
      }
    }
    return disappeared;
  });

  const disappearedCount = apply();

  return {
    found: housings.length,
    newCount,
    reappearedCount,
    disappearedCount,
    updatedCount,
    baseline,
    complete,
    events,
  };
}
