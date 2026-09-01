import { describeActiveFilters, matchesFilters } from '../services/filter.service';
import { DEFAULT_TOGGLES } from '../database/repository';
import type { NormalizedHousing, SearchConfiguration } from '../types/domain.types';

const housing: NormalizedHousing = {
  externalId: '1',
  residence: 'Résidence Jean Zay',
  city: 'Paris',
  region: 'Paris',
  address: '12 rue de la Paix 75002 PARIS',
  type: 'T1',
  rawLabel: 'T1 meublé',
  surfaceMin: 20,
  surfaceMax: 22,
  rent: 450,
  bookingFee: 70,
  charges: null,
  occupationMode: 'alone',
  available: true,
  lat: null,
  lon: null,
  imageUrl: null,
  url: 'https://x',
};

function config(overrides: Partial<SearchConfiguration> = {}): SearchConfiguration {
  return {
    id: 1,
    enabled: true,
    city: null,
    region: null,
    residence: null,
    type: null,
    minRent: null,
    maxRent: null,
    minSurface: null,
    keywords: null,
    availableOnly: false,
    enabledFilters: { ...DEFAULT_TOGGLES },
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('matchesFilters', () => {
  it('matches everything when filtering is disabled', () => {
    expect(matchesFilters(housing, config({ enabled: false, maxRent: 1 }))).toBe(true);
  });

  it('matches everything when no criteria are set', () => {
    expect(matchesFilters(housing, config())).toBe(true);
  });

  it('city is accent- and case-insensitive and substring based', () => {
    expect(matchesFilters(housing, config({ city: 'paris' }))).toBe(true);
    expect(matchesFilters({ ...housing, city: 'Orléans' }, config({ city: 'orleans' }))).toBe(true);
    expect(matchesFilters(housing, config({ city: 'Lyon' }))).toBe(false);
  });

  it('rent bounds', () => {
    expect(matchesFilters(housing, config({ maxRent: 500 }))).toBe(true);
    expect(matchesFilters(housing, config({ maxRent: 400 }))).toBe(false);
    expect(matchesFilters(housing, config({ minRent: 400 }))).toBe(true);
    expect(matchesFilters(housing, config({ minRent: 500 }))).toBe(false);
  });

  it('type', () => {
    expect(matchesFilters(housing, config({ type: 'T1' }))).toBe(true);
    expect(matchesFilters(housing, config({ type: 'Studio' }))).toBe(false);
  });

  it('minimum surface uses the upper bound, unknown surface passes', () => {
    expect(matchesFilters(housing, config({ minSurface: 21 }))).toBe(true);
    expect(matchesFilters(housing, config({ minSurface: 25 }))).toBe(false);
    expect(
      matchesFilters({ ...housing, surfaceMin: null, surfaceMax: null }, config({ minSurface: 25 })),
    ).toBe(true);
  });

  it('keywords are OR-matched across several fields', () => {
    expect(matchesFilters(housing, config({ keywords: 'jean zay, campus' }))).toBe(true);
    expect(matchesFilters(housing, config({ keywords: 'campus, résidence u' }))).toBe(false);
  });

  it('availableOnly', () => {
    expect(matchesFilters({ ...housing, available: false }, config({ availableOnly: true }))).toBe(
      false,
    );
  });

  it('an individual toggle can switch a criterion off', () => {
    const cfg = config({
      maxRent: 100,
      enabledFilters: { ...DEFAULT_TOGGLES, maxRent: false },
    });
    expect(matchesFilters(housing, cfg)).toBe(true);
  });

  it('combines multiple active criteria (AND)', () => {
    expect(
      matchesFilters(housing, config({ city: 'Paris', maxRent: 500, type: 'T1' })),
    ).toBe(true);
    expect(
      matchesFilters(housing, config({ city: 'Paris', maxRent: 500, type: 'T2' })),
    ).toBe(false);
  });
});

describe('describeActiveFilters', () => {
  it('lists only the criteria in effect', () => {
    const active = describeActiveFilters(config({ city: 'Paris', maxRent: 550 }));
    expect(active.map((a) => a.key).sort()).toEqual(['city', 'maxRent']);
  });

  it('is empty when filtering is disabled', () => {
    expect(describeActiveFilters(config({ enabled: false, city: 'Paris' }))).toEqual([]);
  });
});
