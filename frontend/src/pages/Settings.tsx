import { useEffect, useState } from 'react';
import { Save, KeyRound } from 'lucide-react';
import Layout from '../components/Layout';
import { ApiError, configApi, getAdminToken, setAdminToken } from '../lib/api';
import type { FilterToggles, SearchConfig } from '../types';

type FormState = Pick<
  SearchConfig,
  | 'enabled'
  | 'city'
  | 'region'
  | 'residence'
  | 'type'
  | 'minRent'
  | 'maxRent'
  | 'minSurface'
  | 'keywords'
  | 'availableOnly'
> & { enabledFilters: FilterToggles };

const TEXT_FIELDS: Array<{ key: keyof FilterToggles; label: string; placeholder: string }> = [
  { key: 'city', label: 'Ville', placeholder: 'Paris, Lyon, Toulouse…' },
  { key: 'region', label: 'Région / académie CROUS', placeholder: 'Versailles, Créteil…' },
  { key: 'residence', label: 'Résidence', placeholder: 'Jean Zay…' },
  { key: 'type', label: 'Type', placeholder: 'T1, Studio, Chambre…' },
  { key: 'keywords', label: 'Mots-clés (séparés par des virgules)', placeholder: 'centre, meublé…' },
];

const NUM_FIELDS: Array<{ key: keyof FilterToggles; label: string }> = [
  { key: 'minRent', label: 'Loyer minimum (€)' },
  { key: 'maxRent', label: 'Loyer maximum (€)' },
  { key: 'minSurface', label: 'Surface minimum (m²)' },
];

export default function Settings() {
  const [form, setForm] = useState<FormState | null>(null);
  const [token, setToken] = useState(getAdminToken());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    configApi
      .get()
      .then((res) => setForm(res.config))
      .catch(() => setMessage({ ok: false, text: 'Impossible de charger la configuration.' }));
  }, []);

  const patch = (p: Partial<FormState>) => setForm((f) => (f ? { ...f, ...p } : f));
  const toggle = (key: keyof FilterToggles) =>
    setForm((f) =>
      f ? { ...f, enabledFilters: { ...f.enabledFilters, [key]: !f.enabledFilters[key] } } : f,
    );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setAdminToken(token.trim());
    setSaving(true);
    setMessage(null);
    try {
      const res = await configApi.update(form);
      setForm(res.config);
      setMessage({ ok: true, text: 'Configuration enregistrée.' });
    } catch (err) {
      setMessage({
        ok: false,
        text:
          err instanceof ApiError && err.status === 401
            ? 'Jeton administrateur invalide ou manquant.'
            : err instanceof ApiError
              ? err.message
              : 'Échec de l’enregistrement.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!form) {
    return (
      <Layout>
        <p className="py-16 text-center text-gray-400">Chargement…</p>
      </Layout>
    );
  }

  return (
    <Layout>
      <h1 className="mb-1 text-2xl font-bold">Paramètres</h1>
      <p className="mb-6 text-sm text-gray-500">
        Les critères ci-dessous déclenchent les notifications. Chaque critère peut être activé
        ou désactivé individuellement.
      </p>

      <form onSubmit={save} className="space-y-6">
        {message && (
          <div
            className={`rounded-lg p-3 text-sm ${
              message.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}
          >
            {message.text}
          </div>
        )}

        <section className="rounded-lg border bg-white p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <KeyRound className="h-4 w-4" />
            Jeton administrateur
          </h2>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="API_SECRET du backend"
            className="w-full rounded border px-3 py-2 text-sm"
            autoComplete="off"
          />
          <p className="mt-1 text-xs text-gray-400">
            Nécessaire pour enregistrer les critères et lancer un scan manuel. Stocké
            uniquement dans ce navigateur.
          </p>
        </section>

        <section className="rounded-lg border bg-white p-4">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
              className="h-4 w-4"
            />
            Activer le filtrage des notifications
          </label>
          <p className="mt-1 text-xs text-gray-400">
            Désactivé : chaque nouveau logement déclenche une notification.
          </p>
        </section>

        <section className="space-y-3 rounded-lg border bg-white p-4">
          <h2 className="font-semibold">Critères</h2>

          {TEXT_FIELDS.map((field) => (
            <FilterRow
              key={field.key}
              label={field.label}
              enabled={form.enabledFilters[field.key]}
              onToggle={() => toggle(field.key)}
            >
              <input
                type="text"
                value={(form[field.key as keyof FormState] as string | null) ?? ''}
                onChange={(e) =>
                  patch({ [field.key]: e.target.value || null } as Partial<FormState>)
                }
                placeholder={field.placeholder}
                className="w-full rounded border px-2 py-1.5 text-sm"
              />
            </FilterRow>
          ))}

          {NUM_FIELDS.map((field) => (
            <FilterRow
              key={field.key}
              label={field.label}
              enabled={form.enabledFilters[field.key]}
              onToggle={() => toggle(field.key)}
            >
              <input
                type="number"
                min={0}
                value={(form[field.key as keyof FormState] as number | null) ?? ''}
                onChange={(e) =>
                  patch({
                    [field.key]: e.target.value ? Number(e.target.value) : null,
                  } as Partial<FormState>)
                }
                className="w-full rounded border px-2 py-1.5 text-sm"
              />
            </FilterRow>
          ))}

          <FilterRow
            label="Logements disponibles uniquement"
            enabled={form.enabledFilters.availableOnly}
            onToggle={() => toggle('availableOnly')}
          >
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                checked={form.availableOnly}
                onChange={(e) => patch({ availableOnly: e.target.checked })}
                className="h-4 w-4"
              />
              Ignorer les logements marqués indisponibles
            </label>
          </FilterRow>
        </section>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </form>
    </Layout>
  );
}

function FilterRow({
  label,
  enabled,
  onToggle,
  children,
}: {
  label: string;
  enabled: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={`grid gap-2 sm:grid-cols-[1fr_2fr] sm:items-center ${enabled ? '' : 'opacity-50'}`}>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={onToggle} className="h-4 w-4" />
        {label}
      </label>
      {children}
    </div>
  );
}
