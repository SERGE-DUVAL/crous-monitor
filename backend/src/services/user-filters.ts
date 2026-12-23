import { z } from 'zod';
import { DEPARTMENTS, REGIONS } from '../geo/france.data';
import {
  DEFAULT_FILTERS,
  HOUSING_CATEGORIES,
  type Housing,
  type HousingCategory,
  type NormalizedHousing,
  type UserFilters,
} from '../types/domain.types';

/**
 * Per-user filters: validation, storage parsing, matching and description.
 * Pure functions — no I/O.
 */

const DEPARTMENT_CODES = new Set(DEPARTMENTS.map((d) => d.code));
const REGION_CODES = new Set(REGIONS.map((r) => r.code));

const cityRefSchema = z.object({
  code: z
    .string()
    .regex(/^(\d{5}|2[AB]\d{3})$/, 'Code INSEE invalide')
    .nullable()
    .default(null),
  name: z.string().trim().min(1).max(80),
  departmentCode: z.string().trim().max(3).nullable().default(null),
});

const departmentRefSchema = z.object({
  code: z.string().refine((c) => DEPARTMENT_CODES.has(c), 'Département inconnu'),
  name: z.string().trim().min(1).max(80),
});

const regionRefSchema = z.object({
  code: z.string().refine((c) => REGION_CODES.has(c), 'Région inconnue'),
  name: z.string().trim().min(1).max(80),
});

const nullableAmount = z
  .union([z.number(), z.string(), z.null()])
  .transform((v, ctx) => {
    if (v === null || v === '') return null;
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isFinite(n) || n < 0 || n > 100_000) {
      ctx.addIssue({ code: 'custom', message: 'Nombre invalide' });
      return z.NEVER;
    }
    return n === 0 ? null : n;
  });

/** Full filter object as accepted by `PUT /api/me/filters`. */
export const userFiltersSchema = z
  .object({
    cities: z.array(cityRefSchema).max(50),
    departments: z.array(departmentRefSchema).max(30),
    regions: z.array(regionRefSchema).max(18),
    types: z.array(z.enum(HOUSING_CATEGORIES)).max(HOUSING_CATEGORIES.length),
    maxRent: nullableAmount,
    minSurface: nullableAmount,
    keywords: z.string().trim().max(200),
    notifyNew: z.boolean(),
    notifyReappear: z.boolean(),
    paused: z.boolean(),
  })
  .strict();

export type UserFiltersInput = z.input<typeof userFiltersSchema>;

function dedupeBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Validate + clean user input. Throws a ZodError on invalid input. */
export function sanitizeFilters(input: unknown): UserFilters {
  const parsed = userFiltersSchema.parse(input);
  return {
    ...parsed,
    cities: dedupeBy(parsed.cities, (c) => c.code ?? normName(c.name)),
    departments: dedupeBy(parsed.departments, (d) => d.code),
    regions: dedupeBy(parsed.regions, (r) => r.code),
    types: [...new Set(parsed.types)],
  };
}

/** Lenient parse of the JSON stored in the database (never throws). */
export function parseStoredFilters(json: string | null | undefined): UserFilters {
  let raw: unknown = {};
  try {
    raw = json ? JSON.parse(json) : {};
  } catch {
    raw = {};
  }
  const merged = { ...DEFAULT_FILTERS, ...(raw && typeof raw === 'object' ? raw : {}) };
  const result = userFiltersSchema.safeParse(merged);
  return result.success ? sanitizeFilters(merged) : { ...DEFAULT_FILTERS };
}

// --------------------------------------------------------------------------- //
// Matching
// --------------------------------------------------------------------------- //

type Candidate = NormalizedHousing | Housing;

/** "Saint-Étienne-du-Rouvray" and "ST ETIENNE DU ROUVRAY" compare equal. */
export function normName(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[-'’_.]/g, ' ')
    .replace(/\bste\b/g, 'sainte')
    .replace(/\bst\b/g, 'saint')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Map a detected housing type ("T1 bis", "T4", "Studio"…) to a filter category. */
export function categoryOf(type: string): HousingCategory | null {
  const t = type.toLowerCase();
  if (t.startsWith('chambre')) return 'Chambre';
  if (t.startsWith('studio')) return 'Studio';
  if (t.startsWith('coloc')) return 'Colocation';
  const m = t.match(/^t(\d)/);
  if (m) {
    const n = Number(m[1]);
    if (n <= 1) return 'T1';
    if (n === 2) return 'T2';
    return 'T3+';
  }
  return null;
}

export function hasLocationFilter(f: UserFilters): boolean {
  return f.cities.length > 0 || f.departments.length > 0 || f.regions.length > 0;
}

function locationMatches(h: Candidate, f: UserFilters): boolean {
  if (!hasLocationFilter(f)) return true;

  for (const c of f.cities) {
    if (c.code && h.cityCode) {
      if (c.code === h.cityCode) return true;
      continue;
    }
    if (normName(c.name) === normName(h.city)) {
      if (!c.departmentCode || !h.departmentCode || c.departmentCode === h.departmentCode) {
        return true;
      }
    }
  }
  if (h.departmentCode && f.departments.some((d) => d.code === h.departmentCode)) return true;
  if (h.regionCode && f.regions.some((r) => r.code === h.regionCode)) return true;
  return false;
}

export function matchesUserFilters(h: Candidate, f: UserFilters): boolean {
  if (!locationMatches(h, f)) return false;

  if (f.types.length > 0) {
    const cat = categoryOf(h.type);
    const coloc = f.types.includes('Colocation') && h.occupationMode === 'house_sharing';
    if (!coloc && (!cat || !f.types.includes(cat))) return false;
  }

  // Unknown rent (0) is let through: better a false positive than a missed flat.
  if (f.maxRent != null && h.rent > 0 && h.rent > f.maxRent) return false;

  if (f.minSurface != null) {
    const surface = h.surfaceMax ?? h.surfaceMin;
    if (surface != null && surface < f.minSurface) return false;
  }

  const needles = f.keywords
    .split(',')
    .map((k) => normName(k))
    .filter(Boolean);
  if (needles.length > 0) {
    const haystack = normName(
      [h.residence, h.address, h.rawLabel, h.city, h.crous ?? '', h.type].join(' '),
    );
    if (!needles.some((n) => haystack.includes(n))) return false;
  }

  return true;
}

// --------------------------------------------------------------------------- //
// Human-readable summary (Telegram + UI)
// --------------------------------------------------------------------------- //

export function describeFilters(f: UserFilters): string[] {
  const lines: string[] = [];
  const places = [
    ...f.cities.map((c) => (c.departmentCode ? `${c.name} (${c.departmentCode})` : c.name)),
    ...f.departments.map((d) => `${d.name} (${d.code})`),
    ...f.regions.map((r) => r.name),
  ];
  lines.push(`📍 ${places.length > 0 ? places.join(', ') : 'Toute la France'}`);
  lines.push(`🏷 ${f.types.length > 0 ? f.types.join(', ') : 'Tous les types'}`);
  if (f.maxRent != null) lines.push(`💶 ${f.maxRent} € max / mois`);
  if (f.minSurface != null) lines.push(`📐 ${f.minSurface} m² minimum`);
  if (f.keywords) lines.push(`🔎 Mots-clés : ${f.keywords}`);
  const kinds = [f.notifyNew && 'nouveaux', f.notifyReappear && 'de nouveau disponibles'].filter(
    Boolean,
  );
  lines.push(`🔔 Alertes : ${kinds.length > 0 ? kinds.join(' + ') : 'aucune'}${f.paused ? ' (en pause)' : ''}`);
  return lines;
}
