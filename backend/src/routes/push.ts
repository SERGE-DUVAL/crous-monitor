import { Router } from 'express';
import { getVapidKey, subscribe, unsubscribe } from '../controllers/pushController';
import { validateBody } from '../middleware/validate';
import { pushSubscribeSchema, pushUnsubscribeSchema } from '../api/schemas';

export const pushRouter = Router();

pushRouter.get('/vapid-public-key', getVapidKey);
pushRouter.post('/subscribe', validateBody(pushSubscribeSchema), subscribe);
pushRouter.delete('/unsubscribe', validateBody(pushUnsubscribeSchema), unsubscribe);
