import { closeDb, resetDbForTests } from '../database';
import { setHousingSourceForTests } from '../scraper/scraper.factory';
import { mockCrousScraper } from '../scraper/mock.scraper';
import { executeMonitoringRun } from '../services/monitoring.service';
import { countHousings, listHousings, listNotifications } from '../database/repository';
import { removeDbFiles, tempDbPath } from './helpers';

/**
 * Simulates a process restart: write to a real database file, drop the
 * connection, reopen it, and verify nothing was lost.
 */
describe('data persistence across a restart', () => {
  const dbPath = tempDbPath();

  beforeAll(() => {
    setHousingSourceForTests(mockCrousScraper);
  });

  afterAll(() => {
    setHousingSourceForTests(null);
    closeDb();
    removeDbFiles(dbPath);
  });

  it('keeps housing + notifications + run history after reopening the file', async () => {
    resetDbForTests(dbPath);
    mockCrousScraper.reset();

    await executeMonitoringRun('manual');
    const housingsBefore = countHousings();
    const notesBefore = listNotifications().length;
    expect(housingsBefore).toBe(3);
    expect(notesBefore).toBe(3);

    // "kill" and "restart"
    closeDb();
    resetDbForTests(dbPath);

    expect(countHousings()).toBe(housingsBefore);
    expect(listNotifications()).toHaveLength(notesBefore);
    expect(listHousings({ status: 'available' })).toHaveLength(3);

    // monitoring resumes cleanly and does not re-notify
    const run = await executeMonitoringRun('manual');
    expect(run.status).toBe('completed');
    expect(run.newHousings).toBe(0);
    expect(listNotifications()).toHaveLength(notesBefore);
  });
});
