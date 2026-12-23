import { Router } from 'express';
import { asyncHandler, validateBody } from '../middleware/validate';
import { requireAdmin, requireUser } from '../middleware/auth';
import { adminActionLimiter, adminLoginLimiter, authLimiter } from '../middleware/rateLimit';
import {
  adminLoginSchema,
  broadcastSchema,
  createUserSchema,
  emptyBodySchema,
  requestCodeSchema,
  updateUserSchema,
  verifyCodeSchema,
} from '../api/schemas';
import * as auth from '../controllers/authController';
import * as me from '../controllers/meController';
import * as housing from '../controllers/housingController';
import * as admin from '../controllers/adminController';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), uptimeSeconds: Math.round(process.uptime()) });
});

// ---- Login (public) -------------------------------------------------------
apiRouter.get('/auth/config', auth.getAuthConfig);
apiRouter.post('/auth/request-code', authLimiter, validateBody(requestCodeSchema), asyncHandler(auth.postRequestCode));
apiRouter.post('/auth/verify', authLimiter, validateBody(verifyCodeSchema), auth.postVerifyCode);
apiRouter.post('/auth/logout', auth.postLogout);
apiRouter.get('/auth/me', requireUser, auth.getMe);

// ---- Logged-in users --------------------------------------------------------
apiRouter.get('/status', requireUser, housing.getStatus);
apiRouter.get('/housings', requireUser, housing.getHousings);
apiRouter.get('/housings/:id', requireUser, housing.getHousingById);
apiRouter.get('/me/filters', requireUser, me.getFilters);
apiRouter.put('/me/filters', requireUser, me.putFilters);
apiRouter.post('/me/filters/preview', requireUser, me.postFiltersPreview);
apiRouter.get('/me/notifications', requireUser, me.getMyNotifications);
apiRouter.post('/me/test-notification', requireUser, validateBody(emptyBodySchema), asyncHandler(me.postTestNotification));
apiRouter.get('/geo/cities', requireUser, asyncHandler(me.getCitySearch));
apiRouter.get('/geo/places', requireUser, me.getPlaces);

// ---- Admin ------------------------------------------------------------------
apiRouter.post('/admin/login', adminLoginLimiter, validateBody(adminLoginSchema), auth.postAdminLogin);
apiRouter.post('/admin/logout', auth.postAdminLogout);
apiRouter.get('/admin/me', requireAdmin, admin.getAdminMe);
apiRouter.get('/admin/status', requireAdmin, admin.getStatusFull);
apiRouter.get('/admin/users', requireAdmin, admin.getUsers);
apiRouter.post('/admin/users', requireAdmin, validateBody(createUserSchema), admin.postUser);
apiRouter.patch('/admin/users/:id', requireAdmin, validateBody(updateUserSchema), admin.patchUser);
apiRouter.delete('/admin/users/:id', requireAdmin, admin.removeUser);
apiRouter.post('/admin/users/:id/unlink', requireAdmin, admin.postUnlinkTelegram);
apiRouter.post('/admin/users/:id/test', requireAdmin, adminActionLimiter, asyncHandler(admin.postTestUser));
apiRouter.post('/admin/scan', requireAdmin, adminActionLimiter, asyncHandler(admin.postScan));
apiRouter.post('/admin/broadcast', requireAdmin, adminActionLimiter, validateBody(broadcastSchema), asyncHandler(admin.postBroadcast));
