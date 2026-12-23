/**
 * Live smoke test: hits the real CROUS API once, normalises the response and
 * prints a sample. Proves the scraper + parser work against production data.
 *
 *   npm run smoke            (from backend/)
 *
 * Env is configured before any app module is imported (imports are dynamic).
 */
export {};

process.env.SCRAPER_MODE = 'live';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';
process.env.DATABASE_PATH = ':memory:';
process.env.API_SECRET = process.env.API_SECRET ?? 'smoke-test';

async function main(): Promise<void> {
  const { config } = await import('../src/config');
  const { CrousScraper } = await import('../src/scraper/crous.scraper');
  const { normalizeItems } = await import('../src/scraper/crous.normalizer');

  const scraper = new CrousScraper();
  const started = Date.now();

  console.log(`-> POST ${config.crous.baseUrl}/api/fr/search/<toolId>`);
  const { items, toolId, total } = await scraper.fetchRawItems();
  console.log(
    `<- ${items.length} items (API total ${total}), toolId ${toolId}, ${Date.now() - started}ms\n`,
  );

  const { housings, skipped } = normalizeItems(items, {
    baseUrl: config.crous.baseUrl,
    toolId,
  });
  console.log(`Normalised ${housings.length} housings (${skipped} skipped)\n`);

  for (const h of housings.slice(0, 5)) {
    console.log(
      [
        `#${h.externalId}  ${h.type.padEnd(10)}  ${String(h.rent).padStart(6)} EUR/mois`,
        `${h.residence} - ${h.city}${h.departmentCode ? ` (${h.departmentCode})` : ''}${h.crous ? ` · CROUS ${h.crous}` : ''}`,
        `${h.available ? 'disponible' : 'indisponible'}  ${h.url}`,
        '',
      ].join('\n'),
    );
  }

  const byCity = housings.reduce<Record<string, number>>((acc, h) => {
    acc[h.city] = (acc[h.city] ?? 0) + 1;
    return acc;
  }, {});
  console.log('Par ville :', byCity);

  if (housings.length === 0) {
    console.warn('\n(No listings right now — normal off-season; the pipeline still works.)');
  }
}

main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
