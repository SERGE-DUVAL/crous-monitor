import Database from 'better-sqlite3';
import { SCHEMA_VERSION, closeDb, getDb, resetDbForTests } from '../database';
import { setHousingSourceForTests } from '../scraper/scraper.factory';
import { mockCrousScraper } from '../scraper/mock.scraper';
import { executeMonitoringRun } from '../services/monitoring.service';
import {
  countHousings,
  findHousingByExternalId,
  listHousingEvents,
  listHousings,
  listUsers,
} from '../database/repository';
import { removeDbFiles, tempDbPath } from './helpers';

describe('data persistence across a restart', () => {
  const dbPath = tempDbPath();

  beforeAll(() => setHousingSourceForTests(mockCrousScraper));
  afterAll(() => {
    setHousingSourceForTests(null);
    closeDb();
    removeDbFiles(dbPath);
  });

  it('keeps listings, events and run history after reopening the file', async () => {
    resetDbForTests(dbPath);
    mockCrousScraper.reset();

    await executeMonitoringRun('manual');
    expect(countHousings()).toBe(3);
    expect(listHousingEvents()).toHaveLength(3);

    closeDb(); // "kill"
    resetDbForTests(dbPath); // "restart"

    expect(countHousings()).toBe(3);
    expect(listHousingEvents()).toHaveLength(3);
    expect(listHousings({ status: 'available' })).toHaveLength(3);

    const run = await executeMonitoringRun('manual');
    expect(run.status).toBe('completed');
    expect(run.newHousings).toBe(0);
    expect(listHousingEvents()).toHaveLength(3);
  });
});

describe('migration of a 1.0 database', () => {
  const dbPath = tempDbPath();
  afterAll(() => {
    closeDb();
    removeDbFiles(dbPath);
  });

  it('upgrades the schema in place and keeps the existing listings', () => {
    // Build a database exactly like CROUS Monitor 1.0 left it.
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE housing (
        id INTEGER PRIMARY KEY AUTOINCREMENT, externalId TEXT NOT NULL UNIQUE, residence TEXT NOT NULL,
        city TEXT NOT NULL, region TEXT, address TEXT NOT NULL, type TEXT NOT NULL,
        rawLabel TEXT NOT NULL DEFAULT '', surfaceMin REAL, surfaceMax REAL, rent REAL NOT NULL DEFAULT 0,
        bookingFee REAL, charges REAL, occupationMode TEXT NOT NULL DEFAULT 'unknown',
        available INTEGER NOT NULL DEFAULT 1, lat REAL, lon REAL, imageUrl TEXT, url TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'available', firstSeenAt TEXT NOT NULL, lastSeenAt TEXT NOT NULL,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
      CREATE TABLE notification (
        id INTEGER PRIMARY KEY AUTOINCREMENT, housingId INTEGER NOT NULL REFERENCES housing(id) ON DELETE CASCADE,
        externalId TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
        createdAt TEXT NOT NULL, UNIQUE(externalId, type));
      CREATE TABLE search_configuration (id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER NOT NULL DEFAULT 1,
        city TEXT, region TEXT, residence TEXT, type TEXT, minRent REAL, maxRent REAL, minSurface REAL,
        keywords TEXT, availableOnly INTEGER NOT NULL DEFAULT 1, enabledFilters TEXT NOT NULL DEFAULT '{}',
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
      CREATE TABLE monitoring_run (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL,
        housingsFound INTEGER NOT NULL DEFAULT 0, newHousings INTEGER NOT NULL DEFAULT 0,
        reappearedHousings INTEGER NOT NULL DEFAULT 0, disappearedHousings INTEGER NOT NULL DEFAULT 0,
        matchedHousings INTEGER NOT NULL DEFAULT 0, notificationsSent INTEGER NOT NULL DEFAULT 0,
        error TEXT, startedAt TEXT NOT NULL, completedAt TEXT, durationMs INTEGER);
      CREATE TABLE push_subscription (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL, auth TEXT NOT NULL, createdAt TEXT NOT NULL, lastSeenAt TEXT NOT NULL);
      INSERT INTO housing (externalId, residence, city, region, address, type, url, status, available,
        firstSeenAt, lastSeenAt, createdAt, updatedAt)
      VALUES ('42', 'Résidence Test', 'Nimes Cédex 1', 'Montpellier', '45 bis, rue Ménard 30021 NIMES Cédex 1',
        'T1', 'https://x/42', 'available', 1, '2026-01-01', '2026-01-02', '2026-01-01', '2026-01-02');
      INSERT INTO notification (housingId, externalId, type, title, body, createdAt)
      VALUES (1, '42', 'new', 't', 'b', '2026-01-01');
    `);
    legacy.close();

    resetDbForTests(dbPath);
    expect(getDb().pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);

    const h = findHousingByExternalId('42');
    expect(h?.crous).toBe('Montpellier');
    expect(h?.availabilityEpisode).toBe(1);
    expect(h?.status).toBe('available');
    expect(listHousingEvents()).toEqual([expect.objectContaining({ externalId: '42', episode: 1 })]);
    expect(listUsers()).toEqual([]);

    // Re-opening an up-to-date database is a no-op.
    closeDb();
    resetDbForTests(dbPath);
    expect(findHousingByExternalId('42')?.residence).toBe('Résidence Test');
  });
});
