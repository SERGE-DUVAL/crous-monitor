import type { Housing } from '../types';

export type SortKey = 'recent' | 'rent_asc' | 'rent_desc' | 'city';
export type HousingTab = 'available' | 'all' | 'new';

export interface ClientFilters {
  q: string;
  city: string;
  type: string;
  maxRent: number | null;
  tab: HousingTab;
}

export const EMPTY_FILTERS: ClientFilters = {
  q: '',
  city: '',
  type: '',
  maxRent: null,
  tab: 'available',
};

function norm(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

export function isNewToday(h: Housing, now: Date = new Date()): boolean {
  const seen = new Date(h.firstSeenAt);
  return (
    seen.getFullYear() === now.getFullYear() &&
    seen.getMonth() === now.getMonth() &&
    seen.getDate() === now.getDate()
  );
}

export function filterHousings(
  list: Housing[],
  filters: ClientFilters,
  now: Date = new Date(),
): Housing[] {
  const q = norm(filters.q);
  const city = norm(filters.city);
  const type = norm(filters.type);

  return list.filter((h) => {
    if (filters.tab === 'available' && h.status !== 'available') return false;
    if (filters.tab === 'new' && !isNewToday(h, now)) return false;

    if (city && !norm(h.city).includes(city)) return false;
    if (type && !norm(h.type).includes(type)) return false;
    if (filters.maxRent != null && h.rent > filters.maxRent) return false;

    if (q) {
      const haystack = norm(
        [h.residence, h.city, h.region ?? '', h.address, h.type].join(' '),
      );
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function sortHousings(list: Housing[], key: SortKey): Housing[] {
  const copy = [...list];
  switch (key) {
    case 'rent_asc':
      return copy.sort((a, b) => a.rent - b.rent);
    case 'rent_desc':
      return copy.sort((a, b) => b.rent - a.rent);
    case 'city':
      return copy.sort((a, b) => a.city.localeCompare(b.city) || a.rent - b.rent);
    case 'recent':
    default:
      return copy.sort(
        (a, b) => new Date(b.firstSeenAt).getTime() - new Date(a.firstSeenAt).getTime(),
      );
  }
}

export function distinctValues(list: Housing[]): { cities: string[]; types: string[] } {
  const cities = new Set<string>();
  const types = new Set<string>();
  for (const h of list) {
    if (h.city) cities.add(h.city);
    if (h.type) types.add(h.type);
  }
  return {
    cities: [...cities].sort((a, b) => a.localeCompare(b)),
    types: [...types].sort((a, b) => a.localeCompare(b)),
  };
}
