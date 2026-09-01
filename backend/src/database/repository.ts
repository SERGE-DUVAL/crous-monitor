import { getDb } from './index';
import type {
  FilterToggles,
  Housing,
  HousingStatus,
  MonitoringRun,
  NormalizedHousing,
  NotificationRecord,
  NotificationType,
  RunStatus,
  SearchConfiguration,
  SearchConfigurationInput,
  StoredPushSubscription,
} from '../types/domain.types';

/**
 * Data-access layer. Every function goes through `getDb()`, and better-sqlite3
 * caches prepared statements by SQL text, so re-preparing on each call is free.
 */

const nowIso = () => new Date().toISOString();
const b = (v: boolean): 0 | 1 => (v ? 1 : 0);
const toBool = (v: unknown): boolean => v === 1 || v === true || v === '1';

export const DEFAULT_TOGGLES: FilterToggles = {
  city: true,
  region: true,
  residence: true,
  type: true,
  minRent: true,
  maxRent: true,
  minSurface: true,
  keywords: true,
  availableOnly: true,
};

// --------------------------------------------------------------------------- //
// Housing
// --------------------------------------------------------------------------- //

interface HousingRow {
  id: number;
  externalId: string;
  residence: string;
  city: string;
  region: string | null;
  address: string;
  type: string;
  rawLabel: string;
  surfaceMin: number | null;
  surfaceMax: number | null;
  rent: number;
  bookingFee: number | null;
  charges: number | null;
  occupationMode: string;
  available: number;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  url: string;
  status: string;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

function rowToHousing(row: HousingRow): Housing {
  return {
    id: row.id,
    externalId: row.externalId,
    residence: row.residence,
    city: row.city,
    region: row.region,
    address: row.address,
    type: row.type,
    rawLabel: row.rawLabel,
    surfaceMin: row.surfaceMin,
    surfaceMax: row.surfaceMax,
    rent: row.rent,
    bookingFee: row.bookingFee,
    charges: row.charges,
    occupationMode: row.occupationMode as Housing['occupationMode'],
    available: toBool(row.available),
    lat: row.lat,
    lon: row.lon,
    imageUrl: row.imageUrl,
    url: row.url,
    status: row.status as HousingStatus,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function findHousingByExternalId(externalId: string): Housing | null {
  const row = getDb()
    .prepare('SELECT * FROM housing WHERE externalId = ?')
    .get(externalId) as HousingRow | undefined;
  return row ? rowToHousing(row) : null;
}

export function getHousingById(id: number): Housing | null {
  const row = getDb()
    .prepare('SELECT * FROM housing WHERE id = ?')
    .get(id) as HousingRow | undefined;
  return row ? rowToHousing(row) : null;
}

export function insertHousing(
  h: NormalizedHousing,
  status: HousingStatus,
  when: string = nowIso(),
): Housing {
  const info = getDb()
    .prepare(
      `INSERT INTO housing (
        externalId, residence, city, region, address, type, rawLabel,
        surfaceMin, surfaceMax, rent, bookingFee, charges, occupationMode,
        available, lat, lon, imageUrl, url, status,
        firstSeenAt, lastSeenAt, createdAt, updatedAt
      ) VALUES (
        @externalId, @residence, @city, @region, @address, @type, @rawLabel,
        @surfaceMin, @surfaceMax, @rent, @bookingFee, @charges, @occupationMode,
        @available, @lat, @lon, @imageUrl, @url, @status,
        @when, @when, @when, @when
      )`,
    )
    .run({
      ...h,
      available: b(h.available),
      status,
      when,
    });
  return getHousingById(Number(info.lastInsertRowid)) as Housing;
}

export function updateHousing(
  externalId: string,
  h: NormalizedHousing,
  status: HousingStatus,
  when: string = nowIso(),
): void {
  getDb()
    .prepare(
      `UPDATE housing SET
        residence = @residence, city = @city, region = @region, address = @address,
        type = @type, rawLabel = @rawLabel, surfaceMin = @surfaceMin, surfaceMax = @surfaceMax,
        rent = @rent, bookingFee = @bookingFee, charges = @charges, occupationMode = @occupationMode,
        available = @available, lat = @lat, lon = @lon, imageUrl = @imageUrl, url = @url,
        status = @status, lastSeenAt = @when, updatedAt = @when
       WHERE externalId = @externalId`,
    )
    .run({
      ...h,
      externalId,
      available: b(h.available),
      status,
      when,
    });
}

export function markDisappeared(externalId: string, when: string = nowIso()): void {
  getDb()
    .prepare(
      `UPDATE housing SET status = 'disappeared', available = 0, updatedAt = ?
       WHERE externalId = ? AND status != 'disappeared'`,
    )
    .run(when, externalId);
}

export interface ListHousingOptions {
  status?: HousingStatus;
  city?: string;
  type?: string;
  sort?: 'recent' | 'rent_asc' | 'rent_desc' | 'city';
  limit?: number;
}

const SORT_SQL: Record<NonNullable<ListHousingOptions['sort']>, string> = {
  recent: 'firstSeenAt DESC',
  rent_asc: 'rent ASC',
  rent_desc: 'rent DESC',
  city: 'city ASC, rent ASC',
};

export function listHousings(opts: ListHousingOptions = {}): Housing[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.status) {
    where.push('status = ?');
    params.push(opts.status);
  }
  if (opts.city) {
    where.push('LOWER(city) LIKE ?');
    params.push(`%${opts.city.toLowerCase()}%`);
  }
  if (opts.type) {
    where.push('LOWER(type) LIKE ?');
    params.push(`%${opts.type.toLowerCase()}%`);
  }
  const sql =
    'SELECT * FROM housing' +
    (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
    ` ORDER BY ${SORT_SQL[opts.sort ?? 'recent']}` +
    (opts.limit ? ` LIMIT ${Math.max(1, Math.min(opts.limit, 2000))}` : '');
  return (getDb().prepare(sql).all(...params) as HousingRow[]).map(rowToHousing);
}

export function listActiveExternalIds(): Set<string> {
  const rows = getDb()
    .prepare("SELECT externalId FROM housing WHERE status != 'disappeared'")
    .all() as Array<{ externalId: string }>;
  return new Set(rows.map((r) => r.externalId));
}

export function countHousings(): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM housing').get() as { n: number }).n;
}

export function countByStatus(status: HousingStatus): number {
  return (
    getDb()
      .prepare('SELECT COUNT(*) AS n FROM housing WHERE status = ?')
      .get(status) as { n: number }
  ).n;
}

export function countNewSince(iso: string): number {
  return (
    getDb()
      .prepare('SELECT COUNT(*) AS n FROM housing WHERE firstSeenAt >= ?')
      .get(iso) as { n: number }
  ).n;
}

// --------------------------------------------------------------------------- //
// Search configuration
// --------------------------------------------------------------------------- //

interface ConfigRow {
  id: number;
  enabled: number;
  city: string | null;
  region: string | null;
  residence: string | null;
  type: string | null;
  minRent: number | null;
  maxRent: number | null;
  minSurface: number | null;
  keywords: string | null;
  availableOnly: number;
  enabledFilters: string;
  createdAt: string;
  updatedAt: string;
}

function parseToggles(json: string): FilterToggles {
  try {
    const parsed = JSON.parse(json) as Partial<FilterToggles>;
    return { ...DEFAULT_TOGGLES, ...parsed };
  } catch {
    return { ...DEFAULT_TOGGLES };
  }
}

function rowToConfig(row: ConfigRow): SearchConfiguration {
  return {
    id: row.id,
    enabled: toBool(row.enabled),
    city: row.city,
    region: row.region,
    residence: row.residence,
    type: row.type,
    minRent: row.minRent,
    maxRent: row.maxRent,
    minSurface: row.minSurface,
    keywords: row.keywords,
    availableOnly: toBool(row.availableOnly),
    enabledFilters: parseToggles(row.enabledFilters),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getConfig(): SearchConfiguration {
  const row = getDb()
    .prepare('SELECT * FROM search_configuration WHERE id = 1')
    .get() as ConfigRow | undefined;
  if (!row) {
    // seedDefaultConfig runs on open, but be defensive.
    const now = nowIso();
    getDb()
      .prepare(
        `INSERT INTO search_configuration (id, enabled, availableOnly, enabledFilters, createdAt, updatedAt)
         VALUES (1, 0, 1, '{}', ?, ?)`,
      )
      .run(now, now);
    return getConfig();
  }
  return rowToConfig(row);
}

export function updateConfig(input: SearchConfigurationInput): SearchConfiguration {
  const current = getConfig();
  const merged: SearchConfiguration = {
    ...current,
    ...input,
    enabledFilters: { ...current.enabledFilters, ...(input.enabledFilters ?? {}) },
    updatedAt: nowIso(),
  };
  getDb()
    .prepare(
      `UPDATE search_configuration SET
        enabled = @enabled, city = @city, region = @region, residence = @residence,
        type = @type, minRent = @minRent, maxRent = @maxRent, minSurface = @minSurface,
        keywords = @keywords, availableOnly = @availableOnly, enabledFilters = @enabledFilters,
        updatedAt = @updatedAt
       WHERE id = 1`,
    )
    .run({
      enabled: b(merged.enabled),
      city: merged.city,
      region: merged.region,
      residence: merged.residence,
      type: merged.type,
      minRent: merged.minRent,
      maxRent: merged.maxRent,
      minSurface: merged.minSurface,
      keywords: merged.keywords,
      availableOnly: b(merged.availableOnly),
      enabledFilters: JSON.stringify(merged.enabledFilters),
      updatedAt: merged.updatedAt,
    });
  return getConfig();
}

// --------------------------------------------------------------------------- //
// Monitoring runs
// --------------------------------------------------------------------------- //

export function insertRun(startedAt: string = nowIso()): number {
  const info = getDb()
    .prepare(`INSERT INTO monitoring_run (status, startedAt) VALUES ('running', ?)`)
    .run(startedAt);
  return Number(info.lastInsertRowid);
}

export interface FinishRunInput {
  status: RunStatus;
  housingsFound?: number;
  newHousings?: number;
  reappearedHousings?: number;
  disappearedHousings?: number;
  matchedHousings?: number;
  notificationsSent?: number;
  error?: string | null;
  durationMs: number;
}

export function finishRun(id: number, input: FinishRunInput): void {
  getDb()
    .prepare(
      `UPDATE monitoring_run SET
        status = @status, housingsFound = @housingsFound, newHousings = @newHousings,
        reappearedHousings = @reappearedHousings, disappearedHousings = @disappearedHousings,
        matchedHousings = @matchedHousings, notificationsSent = @notificationsSent,
        error = @error, completedAt = @completedAt, durationMs = @durationMs
       WHERE id = @id`,
    )
    .run({
      id,
      status: input.status,
      housingsFound: input.housingsFound ?? 0,
      newHousings: input.newHousings ?? 0,
      reappearedHousings: input.reappearedHousings ?? 0,
      disappearedHousings: input.disappearedHousings ?? 0,
      matchedHousings: input.matchedHousings ?? 0,
      notificationsSent: input.notificationsSent ?? 0,
      error: input.error ?? null,
      completedAt: nowIso(),
      durationMs: input.durationMs,
    });
}

export function getLastRun(): MonitoringRun | null {
  const row = getDb()
    .prepare('SELECT * FROM monitoring_run ORDER BY id DESC LIMIT 1')
    .get() as MonitoringRun | undefined;
  return row ?? null;
}

export function listRuns(limit = 20): MonitoringRun[] {
  return getDb()
    .prepare('SELECT * FROM monitoring_run ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(limit, 200))) as MonitoringRun[];
}

export function countFailedRunsSince(iso: string): number {
  return (
    getDb()
      .prepare(
        "SELECT COUNT(*) AS n FROM monitoring_run WHERE status = 'failed' AND startedAt >= ?",
      )
      .get(iso) as { n: number }
  ).n;
}

// --------------------------------------------------------------------------- //
// Notifications (dedup + history)
// --------------------------------------------------------------------------- //

export interface RecordNotificationInput {
  housingId: number;
  externalId: string;
  type: NotificationType;
  title: string;
  body: string;
}

/** Returns true only if a NEW row was inserted (i.e. not a duplicate). */
export function recordNotification(input: RecordNotificationInput): boolean {
  const info = getDb()
    .prepare(
      `INSERT OR IGNORE INTO notification (housingId, externalId, type, title, body, createdAt)
       VALUES (@housingId, @externalId, @type, @title, @body, @createdAt)`,
    )
    .run({ ...input, createdAt: nowIso() });
  return info.changes > 0;
}

export function listNotifications(limit = 50): NotificationRecord[] {
  return getDb()
    .prepare('SELECT * FROM notification ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(limit, 500))) as NotificationRecord[];
}

// --------------------------------------------------------------------------- //
// Push subscriptions
// --------------------------------------------------------------------------- //

export function addSubscription(sub: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): void {
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT INTO push_subscription (endpoint, p256dh, auth, createdAt, lastSeenAt)
       VALUES (@endpoint, @p256dh, @auth, @now, @now)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = @p256dh, auth = @auth, lastSeenAt = @now`,
    )
    .run({ ...sub, now });
}

export function removeSubscription(endpoint: string): void {
  getDb().prepare('DELETE FROM push_subscription WHERE endpoint = ?').run(endpoint);
}

export function listSubscriptions(): StoredPushSubscription[] {
  return getDb()
    .prepare('SELECT * FROM push_subscription ORDER BY id ASC')
    .all() as StoredPushSubscription[];
}

export function countSubscriptions(): number {
  return (
    getDb().prepare('SELECT COUNT(*) AS n FROM push_subscription').get() as { n: number }
  ).n;
}
