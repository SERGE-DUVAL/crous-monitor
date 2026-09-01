import { normalizeItem, normalizeItems } from '../scraper/crous.normalizer';
import { CrousShapeError } from '../errors';
import fixture from './fixtures/crous-response.sample.json';
import type { CrousHousingItem } from '../types/crous.types';

const ctx = { baseUrl: 'https://trouverunlogement.lescrous.fr', toolId: 47 };
const items = fixture.results.items as unknown as CrousHousingItem[];

describe('normalizeItem (against a real CROUS response)', () => {
  it('normalises the first fixture item end-to-end', () => {
    const tulle = items.find((i) => i.id === 1356)!;
    const h = normalizeItem(tulle, ctx);

    expect(h.externalId).toBe('1356');
    expect(h.residence).toBe('Résidence de Souilhac');
    expect(h.city).toBe('Tulle');
    expect(h.address).toContain('19000');
    expect(h.type).toBe('Chambre');
    expect(h.rent).toBe(236.14); // 23614 cents, "alone" mode
    expect(h.occupationMode).toBe('alone');
    expect(h.available).toBe(true);
    expect(h.url).toBe(
      'https://trouverunlogement.lescrous.fr/tools/47/accommodations/1356',
    );
    expect(h.charges).toBeNull();
  });

  it('normalises every fixture item without throwing', () => {
    for (const item of items) {
      const h = normalizeItem(item, ctx);
      expect(h.externalId).toBeTruthy();
      expect(typeof h.rent).toBe('number');
      expect(h.url).toContain('/accommodations/');
    }
  });

  it('throws CrousShapeError when the residence block is missing', () => {
    const broken = { id: 1, label: 'x', occupationModes: [], area: {}, available: true };
    expect(() => normalizeItem(broken as unknown as CrousHousingItem, ctx)).toThrow(
      CrousShapeError,
    );
  });
});

describe('normalizeItems (batch resilience)', () => {
  it('skips a few bad items but keeps the good ones', () => {
    const mixed = [
      ...items,
      { id: 'x', foo: 'bar' } as unknown as CrousHousingItem,
    ];
    const { housings, skipped } = normalizeItems(mixed, ctx);
    expect(housings).toHaveLength(items.length);
    expect(skipped).toBe(1);
  });

  it('throws when the majority of a non-trivial batch fails', () => {
    const mostlyBad = [
      items[0],
      ...Array.from({ length: 6 }, (_, i) => ({ id: i }) as unknown as CrousHousingItem),
    ];
    expect(() => normalizeItems(mostlyBad, ctx)).toThrow(CrousShapeError);
  });
});
