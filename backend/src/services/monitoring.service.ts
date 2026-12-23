import { config } from '../config';
import { logger } from '../utils/logger';
import { ConflictError } from '../errors';
import { currentIntervalMinutes } from '../scheduler/interval';
import {
  countAvailableSince,
  countByStatus,
  countFailedRunsSince,
  countHousings,
  countUserNotificationsSince,
  finishRun,
  getLastSuccessfulRun,
  getRun,
  insertRun,
  listAdminAlertUsers,
  listRuns,
  listUsers,
  pruneRuns,
  purgeExpiredAuth,
} from '../database/repository';
import { runScan } from './housing.service';
import { processScanEvents } from './notification.service';
import { getTelegram, telegramInfo } from '../telegram';
import { adminAlertMessage } from '../telegram/messages';
import type { MonitoringRun } from '../types/domain.types';

interface RuntimeState {
  isRunning: boolean;
  lastRunAt: string | null;
  lastDurationMs: number | null;
  nextRunAt: string | null;
  consecutiveErrors: number;
  lastError: string | null;
  /** Whether the "scans are failing" alert was sent for the current failure streak. */
  alerted: boolean;
}

const state: RuntimeState = {
  isRunning: false,
  lastRunAt: null,
  lastDurationMs: null,
  nextRunAt: null,
  consecutiveErrors: 0,
  lastError: null,
  alerted: false,
};

/** Consecutive failures before admins are warned on Telegram. */
const ALERT_AFTER_FAILURES = 3;

export function isMonitoringRunning(): boolean {
  return state.isRunning;
}

export function getConsecutiveErrors(): number {
  return state.consecutiveErrors;
}

export function setNextRunAt(iso: string | null): void {
  state.nextRunAt = iso;
}

/** Tests: reset the in-memory state between cases. */
export function resetMonitoringStateForTests(): void {
  Object.assign(state, {
    isRunning: false,
    lastRunAt: null,
    lastDurationMs: null,
    nextRunAt: null,
    consecutiveErrors: 0,
    lastError: null,
    alerted: false,
  });
}

function alertAdmins(text: string): void {
  const telegram = getTelegram();
  if (!telegram) return;
  const msg = adminAlertMessage(text);
  for (const user of listAdminAlertUsers()) {
    telegram.sender.send(user.telegramChatId as string, msg.text, msg.options).catch(() => {
      /* logged by the sender */
    });
  }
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
    throw new ConflictError('Un scan est déjà en cours, réessaie dans un instant.');
  }

  state.isRunning = true;
  const startedAt = new Date().toISOString();
  const runId = insertRun(startedAt);
  const t0 = Date.now();
  logger.info(`Scan #${runId} started (${trigger})`);

  try {
    const scan = await runScan();
    const notif = await processScanEvents(scan.events, { baseline: scan.baseline });
    const durationMs = Date.now() - t0;

    finishRun(runId, {
      status: 'completed',
      housingsFound: scan.found,
      newHousings: scan.newCount,
      reappearedHousings: scan.reappearedCount,
      disappearedHousings: scan.disappearedCount,
      matchedHousings: notif.matched,
      notificationsSent: notif.messagesQueued,
      durationMs,
    });

    if (state.alerted) {
      alertAdmins(`✅ Les scans fonctionnent de nouveau (${scan.found} logements trouvés).`);
    }
    state.consecutiveErrors = 0;
    state.lastError = null;
    state.alerted = false;
    state.lastRunAt = startedAt;
    state.lastDurationMs = durationMs;

    logger.info(
      `Scan #${runId} completed: ${scan.found} listings, ${scan.newCount} new, ` +
        `${scan.reappearedCount} back, ${scan.disappearedCount} gone` +
        `${scan.complete ? '' : ' (partial answer)'}${scan.baseline ? ' (baseline)' : ''}, ` +
        `${notif.matched} alert(s) → ${notif.messagesQueued} message(s) (${durationMs}ms)`,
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

    if (state.consecutiveErrors >= ALERT_AFTER_FAILURES && !state.alerted) {
      state.alerted = true;
      alertAdmins(
        `❌ ${state.consecutiveErrors} scans de suite ont échoué.\nDernière erreur : ${message}\n` +
          'Les alertes logement sont suspendues tant que le CROUS ne répond pas.',
      );
    }
  } finally {
    state.isRunning = false;
  }

  try {
    purgeExpiredAuth();
    pruneRuns();
  } catch (err) {
    logger.warn('Housekeeping failed', { error: err instanceof Error ? err.message : String(err) });
  }

  return getRun(runId) as MonitoringRun;
}

/** Public status (any logged-in user). */
export function getPublicStatus() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  return {
    monitoring: {
      running: state.isRunning,
      scraperMode: config.scraperMode,
      intervalMinutes: currentIntervalMinutes(),
      lastRunAt: state.lastRunAt,
      lastSuccessAt: getLastSuccessfulRun()?.completedAt ?? null,
      nextRunAt: state.nextRunAt,
      lastDurationMs: state.lastDurationMs,
      healthy: state.consecutiveErrors === 0,
    },
    housing: {
      total: countHousings(),
      available: countByStatus('available'),
      unavailable: countByStatus('unavailable'),
      disappeared: countByStatus('disappeared'),
      availableToday: countAvailableSince(startOfToday.toISOString()),
    },
  };
}

/** Full status for the admin page. */
export function getAdminStatus() {
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const users = listUsers();
  const pub = getPublicStatus();
  return {
    ...pub,
    monitoring: {
      ...pub.monitoring,
      consecutiveErrors: state.consecutiveErrors,
      lastError: state.lastError,
    },
    users: {
      total: users.length,
      active: users.filter((u) => u.active).length,
      linked: users.filter((u) => u.active && u.telegramChatId).length,
    },
    notifications: {
      sentLast24h: countUserNotificationsSince(dayAgo),
      failedRunsLast24h: countFailedRunsSince(dayAgo),
      queue: getTelegram()?.sender.pending ?? 0,
    },
    telegram: telegramInfo(),
    recentRuns: listRuns(15),
    uptimeSeconds: Math.round(process.uptime()),
  };
}
