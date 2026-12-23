import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from './Dashboard';
import { AuthProvider } from '../hooks/useAuth';
import { STATUS, USER, makeHousing, mockFetch } from '../test/fixtures';

const housings = [
  makeHousing({ id: 1, residence: 'Résidence Jean Zay', city: 'Paris', matches: true }),
  makeHousing({ id: 2, residence: 'Résidence Part-Dieu', city: 'Lyon', departmentCode: '69', matches: false }),
];

function renderDashboard(user = USER) {
  const api = mockFetch({
    'GET /api/auth/me': { user, bot: { configured: true, username: 'crous_bot', url: 'https://t.me/crous_bot' } },
    'GET /api/housings': { housings },
    'GET /api/status': STATUS,
  });
  vi.stubGlobal('fetch', vi.fn(api.fn));
  render(
    <MemoryRouter>
      <AuthProvider>
        <Dashboard />
      </AuthProvider>
    </MemoryRouter>,
  );
  return api;
}

describe('Dashboard', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.unstubAllGlobals());

  it('shows only my matches first, then everything on "Tous les disponibles"', async () => {
    renderDashboard();
    expect(await screen.findByText('Résidence Jean Zay')).toBeInTheDocument();
    expect(screen.queryByText('Résidence Part-Dieu')).not.toBeInTheDocument();
    expect(screen.getByText('Surveillance active')).toBeInTheDocument();
    expect(screen.getByText('Paris', { selector: 'span.rounded-full' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Tous les disponibles/ }));
    expect(await screen.findByText('Résidence Part-Dieu')).toBeInTheDocument();
  });

  it('warns when Telegram is no longer linked', async () => {
    renderDashboard({ ...USER, telegramLinked: false });
    expect(await screen.findByText(/Ton Telegram n’est plus relié/)).toBeInTheDocument();
  });

  it('shows an error banner when the API is down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/auth/me')) {
          return new Response(JSON.stringify({ user: USER, bot: { configured: false, username: null, url: null } }));
        }
        throw new TypeError('network down');
      }),
    );
    render(
      <MemoryRouter>
        <AuthProvider>
          <Dashboard />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de joindre le serveur');
  });
});
