import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotificationButton from './NotificationButton';

const pushApi = vi.hoisted(() => ({
  vapidKey: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock('../lib/api', () => ({ pushApi }));

function setupNotificationApi(permission: NotificationPermission) {
  const requestPermission = vi.fn().mockResolvedValue('granted');
  // @ts-expect-error partial mock
  global.Notification = { permission, requestPermission };

  const subscribe = vi.fn().mockResolvedValue({
    endpoint: 'https://push.example/x',
    toJSON: () => ({ endpoint: 'https://push.example/x', keys: { p256dh: 'p', auth: 'a' } }),
  });
  const registration = {
    pushManager: { getSubscription: vi.fn().mockResolvedValue(null), subscribe },
  };
  // @ts-expect-error partial mock
  global.navigator.serviceWorker = {
    register: vi.fn().mockResolvedValue(registration),
    getRegistration: vi.fn().mockResolvedValue(registration),
    ready: Promise.resolve(registration),
  };
  // @ts-expect-error jsdom lacks PushManager
  global.PushManager = function () {};
  return { requestPermission, subscribe };
}

describe('NotificationButton', () => {
  beforeEach(() => {
    pushApi.vapidKey.mockResolvedValue({ publicKey: 'BElabc', configured: true });
    pushApi.subscribe.mockResolvedValue(undefined);
  });

  it('offers activation when permission is default and completes the flow', async () => {
    const { requestPermission, subscribe } = setupNotificationApi('default');

    render(<NotificationButton />);
    const button = await screen.findByRole('button', { name: /Activer les notifications/ });

    await userEvent.click(button);

    await waitFor(() => expect(requestPermission).toHaveBeenCalled());
    await waitFor(() => expect(subscribe).toHaveBeenCalled());
    await waitFor(() => expect(pushApi.subscribe).toHaveBeenCalled());
    expect(await screen.findByText(/Notifications activées/)).toBeInTheDocument();
  });

  it('shows a blocked state when permission is denied', async () => {
    setupNotificationApi('denied');
    render(<NotificationButton />);
    expect(await screen.findByText(/bloquées/i)).toBeInTheDocument();
  });

  it('shows unsupported when the APIs are missing', async () => {
    // @ts-expect-error force-remove
    delete global.Notification;
    render(<NotificationButton />);
    expect(await screen.findByText(/non supportées/i)).toBeInTheDocument();
  });
});
