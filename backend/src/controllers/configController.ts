import type { Request, Response } from 'express';
import { config } from '../config';
import { getConfig as getConfigRepo, updateConfig as updateConfigRepo } from '../database/repository';
import { describeActiveFilters } from '../services/filter.service';
import { getVapidPublicKey } from '../services/push.service';
import type { ConfigUpdateInput } from '../api/schemas';

function present(cfg = getConfigRepo()) {
  return {
    config: cfg,
    activeFilters: describeActiveFilters(cfg),
    vapidPublicKey: getVapidPublicKey(),
    notifyOnReappear: config.notifyOnReappear,
  };
}

export function getConfig(_req: Request, res: Response): void {
  res.json(present());
}

export function updateConfig(req: Request, res: Response): void {
  const body = req.body as ConfigUpdateInput;
  const updated = updateConfigRepo(body);
  res.json(present(updated));
}
