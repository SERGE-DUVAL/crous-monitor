import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { config } from '../config';
import { logger } from '../utils/logger';

/**
 * SQLite connection management + versioned migrations (`PRAGMA user_version`).
 *
 * The connection is opened lazily on first use and migrations run immediately
 * after opening — so importing `repository.ts` can never race ahead of table
 * creation. Each migration runs in a transaction: a crash mid-migration leaves
 * the previous version intact.
 */

let db: Database.Database | null = null;
let pathOverride: string | null = null;

/** v1 — the original 1.0 schema (kept verbatim so old databases upgrade cleanly). */
const V1 = `
CREATE TABLE IF NOT EXISTS housing (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  externalId      TEXT    NOT NULL UNIQUE,
  residence       TEXT    NOT NULL,
  city            TEXT    NOT NULL,
  region          TEXT,
  address         TEXT    NOT NULL,
  type            TEXT    NOT NULL,
  rawLabel        TEXT    NOT NULL DEFAULT '',
  surfaceMin      REAL,
  surfaceMax      REAL,
  rent            REAL    NOT NULL DEFAULT 0,
  bookingFee      REAL,
  charges         REAL,
  occupationMode  TEXT    NOT NULL DEFAULT 'unknown',
  available       INTEGER NOT NULL DEFAULT 1,
  lat             REAL,
  lon             REAL,
  imageUrl        TEXT,
  url             TEXT    NOT NULL,
  status          TEXT    NOT NULL DEFAULT 'available',
  firstSeenAt     TEXT    NOT NULL,
  lastSeenAt      TEXT    NOT NULL,
  createdAt       TEXT    NOT NULL,
  updatedAt       TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_housing_status      ON housing(status);
CREATE INDEX IF NOT EXISTS idx_housing_city        ON housing(city);
CREATE INDEX IF NOT EXISTS idx_housing_firstSeenAt ON housing(firstSeenAt);
CREATE INDEX IF NOT EXISTS idx_housing_lastSeenAt  ON housing(lastSeenAt);

CREATE TABLE IF NOT EXISTS notification (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  housingId   INTEGER NOT NULL REFERENCES housing(id) ON DELETE CASCADE,
  externalId  TEXT    NOT NULL,
  type        TEXT    NOT NULL,
  title       TEXT    NOT NULL,
  body        TEXT    NOT NULL,
  createdAt   TEXT    NOT NULL,
  UNIQUE(externalId, type)
);

CREATE TABLE IF NOT EXISTS search_configuration (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  enabled        INTEGER NOT NULL DEFAULT 1,
  city           TEXT,
  region         TEXT,
  residence      TEXT,
  type           TEXT,
  minRent        REAL,
  maxRent        REAL,
  minSurface     REAL,
  keywords       TEXT,
  availableOnly  INTEGER NOT NULL DEFAULT 1,
  enabledFilters TEXT    NOT NULL DEFAULT '{}',
  createdAt      TEXT    NOT NULL,
  updatedAt      TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS monitoring_run (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  status              TEXT    NOT NULL,
  housingsFound       INTEGER NOT NULL DEFAULT 0,
  newHousings         INTEGER NOT NULL DEFAULT 0,
  reappearedHousings  INTEGER NOT NULL DEFAULT 0,
  disappearedHousings INTEGER NOT NULL DEFAULT 0,
  matchedHousings     INTEGER NOT NULL DEFAULT 0,
  notificationsSent   INTEGER NOT NULL DEFAULT 0,
  error               TEXT,
  startedAt           TEXT    NOT NULL,
  completedAt         TEXT,
  durationMs          INTEGER
);
CREATE INDEX IF NOT EXISTS idx_monitoring_run_startedAt ON monitoring_run(startedAt);

CREATE TABLE IF NOT EXISTS push_subscription (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint   TEXT    NOT NULL UNIQUE,
  p256dh     TEXT    NOT NULL,
  auth       TEXT    NOT NULL,
  createdAt  TEXT    NOT NULL,
  lastSeenAt TEXT    NOT NULL
);
`;

/**
 * v2 — multi-user Telegram bot.
 *  - housing: official location columns, availability episodes, missed-scan counter;
 *    `region` (which held the CROUS name) is renamed `crous`.
 *  - notification (UNIQUE externalId,type — announced a listing's comeback only
 *    once in its lifetime) is replaced by housing_event (UNIQUE externalId,episode).
 *  - users, per-user filters, login codes, sessions, per-user notification log.
 *  - Web Push and the single global search configuration are removed.
 */
const V2 = `
ALTER TABLE housing RENAME COLUMN region TO crous;
ALTER TABLE housing ADD COLUMN cityCode TEXT;
ALTER TABLE housing ADD COLUMN postcode TEXT;
ALTER TABLE housing ADD COLUMN departmentCode TEXT;
ALTER TABLE housing ADD COLUMN departmentName TEXT;
ALTER TABLE housing ADD COLUMN regionCode TEXT;
ALTER TABLE housing ADD COLUMN regionName TEXT;
ALTER TABLE housing ADD COLUMN availabilityEpisode INTEGER NOT NULL DEFAULT 0;
ALTER TABLE housing ADD COLUMN missedScans INTEGER NOT NULL DEFAULT 0;
ALTER TABLE housing ADD COLUMN lastAvailableAt TEXT;
UPDATE housing SET
  availabilityEpisode = CASE WHEN status = 'available' THEN 1 ELSE 0 END,
  lastAvailableAt     = CASE WHEN status = 'available' THEN lastSeenAt ELSE NULL END;
CREATE INDEX IF NOT EXISTS idx_housing_departmentCode ON housing(departmentCode);

CREATE TABLE housing_event (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  housingId   INTEGER NOT NULL REFERENCES housing(id) ON DELETE CASCADE,
  externalId  TEXT    NOT NULL,
  type        TEXT    NOT NULL,
  episode     INTEGER NOT NULL,
  createdAt   TEXT    NOT NULL,
  UNIQUE(externalId, episode)
);
CREATE INDEX idx_housing_event_createdAt ON housing_event(createdAt);
INSERT OR IGNORE INTO housing_event (housingId, externalId, type, episode, createdAt)
  SELECT housingId, externalId, 'new', 1, createdAt FROM notification WHERE type = 'new';
DROP TABLE notification;
DROP TABLE search_configuration;
DROP TABLE push_subscription;

CREATE TABLE app_user (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  phone               TEXT    NOT NULL UNIQUE,
  name                TEXT    NOT NULL DEFAULT '',
  active              INTEGER NOT NULL DEFAULT 1,
  receivesAdminAlerts INTEGER NOT NULL DEFAULT 0,
  telegramChatId      TEXT    UNIQUE,
  telegramUsername    TEXT,
  telegramLinkedAt    TEXT,
  filters             TEXT    NOT NULL DEFAULT '{}',
  lastLoginAt         TEXT,
  createdAt           TEXT    NOT NULL,
  updatedAt           TEXT    NOT NULL
);

CREATE TABLE login_code (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  userId      INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  codeHash    TEXT    NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expiresAt   TEXT    NOT NULL,
  consumedAt  TEXT,
  createdAt   TEXT    NOT NULL
);
CREATE INDEX idx_login_code_user ON login_code(userId, createdAt);

CREATE TABLE session (
  tokenHash   TEXT    PRIMARY KEY,
  kind        TEXT    NOT NULL,
  userId      INTEGER REFERENCES app_user(id) ON DELETE CASCADE,
  expiresAt   TEXT    NOT NULL,
  createdAt   TEXT    NOT NULL
);
CREATE INDEX idx_session_expiresAt ON session(expiresAt);

CREATE TABLE user_notification (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  userId      INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  housingId   INTEGER NOT NULL REFERENCES housing(id) ON DELETE CASCADE,
  externalId  TEXT    NOT NULL,
  episode     INTEGER NOT NULL,
  type        TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'pending',
  error       TEXT,
  createdAt   TEXT    NOT NULL,
  sentAt      TEXT,
  UNIQUE(userId, externalId, episode)
);
CREATE INDEX idx_user_notification_user ON user_notification(userId, createdAt);

CREATE TABLE geo_cache (
  key       TEXT PRIMARY KEY,
  data      TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

CREATE TABLE app_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const MIGRATIONS: string[] = [V1, V2];
export const SCHEMA_VERSION = MIGRATIONS.length;

function migrate(connection: Database.Database): void {
  const current = connection.pragma('user_version', { simple: true }) as number;
  // A 1.0 database has tables but user_version 0: V1 is idempotent, so replaying it is safe.
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    connection.transaction(() => {
      connection.exec(MIGRATIONS[v]);
      connection.pragma(`user_version = ${v + 1}`);
    })();
    if (v > 0 || current > 0) logger.info(`Database migrated to schema v${v + 1}`);
  }
}

function open(): Database.Database {
  const dbPath = pathOverride ?? config.databasePath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const connection = new Database(dbPath);
  connection.pragma('journal_mode = WAL');
  connection.pragma('foreign_keys = ON');
  connection.pragma('busy_timeout = 5000');
  migrate(connection);

  logger.info(`Database ready at ${dbPath}`);
  return connection;
}

export function getDb(): Database.Database {
  if (!db) {
    db = open();
  }
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

/** Test helper: point the connection at a fresh database file / in-memory db. */
export function resetDbForTests(newPath: string): void {
  closeDb();
  pathOverride = newPath;
  getDb();
}
