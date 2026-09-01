import { Router } from 'express';
import { getHousings, getHousingById } from '../controllers/housingController';

export const housingRouter = Router();

housingRouter.get('/', getHousings);
housingRouter.get('/:id', getHousingById);
