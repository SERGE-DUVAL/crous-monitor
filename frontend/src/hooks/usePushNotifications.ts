import { useCallback, useEffect, useState } from 'react';
import { pushApi } from '../lib/api';

export type PushState = 'unsupported' | 'default' | 'denied' | 'granted';

interface UsePush {
  state: PushState;
  subscribed: boolean;
  busy: boolean;
  error: string | null;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
}

function urlBase64ToUint8Array(base64: string): BufferSource {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

const isSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'Notification' in window &&
  'serviceWorker' in navigator &&
  'PushManager' in window;

export function usePushNotifications(): UsePush {
  const [state, setState] = useState<PushState>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupported()) {
      setState('unsupported');
      return;
    }
    setState(Notification.permission as PushState);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => undefined);
  }, []);

  const enable = useCallback(async () => {
    if (!isSupported()) {
      setState('unsupported');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      setState(permission as PushState);
      if (permission !== 'granted') return;

      const { publicKey, configured } = await pushApi.vapidKey();
      if (!configured || !publicKey) {
        throw new Error(
          "Le serveur n'a pas de clés VAPID configurées (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
        );
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      await pushApi.subscribe(subscription.toJSON());
      setSubscribed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation impossible');
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await pushApi.unsubscribe(subscription.endpoint).catch(() => undefined);
        await subscription.unsubscribe();
      }
      setSubscribed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Désactivation impossible');
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, subscribed, busy, error, enable, disable };
}
