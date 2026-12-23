import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Alerts from './Alerts';
import { AuthProvider } from '../hooks/useAuth';
import { DEFAULT_FILTERS, USER, mockFetch } from '../test/fixtures';
import type { UserFilters } from '../types';

describe('Alerts page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('adds exactly the city "Paris" and saves the filters', async () => {
    let saved: UserFilters = DEFAULT_FILTERS;
    const api = mockFetch({
      'GET /api/auth/me': { user: { ...USER, filters: DEFAULT_FILTERS }, bot: {} },
      'GET /api/me/filters': () => ({ filters: saved, summary: [], matchingNow: 12 }),
      'PUT /api/me/filters': (body) => {
        saved = body as UserFilters;
        return { filters: saved, summary: [], matchingNow: 3 };
      },
      'POST /api/me/filters/preview': (body) => ({
        count: (body as UserFilters).cities.length ? 3 : 12,
        sample: [],
        summary: [],
      }),
      'GET /api/me/notifications': { notifications: [] },
      'GET /api/geo/places': {
        departments: [{ code: '75', name: 'Paris', available: 3 }],
        regions: [{ code: '11', name: 'Île-de-France', available: 9 }],
      },
      'GET /api/geo/cities': { cities: [{ code: '75056', name: 'Paris', departmentCode: '75' }] },
    });
    vi.stubGlobal('fetch', vi.fn(api.fn));
    render(
      <MemoryRouter>
        <AuthProvider>
          <Alerts />
        </AuthProvider>
      </MemoryRouter>,
    );

    await userEvent.type(await screen.findByLabelText('Ajouter une ville'), 'Paris');
    await userEvent.click(await screen.findByRole('button', { name: /^Paris\s*75$/ }));
    expect(screen.getByRole('button', { name: 'Retirer Paris (75)' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('3')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText(/Enregistré\. 3 logement/)).toBeInTheDocument();
    expect(saved.cities).toEqual([{ code: '75056', name: 'Paris', departmentCode: '75' }]);
    expect(saved.regions).toEqual([]);
  });
});
