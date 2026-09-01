import webpush from 'web-push';
import { config } from '../config';
import { logger } from '../utils/logger';
import { listSubscriptions, removeSubscription } from '../database/repository';
import type { Housing, NotificationType } from '../types/domain.types';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
  badge: string;
}

let configured = false;

export function configureWebPush(): void {
  if (config.vapid) {
    webpush.setVapidDetails(
      config.vapid.subject,
      config.vapid.publicKey,
      config.vapid.privateKey,
    );
    configured = true;
    logger.info('Web Push configured (VAPID keys present)');
  } else {
    logger.warn('VAPID keys not set — push notifications are disabled');
  }
}

export function isPushConfigured(): boolean {
  return configured;
}

export function getVapidPublicKey(): string | null {
  return config.vapid?.publicKey ?? null;
}

export function buildHousingPayload(housing: Housing, type: NotificationType): PushPayload {
  const surface =
    housing.surfaceMax && housing.surfaceMax !== housing.surfaceMin
      ? `${housing.surfaceMin}-${housing.surfaceMax} m²`
      : housing.surfaceMin
        ? `${housing.surfaceMin} m²`
        : '';
  const prefix = type === 'reappeared' ? 'Logement de nouveau disponible' : 'Nouveau logement disponible';
  return {
    title: `🔔 CROUS Monitor — ${prefix}`,
    body: [
      `${housing.type} · ${housing.residence}`,
      `${housing.city}${surface ? ` · ${surface}` : ''}`,
      `${housing.rent.toFixed(0)} €/mois`,
    ].join('\n'),
    url: housing.url,
    tag: `housing-${housing.externalId}`,
    icon: '/icon-192.png',
    badge: '/badge-72.png',
  };
}

export interface SendResult {
  sent: number;
  failed: number;
  pruned: number;
}

/** Fan a payload out to every stored subscription; drop the dead ones. */
export async function sendToAll(payload: PushPayload): Promise<SendResult> {
  const result: SendResult = { sent: 0, failed: 0, pruned: 0 };
  if (!configured) return result;

  const subs = listSubscriptions();
  if (subs.length === 0) return result;

  const body = JSON.stringify(payload);

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body,
        );
        result.sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          removeSubscription(sub.endpoint);
          result.pruned += 1;
        } else {
          result.failed += 1;
          logger.error('Push send failed', {
            endpoint: sub.endpoint.slice(0, 40),
            status,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }),
  );

  return result;
}
