import { Router } from 'express';
import {
  getMonitoringStatus,
  getNotifications,
  triggerRun,
} from '../controllers/monitoringController';
import { requireAdmin } from '../middleware/auth';
import { asyncHandler } from '../middleware/validate';
import { adminLimiter } from '../middleware/rateLimit';

export const monitoringRouter = Router();

monitoringRouter.get('/status', getMonitoringStatus);
monitoringRouter.post('/run', adminLimiter, requireAdmin, asyncHandler(triggerRun));

export const notificationsRouter = Router();
notificationsRouter.get('/', getNotifications);
