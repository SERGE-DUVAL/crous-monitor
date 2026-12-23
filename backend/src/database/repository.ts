import { getDb } from './index';
import { parseStoredFilters } from '../services/user-filters';
import type {
  AppUser,
  Housing,
  HousingEventRecord,
  HousingStatus,
  MonitoringRun,
  NormalizedHousing,
  RunStatus,
  ScanEventType,
  SessionKind,
  UserFilters,
  UserNotificationRecord,
  UserNotificationStatus,
} from '../types/domain.types';

/**
 * Data-access layer. Every function goes through `getDb()`, and better-sqlite3
 * caches prepared statements by SQL text, so re-preparing on each call is cheap.
 */

export const nowIso = (): string => new Date().toISOString();
const b = (v: boolean): 0 | 1 => (v ? 1 : 0);
const toBool = (v: unknown): boolean => v === 1 || v === true || v === '1';

// --------------------------------------------------------------------------- //
// Housing
// --------------------------------------------------------------------------- //

type HousingRow = Omit<Housing, 'available' | 'status' | 'occupationMode'> & {
  available: number;
  status: string;
  occupationMode: string;
};

function rowToHousing(row: HousingRow): Housing {
  return {
    ...row,
    available: toBool(row.available),
    status: row.status as HousingStatus,
    occupationMode: row.occupationMode as Housing['occupationMode'],
  };
}

const HOUSING_COLUMNS = [
  'externalId',
  'residence',
  'crous',
  'address',
  'city',
  'cityCode',
  'postcode',
  'departmentCode',
  'departmentName',
  'regionCode',
  'regionName',
  'type',
  'rawLabel',
  'surfaceMin',
  'surfaceMax',
  'rent',
  'bookingFee',
  'charges',
  'occupationMode',
  'available',
  'lat',
  'lon',
  'imageUrl',
  'url',
] as const;

function housingParams(h: NormalizedHousing): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const col of HOUSING_COLUMNS) out[col] = h[col];
  out.available = b(h.available);
  return out;
}

export function findHousingByExternalId(externalId: string): Housing | null {
  const row = getDb().prepare('SELECT * FROM housing WHERE externalId = ?').get(externalId) as
    | HousingRow
    | undefined;
  return row ? rowToHousing(row) : null;
}

export function getHousingById(id: number): Housing | null {
  const row = getDb().prepare('SELECT * FROM housing WHERE id = ?').get(id) as
    | HousingRow
    | undefined;
  return row ? rowToHousing(row) : null;
}

export interface HousingStateInput {
  status: HousingStatus;
  availabilityEpisode: number;
  lastAvailableAt: string | null;
}

export function insertHousing(
  h: NormalizedHousing,
  state: HousingStateInput,
  when: string = nowIso(),
): Housing {
  const cols = [...HOUSING_COLUMNS];
  const info = getDb()
    .prepare(
      `INSERT INTO housing (${cols.join(', ')},
        status, availabilityEpisode, missedScans, lastAvailableAt,
        firstSeenAt, lastSeenAt, createdAt, updatedAt)
       VALUES (${cols.map((c) => `@${c}`).join(', ')},
        @status, @availabilityEpisode, 0, @lastAvailableAt,
        @when, @when, @when, @when)`,
    )
    .run({ ...housingParams(h), ...state, when });
  return getHousingById(Number(info.lastInsertRowid)) as Housing;
}

/** Refresh a listing seen in the current scan (resets its missed-scan counter). */
export function updateHousing(
  externalId: string,
  h: NormalizedHousing,
  state: HousingStateInput,
  when: string = nowIso(),
): void {
  const cols = HOUSING_COLUMNS.filter((c) => c !== 'externalId');
  getDb()
    .prepare(
      `UPDATE housing SET ${cols.map((c) => `${c} = @${c}`).join(', ')},
        status = @status, availabilityEpisode = @availabilityEpisode,
        lastAvailableAt = @lastAvailableAt, missedScans = 0,
        lastSeenAt = @when, updatedAt = @when
       WHERE externalId = @externalId`,
    )
    .run({ ...housingParams(h), externalId, ...state, when });
}

export function listActiveHousings(): Housing[] {
  return (
    getDb().prepare("SELECT * FROM housing WHERE status != 'disappeared'").all() as HousingRow[]
  ).map(rowToHousing);
}

/**
 * A listing absent from the scan: bump its missed counter and mark it
 * `disappeared` once the threshold is reached. Returns true if it disappeared now.
 */
export function registerMissed(
  externalId: string,
  threshold: number,
  when: string = nowIso(),
): boolean {
  const db = getDb();
  db.prepare(
    "UPDATE housing SET missedScans = missedScans + 1, updatedAt = ? WHERE externalId = ? AND status != 'disappeared'",
  ).run(when, externalId);
  const info = db
    .prepare(
      `UPDATE housing SET status = 'disappeared', available = 0, updatedAt = ?
       WHERE externalId = ? AND status != 'disappeared' AND missedScans >= ?`,
    )
    .run(when, externalId, threshold);
  return info.changes > 0;
}

export interface ListHousingOptions {
  status?: HousingStatus;
  sort?: 'recent' | 'rent_asc' | 'rent_desc' | 'city';
  limit?: number;
}

const SORT_SQL: Record<NonNullable<ListHousingOptions['sort']>, string> = {
  recent: 'COALESCE(lastAvailableAt, firstSeenAt) DESC',
  rent_asc: 'rent ASC',
  rent_desc: 'rent DESC',
  city: 'city ASC, rent ASC',
};

export function listHousings(opts: ListHousingOptions = {}): Housing[] {
  const params: unknown[] = [];
  let sql = 'SELECT * FROM housing';
  if (opts.status) {
    sql += ' WHERE status = ?';
    params.push(opts.status);
  }
  sql += ` ORDER BY ${SORT_SQL[opts.sort ?? 'recent']}`;
  if (opts.limit) {
    sql += ' LIMIT ?';
    params.push(Math.max(1, Math.min(opts.limit, 5000)));
  }
  return (getDb().prepare(sql).all(...params) as HousingRow[]).map(rowToHousing);
}

export function countHousings(): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM housing').get() as { n: number }).n;
}

export function countByStatus(status: HousingStatus): number {
  return (
    getDb().prepare('SELECT COUNT(*) AS n FROM housing WHERE status = ?').get(status) as {
      n: number;
    }
  ).n;
}

/** Listings that became available (new or back) since `iso`. */
export function countAvailableSince(iso: string): number {
  return (
    getDb()
      .prepare(
        "SELECT COUNT(*) AS n FROM housing WHERE status = 'available' AND lastAvailableAt >= ?",
      )
      .get(iso) as { n: number }
  ).n;
}

// --------------------------------------------------------------------------- //
// Housing events (one row per availability episode)
// --------------------------------------------------------------------------- //

/** Returns true only if the event is new (not already recorded for this episode). */
export function recordHousingEvent(input: {
  housingId: number;
  externalId: string;
  type: ScanEventType;
  episode: number;
}): boolean {
  const info = getDb()
    .prepare(
      `INSERT OR IGNORE INTO housing_event (housingId, externalId, type, episode, createdAt)
       VALUES (@housingId, @externalId, @type, @episode, @createdAt)`,
    )
    .run({ ...input, createdAt: nowIso() });
  return info.changes > 0;
}

export function listHousingEvents(limit = 50): HousingEventRecord[] {
  return getDb()
    .prepare('SELECT * FROM housing_event ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(limit, 500))) as HousingEventRecord[];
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

export function getRun(id: number): MonitoringRun | null {
  return (
    (getDb().prepare('SELECT * FROM monitoring_run WHERE id = ?').get(id) as
      | MonitoringRun
      | undefined) ?? null
  );
}

export function getLastRun(): MonitoringRun | null {
  return (
    (getDb().prepare('SELECT * FROM monitoring_run ORDER BY id DESC LIMIT 1').get() as
      | MonitoringRun
      | undefined) ?? null
  );
}

export function getLastSuccessfulRun(): MonitoringRun | null {
  return (
    (getDb()
      .prepare("SELECT * FROM monitoring_run WHERE status = 'completed' ORDER BY id DESC LIMIT 1")
      .get() as MonitoringRun | undefined) ?? null
  );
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

/** Runs left in 'running' by a crash or a restart mid-scan. */
export function failOrphanRuns(): number {
  return getDb()
    .prepare(
      `UPDATE monitoring_run SET status = 'failed', error = 'Interrupted (process restarted)',
        completedAt = ? WHERE status = 'running'`,
    )
    .run(nowIso()).changes;
}

/** Keep the run history bounded (one row every 5 min = ~100k rows/year otherwise). */
export function pruneRuns(keep = 5000): number {
  return getDb()
    .prepare(
      'DELETE FROM monitoring_run WHERE id <= (SELECT id FROM monitoring_run ORDER BY id DESC LIMIT 1 OFFSET ?)',
    )
    .run(keep).changes;
}

// --------------------------------------------------------------------------- //
// Users
// --------------------------------------------------------------------------- //

interface UserRow {
  id: number;
  phone: string;
  name: string;
  active: number;
  receivesAdminAlerts: number;
  telegramChatId: string | null;
  telegramUsername: string | null;
  telegramLinkedAt: string | null;
  filters: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function rowToUser(row: UserRow): AppUser {
  return {
    ...row,
    active: toBool(row.active),
    receivesAdminAlerts: toBool(row.receivesAdminAlerts),
    filters: parseStoredFilters(row.filters),
  };
}

export function createUser(input: { phone: string; name: string }): AppUser {
  const now = nowIso();
  const info = getDb()
    .prepare(
      `INSERT INTO app_user (phone, name, filters, createdAt, updatedAt)
       VALUES (?, ?, '{}', ?, ?)`,
    )
    .run(input.phone, input.name, now, now);
  return getUserById(Number(info.lastInsertRowid)) as AppUser;
}

export function getUserById(id: number): AppUser | null {
  const row = getDb().prepare('SELECT * FROM app_user WHERE id = ?').get(id) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function findUserByPhone(phone: string): AppUser | null {
  const row = getDb().prepare('SELECT * FROM app_user WHERE phone = ?').get(phone) as
    | UserRow
    | undefined;
  return row ? rowToUser(row) : null;
}

export function findUserByChatId(chatId: string): AppUser | null {
  const row = getDb().prepare('SELECT * FROM app_user WHERE telegramChatId = ?').get(chatId) as
    | UserRow
    | undefined;
  return row ? rowToUser(row) : null;
}

export function listUsers(): AppUser[] {
  return (getDb().prepare('SELECT * FROM app_user ORDER BY id DESC').all() as UserRow[]).map(
    rowToUser,
  );
}

/** Active users with a linked Telegram chat. */
export function listReachableUsers(): AppUser[] {
  return (
    getDb()
      .prepare('SELECT * FROM app_user WHERE active = 1 AND telegramChatId IS NOT NULL ORDER BY id')
      .all() as UserRow[]
  ).map(rowToUser);
}

export function listAdminAlertUsers(): AppUser[] {
  return listReachableUsers().filter((u) => u.receivesAdminAlerts);
}

export function updateUser(
  id: number,
  patch: Partial<Pick<AppUser, 'name' | 'active' | 'receivesAdminAlerts' | 'phone'>>,
): AppUser | null {
  const current = getUserById(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE app_user SET phone = ?, name = ?, active = ?, receivesAdminAlerts = ?, updatedAt = ?
       WHERE id = ?`,
    )
    .run(next.phone, next.name, b(next.active), b(next.receivesAdminAlerts), nowIso(), id);
  return getUserById(id);
}

export function setUserFilters(id: number, filters: UserFilters): AppUser | null {
  getDb()
    .prepare('UPDATE app_user SET filters = ?, updatedAt = ? WHERE id = ?')
    .run(JSON.stringify(filters), nowIso(), id);
  return getUserById(id);
}

export function deleteUser(id: number): boolean {
  return getDb().prepare('DELETE FROM app_user WHERE id = ?').run(id).changes > 0;
}

/** Link a Telegram chat to a user (a chat can only belong to one user). */
export function setUserTelegram(id: number, chatId: string, username: string | null): void {
  const db = getDb();
  const now = nowIso();
  db.transaction(() => {
    db.prepare(
      `UPDATE app_user SET telegramChatId = NULL, telegramUsername = NULL, telegramLinkedAt = NULL,
        updatedAt = ? WHERE telegramChatId = ? AND id != ?`,
    ).run(now, chatId, id);
    db.prepare(
      `UPDATE app_user SET telegramChatId = ?, telegramUsername = ?, telegramLinkedAt = ?,
        updatedAt = ? WHERE id = ?`,
    ).run(chatId, username, now, now, id);
  })();
}

export function clearTelegramByChatId(chatId: string): number {
  return getDb()
    .prepare(
      `UPDATE app_user SET telegramChatId = NULL, telegramUsername = NULL, telegramLinkedAt = NULL,
        updatedAt = ? WHERE telegramChatId = ?`,
    )
    .run(nowIso(), chatId).changes;
}

export function touchUserLogin(id: number): void {
  getDb().prepare('UPDATE app_user SET lastLoginAt = ? WHERE id = ?').run(nowIso(), id);
}

// --------------------------------------------------------------------------- //
// Login codes
// --------------------------------------------------------------------------- //

export interface LoginCodeRow {
  id: number;
  userId: number;
  codeHash: string;
  attempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

/** Store a new code and invalidate any previous unconsumed one. */
export function createLoginCode(userId: number, codeHash: string, expiresAt: string): number {
  const db = getDb();
  const now = nowIso();
  return db.transaction(() => {
    db.prepare(
      'UPDATE login_code SET consumedAt = ? WHERE userId = ? AND consumedAt IS NULL',
    ).run(now, userId);
    const info = db
      .prepare(
        'INSERT INTO login_code (userId, codeHash, expiresAt, createdAt) VALUES (?, ?, ?, ?)',
      )
      .run(userId, codeHash, expiresAt, now);
    return Number(info.lastInsertRowid);
  })();
}

export function getActiveLoginCode(userId: number, now: string = nowIso()): LoginCodeRow | null {
  return (
    (getDb()
      .prepare(
        `SELECT * FROM login_code WHERE userId = ? AND consumedAt IS NULL AND expiresAt > ?
         ORDER BY id DESC LIMIT 1`,
      )
      .get(userId, now) as LoginCodeRow | undefined) ?? null
  );
}

export function incrementLoginCodeAttempts(id: number): void {
  getDb().prepare('UPDATE login_code SET attempts = attempts + 1 WHERE id = ?').run(id);
}

export function consumeLoginCode(id: number): void {
  getDb().prepare('UPDATE login_code SET consumedAt = ? WHERE id = ?').run(nowIso(), id);
}

export function countLoginCodesSince(userId: number, iso: string): number {
  return (
    getDb()
      .prepare('SELECT COUNT(*) AS n FROM login_code WHERE userId = ? AND createdAt >= ?')
      .get(userId, iso) as { n: number }
  ).n;
}

export function getLastLoginCode(userId: number): LoginCodeRow | null {
  return (
    (getDb()
      .prepare('SELECT * FROM login_code WHERE userId = ? ORDER BY id DESC LIMIT 1')
      .get(userId) as LoginCodeRow | undefined) ?? null
  );
}

// --------------------------------------------------------------------------- //
// Sessions
// --------------------------------------------------------------------------- //

export interface SessionRow {
  tokenHash: string;
  kind: SessionKind;
  userId: number | null;
  expiresAt: string;
  createdAt: string;
}

export function createSession(input: Omit<SessionRow, 'createdAt'>): void {
  getDb()
    .prepare(
      'INSERT INTO session (tokenHash, kind, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run(input.tokenHash, input.kind, input.userId, input.expiresAt, nowIso());
}

export function getSession(tokenHash: string): SessionRow | null {
  return (
    (getDb().prepare('SELECT * FROM session WHERE tokenHash = ?').get(tokenHash) as
      | SessionRow
      | undefined) ?? null
  );
}

export function deleteSession(tokenHash: string): void {
  getDb().prepare('DELETE FROM session WHERE tokenHash = ?').run(tokenHash);
}

export function deleteUserSessions(userId: number): void {
  getDb().prepare('DELETE FROM session WHERE userId = ?').run(userId);
}

/** Housekeeping: expired sessions and old login codes. */
export function purgeExpiredAuth(now: string = nowIso()): void {
  const db = getDb();
  db.prepare('DELETE FROM session WHERE expiresAt <= ?').run(now);
  const dayAgo = new Date(Date.parse(now) - 24 * 3600 * 1000).toISOString();
  db.prepare('DELETE FROM login_code WHERE createdAt < ?').run(dayAgo);
}

// --------------------------------------------------------------------------- //
// Per-user notifications
// --------------------------------------------------------------------------- //

/** Returns the new row id, or null if this user was already alerted for this episode. */
export function insertUserNotification(input: {
  userId: number;
  housingId: number;
  externalId: string;
  episode: number;
  type: ScanEventType;
}): number | null {
  const info = getDb()
    .prepare(
      `INSERT OR IGNORE INTO user_notification (userId, housingId, externalId, episode, type, status, createdAt)
       VALUES (@userId, @housingId, @externalId, @episode, @type, 'pending', @createdAt)`,
    )
    .run({ ...input, createdAt: nowIso() });
  return info.changes > 0 ? Number(info.lastInsertRowid) : null;
}

export function setUserNotificationStatus(
  ids: number[],
  status: UserNotificationStatus,
  error: string | null = null,
): void {
  if (ids.length === 0) return;
  const db = getDb();
  const stmt = db.prepare(
    'UPDATE user_notification SET status = ?, error = ?, sentAt = ? WHERE id = ?',
  );
  const sentAt = status === 'sent' ? nowIso() : null;
  db.transaction(() => {
    for (const id of ids) stmt.run(status, error, sentAt, id);
  })();
}

export type UserNotificationWithHousing = UserNotificationRecord & {
  residence: string;
  city: string;
  rent: number;
  housingType: string;
  url: string;
};

export function listUserNotifications(userId: number, limit = 50): UserNotificationWithHousing[] {
  return getDb()
    .prepare(
      `SELECT n.*, h.residence, h.city, h.rent, h.type AS housingType, h.url
       FROM user_notification n JOIN housing h ON h.id = n.housingId
       WHERE n.userId = ? ORDER BY n.id DESC LIMIT ?`,
    )
    .all(userId, Math.max(1, Math.min(limit, 200))) as UserNotificationWithHousing[];
}

export function countUserNotificationsSince(iso: string, userId?: number): number {
  const sql =
    "SELECT COUNT(*) AS n FROM user_notification WHERE status = 'sent' AND createdAt >= ?" +
    (userId ? ' AND userId = ?' : '');
  const params: unknown[] = userId ? [iso, userId] : [iso];
  return (getDb().prepare(sql).get(...params) as { n: number }).n;
}

// --------------------------------------------------------------------------- //
// Key/value state & geo cache
// --------------------------------------------------------------------------- //

export function getState(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM app_state WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setState(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .run(key, value);
}

export function getGeoCache<T>(key: string): T | null {
  const row = getDb().prepare('SELECT data FROM geo_cache WHERE key = ?').get(key) as
    | { data: string }
    | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.data) as T;
  } catch {
    return null;
  }
}

export function setGeoCache(key: string, data: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO geo_cache (key, data, createdAt) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET data = excluded.data, createdAt = excluded.createdAt`,
    )
    .run(key, JSON.stringify(data), nowIso());
}
