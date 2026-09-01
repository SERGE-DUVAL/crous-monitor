import express, { type Express } from 'express';
import cors, { type CorsOptions } from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './utils/logger';
import { apiRouter } from './routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { globalLimiter } from './middleware/rateLimit';

function buildCors(): CorsOptions {
  const allowed = new Set(config.frontendUrls);
  const allowVercelPreviews = config.frontendUrls.some((u) => u.includes('.vercel.app'));

  return {
    origin(origin, callback) {
      // Non-browser clients (curl, server-to-server) send no Origin.
      if (!origin) return callback(null, true);
      if (allowed.has(origin)) return callback(null, true);

      let host = '';
      try {
        host = new URL(origin).hostname;
      } catch {
        return callback(new Error('Invalid origin'));
      }
      if (/^localhost$|^127\.0\.0\.1$/.test(host)) return callback(null, true);
      if (allowVercelPreviews && host.endsWith('.vercel.app')) return callback(null, true);

      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false,
    maxAge: 86_400,
  };
}

export function createServer(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors(buildCors()));
  app.use(express.json({ limit: '64kb' }));
  app.use(globalLimiter);

  app.use((req, _res, next) => {
    logger.http?.(`${req.method} ${req.originalUrl}`);
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
