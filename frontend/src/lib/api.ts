import type {
  AdminStatus,
  AdminUser,
  BotInfo,
  CityRef,
  FiltersResponse,
  Housing,
  InviteInfo,
  MonitoringRun,
  Places,
  PublicStatus,
  RequestCodeResult,
  SessionUser,
  UserFilters,
  UserNotification,
} from '../types';

/**
 * API client. The dashboard is served by the API itself (same origin), so the
 * session is an httpOnly cookie: no token is ever stored in the browser.
 * In development, Vite proxies /api to the backend.
 */

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}) },
      // Writes always carry a JSON body (the API refuses non-JSON writes: CSRF guard).
      body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError('Le serveur est injoignable. Vérifie ta connexion.', null, null);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    const err = (data as { error?: { message?: string; code?: string } } | null)?.error;
    throw new ApiError(err?.message ?? `Erreur ${res.status}`, res.status, err?.code ?? null);
  }
  return data as T;
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body);
const put = <T>(path: string, body?: unknown) => request<T>('PUT', path, body);
const patch = <T>(path: string, body?: unknown) => request<T>('PATCH', path, body);
const del = <T>(path: string) => request<T>('DELETE', path, {});

export const authApi = {
  config: () => get<{ bot: BotInfo }>('/api/auth/config'),
  requestCode: (phone: string) => post<RequestCodeResult>('/api/auth/request-code', { phone }),
  verify: (phone: string, code: string) => post<{ user: SessionUser }>('/api/auth/verify', { phone, code }),
  me: () => get<{ user: SessionUser; bot: BotInfo }>('/api/auth/me'),
  logout: () => post<{ ok: true }>('/api/auth/logout'),
};

export const housingApi = {
  list: (scope: 'mine' | 'all') =>
    get<{ housings: Housing[] }>(`/api/housings?scope=${scope}`).then((r) => r.housings),
  get: (id: number) => get<{ housing: Housing }>(`/api/housings/${id}`).then((r) => r.housing),
  status: () => get<PublicStatus>('/api/status'),
};

export const meApi = {
  filters: () => get<FiltersResponse>('/api/me/filters'),
  saveFilters: (filters: UserFilters) => put<FiltersResponse>('/api/me/filters', filters),
  preview: (filters: UserFilters) =>
    post<{ count: number; sample: Housing[]; summary: string[] }>('/api/me/filters/preview', filters),
  notifications: () =>
    get<{ notifications: UserNotification[] }>('/api/me/notifications').then((r) => r.notifications),
  testNotification: () => post<{ ok: true }>('/api/me/test-notification'),
  searchCities: (q: string) =>
    get<{ cities: CityRef[] }>(`/api/geo/cities?q=${encodeURIComponent(q)}`).then((r) => r.cities),
  places: () => get<Places>('/api/geo/places'),
};

export const adminApi = {
  login: (password: string) => post<{ ok: true }>('/api/admin/login', { password }),
  logout: () => post<{ ok: true }>('/api/admin/logout'),
  me: () => get<{ ok: true }>('/api/admin/me'),
  status: () => get<AdminStatus>('/api/admin/status'),
  users: () => get<{ users: AdminUser[]; invite: InviteInfo }>('/api/admin/users'),
  addUser: (phone: string, name: string) => post<{ user: AdminUser }>('/api/admin/users', { phone, name }),
  updateUser: (id: number, body: Partial<Pick<AdminUser, 'name' | 'active' | 'receivesAdminAlerts' | 'phone'>>) =>
    patch<{ user: AdminUser }>(`/api/admin/users/${id}`, body),
  deleteUser: (id: number) => del<{ ok: true }>(`/api/admin/users/${id}`),
  unlink: (id: number) => post<{ user: AdminUser }>(`/api/admin/users/${id}/unlink`),
  testUser: (id: number) => post<{ ok: true }>(`/api/admin/users/${id}/test`),
  scan: () => post<{ run: MonitoringRun }>('/api/admin/scan'),
  broadcast: (message: string) =>
    post<{ recipients: number; delivered: number }>('/api/admin/broadcast', { message }),
};
