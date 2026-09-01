export function euros(value: number | null | undefined): string {
  if (value == null) return '—';
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`;
}

export function surface(min: number | null, max: number | null): string {
  if (min == null && max == null) return '—';
  if (min != null && max != null && max !== min) return `${min}–${max} m²`;
  return `${min ?? max} m²`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function timeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { timeStyle: 'short' });
}

export function relativeFromNow(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffMs = new Date(iso).getTime() - Date.now();
  const mins = Math.round(diffMs / 60000);
  if (Math.abs(mins) < 1) return "à l'instant";
  if (mins > 0) return `dans ${mins} min`;
  return `il y a ${-mins} min`;
}

export const STATUS_LABEL: Record<string, string> = {
  available: 'Disponible',
  unavailable: 'Indisponible',
  disappeared: 'Retiré',
};
