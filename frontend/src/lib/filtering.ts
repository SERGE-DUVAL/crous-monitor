import type { Housing } from '../types';

export type SortKey = 'recent' | 'rent_asc' | 'rent_desc' | 'city';
export type HousingTab = 'mine' | 'available' | 'today' | 'all';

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
  tab: 'mine',
};

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[-'’]/g, ' ')
    .trim();
}

/** When the listing last became available (new or back). */
export function availableSince(h: Housing): string {
  return h.lastAvailableAt ?? h.firstSeenAt;
}

export function isAvailableToday(h: Housing, now: Date = new Date()): boolean {
  if (h.status !== 'available') return false;
  const d = new Date(availableSince(h));
  return (
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  );
}

export function filterHousings(list: Housing[], filters: ClientFilters, now: Date = new Date()): Housing[] {
  const q = norm(filters.q);
  const city = norm(filters.city);
  const type = norm(filters.type);

  return list.filter((h) => {
    if (filters.tab === 'mine' && (h.status !== 'available' || !h.matches)) return false;
    if (filters.tab === 'available' && h.status !== 'available') return false;
    if (filters.tab === 'today' && !isAvailableToday(h, now)) return false;

    if (city && !norm(h.city).includes(city)) return false;
    if (type && norm(h.type) !== type && !norm(h.type).startsWith(type)) return false;
    if (filters.maxRent != null && h.rent > filters.maxRent) return false;

    if (q) {
      const haystack = norm(
        [h.residence, h.city, h.departmentName ?? '', h.regionName ?? '', h.crous ?? '', h.address, h.type].join(' '),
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
      return copy.sort((a, b) => a.city.localeCompare(b.city, 'fr') || a.rent - b.rent);
    case 'recent':
    default:
      return copy.sort((a, b) => Date.parse(availableSince(b)) - Date.parse(availableSince(a)));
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
    cities: [...cities].sort((a, b) => a.localeCompare(b, 'fr')),
    types: [...types].sort((a, b) => a.localeCompare(b, 'fr')),
  };
}
