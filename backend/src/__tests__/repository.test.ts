import { useTestEnv } from './helpers';
import {
  createLoginCode,
  createSession,
  createUser,
  findHousingByExternalId,
  getActiveLoginCode,
  getSession,
  insertHousing,
  insertUserNotification,
  listHousings,
  purgeExpiredAuth,
  recordHousingEvent,
  registerMissed,
  setUserTelegram,
  findUserByChatId,
  updateHousing,
} from '../database/repository';
import type { NormalizedHousing } from '../types/domain.types';

function housing(overrides: Partial<NormalizedHousing> = {}): NormalizedHousing {
  return {
    externalId: '1',
    residence: 'Résidence Test',
    crous: 'Paris',
    address: '1 rue Test 75001 PARIS',
    city: 'Paris',
    cityCode: '75056',
    postcode: '75001',
    departmentCode: '75',
    departmentName: 'Paris',
    regionCode: '11',
    regionName: 'Île-de-France',
    type: 'T1',
    rawLabel: 'T1',
    surfaceMin: 20,
    surfaceMax: 20,
    rent: 450,
    bookingFee: 70,
    charges: null,
    occupationMode: 'alone',
    available: true,
    lat: 48.86,
    lon: 2.34,
    imageUrl: null,
    url: 'https://x/accommodations/1',
    ...overrides,
  };
}

const AVAILABLE = { status: 'available' as const, availabilityEpisode: 1, lastAvailableAt: '2026-01-01T00:00:00.000Z' };

describe('repository', () => {
  useTestEnv();

  it('inserts and reads back a listing with correct types', () => {
    const h = insertHousing(housing(), AVAILABLE);
    expect(h.available).toBe(true);
    expect(h.regionName).toBe('Île-de-France');
    expect(h.missedScans).toBe(0);
    expect(findHousingByExternalId('1')?.id).toBe(h.id);
  });

  it('updates a listing without touching firstSeenAt and resets missed scans', () => {
    const h = insertHousing(housing(), AVAILABLE, '2026-01-01T00:00:00.000Z');
    registerMissed('1', 5);
    expect(findHousingByExternalId('1')?.missedScans).toBe(1);
    updateHousing('1', housing({ rent: 500 }), AVAILABLE, '2026-02-01T00:00:00.000Z');
    const after = findHousingByExternalId('1')!;
    expect(after.rent).toBe(500);
    expect(after.firstSeenAt).toBe(h.firstSeenAt);
    expect(after.missedScans).toBe(0);
  });

  it('registerMissed only marks "disappeared" at the threshold', () => {
    insertHousing(housing(), AVAILABLE);
    expect(registerMissed('1', 2)).toBe(false);
    expect(registerMissed('1', 2)).toBe(true);
    expect(findHousingByExternalId('1')?.status).toBe('disappeared');
    expect(registerMissed('1', 2)).toBe(false);
  });

  it('listHousings filters by status and sorts', () => {
    insertHousing(housing({ externalId: 'a', rent: 300 }), AVAILABLE);
    insertHousing(housing({ externalId: 'b', rent: 200, available: false }), {
      ...AVAILABLE,
      status: 'unavailable',
    });
    expect(listHousings({ status: 'available' }).map((h) => h.externalId)).toEqual(['a']);
    expect(listHousings({ sort: 'rent_asc' }).map((h) => h.externalId)).toEqual(['b', 'a']);
  });

  it('housing events and user notifications dedupe per episode', () => {
    const h = insertHousing(housing(), AVAILABLE);
    const user = createUser({ phone: '+33600000001', name: '' });
    const ev = { housingId: h.id, externalId: '1', type: 'new' as const, episode: 1 };
    expect(recordHousingEvent(ev)).toBe(true);
    expect(recordHousingEvent(ev)).toBe(false);
    expect(recordHousingEvent({ ...ev, type: 'reappeared', episode: 2 })).toBe(true);

    const n = { userId: user.id, housingId: h.id, externalId: '1', type: 'new' as const, episode: 1 };
    expect(insertUserNotification(n)).not.toBeNull();
    expect(insertUserNotification(n)).toBeNull();
    expect(insertUserNotification({ ...n, episode: 2 })).not.toBeNull();
  });

  it('a Telegram chat belongs to one user at a time', () => {
    const a = createUser({ phone: '+33600000001', name: 'A' });
    const b = createUser({ phone: '+33600000002', name: 'B' });
    setUserTelegram(a.id, '100', null);
    setUserTelegram(b.id, '100', null);
    expect(findUserByChatId('100')?.id).toBe(b.id);
  });

  it('a new login code invalidates the previous one; expired auth is purged', () => {
    const u = createUser({ phone: '+33600000003', name: '' });
    const future = new Date(Date.now() + 60_000).toISOString();
    const first = createLoginCode(u.id, 'h1', future);
    const second = createLoginCode(u.id, 'h2', future);
    expect(getActiveLoginCode(u.id)?.id).toBe(second);
    expect(first).not.toBe(second);

    createSession({ tokenHash: 'old', kind: 'user', userId: u.id, expiresAt: '2000-01-01T00:00:00.000Z' });
    createSession({ tokenHash: 'new', kind: 'user', userId: u.id, expiresAt: future });
    purgeExpiredAuth();
    expect(getSession('old')).toBeNull();
    expect(getSession('new')).not.toBeNull();
  });
});
