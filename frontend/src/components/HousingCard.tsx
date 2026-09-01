import { Link } from 'react-router-dom';
import { MapPin, Ruler, CalendarClock } from 'lucide-react';
import type { Housing } from '../types';
import { euros, surface, dateTime } from '../lib/format';
import StatusBadge from './StatusBadge';
import { isNewToday } from '../lib/filtering';

export default function HousingCard({ housing }: { housing: Housing }) {
  return (
    <Link
      to={`/housing/${housing.id}`}
      className="block rounded-lg border bg-white p-4 transition hover:border-blue-300 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold">{housing.residence}</h3>
            {isNewToday(housing) && (
              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-700">
                Nouveau
              </span>
            )}
            <StatusBadge status={housing.status} />
          </div>
          <p className="mt-1 flex items-center gap-1 text-sm text-gray-500">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {housing.city}
              {housing.region ? ` · ${housing.region}` : ''}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
            <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
              {housing.type}
            </span>
            <span className="flex items-center gap-1">
              <Ruler className="h-3.5 w-3.5" />
              {surface(housing.surfaceMin, housing.surfaceMax)}
            </span>
            <span className="flex items-center gap-1 text-gray-400">
              <CalendarClock className="h-3.5 w-3.5" />
              {dateTime(housing.firstSeenAt)}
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
