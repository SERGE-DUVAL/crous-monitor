import { Link } from 'react-router-dom';
import { BellRing, CalendarClock, MapPin, Ruler } from 'lucide-react';
import type { Housing } from '../types';
import { dateTime, euros, place, surface } from '../lib/format';
import StatusBadge from './StatusBadge';
import { availableSince, isAvailableToday } from '../lib/filtering';

export default function HousingCard({ housing }: { housing: Housing }) {
  return (
    <Link
      to={`/logement/${housing.id}`}
      className="block rounded-lg border bg-white p-4 transition hover:border-blue-300 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold">{housing.residence}</h3>
            {isAvailableToday(housing) && (
              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-700">
                {housing.availabilityEpisode > 1 ? 'De retour' : 'Nouveau'}
              </span>
            )}
            {housing.matches && housing.status === 'available' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                <BellRing className="h-3 w-3" />
                Mes alertes
              </span>
            )}
            <StatusBadge status={housing.status} />
          </div>
          <p className="mt-1 flex items-center gap-1 text-sm text-gray-500">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {place(housing)}
              {housing.regionName ? ` · ${housing.regionName}` : ''}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
            <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">{housing.type}</span>
            <span className="flex items-center gap-1">
              <Ruler className="h-3.5 w-3.5" />
              {surface(housing.surfaceMin, housing.surfaceMax)}
            </span>
            <span className="flex items-center gap-1 text-gray-400">
              <CalendarClock className="h-3.5 w-3.5" />
              {dateTime(availableSince(housing))}
            </span>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-bold text-green-700">{euros(housing.rent)}</div>
          <div className="text-xs text-gray-400">/ mois</div>
        </div>
      </div>
    </Link>
  );
}
