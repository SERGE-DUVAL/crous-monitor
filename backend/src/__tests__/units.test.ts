import { maskPhone, normalizePhone } from '../auth/phone';
import { categoryOf, matchesUserFilters, normName, parseStoredFilters, sanitizeFilters } from '../services/user-filters';
import { departmentFromPostcode, locationFromAddress } from '../geo/location';
import { TelegramSender } from '../telegram/sender';
import { TelegramApiError, type TelegramApi } from '../telegram/client';
import { escapeHtml, groupedAlert, singleAlert } from '../telegram/messages';
import { DEFAULT_FILTERS, type Housing, type UserFilters } from '../types/domain.types';

describe('normalizePhone', () => {
  it.each([
    ['06 12 34 56 78', '+33612345678'],
    ['06.12.34.56.78', '+33612345678'],
    ['+33 6 12 34 56 78', '+33612345678'],
    ['+33 (0)6 12 34 56 78', '+33612345678'],
    ['0033612345678', '+33612345678'],
    ['33612345678', '+33612345678'], // as Telegram shares it
    ['+225 07 12 34 56 78', '+2250712345678'],
    ['+237 6 71 23 45 67', '+237671234567'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(['', 'abc', '12', '+33 6 12 + 34', '06 12 34 56 78 90 12 34 56'])('rejects %p', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it('masks numbers', () => {
    expect(maskPhone('+33612345678')).toBe('+336 •• •• 56 78');
  });
});

describe('location fallback', () => {
  it('maps postcodes to departments, including Corsica and overseas', () => {
    expect(departmentFromPostcode('75013')).toBe('75');
    expect(departmentFromPostcode('20000')).toBe('2A');
    expect(departmentFromPostcode('20250')).toBe('2B');
    expect(departmentFromPostcode('97490')).toBe('974');
    expect(departmentFromPostcode(null)).toBeNull();
  });

  it('derives department + region from the address', () => {
    const loc = locationFromAddress('258 Chemin du Moulin à Vent Quartier Saint Cesaire 30 000 Nîmes');
    expect(loc).toMatchObject({
      city: 'Nîmes',
      postcode: '30000',
      departmentCode: '30',
      departmentName: 'Gard',
      regionName: 'Occitanie',
    });
  });
});

function h(overrides: Partial<Housing> = {}): Housing {
  return {
    id: 1,
    externalId: '1',
    residence: 'Résidence Jean Zay',
    crous: 'Paris',
    address: '12 rue de la Paix 75002 PARIS',
    city: 'Paris',
    cityCode: '75056',
    postcode: '75002',
    departmentCode: '75',
    departmentName: 'Paris',
    regionCode: '11',
    regionName: 'Île-de-France',
    type: 'T1 bis',
    rawLabel: 'T1 bis',
    surfaceMin: 18,
    surfaceMax: 22,
    rent: 450,
    bookingFee: null,
    charges: null,
    occupationMode: 'alone',
    available: true,
    lat: null,
    lon: null,
    imageUrl: null,
    url: 'https://trouverunlogement.lescrous.fr/tools/48/accommodations/1',
    status: 'available',
    availabilityEpisode: 1,
    missedScans: 0,
    lastAvailableAt: null,
    firstSeenAt: '',
    lastSeenAt: '',
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}
const f = (o: Partial<UserFilters>): UserFilters => ({ ...DEFAULT_FILTERS, ...o });

describe('user filters', () => {
  it('no filter = everything', () => {
    expect(matchesUserFilters(h(), DEFAULT_FILTERS)).toBe(true);
  });

  it('"Paris only" does not include the rest of Île-de-France, the region does', () => {
    const parisOnly = f({ cities: [{ code: '75056', name: 'Paris', departmentCode: '75' }] });
    const cergy = h({ city: 'Cergy', cityCode: '95127', departmentCode: '95' });
    expect(matchesUserFilters(h(), parisOnly)).toBe(true);
    expect(matchesUserFilters(cergy, parisOnly)).toBe(false);
    expect(matchesUserFilters(cergy, f({ regions: [{ code: '11', name: 'Île-de-France' }] }))).toBe(true);
  });

  it('matches city names without accents/abbreviations when the INSEE code is unknown', () => {
    const filter = f({ cities: [{ code: null, name: 'Saint-Étienne-du-Rouvray', departmentCode: null }] });
    expect(matchesUserFilters(h({ city: 'ST ETIENNE DU ROUVRAY', cityCode: null }), filter)).toBe(true);
    expect(normName('Nîmes')).toBe(normName('NIMES'));
  });

  it('"Paris" never matches "Cormeilles-en-Parisis" (exact match, not substring)', () => {
    const filter = f({ cities: [{ code: null, name: 'Paris', departmentCode: null }] });
    expect(matchesUserFilters(h({ city: 'Cormeilles-en-Parisis', cityCode: null }), filter)).toBe(false);
  });

  it('types, budget, surface and keywords', () => {
    expect(categoryOf('T1 bis')).toBe('T1');
    expect(categoryOf('T4')).toBe('T3+');
    expect(matchesUserFilters(h(), f({ types: ['T1'] }))).toBe(true);
    expect(matchesUserFilters(h(), f({ types: ['Studio'] }))).toBe(false);
    expect(matchesUserFilters(h({ occupationMode: 'house_sharing', type: 'T3' }), f({ types: ['Colocation'] }))).toBe(true);
    expect(matchesUserFilters(h(), f({ maxRent: 400 }))).toBe(false);
    expect(matchesUserFilters(h({ rent: 0 }), f({ maxRent: 400 }))).toBe(true); // unknown rent is let through
    expect(matchesUserFilters(h(), f({ minSurface: 20 }))).toBe(true); // up to 22 m²
    expect(matchesUserFilters(h(), f({ minSurface: 25 }))).toBe(false);
    expect(matchesUserFilters(h(), f({ keywords: 'zay, foo' }))).toBe(true);
    expect(matchesUserFilters(h(), f({ keywords: 'foo' }))).toBe(false);
  });

  it('sanitises input and survives corrupted storage', () => {
    const clean = sanitizeFilters({
      ...DEFAULT_FILTERS,
      departments: [
        { code: '75', name: 'Paris' },
        { code: '75', name: 'Paris' },
      ],
      maxRent: '0',
    });
    expect(clean.departments).toHaveLength(1);
    expect(clean.maxRent).toBeNull();
    expect(() => sanitizeFilters({ ...DEFAULT_FILTERS, regions: [{ code: 'zz', name: 'x' }] })).toThrow();
    expect(parseStoredFilters('{not json')).toEqual(DEFAULT_FILTERS);
    expect(parseStoredFilters('{"maxRent":450}').maxRent).toBe(450);
  });
});

describe('Telegram messages', () => {
  it('escape HTML from listing data', () => {
    expect(escapeHtml('<b>&"')).toBe('&lt;b&gt;&amp;&quot;');
    const msg = singleAlert(h({ residence: 'A <script>' }), 'new');
    expect(msg.text).toContain('A &lt;script&gt;');
    expect(JSON.stringify(msg.options)).toContain('accommodations/1');
  });

  it('grouped alerts stay short', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ housing: h({ id: i }), type: 'new' as const }));
    const msg = groupedAlert(items);
    expect(msg.text).toContain('40 logements');
    expect(msg.text).toContain('… et 25 autre(s)');
    expect(msg.text.length).toBeLessThan(4096);
  });
});

describe('TelegramSender', () => {
  function api(fails: Array<TelegramApiError | null>): TelegramApi & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      async call<T>(_m: string, params: Record<string, unknown> = {}): Promise<T> {
        const err = fails.shift();
        if (err) throw err;
        calls.push(String(params.text));
        return {} as T;
      },
    };
  }

  it('honours 429 retry_after and keeps order', async () => {
    const fake = api([new TelegramApiError('flood', 429, 0)]);
    const sender = new TelegramSender(fake, { perChatGapMs: 0, globalGapMs: 0 });
    await Promise.all([sender.send('1', 'a'), sender.send('1', 'b')]);
    expect(fake.calls).toEqual(['a', 'b']);
  });

  it('does not retry a chat that blocked the bot, and reports it', async () => {
    const gone: string[] = [];
    const fake = api([new TelegramApiError('Forbidden', 403)]);
    const sender = new TelegramSender(fake, { perChatGapMs: 0, globalGapMs: 0, onChatGone: (c) => gone.push(c) });
    await expect(sender.send('7', 'x')).rejects.toThrow('Forbidden');
    expect(gone).toEqual(['7']);
    expect(fake.calls).toEqual([]);
  });

  it('spaces messages to the same chat', async () => {
    const fake = api([]);
    const sender = new TelegramSender(fake, { perChatGapMs: 120, globalGapMs: 0 });
    const t0 = Date.now();
    await Promise.all([sender.send('1', 'a'), sender.send('1', 'b'), sender.send('2', 'c')]);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(110);
    expect(fake.calls).toEqual(['a', 'c', 'b']); // chat 2 does not wait for chat 1
  });

  it('priority messages (login codes) jump the queue', async () => {
    const fake = api([]);
    const sender = new TelegramSender(fake, { perChatGapMs: 50, globalGapMs: 0 });
    const p = [sender.send('1', 'alert1'), sender.send('1', 'alert2')];
    p.push(sender.send('1', 'code', {}, { priority: true }));
    await Promise.all(p);
    expect(fake.calls.indexOf('code')).toBeLessThan(fake.calls.indexOf('alert2'));
  });
});

describe('scan interval (night mode, Paris time)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { currentIntervalMinutes, isNightTime } = require('../scheduler/interval') as typeof import('../scheduler/interval');

  it('scans every 2 min by day and every 10 min between 1h and 6h (Paris), DST included', () => {
    expect(isNightTime(new Date('2026-12-23T02:00:00Z'))).toBe(true); // 03:00 Paris (winter)
    expect(isNightTime(new Date('2026-12-23T05:30:00Z'))).toBe(false); // 06:30 Paris
    expect(isNightTime(new Date('2026-12-23T23:30:00Z'))).toBe(false); // 00:30 Paris
    expect(isNightTime(new Date('2026-07-01T03:30:00Z'))).toBe(true); // 05:30 Paris (summer)
    expect(isNightTime(new Date('2026-07-01T04:30:00Z'))).toBe(false); // 06:30 Paris
    expect(currentIntervalMinutes(new Date('2026-12-23T02:00:00Z'))).toBe(10);
    expect(currentIntervalMinutes(new Date('2026-12-23T12:00:00Z'))).toBe(2);
  });
});
