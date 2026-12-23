import { config } from '../config';
import { logger } from '../utils/logger';
import { ConflictError } from '../errors';
import {
  executeMonitoringRun,
  getConsecutiveErrors,
  setNextRunAt,
} from '../services/monitoring.service';
import type { MonitoringRun } from '../types/domain.types';
import { currentIntervalMinutes } from './interval';

/**
 * Self-scheduling loop. Using `setTimeout` (not node-cron) means:
 *  - any interval works (a cron step expression breaks when N does not divide 60),
 *  - the next run is only armed once the previous one finished, so **two scans
 *    can never overlap**,
 *  - failures back off exponentially up to a cap.
 */

let timer: NodeJS.Timeout | null = null;
let stopped = true;

function computeDelayMs(): number {
  const base = currentIntervalMinutes() * 60_000;
  const errors = getConsecutiveErrors();
  if (errors === 0) return base;
  return Math.min(base * 2 ** errors, config.backoffMaxMinutes * 60_000);
}

function scheduleNext(): void {
  if (stopped) return;
  const delay = computeDelayMs();
  const nextAt = new Date(Date.now() + delay).toISOString();
  setNextRunAt(nextAt);
  timer = setTimeout(() => {
    void runTick('schedule');
  }, delay);
  if (timer.unref) timer.unref();
  logger.info(`Next scan in ${Math.round(delay / 1000)}s (at ${nextAt})`);
}

async function runTick(trigger: 'schedule' | 'startup'): Promise<void> {
  if (stopped) return;
  try {
    await executeMonitoringRun(trigger);
  } catch (err) {
    if (err instanceof ConflictError) {
      logger.warn('Scheduled scan skipped — a run is already in progress');
    } else {
      logger.error('Unexpected scheduler error', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    scheduleNext();
  }
}

export function startScheduler(): void {
  if (!stopped) return;
  stopped = false;
  logger.info(
    `Scheduler started — every ${config.checkIntervalMinutes} min` +
      (config.nightHours
        ? ` (${config.nightIntervalMinutes} min from ${config.nightHours.start}h to ${config.nightHours.end}h)`
        : '') +
      `, scraper mode "${config.scraperMode}"`,
  );
  timer = setTimeout(() => {
    void runTick('startup');
  }, 3000);
  if (timer.unref) timer.unref();
}

export function stopScheduler(): void {
  stopped = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  setNextRunAt(null);
  logger.info('Scheduler stopped');
}

/** Manual trigger from the API — propagates ConflictError as a 409. */
export function triggerManualRun(): Promise<MonitoringRun> {
  return executeMonitoringRun('manual');
}
