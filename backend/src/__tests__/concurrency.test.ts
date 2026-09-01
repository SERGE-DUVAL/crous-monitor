import { useTestEnv } from './helpers';
import {
  executeMonitoringRun,
  isMonitoringRunning,
} from '../services/monitoring.service';
import { mockCrousScraper } from '../scraper/mock.scraper';
import { listRuns } from '../database/repository';
import { ConflictError } from '../errors';

describe('concurrency guard — two scans can never run at once', () => {
  useTestEnv();

  it('rejects a run started while another is in flight', async () => {
    mockCrousScraper.setDelay(150);

    const first = executeMonitoringRun('schedule');
    expect(isMonitoringRunning()).toBe(true);

    await expect(executeMonitoringRun('manual')).rejects.toBeInstanceOf(ConflictError);

    await first;
    expect(isMonitoringRunning()).toBe(false);
    expect(listRuns(10)).toHaveLength(1);
  });

  it('allows a run again once the previous one finished', async () => {
    await executeMonitoringRun('manual');
    const second = await executeMonitoringRun('manual');
    expect(second.status).toBe('completed');
    expect(listRuns(10)).toHaveLength(2);
  });
});
