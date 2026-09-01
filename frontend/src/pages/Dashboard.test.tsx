import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from './Dashboard';
import type { ConfigResponse, Housing, MonitoringStatus } from '../types';

const housings: Housing[] = [
  {
    id: 1, externalId: '1', residence: 'Résidence Jean Zay', city: 'Paris', region: 'Paris',
    address: '12 rue x 75002 PARIS', type: 'T1', rawLabel: 'T1', surfaceMin: 20, surfaceMax: 20,
    rent: 450, bookingFee: 70, charges: null, occupationMode: 'alone', available: true,
    lat: null, lon: null, imageUrl: null, url: 'https://x/1', status: 'available',
    firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
  {
    id: 2, externalId: '2', residence: 'Résidence Lyon Part-Dieu', city: 'Lyon', region: 'Lyon',
    address: '3 rue y 69003 LYON', type: 'Studio', rawLabel: 'Studio', surfaceMin: 18, surfaceMax: 18,
    rent: 320, bookingFee: 70, charges: null, occupationMode: 'alone', available: true,
    lat: null, lon: null, imageUrl: null, url: 'https://x/2', status: 'available',
    firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
];

const status: MonitoringStatus = {
  monitoring: {
    running: false, scraperMode: 'mock', intervalMinutes: 5,
    lastRunAt: new Date().toISOString(), nextRunAt: new Date(Date.now() + 300000).toISOString(),
    lastDurationMs: 120, consecutiveErrors: 0, lastError: null,
  },
  housing: { total: 2, available: 2, unavailable: 0, disappeared: 0, newToday: 2 },
  filters: { enabled: false, active: [] },
  notifications: { pushConfigured: false, subscriptions: 0, failedRunsLast24h: 0 },
  recentRuns: [],
  uptimeSeconds: 100,
};

const config: ConfigResponse = {
  config: {
    id: 1, enabled: false, city: null, region: null, residence: null, type: null,
    minRent: null, maxRent: null, minSurface: null, keywords: null, availableOnly: true,
    enabledFilters: {
      city: true, region: true, residence: true, type: true, minRent: true,
      maxRent: true, minSurface: true, keywords: true, availableOnly: true,
    },
    createdAt: '', updatedAt: '',
  },
  activeFilters: [],
  vapidPublicKey: null,
  notifyOnReappear: true,
};

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  statusGet: vi.fn(),
  configGet: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number | null = null;
    constructor(m: string) {
      super(m);
    }
  },
  getAdminToken: () => '',
  housingApi: { list: mocks.list },
  statusApi: { get: mocks.statusGet },
  configApi: { get: mocks.configGet },
  monitoringApi: { run: vi.fn() },
}));

// NotificationButton pulls in the push hook; stub it out for this page test.
vi.mock('../components/NotificationButton', () => ({
  default: () => <div>notif-button</div>,
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );
}

describe('Dashboard', () => {
  beforeEach(() => {
    mocks.list.mockResolvedValue(housings);
    mocks.statusGet.mockResolvedValue(status);
    mocks.configGet.mockResolvedValue(config);
  });

  it('renders monitoring state and housing cards', async () => {
    renderPage();
    expect(await screen.findByText(/2 logement/)).toBeInTheDocument();
    expect(screen.getByText(/Surveillance active/)).toBeInTheDocument();
    expect(screen.getByText('Résidence Jean Zay')).toBeInTheDocument();
    expect(screen.getByText('Résidence Lyon Part-Dieu')).toBeInTheDocument();
    expect(screen.getByText(/mode simulation/)).toBeInTheDocument();
  });

  it('filters the list by city', async () => {
    renderPage();
    await screen.findByText(/2 logement/);

    await userEvent.type(screen.getByLabelText('Ville'), 'Lyon');

    await waitFor(() => {
      expect(screen.queryByText('Résidence Jean Zay')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Résidence Lyon Part-Dieu')).toBeInTheDocument();
  });

  it('shows an error banner when the API is unreachable', async () => {
    mocks.list.mockRejectedValue(new Error('network down'));
    mocks.statusGet.mockRejectedValue(new Error('network down'));
    mocks.configGet.mockRejectedValue(new Error('network down'));

    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(/API/i);
  });
});
