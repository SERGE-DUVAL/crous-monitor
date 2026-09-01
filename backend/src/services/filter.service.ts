import type {
  Housing,
  NormalizedHousing,
  SearchConfiguration,
} from '../types/domain.types';

/**
 * Applies the user's search configuration to a listing.
 *
 * A criterion is active only when: the configuration is enabled, the criterion's
 * individual toggle is on (`enabledFilters`), and a value is set. Missing data on
 * the listing side is treated leniently (better a false positive notification
 * than a missed flat).
 */

type Candidate = NormalizedHousing | Housing;

function norm(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

export interface ActiveFilter {
  key: string;
  label: string;
  value: string;
}

/** Human-readable list of the criteria currently in effect (for the API/UI). */
export function describeActiveFilters(config: SearchConfiguration): ActiveFilter[] {
  if (!config.enabled) return [];
  const t = config.enabledFilters;
  const out: ActiveFilter[] = [];
  const push = (
    on: boolean,
    v: string | number | null,
    key: string,
    label: string,
    fmt: (value: string | number) => string = (value) => String(value),
  ): void => {
    if (on && v !== null && v !== undefined && v !== '') {
      out.push({ key, label, value: fmt(v) });
    }
  };
  push(t.city, config.city, 'city', 'Ville');
  push(t.region, config.region, 'region', 'Région');
  push(t.residence, config.residence, 'residence', 'Résidence');
  push(t.type, config.type, 'type', 'Type');
  push(t.minRent, config.minRent, 'minRent', 'Loyer min', (v) => `${v} €`);
  push(t.maxRent, config.maxRent, 'maxRent', 'Loyer max', (v) => `${v} €`);
  push(t.minSurface, config.minSurface, 'minSurface', 'Surface min', (v) => `${v} m²`);
  push(t.keywords, config.keywords, 'keywords', 'Mots-clés');
  if (t.availableOnly && config.availableOnly) {
    out.push({ key: 'availableOnly', label: 'Disponibilité', value: 'Disponible uniquement' });
  }
  return out;
}

export function matchesFilters(housing: Candidate, config: SearchConfiguration): boolean {
  if (!config.enabled) return true;
  const t = config.enabledFilters;

  if (t.city && config.city && !norm(housing.city).includes(norm(config.city))) {
    return false;
  }

  if (t.region && config.region && !norm(housing.region).includes(norm(config.region))) {
    return false;
  }

  if (
    t.residence &&
    config.residence &&
    !norm(housing.residence).includes(norm(config.residence))
  ) {
    return false;
  }

  if (t.type && config.type && !norm(housing.type).includes(norm(config.type))) {
    return false;
  }

  if (t.minRent && config.minRent != null && housing.rent > 0 && housing.rent < config.minRent) {
    return false;
  }

  if (t.maxRent && config.maxRent != null && housing.rent > config.maxRent) {
    return false;
  }

  if (t.minSurface && config.minSurface != null) {
    const surface = housing.surfaceMax ?? housing.surfaceMin;
    if (surface != null && surface < config.minSurface) return false;
  }

  if (t.keywords && config.keywords) {
    const haystack = norm(
      [housing.residence, housing.city, housing.address, housing.rawLabel, housing.type].join(' '),
    );
    const needles = config.keywords
      .split(',')
      .map((k) => norm(k))
      .filter(Boolean);
    if (needles.length > 0 && !needles.some((n) => haystack.includes(n))) {
      return false;
    }
  }

  if (t.availableOnly && config.availableOnly && !housing.available) {
    return false;
  }

  return true;
}
