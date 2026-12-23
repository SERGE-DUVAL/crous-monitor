export function euros(value: number | null | undefined): string {
  if (value == null) return '—';
  if (value === 0) return 'n.c.';
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`;
}

export function surface(min: number | null, max: number | null): string {
  if (min == null && max == null) return '—';
  if (min != null && max != null && max !== min) return `${min}–${max} m²`;
  return `${min ?? max} m²`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export function timeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { timeStyle: 'short' });
}

export function relativeFromNow(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '—';
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (Math.abs(mins) < 1) return 'à l’instant';
  const abs = Math.abs(mins);
  const label = abs < 60 ? `${abs} min` : abs < 1440 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} j`;
  return mins > 0 ? `dans ${label}` : `il y a ${label}`;
}

export function place(h: { city: string; departmentCode: string | null }): string {
  return h.departmentCode ? `${h.city} (${h.departmentCode})` : h.city;
}

export const STATUS_LABEL: Record<string, string> = {
  available: 'Disponible',
  unavailable: 'Indisponible',
  disappeared: 'Retiré',
};
