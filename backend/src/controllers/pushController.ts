import type { Request, Response } from 'express';
import { addSubscription, removeSubscription } from '../database/repository';
import { getVapidPublicKey, isPushConfigured } from '../services/push.service';
import { logger } from '../utils/logger';
import type { PushSubscribeInput } from '../api/schemas';

export function getVapidKey(_req: Request, res: Response): void {
  res.json({ publicKey: getVapidPublicKey(), configured: isPushConfigured() });
}

export function subscribe(req: Request, res: Response): void {
  const sub = req.body as PushSubscribeInput;
  addSubscription({
    endpoint: sub.endpoint,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
  });
  logger.info('Push subscription registered', { endpoint: sub.endpoint.slice(0, 40) });
  res.status(201).json({ message: 'Subscribed' });
}

export function unsubscribe(req: Request, res: Response): void {
  const { endpoint } = req.body as { endpoint: string };
  removeSubscription(endpoint);
  logger.info('Push subscription removed', { endpoint: endpoint.slice(0, 40) });
  res.json({ message: 'Unsubscribed' });
}
