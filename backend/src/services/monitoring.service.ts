import { config } from '../config';
import { logger } from '../utils/logger';
import { ConflictError } from '../errors';
import {
  countByStatus,
  countFailedRunsSince,
  countHousings,
  countNewSince,
  countSubscriptions,
  finishRun,
  getConfig,
  getLastRun,
  insertRun,
  listRuns,
} from '../database/repository';
import { runScan } from './housing.service';
import { processScanEvents } from './notification.service';
import { describeActiveFilters } from './filter.service';
import { isPushConfigured } from './push.service';
import type { MonitoringRun } from '../types/domain.types';

interface RuntimeState {
  isRunning: boolean;
  lastRunAt: string | null;
  lastDurationMs: number | null;
  nextRunAt: string | null;
  consecutiveErrors: number;
  lastError: string | null;
}

const state: RuntimeState = {
  isRunning: false,
  lastRunAt: null,
  lastDurationMs: null,
  nextRunAt: null,
  consecutiveErrors: 0,
  lastError: null,
};

export function isMonitoringRunning(): boolean {
  return state.isRunning;
}

export function getConsecutiveErrors(): number {
  return state.consecutiveErrors;
}

export function setNextRunAt(iso: string | null): void {
  state.nextRunAt = iso;
}

/**
 * Run one full monitoring cycle. Never throws on a scan failure — the bot must
 * keep going — but records the failure and returns the run row. Throws
 * {@link ConflictError} only if a run is already in progress.
 */
export async function executeMonitoringRun(
  trigger: 'schedule' | 'manual' | 'startup',
): Promise<MonitoringRun> {
  if (state.isRunning) {
    throw new ConflictError('A monitoring run is already in progress');
  }

  state.isRunning = true;
  const startedAt = new Date().toISOString();
  const runId = insertRun(startedAt);
  const t0 = Date.now();
  logger.info(`Scan #${runId} started (${trigger})`);

  try {
    const scan = await runScan();
    const notif = await processScanEvents(scan.events);
    const durationMs = Date.now() - t0;

    finishRun(runId, {
      status: 'completed',
      housingsFound: scan.found,
      newHousings: scan.newCount,
      reappearedHousings: scan.reappearedCount,
      disappearedHousings: scan.disappearedCount,
      matchedHousings: notif.matched,
      notificationsSent: notif.notified,
      durationMs,
    });

    state.consecutiveErrors = 0;
    state.lastError = null;
    state.lastRunAt = startedAt;
    state.lastDurationMs = durationMs;

    logger.info(
      `Scan #${runId} completed: ${scan.found} listings, ${scan.newCount} new, ` +
        `${scan.reappearedCount} reappeared, ${scan.disappearedCount} gone, ` +
        `${notif.matched} matched filters, ${notif.notified} notification(s) (${durationMs}ms)`,
    );
  } catch (err) {
    const durationMs = Date.now() - t0;
    const message = err instanceof Error ? err.message : String(err);
    finishRun(runId, { status: 'failed', error: message, durationMs });

    state.consecutiveErrors += 1;
    state.lastError = message;
    state.lastRunAt = startedAt;
    state.lastDurationMs = durationMs;

    logger.error(`Scan #${runId} failed: ${message}`, {
      consecutiveErrors: state.consecutiveErrors,
    });
  } finally {
    state.isRunning = false;
  }

  return getLastRun() as MonitoringRun;
}

export function getStatus() {
  const cfg = getConfig();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  return {
    monitoring: {
      running: state.isRunning,
      scraperMode: config.scraperMode,
      intervalMinutes: config.checkIntervalMinutes,
      lastRunAt: state.lastRunAt,
      nextRunAt: state.nextRunAt,
      lastDurationMs: state.lastDurationMs,
      consecutiveErrors: state.consecutiveErrors,
      lastError: state.lastError,
    },
    housing: {
      total: countHousings(),
      available: countByStatus('available'),
      unavailable: countByStatus('unavailable'),
      disappeared: countByStatus('disappeared'),
      newToday: countNewSince(startOfToday.toISOString()),
    },
    filters: {
      enabled: cfg.enabled,
      active: describeActiveFilters(cfg),
    },
    notifications: {
      pushConfigured: isPushConfigured(),
      subscriptions: countSubscriptions(),
      failedRunsLast24h: countFailedRunsSince(dayAgo),
    },
    recentRuns: listRuns(10),
    uptimeSeconds: Math.round(process.uptime()),
  };
}
