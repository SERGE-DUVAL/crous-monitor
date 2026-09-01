import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { config } from '../config';
import { logger } from '../utils/logger';

/**
 * SQLite connection management.
 *
 * The connection is opened lazily on first use and the schema is created
 * immediately after opening — so importing `repository.ts` (which prepares
 * statements) can never race ahead of table creation.
 */

let db: Database.Database | null = null;
let pathOverride: string | null = null;

const SCHEMA = `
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
CREATE INDEX IF NOT EXISTS idx_notification_housingId ON notification(housingId);
CREATE INDEX IF NOT EXISTS idx_notification_createdAt ON notification(createdAt);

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

function resolvePath(): string {
  const p = pathOverride ?? config.databasePath;
  return p;
}

function open(): Database.Database {
  const dbPath = resolvePath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const connection = new Database(dbPath);
  connection.pragma('journal_mode = WAL');
  connection.pragma('foreign_keys = ON');
  connection.pragma('busy_timeout = 5000');
  connection.exec(SCHEMA);
  seedDefaultConfig(connection);

  logger.info(
    `Database ready at ${dbPath === ':memory:' ? ':memory:' : dbPath}`,
  );
  return connection;
}

function seedDefaultConfig(connection: Database.Database): void {
  const row = connection
    .prepare('SELECT COUNT(*) AS n FROM search_configuration')
    .get() as { n: number };
  if (row.n === 0) {
    const now = new Date().toISOString();
    connection
      .prepare(
        `INSERT INTO search_configuration
          (id, enabled, availableOnly, enabledFilters, createdAt, updatedAt)
         VALUES (1, 0, 1, '{}', ?, ?)`,
      )
      .run(now, now);
  }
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
