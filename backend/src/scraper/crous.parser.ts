import type { OccupationMode } from '../types/domain.types';
import type { CrousOccupationMode } from '../types/crous.types';

/**
 * Pure parsing / normalisation helpers.
 *
 * No I/O, no database, no config singletons — everything is a function of its
 * arguments so the CROUS-specific quirks are cheap to unit-test and cheap to
 * fix when the site changes.
 */

/** CROUS rents are integers in cents: 23614 -> 236.14 */
export function normalizeRentCents(cents: number | null | undefined): number {
  if (cents == null || !Number.isFinite(cents) || cents < 0) return 0;
  return Math.round(cents) / 100;
}

const MODE_MAP: Record<string, OccupationMode> = {
  alone: 'alone',
  couple: 'couple',
  house_sharing: 'house_sharing',
  colocation: 'house_sharing',
};

/**
 * A listing can be offered under several occupation modes (alone / couple /
 * house-sharing). We report the "alone" price when available, otherwise the
 * cheapest mode.
 */
export function pickRent(modes: CrousOccupationMode[] | undefined | null): {
  rent: number;
  mode: OccupationMode;
} {
  if (!modes || modes.length === 0) return { rent: 0, mode: 'unknown' };

  const alone = modes.find((m) => m.type === 'alone');
  if (alone) {
    return { rent: normalizeRentCents(alone.rent?.min), mode: 'alone' };
  }

  let best = modes[0];
  for (const m of modes) {
    if ((m.rent?.min ?? Infinity) < (best.rent?.min ?? Infinity)) best = m;
  }
  return {
    rent: normalizeRentCents(best.rent?.min),
    mode: MODE_MAP[best.type] ?? 'unknown',
  };
}

function titleCaseCity(raw: string): string {
  return raw
    .toLowerCase()
    .split(/([ \-'’])/)
    .map((part) => (/[a-zà-ÿ]/i.test(part) ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join('')
    .trim();
}

/** "30 000" / "73 000" (seen in CROUS data) -> "30000". */
function joinSpacedPostcodes(address: string): string {
  return address.replace(/(^|[^\d])(\d{2}) (\d{3})(?!\d)/g, '$1$2$3');
}

/** Remove "CEDEX 1", "Cédex", "BP 55", "CS 12345" noise from an address. */
function stripPostalNoise(address: string): string {
  return address
    .replace(/\bc[eé]dex\b.*/i, '')
    .replace(/\b(?:BP|CS|TSA)\s*\d+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Last French postcode in the address (CEDEX codes included), or null. */
export function extractPostcode(address: string): string | null {
  const matches = joinSpacedPostcodes(address.replace(/\s+/g, ' ')).match(/\b\d{5}\b/g);
  return matches ? matches[matches.length - 1] : null;
}

/**
 * CROUS addresses come in inconsistent shapes:
 *   "35 rue d'Arsonval 19000 TULLE"
 *   "22 avenue Jean Nicoli, BP 55, 20250 CORTE"
 *   "1 All. d'Athènes, 67000 Strasbourg"
 *   "2 rue Ernest Duvillard - BP 80523 - 90016 BELFORT CEDEX"  (two 5-digit groups)
 *   "45 bis, rue Ménard 30021 NIMES Cédex 1"                   (accented Cédex)
 *   "258 Chemin du Moulin à Vent Quartier Saint Cesaire 30 000 Nîmes" (spaced postcode)
 * Strategy: take whatever follows the *last* 5-digit postcode, after stripping
 * "CEDEX ..." and PO-box noise; fall back to the last comma-separated segment;
 * finally the whole string. Used only when the official geo lookup is unavailable.
 */
export function extractCityFromAddress(address: string): string {
  const clean = stripPostalNoise(joinSpacedPostcodes(address.replace(/\s+/g, ' ')));

  // Greedy ".*" forces the match onto the last postcode in the string.
  const afterPostcode = clean.match(/.*\b\d{5}\b[\s,-]*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 '’.-]*?)\s*$/);
  if (afterPostcode && afterPostcode[1].trim()) {
    return titleCaseCity(afterPostcode[1].replace(/[,\-\s]+$/, '').trim());
  }

  const parts = clean.split(/[,]| - /).map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const candidate = parts[i]
      .replace(/\d+/g, '')
      .replace(/[^A-Za-zÀ-ÿ '’.-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (candidate) return titleCaseCity(candidate);
  }

  return clean;
}

/**
 * Derive a friendly housing type. CROUS `label` examples:
 *   "Tulle Chambre simple", "G024 STUDIO", "T1 bis", "Chambre en colocation".
 */
export function detectHousingType(
  label: string,
  roomCount?: number | null,
  bedroomCount?: number | null,
): string {
  const l = (label || '').toLowerCase();

  const tMatch = l.match(/\b[tf]\s?(\d)\s?(bis)?\b/);
  if (tMatch) return `T${tMatch[1]}${tMatch[2] ? ' bis' : ''}`;

  if (/\bstudio\b/.test(l)) return 'Studio';
  if (/\bcolocation|coloc\b/.test(l)) return 'Colocation';
  if (/\bchambre\b/.test(l)) return 'Chambre';
  if (/\bappartement\b/.test(l) && roomCount && roomCount > 0) return `T${roomCount}`;

  if (bedroomCount && bedroomCount > 0) return `T${bedroomCount + 1}`;
  if (roomCount && roomCount > 0) return `T${roomCount}`;

  return 'Logement';
}

export function buildAccommodationUrl(
  baseUrl: string,
  toolId: number,
  id: number | string,
): string {
  return `${baseUrl.replace(/\/+$/, '')}/tools/${toolId}/accommodations/${id}`;
}

export function buildImageUrl(baseUrl: string, src: string | undefined | null): string | null {
  if (!src) return null;
  const encoded = src.split('/').map(encodeURIComponent).join('/');
  return `${baseUrl.replace(/\/+$/, '')}/media/cache/resolve/preview/${encoded}`;
}
