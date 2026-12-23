import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Save, Search, Send, X } from 'lucide-react';
import Layout from '../components/Layout';
import { ApiError, meApi } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { dateTime, euros } from '../lib/format';
import {
  HOUSING_CATEGORIES,
  type CityRef,
  type HousingCategory,
  type Places,
  type UserFilters,
  type UserNotification,
} from '../types';

export default function Alerts() {
  const { refresh: refreshSession } = useAuth();
  const [saved, setSaved] = useState<UserFilters | null>(null);
  const [draft, setDraft] = useState<UserFilters | null>(null);
  const [places, setPlaces] = useState<Places | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [history, setHistory] = useState<UserNotification[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void meApi.filters().then((r) => {
      setSaved(r.filters);
      setDraft(r.filters);
      setPreview(r.matchingNow);
    });
    void meApi.places().then(setPlaces);
    void meApi.notifications().then(setHistory);
  }, []);

  // Live count of matching listings while editing (debounced).
  useEffect(() => {
    if (!draft) return;
    const t = setTimeout(() => {
      meApi
        .preview(draft)
        .then((r) => setPreview(r.count))
        .catch(() => setPreview(null));
    }, 400);
    return () => clearTimeout(t);
  }, [draft]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);

  if (!draft) {
    return (
      <Layout>
        <p className="py-16 text-center text-gray-400">Chargement…</p>
      </Layout>
    );
  }

  const set = (patch: Partial<UserFilters>) => setDraft({ ...draft, ...patch });

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await meApi.saveFilters(draft);
      setSaved(r.filters);
      setDraft(r.filters);
      setMsg({
        ok: true,
        text:
          `Enregistré. ${r.matchingNow} logement(s) correspondent en ce moment.` +
          (r.sentNow ? ` ${r.sentNow} nouveau(x) envoyé(s) sur ton Telegram.` : ''),
      });
      void refreshSession();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Erreur à l’enregistrement' });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setMsg(null);
    try {
      await meApi.testNotification();
      setMsg({ ok: true, text: 'Message de test envoyé sur ton Telegram.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Échec de l’envoi' });
    }
  };

  const toggleType = (t: HousingCategory) =>
    set({ types: draft.types.includes(t) ? draft.types.filter((x) => x !== t) : [...draft.types, t] });

  const noPlace = draft.cities.length + draft.departments.length + draft.regions.length === 0;

  return (
    <Layout>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Mes alertes Telegram</h1>
          <p className="text-sm text-gray-500">
            Tu reçois un message dès qu’un logement correspondant se libère, avec le lien pour réserver.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void test()}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50"
        >
          <Send className="h-4 w-4" />
          Tester sur Telegram
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Où ?" hint="Un logement est envoyé s’il est dans UNE des villes, départements ou régions choisis. Rien de choisi = toute la France.">
            <Label>Villes (exactement ces communes)</Label>
            <CityPicker
              value={draft.cities}
              onChange={(cities) => set({ cities })}
            />
            <Label className="mt-4">Départements</Label>
            <PlacePicker
              options={places?.departments.map((d) => ({ ...d, label: `${d.code} — ${d.name}` })) ?? []}
              value={draft.departments}
              onChange={(departments) => set({ departments })}
              placeholder="Ajouter un département…"
            />
            <Label className="mt-4">Régions</Label>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(places?.regions ?? []).map((r) => {
                const on = draft.regions.some((x) => x.code === r.code);
                return (
                  <label key={r.code} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set({
                          regions: on
                            ? draft.regions.filter((x) => x.code !== r.code)
                            : [...draft.regions, { code: r.code, name: r.name }],
                        })
                      }
                    />
                    <span className="flex-1">{r.name}</span>
                    <span className="text-xs text-gray-400">{r.available}</span>
                  </label>
                );
              })}
            </div>
            {noPlace && <p className="mt-3 text-xs text-amber-700">Aucun lieu choisi : alertes pour toute la France.</p>}
          </Section>

          <Section title="Quoi ?">
            <Label>Types de logement (aucun = tous)</Label>
            <div className="flex flex-wrap gap-2">
              {HOUSING_CATEGORIES.map((t) => {
                const on = draft.types.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleType(t)}
                    aria-pressed={on}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${
                      on ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {on && <Check className="h-3.5 w-3.5" />}
                    {t}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <NumberField label="Loyer max (€/mois)" value={draft.maxRent} onChange={(maxRent) => set({ maxRent })} />
              <NumberField label="Surface min (m²)" value={draft.minSurface} onChange={(minSurface) => set({ minSurface })} />
              <label className="text-sm">
                <span className="mb-1 block text-gray-500">Mots-clés (au moins un)</span>
                <input
                  value={draft.keywords}
                  onChange={(e) => set({ keywords: e.target.value })}
                  placeholder="ex. campus, PMR"
                  className="w-full rounded border px-2 py-1.5"
                />
              </label>
            </div>
          </Section>

          <Section title="Quand me prévenir ?">
            <Toggle checked={draft.notifyNew} onChange={(notifyNew) => set({ notifyNew })} label="Nouveaux logements" />
            <Toggle
              checked={draft.notifyReappear}
              onChange={(notifyReappear) => set({ notifyReappear })}
              label="Logements de nouveau disponibles (annulations, libérations)"
            />
            <Toggle checked={draft.paused} onChange={(paused) => set({ paused })} label="Mettre toutes les alertes en pause" />
          </Section>
        </div>

        <div className="space-y-4">
          <div className="sticky top-4 rounded-lg border bg-white p-4">
            <p className="text-sm text-gray-500">Avec ces critères, en ce moment :</p>
            <p className="mt-1 text-3xl font-bold text-blue-600">{preview ?? '—'}</p>
            <p className="text-sm text-gray-500">logement(s) disponible(s)</p>
            <button
              type="button"
              disabled={!dirty || busy}
              onClick={() => void save()}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {busy ? 'Enregistrement…' : dirty ? 'Enregistrer' : 'Enregistré'}
            </button>
            {dirty && (
              <button type="button" onClick={() => setDraft(saved)} className="mt-2 w-full text-sm text-gray-500 hover:underline">
                Annuler les modifications
              </button>
            )}
            {msg && (
              <p className={`mt-3 rounded p-2 text-sm ${msg.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                {msg.text}
              </p>
            )}
          </div>

          <div className="rounded-lg border bg-white p-4">
            <h2 className="font-semibold">Dernières alertes reçues</h2>
            {history.length === 0 ? (
              <p className="mt-2 text-sm text-gray-400">Aucune pour l’instant.</p>
            ) : (
              <ul className="mt-2 divide-y text-sm">
                {history.slice(0, 15).map((n) => (
                  <li key={n.id} className="py-2">
                    <a href={n.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 hover:underline">
                      {n.housingType} · {n.residence}
                    </a>
                    <div className="text-xs text-gray-500">
                      {n.city} · {euros(n.rent)} · {dateTime(n.createdAt)}
                      {n.status === 'failed' && <span className="ml-1 text-red-600">(échec d’envoi)</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-white p-4">
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="mb-3 mt-0.5 text-xs text-gray-500">{hint}</p>}
      <div className={hint ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

function Label({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <p className={`mb-1.5 text-sm font-medium text-gray-700 ${className}`}>{children}</p>;
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-2.5 pr-1 text-sm text-blue-800">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Retirer ${label}`} className="rounded-full p-0.5 hover:bg-blue-100">
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function CityPicker({ value, onChange }: { value: CityRef[]; onChange: (v: CityRef[]) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<CityRef[]>([]);
  const [open, setOpen] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(() => {
      meApi
        .searchCities(q.trim())
        .then((r) => {
          if (id === seq.current) setResults(r);
        })
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const add = (c: CityRef) => {
    if (!value.some((v) => (v.code && v.code === c.code) || v.name === c.name)) onChange([...value, c]);
    setQ('');
    setResults([]);
    setOpen(false);
  };

  return (
    <div>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((c) => (
            <Chip
              key={c.code ?? c.name}
              label={c.departmentCode ? `${c.name} (${c.departmentCode})` : c.name}
              onRemove={() => onChange(value.filter((v) => v !== c))}
            />
          ))}
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Tape une ville : Paris, Lyon, Nantes…"
          aria-label="Ajouter une ville"
          className="w-full rounded border py-1.5 pl-8 pr-2"
        />
        {open && results.length > 0 && (
          <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded border bg-white shadow-lg">
            {results.map((c) => (
              <li key={c.code ?? c.name}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(c)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-blue-50"
                >
                  <span>{c.name}</span>
                  <span className="text-xs text-gray-400">{c.departmentCode}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface PlaceOption {
  code: string;
  name: string;
  label: string;
  available: number;
}

function PlacePicker({
  options,
  value,
  onChange,
  placeholder,
}: {
  options: PlaceOption[];
  value: Array<{ code: string; name: string }>;
  onChange: (v: Array<{ code: string; name: string }>) => void;
  placeholder: string;
}) {
  const [selected, setSelected] = useState('');
  const remaining = options.filter((o) => !value.some((v) => v.code === o.code));
  const add = () => {
    const o = options.find((x) => x.code === selected);
    if (o) onChange([...value, { code: o.code, name: o.name }]);
    setSelected('');
  };
  return (
    <div>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((d) => (
            <Chip key={d.code} label={`${d.name} (${d.code})`} onRemove={() => onChange(value.filter((v) => v.code !== d.code))} />
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          aria-label={placeholder}
          className="min-w-0 flex-1 rounded border px-2 py-1.5 text-sm"
        >
          <option value="">{placeholder}</option>
          {remaining.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
              {o.available > 0 ? ` (${o.available} dispo)` : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!selected}
          onClick={add}
          className="inline-flex items-center gap-1 rounded border px-3 text-sm hover:bg-gray-50 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
          Ajouter
        </button>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <label className="text-sm">
      <span className="mb-1 block text-gray-500">{label}</span>
      <input
        type="number"
        min={0}
        inputMode="numeric"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
        placeholder="—"
        className="w-full rounded border px-2 py-1.5"
      />
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-1.5 text-sm">
      <input type="checkbox" className="h-4 w-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
