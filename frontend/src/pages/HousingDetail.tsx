import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BellRing, ExternalLink, MapPin } from 'lucide-react';
import Layout from '../components/Layout';
import StatusBadge from '../components/StatusBadge';
import { ApiError, housingApi } from '../lib/api';
import { dateTime, euros, surface } from '../lib/format';
import type { Housing } from '../types';

const OCCUPATION_LABEL: Record<string, string> = {
  alone: 'Seul(e)',
  couple: 'En couple',
  house_sharing: 'Colocation',
  unknown: '—',
};

export default function HousingDetail() {
  const { id } = useParams<{ id: string }>();
  const [housing, setHousing] = useState<Housing | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'notfound' | 'error'>('loading');
  const [imageOk, setImageOk] = useState(true);

  useEffect(() => {
    if (!id) return;
    housingApi
      .get(Number(id))
      .then((h) => {
        setHousing(h);
        setState('ok');
      })
      .catch((err) => setState(err instanceof ApiError && err.status === 404 ? 'notfound' : 'error'));
  }, [id]);

  return (
    <Layout>
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
        <ArrowLeft className="h-4 w-4" />
        Retour aux logements
      </Link>

      {state === 'loading' && <p className="py-16 text-center text-gray-400">Chargement…</p>}
      {state === 'notfound' && (
        <p className="rounded-lg border bg-white py-16 text-center text-gray-500">Logement introuvable.</p>
      )}
      {state === 'error' && (
        <p className="rounded-lg border border-red-200 bg-red-50 py-16 text-center text-red-700">
          Erreur lors du chargement du logement.
        </p>
      )}

      {state === 'ok' && housing && (
        <div className="overflow-hidden rounded-lg border bg-white">
          <div className="bg-blue-700 p-6 text-white">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{housing.residence}</h1>
              <StatusBadge status={housing.status} />
              {housing.matches && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-xs">
                  <BellRing className="h-3 w-3" /> Correspond à mes alertes
                </span>
              )}
            </div>
            <p className="mt-2 flex items-center gap-1 text-blue-100">
              <MapPin className="h-4 w-4" />
              {housing.address}
            </p>
          </div>

          {housing.imageUrl && imageOk && (
            <img
              src={housing.imageUrl}
              alt=""
              loading="lazy"
              onError={() => setImageOk(false)}
              className="max-h-72 w-full object-cover"
            />
          )}

          <div className="grid gap-6 p-6 sm:grid-cols-2">
            <dl className="space-y-2 text-sm">
              <Row label="Type" value={housing.type} />
              <Row label="Libellé CROUS" value={housing.rawLabel || '—'} />
              <Row label="Ville" value={housing.city} />
              <Row
                label="Département"
                value={housing.departmentName ? `${housing.departmentName} (${housing.departmentCode})` : '—'}
              />
              <Row label="Région" value={housing.regionName ?? '—'} />
              <Row label="CROUS" value={housing.crous ?? '—'} />
              <Row label="Surface" value={surface(housing.surfaceMin, housing.surfaceMax)} />
              <Row label="Occupation" value={OCCUPATION_LABEL[housing.occupationMode] ?? '—'} />
            </dl>
            <dl className="space-y-2 text-sm">
              <Row label="Loyer mensuel" value={<span className="text-lg font-bold text-green-700">{euros(housing.rent)}</span>} />
              <Row label="Frais de réservation" value={euros(housing.bookingFee)} />
              <Row label="Charges" value={housing.charges != null ? euros(housing.charges) : 'non communiquées'} />
              <Row label="Disponible depuis" value={dateTime(housing.lastAvailableAt)} />
              <Row label="Première détection" value={dateTime(housing.firstSeenAt)} />
              <Row label="Dernière vérification" value={dateTime(housing.lastSeenAt)} />
            </dl>
          </div>

          <div className="flex flex-wrap gap-3 border-t p-6">
            <a
              href={housing.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 font-medium text-white hover:bg-blue-700"
            >
              <ExternalLink className="h-4 w-4" />
              Réserver sur le site du CROUS
            </a>
            {housing.lat != null && housing.lon != null && (
              <a
                href={`https://www.openstreetmap.org/?mlat=${housing.lat}&mlon=${housing.lon}#map=16/${housing.lat}/${housing.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border px-5 py-2.5 font-medium hover:bg-gray-50"
              >
                <MapPin className="h-4 w-4" />
                Voir sur la carte
              </a>
            )}
          </div>
        </div>
      )}
    </Layout>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
