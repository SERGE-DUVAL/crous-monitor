import { CrousShapeError, CrousUnavailableError } from '../errors';
import { logger } from '../utils/logger';
import { config } from '../config';
import type { CrousHousingItem, CrousSearchResponse } from '../types/crous.types';

export interface FetchResult {
  items: CrousHousingItem[];
  toolId: number;
  total: number;
  /**
   * False when fewer items than announced came back (pagination cut short).
   * Disappearances must not be inferred from an incomplete answer.
   */
  complete: boolean;
}

export interface HousingSource {
  readonly kind: 'live' | 'mock';
  fetchRawItems(): Promise<FetchResult>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CrousConfig {
  baseUrl: string;
  toolId?: number;
  bbox: { west: number; south: number; east: number; north: number };
  pageSize: number;
  timeoutMs: number;
  maxRetries: number;
  userAgent: string;
}

const TOOL_ID_TTL_MS = 60 * 60 * 1000;
const MAX_PAGES = 20;

export class CrousScraper implements HousingSource {
  readonly kind = 'live' as const;

  private cachedToolId: { id: number; at: number } | null = null;

  constructor(private readonly cfg: CrousConfig = config.crous) {}

  async fetchRawItems(): Promise<FetchResult> {
    const toolId = await this.resolveToolId();
    const collected = new Map<number | string, CrousHousingItem>();
    let total: number | null = null;

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const response = await this.search(toolId, page);
      const items = response.results?.items;
      if (!Array.isArray(items)) {
        throw new CrousShapeError('CROUS response missing results.items array');
      }

      total = readTotal(response) ?? total;
      for (const item of items) collected.set(item.id, item);

      // Stop on an empty/short page, or once the announced total is reached.
      // (An unknown total no longer ends pagination after the first page.)
      if (items.length === 0 || items.length < this.cfg.pageSize) break;
      if (total !== null && collected.size >= total) break;
      logger.debug(`CROUS pagination: page ${page} done, ${collected.size}/${total ?? '?'}`);
    }

    const complete = total === null || collected.size >= total;
    if (!complete) {
      logger.warn(
        `CROUS returned ${collected.size}/${total} items after pagination — partial answer, ` +
          'disappearances will not be applied this scan',
      );
    }

    return {
      items: [...collected.values()],
      toolId,
      total: total ?? collected.size,
      complete,
    };
  }

  /** The tool id changes every campaign; discover it from the search page. */
  private async resolveToolId(): Promise<number> {
    if (this.cfg.toolId) return this.cfg.toolId;

    if (this.cachedToolId && Date.now() - this.cachedToolId.at < TOOL_ID_TTL_MS) {
      return this.cachedToolId.id;
    }

    try {
      const res = await this.request(`${this.cfg.baseUrl}/`, { method: 'GET' });
      const html = await res.text();
      const match =
        html.match(/tools\/(\d+)\/search/) ||
        html.match(/tools\/(\d+)\/rules/) ||
        html.match(/tools\/(\d+)/);
      if (!match) throw new Error('no tools/<id> pattern on the CROUS home page');
      const id = Number(match[1]);
      this.cachedToolId = { id, at: Date.now() };
      logger.info(`Discovered CROUS tool id: ${id}`);
      return id;
    } catch (err) {
      if (this.cachedToolId) {
        logger.warn('Tool id discovery failed, reusing cached value', {
          error: err instanceof Error ? err.message : String(err),
        });
        return this.cachedToolId.id;
      }
      throw new CrousUnavailableError('Could not determine CROUS tool id', err);
    }
  }

  private async search(toolId: number, page: number): Promise<CrousSearchResponse> {
    const { west, south, east, north } = this.cfg.bbox;
    const body = {
      idTool: toolId,
      need_aggregation: false,
      page,
      pageSize: this.cfg.pageSize,
      sector: null,
      occupationModes: [] as string[],
      location: [
        { lon: west, lat: north },
        { lon: east, lat: south },
      ],
      residence: null,
      precision: 3,
      equipment: [] as string[],
    };

    const res = await this.request(`${this.cfg.baseUrl}/api/fr/search/${toolId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });

    let json: unknown;
    try {
      json = await res.json();
    } catch (err) {
      throw new CrousShapeError('CROUS response was not valid JSON', err);
    }
    if (!json || typeof json !== 'object' || !('results' in json)) {
      throw new CrousShapeError('CROUS response missing "results"');
    }
    return json as CrousSearchResponse;
  }

  /** fetch with timeout + retry/backoff on transient failures. */
  private async request(url: string, init: RequestInit): Promise<Response> {
    const attempts = Math.max(1, this.cfg.maxRetries + 1);
    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
      try {
        const res = await fetch(url, {
          ...init,
          signal: controller.signal,
          headers: { 'User-Agent': this.cfg.userAgent, ...(init.headers ?? {}) },
        });

        if (res.ok) return res;

        // 4xx (except 429) is not worth retrying.
        if (res.status < 500 && res.status !== 429) {
          throw new CrousUnavailableError(`CROUS responded ${res.status}`, {
            status: res.status,
          });
        }
        lastError = new CrousUnavailableError(`CROUS responded ${res.status}`, {
          status: res.status,
        });
      } catch (err) {
        if (err instanceof CrousUnavailableError && err.details) throw err;
        lastError = err;
      } finally {
        clearTimeout(timer);
      }

      if (attempt < attempts) {
        const backoff = Math.min(2 ** attempt * 500, 15_000);
        logger.warn(
          `CROUS request failed (attempt ${attempt}/${attempts}), retrying in ${backoff}ms`,
          { url, error: lastError instanceof Error ? lastError.message : String(lastError) },
        );
        await sleep(backoff);
      }
    }

    throw new CrousUnavailableError(
      `CROUS request failed after ${attempts} attempts`,
      lastError instanceof Error ? lastError.message : String(lastError),
    );
  }
}

function readTotal(response: CrousSearchResponse): number | null {
  const t = response.results?.total;
  if (typeof t === 'number') return t;
  if (t && typeof t === 'object' && typeof t.value === 'number') return t.value;
  return null;
}

export const crousScraper = new CrousScraper();
