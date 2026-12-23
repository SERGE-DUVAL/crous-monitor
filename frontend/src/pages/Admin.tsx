import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  Link2Off,
  Lock,
  LogOut,
  Megaphone,
  Play,
  Send,
  Shield,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { ApiError, adminApi } from '../lib/api';
import { dateTime, relativeFromNow } from '../lib/format';
import type { AdminStatus, AdminUser, InviteInfo } from '../types';

type Flash = { ok: boolean; text: string } | null;

const errText = (err: unknown) => (err instanceof ApiError ? err.message : 'Erreur inattendue');

export default function Admin() {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    adminApi
      .me()
      .then(() => setAuthed(true))
      .catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    document.title = 'Administration — CROUS Monitor';
  }, []);

  if (authed === null) return <p className="py-24 text-center text-gray-400">Chargement…</p>;
  if (!authed) return <AdminLogin onDone={() => setAuthed(true)} />;
  return <AdminPanel onLogout={() => setAuthed(false)} />;
}

function AdminLogin({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi.login(password);
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-900 p-4">
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center gap-2 text-lg font-bold">
          <Lock className="h-5 w-5" />
          Administration
        </div>
        <label className="text-sm">
          <span className="mb-1 block text-gray-500">Mot de passe administrateur</span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded border px-3 py-2"
          />
        </label>
        {error && <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy || !password}
          className="mt-4 w-full rounded-lg bg-gray-900 py-2.5 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          {busy ? 'Vérification…' : 'Entrer'}
        </button>
      </form>
    </div>
  );
}

function AdminPanel({ onLogout }: { onLogout: () => void }) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [flash, setFlash] = useState<Flash>(null);

  const load = useCallback(async () => {
    try {
      const [s, u] = await Promise.all([adminApi.status(), adminApi.users()]);
      setStatus(s);
      setUsers(u.users);
      setInvite(u.invite);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onLogout();
      else setFlash({ ok: false, text: errText(err) });
    }
  }, [onLogout]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async <T,>(fn: () => Promise<T>, success: string | ((result: T) => string)) => {
    setFlash(null);
    try {
      const result = await fn();
      setFlash({ ok: true, text: typeof success === 'function' ? success(result) : success });
      await load();
    } catch (err) {
      setFlash({ ok: false, text: errText(err) });
    }
  };

  const logout = async () => {
    await adminApi.logout().catch(() => undefined);
    onLogout();
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="bg-gray-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <span className="flex items-center gap-2 font-bold">
            <Shield className="h-5 w-5" />
            CROUS Monitor — Administration
          </span>
          <button type="button" onClick={() => void logout()} className="flex items-center gap-1.5 text-sm text-gray-300 hover:text-white">
            <LogOut className="h-4 w-4" />
            Déconnexion
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {flash && (
          <p
            role="status"
            className={`rounded-lg p-3 text-sm ${flash.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}
          >
            {flash.text}
          </p>
        )}

        {status && <StatusPanel status={status} onScan={() => act(() => adminApi.scan(), 'Scan terminé.')} />}

        <AddUser onAdded={(name) => act(async () => undefined, `${name} peut maintenant se connecter.`)} />

        {invite && <InviteText invite={invite} />}

        <UsersTable users={users} act={act} />

        <Broadcast
          disabled={!status?.telegram.configured}
          onSend={(message) =>
            act(
              () => adminApi.broadcast(message),
              (r) => `Message envoyé à ${r.delivered}/${r.recipients} personne(s).`,
            )
          }
        />
      </main>
    </div>
  );
}

function StatusPanel({ status, onScan }: { status: AdminStatus; onScan: () => Promise<void> }) {
  const [scanning, setScanning] = useState(false);
  const m = status.monitoring;
  const t = status.telegram;
  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <div className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Surveillance</h2>
        <Line ok={m.healthy} label={m.healthy ? 'Fonctionne' : `${m.consecutiveErrors} échec(s) consécutif(s)`} />
        {m.lastError && <p className="mt-1 break-words text-xs text-red-600">{m.lastError}</p>}
        <p className="mt-2 text-sm text-gray-500">
          Mode {m.scraperMode === 'live' ? 'réel' : 'simulation'} · toutes les {m.intervalMinutes} min
          <br />
          Dernier succès : {dateTime(m.lastSuccessAt)}
          <br />
          Prochain scan : {relativeFromNow(m.nextRunAt)}
        </p>
        <button
          type="button"
          disabled={scanning || m.running}
          onClick={async () => {
            setScanning(true);
            await onScan();
            setScanning(false);
          }}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Play className="h-4 w-4" />
          {scanning || m.running ? 'Scan en cours…' : 'Scanner maintenant'}
        </button>
      </div>

      <div className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Bot Telegram</h2>
        {!t.configured ? (
          <p className="text-sm text-amber-700">
            Non configuré : crée un bot avec @BotFather puis mets son jeton dans <code>TELEGRAM_BOT_TOKEN</code>.
          </p>
        ) : (
          <>
            <Line ok={t.polling && !t.lastError} label={t.polling ? 'Connecté' : 'Déconnecté'} />
            {t.url && (
              <a href={t.url} target="_blank" rel="noopener noreferrer" className="mt-1 block text-sm text-blue-600 hover:underline">
                @{t.username}
              </a>
            )}
            {t.lastError && <p className="mt-1 break-words text-xs text-red-600">{t.lastError}</p>}
          </>
        )}
        <p className="mt-2 text-sm text-gray-500">
          Alertes envoyées (24 h) : {status.notifications.sentLast24h}
          <br />
          En file d’attente : {status.notifications.queue}
        </p>
      </div>

      <div className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Chiffres</h2>
        <p className="text-sm text-gray-600">
          Utilisateurs : {status.users.active} actif(s) / {status.users.total} · {status.users.linked} relié(s) à Telegram
          <br />
          Logements disponibles : {status.housing.available} / {status.housing.total} suivis
          <br />
          Disponibles aujourd’hui : {status.housing.availableToday}
          <br />
          Scans en échec (24 h) : {status.notifications.failedRunsLast24h}
        </p>
      </div>

      {status.recentRuns.length > 0 && (
        <div className="overflow-x-auto rounded-lg border bg-white p-4 lg:col-span-3">
          <h2 className="mb-2 font-semibold">Derniers scans</h2>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-gray-500">
              <tr>
                <th className="py-1 pr-3">Début</th>
                <th className="pr-3">État</th>
                <th className="pr-3">Trouvés</th>
                <th className="pr-3">Nouveaux</th>
                <th className="pr-3">Revenus</th>
                <th className="pr-3">Retirés</th>
                <th className="pr-3">Messages</th>
                <th>Durée</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {status.recentRuns.slice(0, 8).map((r) => (
                <tr key={r.id}>
                  <td className="py-1 pr-3">{dateTime(r.startedAt)}</td>
                  <td className="pr-3">
                    {r.status === 'completed' ? '✓' : r.status === 'running' ? '…' : <span title={r.error ?? ''} className="text-red-600">échec</span>}
                  </td>
                  <td className="pr-3">{r.housingsFound}</td>
                  <td className="pr-3">{r.newHousings}</td>
                  <td className="pr-3">{r.reappearedHousings}</td>
                  <td className="pr-3">{r.disappearedHousings}</td>
                  <td className="pr-3">{r.notificationsSent}</td>
                  <td>{r.durationMs != null ? `${(r.durationMs / 1000).toFixed(1)} s` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Line({ ok, label }: { ok: boolean; label: string }) {
  return (
    <p className={`flex items-center gap-1.5 text-sm font-medium ${ok ? 'text-green-700' : 'text-red-700'}`}>
      {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
      {label}
    </p>
  );
}

function AddUser({ onAdded }: { onAdded: (name: string) => Promise<void> }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi.addUser(phone, name.trim());
      const who = name.trim() || phone;
      setPhone('');
      setName('');
      await onAdded(who);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <UserPlus className="h-5 w-5" />
        Autoriser un numéro
      </h2>
      <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-gray-500">Numéro de téléphone</span>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="06 12 34 56 78 ou +33…"
            className="w-56 rounded border px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-gray-500">Nom (pour toi)</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder="ex. Léa"
            className="w-48 rounded border px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !phone}
          className="rounded-lg bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          Ajouter
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function InviteText({ invite }: { invite: InviteInfo }) {
  const [copied, setCopied] = useState(false);
  const appUrl = invite.appUrl ?? window.location.origin;
  const text = [
    'Salut ! Je t’ai donné accès à CROUS Monitor : tu recevras sur Telegram les logements CROUS qui se libèrent.',
    '',
    invite.botUrl
      ? `1. Ouvre le bot Telegram ${invite.botUrl} , appuie sur « Démarrer » puis « Partager mon numéro ».`
      : '1. Ouvre le bot Telegram, appuie sur « Démarrer » puis « Partager mon numéro ».',
    `2. Va sur ${appUrl}/connexion , entre ton numéro : tu reçois un code sur Telegram.`,
    '3. Dans « Mes alertes », choisis tes villes (ex. Paris), ton budget et le type de logement.',
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard refused: the text stays selectable */
    }
  };

  return (
    <section className="rounded-lg border bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Message d’invitation à envoyer</h2>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          <Copy className="h-4 w-4" />
          {copied ? 'Copié !' : 'Copier'}
        </button>
      </div>
      <pre className="whitespace-pre-wrap rounded bg-gray-50 p-3 text-sm text-gray-700">{text}</pre>
    </section>
  );
}

function UsersTable({
  users,
  act,
}: {
  users: AdminUser[];
  act: (fn: () => Promise<unknown>, success: string) => Promise<void>;
}) {
  return (
    <section className="overflow-x-auto rounded-lg border bg-white p-4">
      <h2 className="mb-3 font-semibold">Personnes autorisées ({users.length})</h2>
      {users.length === 0 ? (
        <p className="text-sm text-gray-400">Personne pour l’instant : ajoute un numéro ci-dessus.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500">
            <tr>
              <th className="py-1 pr-3">Personne</th>
              <th className="pr-3">Telegram</th>
              <th className="pr-3">Alertes</th>
              <th className="pr-3">Dernière connexion</th>
              <th className="pr-3">Actif</th>
              <th className="pr-3" title="Reçoit les alertes techniques (pannes)">Admin</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y align-top">
            {users.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'opacity-50'}>
                <td className="py-2 pr-3">
                  <div className="font-medium">{u.name || '—'}</div>
                  <div className="text-xs text-gray-500">{u.phone}</div>
                </td>
                <td className="py-2 pr-3">
                  {u.telegramLinked ? (
                    <span className="text-green-700">✓ {u.telegramUsername ? `@${u.telegramUsername}` : 'relié'}</span>
                  ) : (
                    <span className="text-amber-700">pas encore</span>
                  )}
                </td>
                <td className="max-w-xs py-2 pr-3 text-xs text-gray-600">
                  {u.paused && <span className="font-medium text-amber-700">En pause · </span>}
                  {u.filtersSummary.join(' · ')}
                </td>
                <td className="py-2 pr-3 text-xs">{dateTime(u.lastLoginAt)}</td>
                <td className="py-2 pr-3">
                  <input
                    type="checkbox"
                    aria-label={`Activer ${u.name || u.phone}`}
                    checked={u.active}
                    onChange={() =>
                      void act(
                        () => adminApi.updateUser(u.id, { active: !u.active }),
                        u.active ? 'Accès suspendu.' : 'Accès réactivé.',
                      )
                    }
                  />
                </td>
                <td className="py-2 pr-3">
                  <input
                    type="checkbox"
                    aria-label={`Alertes techniques pour ${u.name || u.phone}`}
                    checked={u.receivesAdminAlerts}
                    onChange={() =>
                      void act(
                        () => adminApi.updateUser(u.id, { receivesAdminAlerts: !u.receivesAdminAlerts }),
                        'Modifié.',
                      )
                    }
                  />
                </td>
                <td className="whitespace-nowrap py-2 text-right">
                  <IconButton
                    title="Envoyer un message de test"
                    disabled={!u.telegramLinked}
                    onClick={() => void act(() => adminApi.testUser(u.id), 'Message de test envoyé.')}
                  >
                    <Send className="h-4 w-4" />
                  </IconButton>
                  <IconButton
                    title="Délier Telegram (la personne devra repartager son numéro)"
                    disabled={!u.telegramLinked}
                    onClick={() => void act(() => adminApi.unlink(u.id), 'Telegram délié.')}
                  >
                    <Link2Off className="h-4 w-4" />
                  </IconButton>
                  <IconButton
                    title="Supprimer"
                    danger
                    onClick={() => {
                      if (window.confirm(`Supprimer ${u.name || u.phone} ? Ses alertes seront effacées.`)) {
                        void act(() => adminApi.deleteUser(u.id), 'Supprimé.');
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function IconButton({
  title,
  onClick,
  disabled,
  danger,
  children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`ml-1 rounded p-1.5 disabled:opacity-30 ${danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-600 hover:bg-gray-100'}`}
    >
      {children}
    </button>
  );
}

function Broadcast({ disabled, onSend }: { disabled: boolean; onSend: (message: string) => Promise<void> }) {
  const [message, setMessage] = useState('');
  return (
    <section className="rounded-lg border bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <Megaphone className="h-5 w-5" />
        Message à tout le monde
      </h2>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        maxLength={1500}
        rows={3}
        placeholder="ex. Maintenance ce soir, les alertes reprennent demain matin."
        className="w-full rounded border px-3 py-2 text-sm"
      />
      <button
        type="button"
        disabled={disabled || !message.trim()}
        onClick={async () => {
          if (!window.confirm('Envoyer ce message à toutes les personnes reliées ?')) return;
          await onSend(message.trim());
          setMessage('');
        }}
        className="mt-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
      >
        Envoyer sur Telegram
      </button>
    </section>
  );
}
