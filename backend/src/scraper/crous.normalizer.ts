import { z } from 'zod';
import { CrousShapeError } from '../errors';
import { logger } from '../utils/logger';
import type { CrousHousingItem } from '../types/crous.types';
import type { NormalizedHousing } from '../types/domain.types';
import { locationFromAddress } from '../geo/location';
import {
  buildAccommodationUrl,
  buildImageUrl,
  detectHousingType,
  normalizeRentCents,
  pickRent,
} from './crous.parser';

/** Minimal contract the normaliser depends on. Extra fields are ignored. */
const itemSchema = z.object({
  id: z.union([z.number(), z.string()]),
  label: z.string().default(''),
  roomCount: z.number().nullish(),
  bedroomCount: z.number().nullish(),
  area: z
    .object({ min: z.number().nullish(), max: z.number().nullish() })
    .nullish(),
  available: z.boolean().nullish(),
  inUnavailabilityPeriod: z.boolean().nullish(),
  bookingData: z.object({ amount: z.number().nullish() }).nullish(),
  occupationModes: z
    .array(
      z.object({
        type: z.string(),
        rent: z.object({ min: z.number().nullish(), max: z.number().nullish() }).nullish(),
      }),
    )
    .default([]),
  medias: z.array(z.object({ src: z.string() })).nullish(),
  residence: z.object({
    label: z.string(),
    address: z.string(),
    entity: z.object({ name: z.string() }).nullish(),
    location: z.object({ lon: z.number(), lat: z.number() }).nullish(),
    medias: z.array(z.object({ src: z.string() })).nullish(),
  }),
});

export interface NormalizeContext {
  baseUrl: string;
  toolId: number;
}

/** Normalise a single item. Throws {@link CrousShapeError} if it cannot. */
export function normalizeItem(
  raw: CrousHousingItem,
  ctx: NormalizeContext,
): NormalizedHousing {
  const parsed = itemSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CrousShapeError('CROUS item failed validation', parsed.error.issues);
  }
  const item = parsed.data;

  const externalId = String(item.id);
  const rawLabel = item.label ?? '';
  const { rent, mode } = pickRent(
    (item.occupationModes ?? []).map((m) => ({
      type: m.type,
      rent: { min: m.rent?.min ?? 0, max: m.rent?.max ?? 0 },
    })),
  );

  const available =
    (item.available ?? false) === true && item.inUnavailabilityPeriod !== true;

  const media = item.medias?.[0]?.src ?? item.residence.medias?.[0]?.src ?? null;

  const address = item.residence.address.replace(/\s+/g, ' ').trim();

  return {
    externalId,
    residence: item.residence.label.replace(/\s+/g, ' ').trim(),
    crous: item.residence.entity?.name?.trim() || null,
    address,
    // Offline best effort; replaced by the official commune in housing.service.
    ...locationFromAddress(address),
    type: detectHousingType(rawLabel, item.roomCount, item.bedroomCount),
    rawLabel,
    surfaceMin: item.area?.min ?? null,
    surfaceMax: item.area?.max ?? item.area?.min ?? null,
    rent,
    bookingFee:
      item.bookingData?.amount != null
        ? normalizeRentCents(item.bookingData.amount)
        : null,
    charges: null,
    occupationMode: mode,
    available,
    lat: item.residence.location?.lat ?? null,
    lon: item.residence.location?.lon ?? null,
    imageUrl: buildImageUrl(ctx.baseUrl, media),
    url: buildAccommodationUrl(ctx.baseUrl, ctx.toolId, externalId),
  };
}

export interface NormalizeManyResult {
  housings: NormalizedHousing[];
  skipped: number;
}

/**
 * Normalise a batch resiliently: a handful of malformed items are logged and
 * skipped, but if the *majority* fail we assume the API shape changed and throw
 * so the run is recorded as failed instead of silently wiping the database.
 */
export function normalizeItems(
  items: CrousHousingItem[],
  ctx: NormalizeContext,
): NormalizeManyResult {
  const housings: NormalizedHousing[] = [];
  let skipped = 0;

  for (const raw of items) {
    try {
      housings.push(normalizeItem(raw, ctx));
    } catch (err) {
      skipped += 1;
      logger.warn('Skipping unparseable CROUS item', {
        id: (raw as { id?: unknown })?.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (items.length >= 5 && skipped > items.length / 2) {
    throw new CrousShapeError(
      `Normalisation failed for ${skipped}/${items.length} items — CROUS API shape likely changed`,
    );
  }

  return { housings, skipped };
}
