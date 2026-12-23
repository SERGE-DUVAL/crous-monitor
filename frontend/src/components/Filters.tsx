import type { ClientFilters, SortKey } from '../lib/filtering';

interface Props {
  filters: ClientFilters;
  onChange: (next: ClientFilters) => void;
  sort: SortKey;
  onSortChange: (next: SortKey) => void;
  cities: string[];
  types: string[];
}

export default function Filters({
  filters,
  onChange,
  sort,
  onSortChange,
  cities,
  types,
}: Props) {
  const set = (patch: Partial<ClientFilters>) => onChange({ ...filters, ...patch });

  return (
    <div className="grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-sm">
        <span className="mb-1 block text-gray-500">Recherche</span>
        <input
          type="search"
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
          placeholder="résidence, ville, région…"
          className="w-full rounded border px-2 py-1.5"
        />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-gray-500">Ville</span>
        <input
          list="cities"
          value={filters.city}
          onChange={(e) => set({ city: e.target.value })}
          className="w-full rounded border px-2 py-1.5"
        />
        <datalist id="cities">
          {cities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-gray-500">Type</span>
        <select
          value={filters.type}
          onChange={(e) => set({ type: e.target.value })}
          className="w-full rounded border px-2 py-1.5"
        >
          <option value="">Tous</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-gray-500">Loyer max (€)</span>
        <input
          type="number"
          min={0}
          value={filters.maxRent ?? ''}
          onChange={(e) => set({ maxRent: e.target.value ? Number(e.target.value) : null })}
          className="w-full rounded border px-2 py-1.5"
        />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-gray-500">Tri</span>
        <select
          value={sort}
          onChange={(e) => onSortChange(e.target.value as SortKey)}
          className="w-full rounded border px-2 py-1.5"
        >
          <option value="recent">Plus récents</option>
          <option value="rent_asc">Loyer croissant</option>
          <option value="rent_desc">Loyer décroissant</option>
          <option value="city">Ville</option>
        </select>
      </label>
    </div>
  );
}
