import type { Request, Response } from 'express';
import { NotFoundError, ValidationError } from '../errors';
import { getHousingById as getHousingByIdRepo, listHousings } from '../database/repository';
import { housingQuerySchema } from '../api/schemas';

export function getHousings(req: Request, res: Response): void {
  const parsed = housingQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new ValidationError('Invalid query parameters', parsed.error.issues);
  }
  res.json({ housings: listHousings(parsed.data) });
}

export function getHousingById(req: Request, res: Response): void {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError('Housing id must be a positive integer');
  }
  const housing = getHousingByIdRepo(id);
  if (!housing) throw new NotFoundError('Housing not found');
  res.json({ housing });
}
