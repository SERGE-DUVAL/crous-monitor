import { config } from '../config';
import { logger } from '../utils/logger';
import { getGeoCache, setGeoCache } from '../database/repository';
import { extractCityFromAddress, extractPostcode } from '../scraper/crous.parser';
import { DEPARTMENTS, REGIONS } from './france.data';
import type { CityRef, HousingLocation } from '../types/domain.types';

/**
 * Official location of a residence.
 *
 * CROUS addresses are free text ("NIMES Cédex 1", "CLERMONT-FD", "30 000 Nîmes"…),
 * so the city is resolved from the residence GPS point with the official
 * French geo API (geo.api.gouv.fr — public, free, no key). Results are cached
 * in SQLite forever (a residence does not move). When the API is unreachable we
 * fall back to parsing the address + a static postcode → department → region map,
 * and retry the lookup on a later scan.
 */

const DEPT_BY_CODE = new Map(DEPARTMENTS.map((d) => [d.code, d]));
const REGION_BY_CODE = new Map(REGIONS.map((r) => [r.code, r]));
const LOOKUP_TIMEOUT_MS = 6000;
const FAILURE_RETRY_MS = 60 * 60 * 1000;
const MAX_LOOKUPS_PER_SCAN = 60;

/** Department code for a postcode: "75013" -> "75", "97411" -> "974", "20250" -> "2B". */
export function departmentFromPostcode(postcode: string | null): string | null {
  if (!postcode || !/^\d{5}$/.test(postcode)) return null;
  if (postcode.startsWith('97') || postcode.startsWith('98')) return postcode.slice(0, 3);
  if (postcode.startsWith('20')) return Number(postcode) < 20200 ? '2A' : '2B';
  return postcode.slice(0, 2);
}

function fromDepartment(code: string | null): Pick<
  HousingLocation,
  'departmentCode' | 'departmentName' | 'regionCode' | 'regionName'
> {
  const dept = code ? DEPT_BY_CODE.get(code) : undefined;
  const region = dept ? REGION_BY_CODE.get(dept.regionCode) : undefined;
  return {
    departmentCode: dept?.code ?? null,
    departmentName: dept?.name ?? null,
    regionCode: region?.code ?? null,
    regionName: region?.name ?? null,
  };
}

/** Offline best effort from the address text alone. */
export function locationFromAddress(address: string): HousingLocation {
  const postcode = extractPostcode(address);
  return {
    city: extractCityFromAddress(address),
    cityCode: null,
    postcode,
    ...fromDepartment(departmentFromPostcode(postcode)),
  };
}

interface GeoCommune {
  nom: string;
  code: string;
  codesPostaux?: string[];
  departement?: { code: string; nom: string };
  region?: { code: string; nom: string };
}

/** Subset of a geo lookup we cache (the parts that never change). */
interface CachedCommune {
  city: string;
  cityCode: string;
  departmentCode: string | null;
}

function coordKey(lat: number, lon: number): string {
  return `rev:${lat.toFixed(4)},${lon.toFixed(4)}`;
}

const recentFailures = new Map<string, number>();

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': config.crous.userAgent },
    });
    if (!res.ok) throw new Error(`geo API responded ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function reverseLookup(lat: number, lon: number): Promise<CachedCommune | null> {
  const key = coordKey(lat, lon);
  const cached = getGeoCache<CachedCommune>(key);
  if (cached) return cached;

  const failedAt = recentFailures.get(key);
  if (failedAt && Date.now() - failedAt < FAILURE_RETRY_MS) return null;

  try {
    const url = `${config.geo.apiUrl}/communes?lat=${lat}&lon=${lon}&fields=nom,code,departement&format=json`;
    const list = await fetchJson<GeoCommune[]>(url);
    const commune = list[0];
    if (!commune) {
      recentFailures.set(key, Date.now());
      return null;
    }
    const value: CachedCommune = {
      city: commune.nom,
      cityCode: commune.code,
      departmentCode: commune.departement?.code ?? null,
    };
    setGeoCache(key, value);
    return value;
  } catch (err) {
    recentFailures.set(key, Date.now());
    logger.warn('Geo lookup failed, using the address text', {
      lat,
      lon,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export interface Locatable {
  address: string;
  lat: number | null;
  lon: number | null;
}

/**
 * Resolve locations for a batch of listings (deduplicated by GPS point, a few
 * lookups in parallel). Never throws.
 */
export async function resolveLocations(items: Locatable[]): Promise<HousingLocation[]> {
  const fallback = items.map((i) => locationFromAddress(i.address));
  if (!config.geo.enabled) return fallback;

  const uniqueKeys = new Map<string, { lat: number; lon: number }>();
  for (const i of items) {
    if (i.lat != null && i.lon != null) uniqueKeys.set(coordKey(i.lat, i.lon), { lat: i.lat, lon: i.lon });
  }

  const resolved = new Map<string, CachedCommune | null>();
  const pending = [...uniqueKeys.entries()];
  let lookups = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const next = pending.shift();
      if (!next) return;
      const [key, { lat, lon }] = next;
      const cached = getGeoCache<CachedCommune>(key);
      if (cached) {
        resolved.set(key, cached);
        continue;
      }
      if (lookups >= MAX_LOOKUPS_PER_SCAN) continue; // the rest on the next scan
      lookups += 1;
      resolved.set(key, await reverseLookup(lat, lon));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);

  return items.map((item, idx) => {
    const base = fallback[idx];
    if (item.lat == null || item.lon == null) return base;
    const commune = resolved.get(coordKey(item.lat, item.lon));
    if (!commune) return base;
    return {
      ...base,
      city: commune.city,
      cityCode: commune.cityCode,
      ...fromDepartment(commune.departmentCode ?? base.departmentCode),
    };
  });
}

// --------------------------------------------------------------------------- //
// City autocomplete for the filter UI
// --------------------------------------------------------------------------- //

const searchCache = new Map<string, { at: number; value: CityRef[] }>();

/** Communes matching a name prefix, biggest first. Returns [] if the API is down. */
export async function searchCities(query: string): Promise<CityRef[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const key = q.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600 * 1000) return hit.value;
  if (!config.geo.enabled) return [];

  try {
    const url =
      `${config.geo.apiUrl}/communes?nom=${encodeURIComponent(q)}` +
      '&fields=nom,code,departement&boost=population&limit=12&format=json';
    const list = await fetchJson<GeoCommune[]>(url);
    const value = list.map((c) => ({
      code: c.code,
      name: c.nom,
      departmentCode: c.departement?.code ?? null,
    }));
    if (searchCache.size > 500) searchCache.clear();
    searchCache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    logger.warn('City search failed', { error: err instanceof Error ? err.message : String(err) });
    return [];
  }
}

export function departmentName(code: string | null): string | null {
  return code ? DEPT_BY_CODE.get(code)?.name ?? null : null;
}
