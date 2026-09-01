import axios, { AxiosError } from 'axios';
import type {
  ConfigResponse,
  Housing,
  MonitoringRun,
  MonitoringStatus,
  NotificationRecord,
  SearchConfig,
} from '../types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const TOKEN_KEY = 'crous-monitor-admin-token';

export function getAdminToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAdminToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore private-mode storage errors */
  }
}

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

api.interceptors.request.use((cfg) => {
  const token = getAdminToken();
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(message);
  }
}

function wrap(err: unknown): never {
  if (err instanceof AxiosError) {
    const status = err.response?.status ?? null;
    const body = err.response?.data as { error?: { code?: string; message?: string } } | undefined;
    throw new ApiError(
      body?.error?.message ?? err.message,
      status,
      body?.error?.code ?? null,
    );
  }
  throw new ApiError(err instanceof Error ? err.message : 'Unknown error', null, null);
}

export const housingApi = {
  list: async (params?: { status?: string; city?: string; type?: string; sort?: string }) => {
    try {
      const res = await api.get<{ housings: Housing[] }>('/api/housings', { params });
      return res.data.housings;
    } catch (e) {
      return wrap(e);
    }
  },
  get: async (id: number) => {
    try {
      const res = await api.get<{ housing: Housing }>(`/api/housings/${id}`);
      return res.data.housing;
    } catch (e) {
      return wrap(e);
    }
  },
};

export const statusApi = {
  get: async () => {
    try {
      const res = await api.get<MonitoringStatus>('/api/status');
      return res.data;
    } catch (e) {
      return wrap(e);
    }
  },
};

export const configApi = {
  get: async () => {
    try {
      const res = await api.get<ConfigResponse>('/api/config');
      return res.data;
    } catch (e) {
      return wrap(e);
    }
  },
  update: async (patch: Partial<SearchConfig>) => {
    try {
      const res = await api.put<ConfigResponse>('/api/config', patch);
      return res.data;
    } catch (e) {
      return wrap(e);
    }
  },
};

export const monitoringApi = {
  run: async () => {
    try {
      const res = await api.post<{ run: MonitoringRun }>('/api/monitoring/run');
      return res.data.run;
    } catch (e) {
      return wrap(e);
    }
  },
  notifications: async () => {
    try {
      const res = await api.get<{ notifications: NotificationRecord[] }>('/api/notifications');
      return res.data.notifications;
    } catch (e) {
      return wrap(e);
    }
  },
};

export const pushApi = {
  vapidKey: async () => {
    try {
      const res = await api.get<{ publicKey: string | null; configured: boolean }>(
        '/api/push/vapid-public-key',
      );
      return res.data;
    } catch (e) {
      return wrap(e);
    }
  },
  subscribe: async (subscription: PushSubscriptionJSON) => {
    try {
      await api.post('/api/push/subscribe', subscription);
    } catch (e) {
      return wrap(e);
    }
  },
  unsubscribe: async (endpoint: string) => {
    try {
      await api.delete('/api/push/unsubscribe', { data: { endpoint } });
    } catch (e) {
      return wrap(e);
    }
  },
};

export { API_URL };
