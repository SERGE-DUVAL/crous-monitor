import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Admin from './Admin';
import { STATUS, mockFetch } from '../test/fixtures';
import type { AdminStatus, AdminUser } from '../types';

const adminStatus: AdminStatus = {
  ...STATUS,
  monitoring: { ...STATUS.monitoring, consecutiveErrors: 0, lastError: null },
  users: { total: 0, active: 0, linked: 0 },
  notifications: { sentLast24h: 0, failedRunsLast24h: 0, queue: 0 },
  telegram: { configured: true, username: 'crous_bot', url: 'https://t.me/crous_bot', polling: true, lastError: null, lastPollAt: null },
  recentRuns: [],
  uptimeSeconds: 10,
};

describe('Admin page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the password, then adds an allowed number', async () => {
    let authed = false;
    const users: AdminUser[] = [];
    const api = mockFetch({
      'GET /api/admin/me': () => (authed ? { ok: true } : { status: 401, body: { error: { message: 'no' } } }),
      'POST /api/admin/login': (body) => {
        if ((body as { password: string }).password !== 'secret-password') {
          return { status: 401, body: { error: { message: 'Mot de passe incorrect' } } };
        }
        authed = true;
        return { ok: true };
      },
      'GET /api/admin/status': adminStatus,
      'GET /api/admin/users': () => ({
        users,
        invite: { appUrl: 'https://crous.example.org', botUsername: 'crous_bot', botUrl: 'https://t.me/crous_bot' },
      }),
      'POST /api/admin/users': (body) => {
        const b = body as { phone: string; name: string };
        const u: AdminUser = {
          id: 1, phone: '+33612345678', name: b.name, active: true, receivesAdminAlerts: false,
          telegramLinked: false, telegramUsername: null, telegramLinkedAt: null,
          filtersSummary: ['Toute la France'], paused: false, lastLoginAt: null, createdAt: new Date().toISOString(),
        };
        users.push(u);
        return { status: 201, body: { user: u } };
      },
    });
    vi.stubGlobal('fetch', vi.fn(api.fn));
    render(<Admin />);

    const pwd = await screen.findByLabelText('Mot de passe administrateur');
    await userEvent.type(pwd, 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Entrer' }));
    expect(await screen.findByText('Mot de passe incorrect')).toBeInTheDocument();

    await userEvent.clear(pwd);
    await userEvent.type(pwd, 'secret-password');
    await userEvent.click(screen.getByRole('button', { name: 'Entrer' }));

    expect(await screen.findByText(/https:\/\/crous\.example\.org\/connexion/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/06 12 34 56 78/), '06 12 34 56 78');
    await userEvent.type(screen.getByPlaceholderText('ex. Léa'), 'Léa');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));

    expect(await screen.findByText('Léa peut maintenant se connecter.')).toBeInTheDocument();
    expect(screen.getByText('+33612345678')).toBeInTheDocument();
    expect(screen.getByText('pas encore')).toBeInTheDocument();
  });
});
