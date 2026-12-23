import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, distinctValues, filterHousings, isAvailableToday, sortHousings } from './filtering';
import { makeHousing } from '../test/fixtures';

const now = new Date('2026-12-23T12:00:00');
const today = '2026-12-23T08:00:00';
const lastWeek = '2026-12-16T08:00:00';

const paris = makeHousing({ id: 1, city: 'Paris', rent: 450, lastAvailableAt: today, matches: true });
const lyon = makeHousing({
  id: 2,
  residence: 'Résidence Part-Dieu',
  city: 'Lyon',
  departmentCode: '69',
  departmentName: 'Rhône',
  regionName: 'Auvergne-Rhône-Alpes',
  type: 'Studio',
  rent: 320,
  firstSeenAt: lastWeek,
  lastAvailableAt: lastWeek,
  matches: false,
});
const gone = makeHousing({ id: 3, city: 'Créteil', status: 'unavailable', rent: 300, lastAvailableAt: today, matches: true });
const all = [paris, lyon, gone];

describe('filterHousings', () => {
  it('"Pour moi" keeps only available listings matching the alerts', () => {
    expect(filterHousings(all, { ...EMPTY_FILTERS, tab: 'mine' }, now).map((h) => h.id)).toEqual([1]);
  });

  it('"today" uses lastAvailableAt, so a listing back today counts', () => {
    const back = makeHousing({ id: 4, firstSeenAt: lastWeek, lastAvailableAt: today, availabilityEpisode: 2 });
    expect(filterHousings([...all, back], { ...EMPTY_FILTERS, tab: 'today' }, now).map((h) => h.id)).toEqual([1, 4]);
    expect(isAvailableToday(lyon, now)).toBe(false);
  });

  it('"available" and "all" tabs', () => {
    expect(filterHousings(all, { ...EMPTY_FILTERS, tab: 'available' }, now)).toHaveLength(2);
    expect(filterHousings(all, { ...EMPTY_FILTERS, tab: 'all' }, now)).toHaveLength(3);
  });

  it('free-text search ignores accents and covers department and region', () => {
    const f = { ...EMPTY_FILTERS, tab: 'all' as const };
    expect(filterHousings(all, { ...f, q: 'rhone' }, now).map((h) => h.id)).toEqual([2]);
    expect(filterHousings(all, { ...f, q: 'auvergne' }, now).map((h) => h.id)).toEqual([2]);
    expect(filterHousings(all, { ...f, q: 'creteil' }, now).map((h) => h.id)).toEqual([3]);
  });

  it('city, type and max rent', () => {
    const f = { ...EMPTY_FILTERS, tab: 'all' as const };
    expect(filterHousings(all, { ...f, city: 'lyon' }, now)).toHaveLength(1);
    expect(filterHousings(all, { ...f, type: 'Studio' }, now)).toHaveLength(1);
    expect(filterHousings(all, { ...f, maxRent: 320 }, now).map((h) => h.id)).toEqual([2, 3]);
  });
});

describe('sortHousings', () => {
  it('sorts by rent, city and recency', () => {
    expect(sortHousings(all, 'rent_asc').map((h) => h.id)).toEqual([3, 2, 1]);
    expect(sortHousings(all, 'rent_desc').map((h) => h.id)).toEqual([1, 2, 3]);
    expect(sortHousings(all, 'city').map((h) => h.city)).toEqual(['Créteil', 'Lyon', 'Paris']);
    expect(sortHousings(all, 'recent')[2].id).toBe(2);
  });
});

describe('distinctValues', () => {
  it('lists cities and types once, sorted', () => {
    expect(distinctValues([...all, paris])).toEqual({ cities: ['Créteil', 'Lyon', 'Paris'], types: ['Studio', 'T1'] });
  });
});
