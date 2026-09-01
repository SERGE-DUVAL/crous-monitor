import { Router } from 'express';
import { healthRouter } from './health';
import { housingRouter } from './housing';
import { configRouter } from './config';
import { monitoringRouter, notificationsRouter } from './monitoring';
import { pushRouter } from './push';
import { getMonitoringStatus } from '../controllers/monitoringController';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.get('/status', getMonitoringStatus);
apiRouter.use('/housings', housingRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/config', configRouter);
apiRouter.use('/monitoring', monitoringRouter);
apiRouter.use('/push', pushRouter);
