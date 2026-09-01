import { useTestEnv } from './helpers';
import {
  addSubscription,
  countByStatus,
  findHousingByExternalId,
  getConfig,
  insertHousing,
  listHousings,
  listSubscriptions,
  markDisappeared,
  recordNotification,
  removeSubscription,
  updateConfig,
  updateHousing,
} from '../database/repository';
import type { NormalizedHousing } from '../types/domain.types';

const sample = (overrides: Partial<NormalizedHousing> = {}): NormalizedHousing => ({
  externalId: '42',
  residence: 'Résidence Test',
  city: 'Paris',
  region: 'Paris',
  address: '1 rue de Test 75001 PARIS',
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
  url: 'https://x/accommodations/42',
  ...overrides,
});

describe('repository', () => {
  useTestEnv();

  it('inserts and reads back a housing with correct types', () => {
    const created = insertHousing(sample(), 'available');
    expect(created.id).toBeGreaterThan(0);
    expect(created.available).toBe(true);
    expect(created.charges).toBeNull();

    const found = findHousingByExternalId('42');
    expect(found).toMatchObject({ externalId: '42', city: 'Paris', rent: 450 });
  });

  it('updates a housing without touching firstSeenAt', () => {
    const created = insertHousing(sample(), 'available');
    updateHousing('42', sample({ rent: 500, available: false }), 'unavailable');
    const found = findHousingByExternalId('42')!;
    expect(found.rent).toBe(500);
    expect(found.available).toBe(false);
    expect(found.status).toBe('unavailable');
    expect(found.firstSeenAt).toBe(created.firstSeenAt);
  });

  it('markDisappeared flips status once', () => {
    insertHousing(sample(), 'available');
    markDisappeared('42');
    expect(findHousingByExternalId('42')?.status).toBe('disappeared');
    expect(countByStatus('disappeared')).toBe(1);
  });

  it('listHousings filters and sorts', () => {
    insertHousing(sample({ externalId: 'a', city: 'Paris', rent: 300 }), 'available');
    insertHousing(sample({ externalId: 'b', city: 'Lyon', rent: 200 }), 'available');
    insertHousing(sample({ externalId: 'c', city: 'Paris', rent: 100 }), 'disappeared');

    expect(listHousings({ status: 'available' })).toHaveLength(2);
    expect(listHousings({ city: 'lyon' })).toHaveLength(1);
    expect(listHousings({ sort: 'rent_asc' }).map((h) => h.rent)).toEqual([100, 200, 300]);
  });

  it('config update merges toggles and coerces booleans', () => {
    const updated = updateConfig({
      enabled: true,
      city: 'Paris',
      enabledFilters: { maxRent: false },
    });
    expect(updated.enabled).toBe(true);
    expect(updated.city).toBe('Paris');
    expect(updated.enabledFilters.maxRent).toBe(false);
    expect(updated.enabledFilters.city).toBe(true);

    // reload from DB
    expect(getConfig().enabledFilters.maxRent).toBe(false);
  });

  it('recordNotification dedupes on (externalId, type)', () => {
    const h = insertHousing(sample(), 'available');
    const first = recordNotification({
      housingId: h.id,
      externalId: h.externalId,
      type: 'new',
      title: 't',
      body: 'b',
    });
    const second = recordNotification({
      housingId: h.id,
      externalId: h.externalId,
      type: 'new',
      title: 't',
      body: 'b',
    });
    const other = recordNotification({
      housingId: h.id,
      externalId: h.externalId,
      type: 'reappeared',
      title: 't',
      body: 'b',
    });
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(other).toBe(true);
  });

  it('subscriptions upsert on endpoint', () => {
    addSubscription({ endpoint: 'https://e/1', p256dh: 'a', auth: 'b' });
    addSubscription({ endpoint: 'https://e/1', p256dh: 'a2', auth: 'b2' });
    expect(listSubscriptions()).toHaveLength(1);
    expect(listSubscriptions()[0].p256dh).toBe('a2');
    removeSubscription('https://e/1');
    expect(listSubscriptions()).toHaveLength(0);
  });
});
