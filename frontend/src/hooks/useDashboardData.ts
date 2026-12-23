import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, housingApi } from '../lib/api';
import type { Housing, PublicStatus } from '../types';

export interface DashboardData {
  housings: Housing[];
  status: PublicStatus | null;
  loading: boolean;
  apiError: string | null;
  refresh: () => Promise<void>;
}

/** Listings + monitoring status, refreshed every `pollMs` (and when the tab regains focus). */
export function useDashboardData(pollMs = 60_000): DashboardData {
  const [housings, setHousings] = useState<Housing[]>([]);
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const [h, s] = await Promise.all([housingApi.list('all'), housingApi.status()]);
      if (!mounted.current) return;
      setHousings(h);
      setStatus(s);
      setApiError(null);
    } catch (err) {
      if (!mounted.current) return;
      setApiError(err instanceof ApiError ? err.message : 'Le serveur est injoignable');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), pollMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, pollMs]);

  return { housings, status, loading, apiError, refresh };
}
