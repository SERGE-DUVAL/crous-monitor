import type { Housing, PublicStatus, SessionUser, UserFilters } from '../types';

export const DEFAULT_FILTERS: UserFilters = {
  cities: [],
  departments: [],
  regions: [],
  types: [],
  maxRent: null,
  minSurface: null,
  keywords: '',
  notifyNew: true,
  notifyReappear: true,
  paused: false,
};

export function makeHousing(patch: Partial<Housing> = {}): Housing {
  const now = new Date().toISOString();
  return {
    id: 1,
    externalId: '1',
    residence: 'Résidence Jean Zay',
    crous: 'CROUS Paris',
    address: '12 rue x 75002 PARIS',
    city: 'Paris',
    cityCode: '75056',
    postcode: '75002',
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
    lat: null,
    lon: null,
    imageUrl: null,
    url: 'https://trouverunlogement.lescrous.fr/tools/48/accommodations/1',
    status: 'available',
    availabilityEpisode: 1,
    lastAvailableAt: now,
    firstSeenAt: now,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    matches: true,
    ...patch,
  };
}

export const STATUS: PublicStatus = {
  monitoring: {
    running: false,
    scraperMode: 'live',
    intervalMinutes: 5,
    lastRunAt: new Date().toISOString(),
    lastSuccessAt: new Date().toISOString(),
    nextRunAt: new Date(Date.now() + 300_000).toISOString(),
    lastDurationMs: 1200,
    healthy: true,
  },
  housing: { total: 3, available: 2, unavailable: 1, disappeared: 0, availableToday: 2 },
};

export const USER: SessionUser = {
  id: 1,
  name: 'Léa',
  phone: '+33612345678',
  telegramLinked: true,
  telegramUsername: 'lea',
  filters: { ...DEFAULT_FILTERS, cities: [{ code: '75056', name: 'Paris', departmentCode: '75' }] },
  lastLoginAt: null,
};

/** Minimal fetch mock: routes `METHOD /path` (query ignored) to a JSON body or a function. */
export type RouteHandler = (body: unknown, url: string) => unknown;
export type Route = RouteHandler | object;

export function mockFetch(routes: Record<string, Route>) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (route === undefined) return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
    const out = typeof route === 'function' ? (route as RouteHandler)(body, url) : route;
    if (out && typeof out === 'object' && 'status' in out && 'body' in out && typeof (out as { status: unknown }).status === 'number') {
      const o = out as { status: number; body: unknown };
      return new Response(JSON.stringify(o.body), { status: o.status, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fn, calls };
}
