import request from 'supertest';
import { useTestEnv } from './helpers';
import { createServer } from '../server';
import { insertHousing } from '../database/repository';
import type { NormalizedHousing } from '../types/domain.types';

const app = createServer();
const TOKEN = 'test-secret';

const housing: NormalizedHousing = {
  externalId: '1',
  residence: 'Résidence Test',
  city: 'Paris',
  region: 'Paris',
  address: '1 rue Test 75001 PARIS',
  type: 'T1',
  rawLabel: 'T1',
  surfaceMin: 20,
  surfaceMax: 20,
  rent: 450,
  bookingFee: 70,
  charges: null,
  occupationMode: 'alone',
  available: true,
  lat: null,
  lon: null,
  imageUrl: null,
  url: 'https://x/accommodations/1',
};

describe('HTTP API', () => {
  useTestEnv();

  it('GET /health and /api/health', async () => {
    await request(app).get('/health').expect(200).expect((r) => {
      expect(r.body.status).toBe('ok');
    });
    await request(app).get('/api/health').expect(200);
  });

  it('GET /api/status returns the aggregated dashboard payload', async () => {
    const res = await request(app).get('/api/status').expect(200);
    expect(res.body).toHaveProperty('monitoring');
    expect(res.body).toHaveProperty('housing');
    expect(res.body).toHaveProperty('filters');
    expect(res.body.monitoring.scraperMode).toBe('mock');
  });

  it('GET /api/housings + /api/housings/:id', async () => {
    await request(app).get('/api/housings').expect(200).expect((r) => {
      expect(r.body.housings).toEqual([]);
    });

    const created = insertHousing(housing, 'available');
    await request(app).get('/api/housings').expect(200).expect((r) => {
      expect(r.body.housings).toHaveLength(1);
    });
    await request(app).get(`/api/housings/${created.id}`).expect(200).expect((r) => {
      expect(r.body.housing.externalId).toBe('1');
    });
    await request(app).get('/api/housings/99999').expect(404);
    await request(app).get('/api/housings/not-a-number').expect(400);
  });

  it('rejects unknown housing query params', async () => {
    await request(app).get('/api/housings?status=weird').expect(400);
  });

  it('PUT /api/config is protected', async () => {
    await request(app).put('/api/config').send({ city: 'Paris' }).expect(401);
    await request(app)
      .put('/api/config')
      .set('Authorization', 'Bearer wrong')
      .send({ city: 'Paris' })
      .expect(401);
  });

  it('PUT /api/config validates the body', async () => {
    await request(app)
      .put('/api/config')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ unknownField: true })
      .expect(400);

    await request(app)
      .put('/api/config')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ maxRent: 'lots' })
      .expect(400);
  });

  it('PUT /api/config persists a valid update', async () => {
    const res = await request(app)
      .put('/api/config')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ enabled: true, city: 'Lyon ', maxRent: 500, keywords: '' })
      .expect(200);

    expect(res.body.config.enabled).toBe(true);
    expect(res.body.config.city).toBe('Lyon'); // trimmed
    expect(res.body.config.keywords).toBeNull(); // "" -> null
    expect(res.body.activeFilters.map((f: { key: string }) => f.key)).toEqual(
      expect.arrayContaining(['city', 'maxRent']),
    );
  });

  it('POST /api/monitoring/run is protected and then runs a scan', async () => {
    await request(app).post('/api/monitoring/run').expect(401);

    const res = await request(app)
      .post('/api/monitoring/run')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(202);
    expect(res.body.run.status).toBe('completed');
    expect(res.body.run.newHousings).toBe(3);
  });

  it('push subscribe / unsubscribe with validation', async () => {
    await request(app).post('/api/push/subscribe').send({ nope: 1 }).expect(400);

    await request(app)
      .post('/api/push/subscribe')
      .send({
        endpoint: 'https://push.example.com/xyz',
        keys: { p256dh: 'key', auth: 'auth' },
      })
      .expect(201);

    await request(app)
      .delete('/api/push/unsubscribe')
      .send({ endpoint: 'https://push.example.com/xyz' })
      .expect(200);
  });

  it('GET /api/push/vapid-public-key', async () => {
    const res = await request(app).get('/api/push/vapid-public-key').expect(200);
    expect(typeof res.body.publicKey).toBe('string');
  });

  it('unknown routes return a JSON 404', async () => {
    await request(app).get('/api/does-not-exist').expect(404).expect((r) => {
      expect(r.body.error.code).toBe('NOT_FOUND');
    });
  });
});
