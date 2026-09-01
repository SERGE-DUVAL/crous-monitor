import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDb, resetDbForTests } from '../database';
import { setHousingSourceForTests } from '../scraper/scraper.factory';
import { mockCrousScraper } from '../scraper/mock.scraper';

/** Fresh in-memory database + fresh mock scraper before every test. */
export function useTestEnv(): void {
  beforeEach(() => {
    resetDbForTests(':memory:');
    mockCrousScraper.reset();
    setHousingSourceForTests(mockCrousScraper);
  });
  afterAll(() => {
    setHousingSourceForTests(null);
    closeDb();
  });
}

export function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `crous-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`,
  );
}

export function removeDbFiles(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      /* ignore */
    }
  }
}
