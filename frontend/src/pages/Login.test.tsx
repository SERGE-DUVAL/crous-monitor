import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Login from './Login';
import { AuthProvider } from '../hooks/useAuth';
import { USER, mockFetch } from '../test/fixtures';

function setup(requestCode: object, verify: object = { user: USER }) {
  let loggedIn = false;
  const api = mockFetch({
    'GET /api/auth/me': () => (loggedIn ? { user: USER, bot: {} } : { status: 401, body: { error: { message: 'no' } } }),
    'GET /api/auth/config': { bot: { configured: true, username: 'crous_bot', url: 'https://t.me/crous_bot' } },
    'POST /api/auth/request-code': requestCode,
    'POST /api/auth/verify': () => {
      loggedIn = true;
      return verify;
    },
  });
  vi.stubGlobal('fetch', vi.fn(api.fn));
  render(
    <MemoryRouter initialEntries={['/connexion']}>
      <AuthProvider>
        <Routes>
          <Route path="/connexion" element={<Login />} />
          <Route path="/" element={<p>Accueil connecté</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  return api;
}

async function typePhone() {
  const input = await screen.findByLabelText(/numéro/i);
  await userEvent.type(input, '06 12 34 56 78');
  await userEvent.click(screen.getByRole('button', { name: /code/i }));
}

describe('Login', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refuses a number the admin did not add', async () => {
    setup({ status: 'not_allowed' });
    await typePhone();
    expect(await screen.findByText(/n’est pas autorisé/i)).toBeInTheDocument();
  });

  it('asks to open the bot when Telegram is not linked yet', async () => {
    setup({ status: 'telegram_required', botUsername: 'crous_bot', botUrl: 'https://t.me/crous_bot' });
    await typePhone();
    const link = await screen.findByRole('link', { name: /crous_bot/i });
    expect(link).toHaveAttribute('href', 'https://t.me/crous_bot');
  });

  it('logs in with the code received on Telegram', async () => {
    const api = setup({ status: 'code_sent', telegramUsername: 'lea', resendInSeconds: 45 });
    await typePhone();
    const code = await screen.findByLabelText(/code/i);
    await userEvent.type(code, '123456');
    await userEvent.click(screen.getByRole('button', { name: /connecter|valider/i }));
    expect(await screen.findByText('Accueil connecté')).toBeInTheDocument();
    expect(api.calls.find((c) => c.path === '/api/auth/verify')?.body).toEqual({ phone: '06 12 34 56 78', code: '123456' });
  });
});
