/**
 * Accelerated soak test: runs the monitoring cycle in a tight loop against the
 * mock source and watches for memory growth, overlapping runs and duplicate
 * availability events. A stand-in for a real 24/7 run.
 *
 *   npx tsx scripts/soak.ts [iterations] [intervalMs]
 *
 * Env is set before any app module loads (imports are dynamic).
 */
export {};

process.env.SCRAPER_MODE = 'mock';
process.env.NODE_ENV = process.env.NODE_ENV ?? 'development';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';
process.env.DATABASE_PATH = ':memory:';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'soak-secret';

const iterations = Number(process.argv[2] ?? 120);
const intervalMs = Number(process.argv[3] ?? 250);

async function main(): Promise<void> {
  const { getDb } = await import('../src/database');
  const { ConflictError } = await import('../src/errors');
  const { executeMonitoringRun } = await import('../src/services/monitoring.service');
  const { mockCrousScraper } = await import('../src/scraper/mock.scraper');
  const { setHousingSourceForTests } = await import('../src/scraper/scraper.factory');
  const { countHousings, listHousingEvents, listRuns } = await import(
    '../src/database/repository'
  );

  getDb();
  setHousingSourceForTests(mockCrousScraper);
  mockCrousScraper.reset().enableAutoCycle().setDelay(20);

  const rssStart = process.memoryUsage().rss;
  let doubleRuns = 0;
  let failures = 0;

  console.log(`soak: ${iterations} iterations @ ${intervalMs}ms\n`);

  for (let i = 1; i <= iterations; i += 1) {
    let status: string | null = null;

    if (i % 15 === 0) {
      // Fire two runs at once and make sure exactly one is admitted.
      const before = listRuns(99999).length;
      const results = await Promise.allSettled([
        executeMonitoringRun('schedule'),
        executeMonitoringRun('manual'),
      ]);
      const admitted = results.filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof executeMonitoringRun>>> =>
          r.status === 'fulfilled',
      );
      const rejected = results.filter(
        (r) => r.status === 'rejected' && r.reason instanceof ConflictError,
      );
      if (admitted.length !== 1 || rejected.length !== 1) doubleRuns += 1;
      if (listRuns(99999).length !== before + 1) doubleRuns += 1;
      status = admitted[0]?.value.status ?? 'failed';
    } else {
      const run = await executeMonitoringRun('schedule').catch(() => null);
      status = run?.status ?? null;
    }

    if (status === null || status === 'failed') failures += 1;

    if (i % 20 === 0) {
      const rss = process.memoryUsage().rss;
      console.log(
        `  iter ${String(i).padStart(4)}  rss ${(rss / 1e6).toFixed(1)}MB  ` +
          `(${((rss - rssStart) / 1e6).toFixed(1)}MB delta)  ` +
          `housings ${countHousings()}  events ${listHousingEvents(500).length}  runs ${listRuns(99999).length}`,
      );
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }

  const rssEnd = process.memoryUsage().rss;
  const growthMb = (rssEnd - rssStart) / 1e6;
  const runRows = listRuns(99999).length;

  console.log('\n--- soak summary ---');
  console.log(`concurrency violations : ${doubleRuns}`);
  console.log(`failed iterations      : ${failures}`);
  console.log(`monitoring_run rows    : ${runRows} (expected ${iterations})`);
  console.log(`events (deduped)       : ${listHousingEvents(500).length}`);
  console.log(`RSS growth             : ${growthMb.toFixed(1)} MB`);

  const ok = doubleRuns === 0 && failures === 0 && runRows === iterations && growthMb < 50;
  console.log(ok ? '\nSOAK OK' : '\nSOAK FAILED');
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('SOAK ERROR:', err);
  process.exit(1);
});
