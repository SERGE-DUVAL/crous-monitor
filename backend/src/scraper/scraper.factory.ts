import { config } from '../config';
import { crousScraper, type HousingSource } from './crous.scraper';
import { mockCrousScraper } from './mock.scraper';

let override: HousingSource | null = null;

/** Returns the configured source (live HTTP or in-memory mock). */
export function getHousingSource(): HousingSource {
  if (override) return override;
  return config.scraperMode === 'mock' ? mockCrousScraper : crousScraper;
}

/** Test hook — force a specific source regardless of config. */
export function setHousingSourceForTests(source: HousingSource | null): void {
  override = source;
}
