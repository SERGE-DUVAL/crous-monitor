import { Router } from 'express';
import { getConfig, updateConfig } from '../controllers/configController';
import { requireAdmin } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { configUpdateSchema } from '../api/schemas';

export const configRouter = Router();

configRouter.get('/', getConfig);
configRouter.put('/', requireAdmin, validateBody(configUpdateSchema), updateConfig);
