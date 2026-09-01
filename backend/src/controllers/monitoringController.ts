import type { Request, Response } from 'express';
import { ConflictError } from '../errors';
import { getStatus } from '../services/monitoring.service';
import { triggerManualRun } from '../scheduler';
import { listNotifications } from '../database/repository';

export function getMonitoringStatus(_req: Request, res: Response): void {
  res.json(getStatus());
}

export async function triggerRun(_req: Request, res: Response): Promise<void> {
  try {
    const run = await triggerManualRun();
    res.status(202).json({ message: 'Monitoring run finished', run });
  } catch (err) {
    if (err instanceof ConflictError) {
      res.status(409).json({ error: { code: 'CONFLICT', message: err.message } });
      return;
    }
    throw err;
  }
}

export function getNotifications(req: Request, res: Response): void {
  const limit = Number(req.query.limit) || 50;
  res.json({ notifications: listNotifications(limit) });
}
