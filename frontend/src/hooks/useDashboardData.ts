import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, configApi, housingApi, statusApi } from '../lib/api';
import type { ConfigResponse, Housing, MonitoringStatus } from '../types';

export interface DashboardData {
  housings: Housing[];
  status: MonitoringStatus | null;
  config: ConfigResponse | null;
  loading: boolean;
  apiError: string | null;
  refresh: () => Promise<void>;
}

export function useDashboardData(pollMs = 30000): DashboardData {
  const [housings, setHousings] = useState<Housing[]>([]);
  const [status, setStatus] = useState<MonitoringStatus | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  // Avoids "setState on unmounted component" when a fetch resolves after the
  // user has navigated away (or, in tests, after cleanup).
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const [h, s, c] = await Promise.all([
        housingApi.list(),
        statusApi.get(),
        configApi.get(),
      ]);
      if (!mounted.current) return;
      setHousings(h);
      setStatus(s);
      setConfig(c);
      setApiError(null);
    } catch (err) {
      if (!mounted.current) return;
      setApiError(
        err instanceof ApiError
          ? `${err.message}${err.status ? ` (HTTP ${err.status})` : ''}`
          : "L'API est injoignable",
      );
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), pollMs);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [refresh, pollMs]);

  return { housings, status, config, loading, apiError, refresh };
}
