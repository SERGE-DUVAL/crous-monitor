import { getDb } from '../database';
import {
  findHousingByExternalId,
  getHousingById,
  insertHousing,
  listActiveExternalIds,
  markDisappeared,
  updateHousing,
} from '../database/repository';
import { config } from '../config';
import { logger } from '../utils/logger';
import { normalizeItems } from '../scraper/crous.normalizer';
import { getHousingSource } from '../scraper/scraper.factory';
import type { HousingStatus, ScanEvent, ScanResult } from '../types/domain.types';

/**
 * Pull the current CROUS listings and reconcile them with the database:
 * classify each as new / reappeared / updated, and mark vanished ones as
 * `disappeared`. All writes happen inside a single SQLite transaction so a
 * crash mid-scan cannot leave a half-applied state.
 */
export async function runScan(): Promise<ScanResult> {
  const source = getHousingSource();
  const { items, toolId } = await source.fetchRawItems();

  const { housings, skipped } = normalizeItems(items, {
    baseUrl: config.crous.baseUrl,
    toolId,
  });
  if (skipped > 0) {
    logger.warn(`Scan skipped ${skipped} malformed item(s)`);
  }

  const seen = new Set(housings.map((h) => h.externalId));
  const events: ScanEvent[] = [];
  let newCount = 0;
  let reappearedCount = 0;
  let updatedCount = 0;

  const apply = getDb().transaction(() => {
    for (const h of housings) {
      const existing = findHousingByExternalId(h.externalId);
      const status: HousingStatus = h.available ? 'available' : 'unavailable';

      if (!existing) {
        const inserted = insertHousing(h, status);
        newCount += 1;
        events.push({ type: 'new', housing: inserted });
        continue;
      }

      const wasDisappeared = existing.status === 'disappeared';
      updateHousing(h.externalId, h, status);
      updatedCount += 1;

      if (wasDisappeared && h.available) {
        reappearedCount += 1;
        const refreshed = getHousingById(existing.id);
        if (refreshed) events.push({ type: 'reappeared', housing: refreshed });
      }
    }

    let disappeared = 0;
    for (const externalId of listActiveExternalIds()) {
      if (!seen.has(externalId)) {
        markDisappeared(externalId);
        disappeared += 1;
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
    events,
  };
}
