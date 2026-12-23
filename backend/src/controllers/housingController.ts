import type { Request, Response } from 'express';
import { NotFoundError, ValidationError } from '../errors';
import { getHousingById as getHousingByIdRepo, listHousings } from '../database/repository';
import { housingQuerySchema, idParamSchema } from '../api/schemas';
import { matchesUserFilters } from '../services/user-filters';
import { getPublicStatus } from '../services/monitoring.service';
import type { AppUser } from '../types/domain.types';

export function getHousings(req: Request, res: Response): void {
  const parsed = housingQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new ValidationError('Invalid query parameters', parsed.error.issues);
  }
  const { scope, ...opts } = parsed.data;
  const filters = (req.user as AppUser).filters;
  const housings = listHousings(opts)
    .map((h) => ({ ...h, matches: matchesUserFilters(h, filters) }))
    .filter((h) => scope === 'all' || h.matches);
  res.json({ housings });
}

export function getHousingById(req: Request, res: Response): void {
  const id = idParamSchema.safeParse(req.params.id);
  if (!id.success) throw new ValidationError('Housing id must be a positive integer');
  const housing = getHousingByIdRepo(id.data);
  if (!housing) throw new NotFoundError('Logement introuvable');
  res.json({ housing: { ...housing, matches: matchesUserFilters(housing, (req.user as AppUser).filters) } });
}

export function getStatus(_req: Request, res: Response): void {
  res.json(getPublicStatus());
}
