process.env.NODE_ENV = 'test';
process.env.LOG_SILENT = '1';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'test-admin-password';
process.env.SCRAPER_MODE = 'mock';
process.env.GEO_LOOKUP = 'off';
process.env.TELEGRAM_BOT_TOKEN = '';

// Never hit the network from unit/integration tests: every fetch must be mocked.
const realFetch = global.fetch;
beforeAll(() => {
  global.fetch = (async (input: unknown) => {
    throw new Error(`Unexpected network call in tests: ${String(input).replace(/bot[^/]+/, 'bot***')}`);
  }) as typeof fetch;
});
afterAll(() => {
  global.fetch = realFetch;
});
