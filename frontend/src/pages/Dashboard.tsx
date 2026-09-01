import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Home, CalendarPlus, Bell, PlayCircle, SlidersHorizontal } from 'lucide-react';
import Layout from '../components/Layout';
import StatCard from '../components/StatCard';
import Filters from '../components/Filters';
import HousingCard from '../components/HousingCard';
import ApiErrorBanner from '../components/ApiErrorBanner';
import NotificationButton from '../components/NotificationButton';
import { useDashboardData } from '../hooks/useDashboardData';
import { ApiError, getAdminToken, monitoringApi } from '../lib/api';
import {
  EMPTY_FILTERS,
  distinctValues,
  filterHousings,
  sortHousings,
  type ClientFilters,
  type SortKey,
} from '../lib/filtering';
import { dateTime, relativeFromNow, timeOnly } from '../lib/format';

export default function Dashboard() {
  const { housings, status, config, loading, apiError, refresh } = useDashboardData();
  const [filters, setFilters] = useState<ClientFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortKey>('recent');
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const { cities, types } = useMemo(() => distinctValues(housings), [housings]);
  const visible = useMemo(
    () => sortHousings(filterHousings(housings, filters), sort),
    [housings, filters, sort],
  );

  const mon = status?.monitoring;
  const counts = status?.housing;

  const runScan = async () => {
    setScanMsg(null);
    if (!getAdminToken()) {
      setScanMsg('Renseignez le jeton administrateur dans les Paramètres pour lancer un scan.');
      return;
    }
    setScanning(true);
    try {
      const run = await monitoringApi.run();
      setScanMsg(
        `Scan terminé : ${run.housingsFound} logements, ${run.newHousings} nouveaux, ` +
          `${run.notificationsSent} notification(s).`,
      );
      await refresh();
    } catch (err) {
      setScanMsg(
        err instanceof ApiError
          ? err.status === 401
            ? 'Jeton administrateur invalide.'
            : err.message
          : 'Échec du scan',
      );
    } finally {
      setScanning(false);
    }
  };

  return (
    <Layout>
      {apiError && <ApiErrorBanner message={apiError} />}

      <div className="mb-6 rounded-lg border bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold">
              {mon?.running ? (
                <span className="text-green-600">🟢 Scan en cours…</span>
              ) : mon?.lastError ? (
                <span className="text-amber-600">🟠 Surveillance active (dernière erreur)</span>
              ) : (
                <span className="text-green-600">🟢 Surveillance active</span>
              )}
              {mon?.scraperMode === 'mock' && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                  mode simulation
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-gray-500">
              Dernière vérification : <strong>{dateTime(mon?.lastRunAt)}</strong>
              {mon?.lastDurationMs != null && ` (${(mon.lastDurationMs / 1000).toFixed(1)}s)`}
              {' · '}Prochaine : {timeOnly(mon?.nextRunAt)} ({relativeFromNow(mon?.nextRunAt)})
              {' · '}Intervalle : {mon?.intervalMinutes ?? '—'} min
            </p>
            {mon?.lastError && (
              <p className="mt-1 text-sm text-amber-700">Dernière erreur : {mon.lastError}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium hover:bg-gray-200"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
            <button
              type="button"
              onClick={() => void runScan()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <PlayCircle className={`h-4 w-4 ${scanning ? 'animate-pulse' : ''}`} />
              Scan maintenant
            </button>
            <NotificationButton />
          </div>
        </div>
        {scanMsg && <p className="mt-3 text-sm text-gray-600">{scanMsg}</p>}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Logements disponibles"
          value={counts?.available ?? '—'}
          accent="text-blue-600"
          icon={<Home className="h-7 w-7" />}
        />
        <StatCard
          label="Nouveaux aujourd'hui"
          value={counts?.newToday ?? '—'}
          accent="text-purple-600"
          icon={<CalendarPlus className="h-7 w-7" />}
        />
        <StatCard label="Suivis au total" value={counts?.total ?? '—'} />
        <StatCard
          label="Notifications"
          value={
            status?.notifications.pushConfigured
              ? `${status.notifications.subscriptions} abonné(s)`
              : 'désactivées'
          }
          icon={<Bell className="h-7 w-7" />}
        />
      </div>

      {config && config.activeFilters.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <SlidersHorizontal className="h-4 w-4 text-gray-400" />
          <span className="text-gray-500">Filtres actifs :</span>
          {config.activeFilters.map((f) => (
            <span
              key={f.key}
              className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700"
            >
              {f.label} : {f.value}
            </span>
          ))}
          <Link to="/settings" className="text-xs text-blue-600 hover:underline">
            modifier
          </Link>
        </div>
      )}

      <div className="mb-4 flex gap-1 border-b text-sm">
        {(['available', 'new', 'all'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilters({ ...filters, tab })}
            className={`-mb-px border-b-2 px-3 py-2 font-medium ${
              filters.tab === tab
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab === 'available' ? 'Disponibles' : tab === 'new' ? "Nouveaux aujourd'hui" : 'Tous'}
          </button>
        ))}
      </div>

      <div className="mb-4">
        <Filters
          filters={filters}
          onChange={setFilters}
          sort={sort}
          onSortChange={setSort}
          cities={cities}
          types={types}
        />
      </div>

      {loading ? (
        <p className="py-16 text-center text-gray-400">Chargement…</p>
      ) : visible.length === 0 ? (
        <p className="rounded-lg border bg-white py-16 text-center text-gray-400">
          Aucun logement à afficher.
        </p>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-500">{visible.length} logement(s)</p>
          <div className="grid gap-3">
            {visible.map((h) => (
              <HousingCard key={h.id} housing={h} />
            ))}
          </div>
        </>
      )}
    </Layout>
  );
}
