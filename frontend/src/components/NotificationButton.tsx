import { Bell, BellOff, BellRing } from 'lucide-react';
import { usePushNotifications } from '../hooks/usePushNotifications';

export default function NotificationButton() {
  const { state, subscribed, busy, error, enable, disable } = usePushNotifications();

  if (state === 'unsupported') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-500">
        <BellOff className="h-4 w-4" />
        Notifications non supportées
      </span>
    );
  }

  const active = state === 'granted' && subscribed;

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void (active ? disable() : enable())}
        disabled={busy || state === 'denied'}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-60 ${
          active
            ? 'bg-green-100 text-green-800 hover:bg-green-200'
            : 'bg-blue-600 text-white hover:bg-blue-700'
        }`}
      >
        {active ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
        {busy
          ? '…'
          : active
            ? '🟢 Notifications activées'
            : state === 'denied'
              ? 'Notifications bloquées'
              : '🔔 Activer les notifications'}
      </button>
      {state === 'denied' && (
        <span className="text-xs text-gray-500">
          Réautorisez les notifications dans les réglages du navigateur.
        </span>
      )}
      {!active && state !== 'denied' && (
        <span className="text-xs text-gray-400">⚪ Notifications désactivées</span>
      )}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
