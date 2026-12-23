import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bell, CalendarPlus, Home, RefreshCw, SlidersHorizontal } from 'lucide-react';
import Layout from '../components/Layout';
import StatCard from '../components/StatCard';
import Filters from '../components/Filters';
import HousingCard from '../components/HousingCard';
import ApiErrorBanner from '../components/ApiErrorBanner';
import { useDashboardData } from '../hooks/useDashboardData';
import { useAuth } from '../hooks/useAuth';
import {
  EMPTY_FILTERS,
  distinctValues,
  filterHousings,
  isAvailableToday,
  sortHousings,
  type ClientFilters,
  type HousingTab,
  type SortKey,
} from '../lib/filtering';
import { dateTime, relativeFromNow } from '../lib/format';

const TABS: Array<{ key: HousingTab; label: string }> = [
  { key: 'mine', label: 'Pour moi' },
  { key: 'today', label: 'Disponibles aujourd’hui' },
  { key: 'available', label: 'Tous les disponibles' },
  { key: 'all', label: 'Historique' },
];

export default function Dashboard() {
  const { user } = useAuth();
  const { housings, status, loading, apiError, refresh } = useDashboardData();
  const [filters, setFilters] = useState<ClientFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortKey>('recent');

  const { cities, types } = useMemo(() => distinctValues(housings), [housings]);
  const visible = useMemo(() => sortHousings(filterHousings(housings, filters), sort), [housings, filters, sort]);
  const counts = useMemo(
    () => ({
      mine: housings.filter((h) => h.status === 'available' && h.matches).length,
      today: housings.filter((h) => isAvailableToday(h)).length,
      available: housings.filter((h) => h.status === 'available').length,
      all: housings.length,
    }),
    [housings],
  );

  const mon = status?.monitoring;
  const f = user?.filters;

  return (
    <Layout>
      {apiError && <ApiErrorBanner message={apiError} />}

      {user && !user.telegramLinked && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Ton Telegram n’est plus relié (bot bloqué ?) : tu ne reçois plus d’alertes. Ouvre le bot et appuie sur
            « Partager mon numéro ».
          </p>
        </div>
      )}
      {f?.paused && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Tes alertes Telegram sont en pause.{' '}
          <Link to="/alertes" className="font-medium underline">
            Les réactiver
          </Link>
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4">
        <div>
          <p className="flex items-center gap-2 font-semibold">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                !mon ? 'bg-gray-300' : mon.healthy ? 'bg-green-500' : 'bg-amber-500'
              }`}
            />
            {mon?.running ? 'Scan en cours…' : mon?.healthy === false ? 'Le site du CROUS ne répond pas' : 'Surveillance active'}
            {mon?.scraperMode === 'mock' && (
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">simulation</span>
            )}
          </p>
          <p className="mt-1 text-sm text-gray-500">
            Dernière vérification réussie : {dateTime(mon?.lastSuccessAt)} · prochaine {relativeFromNow(mon?.nextRunAt)} ·
            toutes les {mon?.intervalMinutes ?? '—'} min
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium hover:bg-gray-200"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Pour moi, maintenant" value={counts.mine} accent="text-blue-600" icon={<Bell className="h-7 w-7" />} />
        <StatCard label="Disponibles aujourd’hui" value={counts.today} accent="text-purple-600" icon={<CalendarPlus className="h-7 w-7" />} />
        <StatCard label="Disponibles en France" value={status?.housing.available ?? '—'} icon={<Home className="h-7 w-7" />} />
        <StatCard label="Suivis au total" value={status?.housing.total ?? '—'} />
      </div>

      {user && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <SlidersHorizontal className="h-4 w-4 text-gray-400" />
          <span className="text-gray-500">Mes alertes :</span>
          <AlertSummary />
          <Link to="/alertes" className="text-xs font-medium text-blue-600 hover:underline">
            modifier
          </Link>
        </div>
      )}

      <div className="mb-4 flex gap-1 overflow-x-auto border-b text-sm">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilters({ ...filters, tab: tab.key })}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 font-medium ${
              filters.tab === tab.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label} <span className="text-xs text-gray-400">({counts[tab.key]})</span>
          </button>
        ))}
      </div>

      <div className="mb-4">
        <Filters filters={filters} onChange={setFilters} sort={sort} onSortChange={setSort} cities={cities} types={types} />
      </div>

      {loading ? (
        <p className="py-16 text-center text-gray-400">Chargement…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-lg border bg-white py-16 text-center text-gray-500">
          {filters.tab === 'mine' ? (
            <>
              <p>Aucun logement disponible ne correspond à tes alertes pour l’instant.</p>
              <p className="mt-1 text-sm text-gray-400">Tu seras prévenu(e) sur Telegram dès qu’il y en a un.</p>
            </>
          ) : (
            <p>Aucun logement à afficher.</p>
          )}
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-500">{visible.length} logement(s)</p>
          <div className="grid gap-3">
            {visible.slice(0, 300).map((h) => (
              <HousingCard key={h.id} housing={h} />
            ))}
          </div>
          {visible.length > 300 && (
            <p className="mt-3 text-center text-sm text-gray-400">Affine la recherche pour voir les autres.</p>
          )}
        </>
      )}
    </Layout>
  );
}

function AlertSummary() {
  const { user } = useAuth();
  const f = user?.filters;
  if (!f) return null;
  const places = [...f.cities.map((c) => c.name), ...f.departments.map((d) => d.name), ...f.regions.map((r) => r.name)];
  const chips = [
    places.length > 0 ? places.join(', ') : 'Toute la France',
    f.types.length > 0 ? f.types.join(', ') : null,
    f.maxRent != null ? `≤ ${f.maxRent} €` : null,
    f.minSurface != null ? `≥ ${f.minSurface} m²` : null,
  ].filter(Boolean) as string[];
  return (
    <>
      {chips.map((c) => (
        <span key={c} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">
          {c}
        </span>
      ))}
    </>
  );
}
