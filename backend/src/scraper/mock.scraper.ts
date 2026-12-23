import { CrousUnavailableError } from '../errors';
import type { CrousHousingItem } from '../types/crous.types';
import type { FetchResult, HousingSource } from './crous.scraper';

/**
 * Deterministic in-memory CROUS source for tests and for running the whole
 * stack locally without touching the real site (`SCRAPER_MODE=mock`).
 */

export const MOCK_TOOL_ID = 999;

let seq = 1000;

export function buildMockItem(overrides: Partial<CrousHousingItem> = {}): CrousHousingItem {
  const { residence: residenceOverride, ...rest } = overrides;
  const id = rest.id ?? seq++;
  return {
    id,
    reference: String(id),
    label: 'Studio',
    roomCount: 1,
    bedCount: 1,
    bedroomCount: 0,
    area: { min: 18, max: 20 },
    available: true,
    inUnavailabilityPeriod: false,
    bookingData: { amount: 7000 },
    occupationModes: [{ type: 'alone', rent: { min: 45000, max: 45000 } }],
    equipments: [],
    medias: [],
    ...rest,
    residence: {
      label: `Résidence Test ${id}`,
      address: `${id} rue des Étudiants 75013 PARIS`,
      entity: { id: 1, name: 'Paris' },
      location: { lon: 2.35, lat: 48.85 },
      medias: [],
      ...(residenceOverride ?? {}),
    },
  };
}

/** A small fixed catalogue used by the auto-cycling dev scenario. */
function catalogue(): CrousHousingItem[] {
  return [
    buildMockItem({
      id: 9001,
      label: 'T1',
      occupationModes: [{ type: 'alone', rent: { min: 39000, max: 39000 } }],
      residence: {
        label: 'Résidence Jean Zay',
        address: '12 rue de la Paix 75002 PARIS',
        entity: { id: 1, name: 'Paris' },
        location: { lon: 2.33, lat: 48.87 },
      },
    }),
    buildMockItem({
      id: 9002,
      label: 'Studio',
      area: { min: 22, max: 22 },
      occupationModes: [{ type: 'alone', rent: { min: 52000, max: 52000 } }],
      residence: {
        label: 'Résidence Lumière',
        address: '5 avenue des Frères Lumière 69008 LYON',
        entity: { id: 19, name: 'Lyon' },
        location: { lon: 4.87, lat: 45.74 },
      },
    }),
    buildMockItem({
      id: 9003,
      label: 'Chambre en colocation',
      area: { min: 14, max: 14 },
      occupationModes: [{ type: 'house_sharing', rent: { min: 31000, max: 31000 } }],
      residence: {
        label: 'Résidence du Campus',
        address: '1 All. d\'Athènes, 67000 Strasbourg',
        entity: { id: 15, name: 'Strasbourg' },
        location: { lon: 7.75, lat: 48.58 },
      },
    }),
  ];
}

export class MockCrousScraper implements HousingSource {
  readonly kind = 'mock' as const;

  private items: CrousHousingItem[] = catalogue();
  private failNextError: Error | null = null;
  private failAlwaysError: Error | null = null;
  private delayMs = 0;
  private autoCycle = false;
  private incomplete = false;
  private tick = 0;

  async fetchRawItems(): Promise<FetchResult> {
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));

    if (this.failAlwaysError) throw this.failAlwaysError;
    if (this.failNextError) {
      const err = this.failNextError;
      this.failNextError = null;
      throw err;
    }

    if (this.autoCycle) this.applyAutoScenario();

    return {
      items: this.items.map((i) => ({ ...i })),
      toolId: MOCK_TOOL_ID,
      total: this.items.length,
      complete: !this.incomplete,
    };
  }

  // -- test controls -------------------------------------------------------- //

  setItems(items: CrousHousingItem[]): this {
    this.items = items;
    return this;
  }

  getItems(): CrousHousingItem[] {
    return this.items;
  }

  addItem(item: CrousHousingItem): this {
    this.items = [...this.items, item];
    return this;
  }

  removeItem(id: number | string): this {
    this.items = this.items.filter((i) => String(i.id) !== String(id));
    return this;
  }

  setItemAvailability(id: number | string, available: boolean): this {
    this.items = this.items.map((i) =>
      String(i.id) === String(id) ? { ...i, available } : i,
    );
    return this;
  }

  failNext(error: Error = new CrousUnavailableError('mock network failure')): this {
    this.failNextError = error;
    return this;
  }

  failAlways(error: Error | null): this {
    this.failAlwaysError = error;
    return this;
  }

  setDelay(ms: number): this {
    this.delayMs = ms;
    return this;
  }

  /** Simulate a truncated CROUS answer (pagination cut short). */
  setIncomplete(incomplete: boolean): this {
    this.incomplete = incomplete;
    return this;
  }

  enableAutoCycle(): this {
    this.autoCycle = true;
    return this;
  }

  reset(): this {
    this.items = catalogue();
    this.failNextError = null;
    this.failAlwaysError = null;
    this.delayMs = 0;
    this.autoCycle = false;
    this.incomplete = false;
    this.tick = 0;
    return this;
  }

  /** Drives new / disappeared / reappeared listings over successive scans. */
  private applyAutoScenario(): void {
    this.tick += 1;
    const base = catalogue();
    switch (this.tick % 5) {
      case 1:
        this.items = base;
        break;
      case 2:
        this.items = [
          ...base,
          buildMockItem({
            id: 9100,
            label: 'T1',
            occupationModes: [{ type: 'alone', rent: { min: 41000, max: 41000 } }],
            residence: {
              label: 'Résidence Nouvelle',
              address: '9 rue Neuve 33000 BORDEAUX',
              entity: { id: 4, name: 'Bordeaux' },
              location: { lon: -0.58, lat: 44.84 },
            },
          }),
        ];
        break;
      case 3:
        this.items = base.filter((i) => i.id !== 9003);
        break;
      case 4:
        this.items = base;
        break;
      default:
        this.items = base.map((i) =>
          i.id === 9002 ? { ...i, available: false } : i,
        );
    }
  }
}

export const mockCrousScraper = new MockCrousScraper();
