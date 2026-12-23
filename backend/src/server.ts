import path from 'path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './utils/logger';
import { apiRouter } from './routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { globalLimiter } from './middleware/rateLimit';
import { requireJsonForWrites } from './middleware/auth';

/**
 * One process serves both the JSON API (/api) and the built dashboard, so the
 * whole app is a single service on a single origin: session cookies stay
 * same-site and no CORS is needed. In development Vite serves the dashboard and
 * proxies /api here (same origin from the browser's point of view).
 */
export function createServer(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind one reverse proxy (Caddy/nginx/PaaS router): trust its X-Forwarded-For.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', new URL(config.crous.baseUrl).origin],
          connectSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.secureCookies ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(express.json({ limit: '64kb' }));
  app.use((req, _res, next) => {
    logger.http(`${req.method} ${req.originalUrl.split('?')[0]}`);
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api', globalLimiter, requireJsonForWrites, apiRouter);
  app.use('/api', notFoundHandler);

  if (config.frontendDist) {
    const dist = config.frontendDist;
    app.use(
      express.static(dist, {
        index: false,
        setHeaders: (res, filePath) => {
          // Hashed assets are immutable; everything else must revalidate.
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    // Client-side routes (/connexion, /admin, /logement/12…) all load the SPA.
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
    logger.info(`Serving dashboard from ${dist}`);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
