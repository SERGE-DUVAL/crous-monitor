import { describe, expect, it } from 'vitest';
import {
  distinctValues,
  filterHousings,
  isNewToday,
  sortHousings,
  type ClientFilters,
} from './filtering';
import type { Housing } from '../types';

const base: Housing = {
  id: 1,
  externalId: '1',
  residence: 'Résidence Jean Zay',
  city: 'Paris',
  region: 'Paris',
  address: '12 rue de la Paix 75002 PARIS',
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
  url: 'https://x',
  status: 'available',
  firstSeenAt: new Date().toISOString(),
  lastSeenAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const make = (o: Partial<Housing>): Housing => ({ ...base, ...o });

const filters = (o: Partial<ClientFilters> = {}): ClientFilters => ({
  q: '',
  city: '',
  type: '',
  maxRent: null,
  tab: 'all',
  ...o,
});

describe('filterHousings', () => {
  const list = [
    make({ id: 1, residence: 'Résidence Jean Zay', city: 'Paris', type: 'T1', rent: 450, status: 'available' }),
    make({ id: 2, residence: 'Résidence Part-Dieu', city: 'Lyon', type: 'Studio', rent: 300, status: 'available' }),
    make({ id: 3, residence: 'Résidence Bellecour', city: 'Paris', type: 'T2', rent: 600, status: 'disappeared' }),
  ];

  it('tab "available" hides non-available', () => {
    expect(filterHousings(list, filters({ tab: 'available' })).map((h) => h.id)).toEqual([1, 2]);
  });

  it('city filter is accent/case-insensitive', () => {
    expect(filterHousings(list, filters({ city: 'lyon' })).map((h) => h.id)).toEqual([2]);
  });

  it('maxRent filter', () => {
    expect(filterHousings(list, filters({ maxRent: 400 })).map((h) => h.id)).toEqual([2]);
  });

  it('free-text search spans several fields', () => {
    expect(filterHousings(list, filters({ q: 'jean zay' })).map((h) => h.id)).toEqual([1]);
  });

  it('"new" tab keeps only today', () => {
    const old = make({ id: 9, firstSeenAt: '2000-01-01T00:00:00Z' });
    expect(filterHousings([...list, old], filters({ tab: 'new' })).map((h) => h.id)).toEqual([
      1, 2, 3,
    ]);
  });
});

describe('sortHousings', () => {
  const list = [make({ id: 1, rent: 500 }), make({ id: 2, rent: 200 }), make({ id: 3, rent: 350 })];
  it('rent_asc / rent_desc', () => {
    expect(sortHousings(list, 'rent_asc').map((h) => h.rent)).toEqual([200, 350, 500]);
    expect(sortHousings(list, 'rent_desc').map((h) => h.rent)).toEqual([500, 350, 200]);
  });
  it('does not mutate the input', () => {
    const copy = [...list];
    sortHousings(list, 'rent_asc');
    expect(list).toEqual(copy);
  });
});

describe('helpers', () => {
  it('isNewToday', () => {
    expect(isNewToday(make({ firstSeenAt: new Date().toISOString() }))).toBe(true);
    expect(isNewToday(make({ firstSeenAt: '2000-01-01T00:00:00Z' }))).toBe(false);
  });
  it('distinctValues sorted + unique', () => {
    const { cities, types } = distinctValues([
      make({ city: 'Paris', type: 'T2' }),
      make({ city: 'Lyon', type: 'T1' }),
      make({ city: 'Paris', type: 'T1' }),
    ]);
    expect(cities).toEqual(['Lyon', 'Paris']);
    expect(types).toEqual(['T1', 'T2']);
  });
});
