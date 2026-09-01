/**
 * Rate limiting is disabled in the test env by default (so the other suites are
 * fast). Here we re-import the server with the limiter forced on and a tiny
 * budget to prove it engages.
 */
describe('rate limiting', () => {
  it('returns 429 once the window budget is exhausted', async () => {
    jest.resetModules();
    process.env.FORCE_RATE_LIMIT = '1';
    process.env.GLOBAL_RATE_LIMIT = '3';

    const request = (await import('supertest')).default;
    const { createServer } = await import('../server');
    const app = createServer();

    const codes: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(app).get('/api/health');
      codes.push(res.status);
    }

    expect(codes.filter((c) => c === 200).length).toBe(3);
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(0);

    delete process.env.FORCE_RATE_LIMIT;
    delete process.env.GLOBAL_RATE_LIMIT;
  });
});
