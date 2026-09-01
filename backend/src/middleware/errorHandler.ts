import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors';
import { config } from '../config';
import { logger } from '../utils/logger';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    const line = `${req.method} ${req.path} -> ${err.statusCode} ${err.code}`;
    if (err.statusCode >= 500) logger.error(line, { message: err.message });
    else logger.warn(`${line}: ${err.message}`);
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION', message: 'Validation failed', details: err.issues },
    });
    return;
  }

  logger.error(`Unhandled error on ${req.method} ${req.path}`, {
    error: err instanceof Error ? err.stack ?? err.message : String(err),
  });
  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'Internal server error',
      ...(config.isProd
        ? {}
        : { detail: err instanceof Error ? err.message : String(err) }),
    },
  });
};
