import { config } from './config';
import { logger } from './utils/logger';
import { closeDb, getDb } from './database';
import { createServer } from './server';
import { startScheduler, stopScheduler } from './scheduler';
import { configureWebPush } from './services/push.service';

async function main(): Promise<void> {
  logger.info(`Starting CROUS Monitor (env=${config.env}, scraper=${config.scraperMode})`);

  getDb(); // opens the connection and runs migrations
  configureWebPush();

  const app = createServer();
  const server = app.listen(config.port, () => {
    logger.info(`API listening on port ${config.port}`);
  });

  startScheduler();

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received — shutting down gracefully`);
    stopScheduler();
    server.close(() => {
      closeDb();
      logger.on('finish', () => process.exit(0));
      logger.end();
    });
    setTimeout(() => process.exit(1), 10_000).unref();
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
    error: err instanceof Error ? err.stack ?? err.message : String(err),
  });
  process.exit(1);
});
