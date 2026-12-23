import { config } from './config';
import { logger } from './utils/logger';
import { closeDb, getDb } from './database';
import { failOrphanRuns } from './database/repository';
import { createServer } from './server';
import { startScheduler, stopScheduler } from './scheduler';
import { startTelegram, stopTelegram } from './telegram';

async function main(): Promise<void> {
  logger.info(`Starting CROUS Monitor (env=${config.env}, scraper=${config.scraperMode})`);

  getDb(); // opens the connection and runs migrations
  const orphans = failOrphanRuns();
  if (orphans > 0) logger.warn(`${orphans} scan(s) interrupted by the previous shutdown marked as failed`);

  const app = createServer();
  const server = app.listen(config.port);

  // Only start background work once the port is really ours: a second copy of
  // the app (port already in use) must not scan or poll Telegram in parallel.
  server.on('listening', () => {
    logger.info(`Listening on port ${config.port}${config.publicUrl ? ` — ${config.publicUrl}` : ''}`);
    void startTelegram();
    startScheduler();
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    logger.error(
      err.code === 'EADDRINUSE'
        ? `Port ${config.port} is already in use — is another copy of CROUS Monitor running?`
        : `HTTP server error: ${err.message}`,
    );
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received — shutting down gracefully`);
    stopScheduler();
    stopTelegram();
    server.close(() => {
      closeDb();
      logger.on('finish', () => process.exit(0));
      logger.end();
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { reason: String(reason) });
  });
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception — exiting for a clean restart', {
      error: err.message,
      stack: err.stack,
    });
    stopScheduler();
    process.exit(1);
  });
}

main().catch((err) => {
  logger.error('Fatal startup error', {
    error: err instanceof Error ? (err.stack ?? err.message) : String(err),
  });
  process.exit(1);
});
