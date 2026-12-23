import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ExternalLink, KeyRound, Phone, Send } from 'lucide-react';
import { ApiError, authApi } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import type { RequestCodeResult } from '../types';

type Step =
  | { kind: 'phone' }
  | { kind: 'not_allowed' }
  | { kind: 'telegram_required'; botUrl: string | null; botUsername: string | null }
  | { kind: 'code'; telegramUsername: string | null };

export default function Login() {
  const { user, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'phone' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (step.kind === 'code') codeInput.current?.focus();
  }, [step.kind]);

  if (!loading && user) return <Navigate to={from} replace />;

  const applyResult = (r: RequestCodeResult) => {
    switch (r.status) {
      case 'not_allowed':
        setStep({ kind: 'not_allowed' });
        break;
      case 'telegram_required':
        setStep({ kind: 'telegram_required', botUrl: r.botUrl, botUsername: r.botUsername });
        break;
      case 'code_sent':
        setStep({ kind: 'code', telegramUsername: r.telegramUsername });
        setResendIn(r.resendInSeconds);
        break;
      default:
        setError('Telegram est momentanément indisponible. Réessaie dans une minute.');
    }
  };

  const askCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      applyResult(await authApi.requestCode(phone));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur inattendue');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await authApi.verify(phone, code);
      await refresh();
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur inattendue');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    setStep({ kind: 'phone' });
    setCode('');
    setError(null);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2 text-xl font-bold text-blue-700">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          CROUS Monitor
        </div>

        <div className="rounded-xl border bg-white p-6 shadow-sm">
          {(step.kind === 'phone' || step.kind === 'not_allowed') && (
            <form onSubmit={(e) => void askCode(e)}>
              <h1 className="text-lg font-semibold">Connexion</h1>
              <p className="mt-1 text-sm text-gray-500">
                Accès sur invitation : ton numéro doit avoir été ajouté par l’administrateur.
              </p>
              <label className="mt-5 block text-sm font-medium" htmlFor="phone">
                Numéro de téléphone
              </label>
              <div className="relative mt-1">
                <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (step.kind === 'not_allowed') setStep({ kind: 'phone' });
                  }}
                  placeholder="06 12 34 56 78 ou +225 07 12 34 56 78"
                  className="w-full rounded-lg border py-2 pl-9 pr-3 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              {step.kind === 'not_allowed' && (
                <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  Ce numéro n’est pas autorisé. Demande à l’administrateur de t’ajouter, puis réessaie.
                </p>
              )}
              <button
                type="submit"
                disabled={busy || phone.trim().length < 6}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {busy ? 'Vérification…' : 'Recevoir mon code sur Telegram'}
              </button>
            </form>
          )}

          {step.kind === 'telegram_required' && (
            <div>
              <h1 className="text-lg font-semibold">Relie ton Telegram</h1>
              <p className="mt-1 text-sm text-gray-500">
                Première connexion : le code et les alertes arrivent sur Telegram. Une seule fois :
              </p>
              <ol className="mt-4 space-y-3 text-sm">
                <li className="flex gap-3">
                  <Num n={1} />
                  <div>
                    Ouvre le bot
                    {step.botUrl ? (
                      <a
                        href={step.botUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-1 inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                      >
                        @{step.botUsername}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="ml-1 text-gray-500">(lien indisponible, demande-le à l’administrateur)</span>
                    )}
                  </div>
                </li>
                <li className="flex gap-3">
                  <Num n={2} />
                  <div>
                    Appuie sur <b>Démarrer</b>, puis sur <b>« 📱 Partager mon numéro »</b>.
                  </div>
                </li>
                <li className="flex gap-3">
                  <Num n={3} />
                  <div>Quand le bot répond « C’est bon ! », reviens ici.</div>
                </li>
              </ol>
              {step.botUrl && (
                <a
                  href={step.botUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 font-medium text-white hover:bg-sky-600"
                >
                  Ouvrir Telegram
                </a>
              )}
              <button
                type="button"
                onClick={() => void askCode()}
                disabled={busy}
                className="mt-2 w-full rounded-lg border px-4 py-2.5 font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                {busy ? 'Vérification…' : 'C’est fait, envoyer mon code'}
              </button>
              <button type="button" onClick={restart} className="mt-3 w-full text-sm text-gray-500 hover:underline">
                Changer de numéro
              </button>
            </div>
          )}

          {step.kind === 'code' && (
            <form onSubmit={(e) => void verify(e)}>
              <h1 className="text-lg font-semibold">Entre ton code</h1>
              <p className="mt-1 text-sm text-gray-500">
                Code à 6 chiffres envoyé sur Telegram
                {step.telegramUsername ? ` (@${step.telegramUsername})` : ''}. Il est valable 10 minutes.
              </p>
              <div className="relative mt-5">
                <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <input
                  ref={codeInput}
                  aria-label="Code de connexion"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full rounded-lg border py-2.5 pl-9 pr-3 text-lg tracking-[0.4em] focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <button
                type="submit"
                disabled={busy || code.length !== 6}
                className="mt-5 w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? 'Connexion…' : 'Se connecter'}
              </button>
              <div className="mt-3 flex justify-between text-sm">
                <button type="button" onClick={restart} className="text-gray-500 hover:underline">
                  Changer de numéro
                </button>
                <button
                  type="button"
                  disabled={resendIn > 0 || busy}
                  onClick={() => void askCode()}
                  className="text-blue-600 hover:underline disabled:text-gray-400 disabled:no-underline"
                >
                  {resendIn > 0 ? `Renvoyer (${resendIn} s)` : 'Renvoyer le code'}
                </button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Num({ n }: { n: number }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
      {n}
    </span>
  );
}
