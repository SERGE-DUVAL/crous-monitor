import { z } from 'zod';

/** "" and whitespace-only become null; otherwise trimmed string. */
const optionalText = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null) return null;
    const t = v.trim();
    return t === '' ? null : t;
  });

const optionalNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Expected a number' });
      return z.NEVER;
    }
    return n;
  })
  .pipe(z.number().min(0).max(100_000).nullable().optional());

const toggleSchema = z
  .object({
    city: z.boolean(),
    region: z.boolean(),
    residence: z.boolean(),
    type: z.boolean(),
    minRent: z.boolean(),
    maxRent: z.boolean(),
    minSurface: z.boolean(),
    keywords: z.boolean(),
    availableOnly: z.boolean(),
  })
  .partial();

export const configUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    city: optionalText,
    region: optionalText,
    residence: optionalText,
    type: optionalText,
    minRent: optionalNumber,
    maxRent: optionalNumber,
    minSurface: optionalNumber,
    keywords: optionalText,
    availableOnly: z.boolean().optional(),
    enabledFilters: toggleSchema.optional(),
  })
  .strict();

export type ConfigUpdateInput = z.infer<typeof configUpdateSchema>;

export const pushSubscribeSchema = z
  .object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
    expirationTime: z.union([z.number(), z.null()]).optional(),
  })
  .passthrough();

export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url(),
});

export const housingQuerySchema = z.object({
  status: z.enum(['available', 'unavailable', 'disappeared']).optional(),
  city: z.string().trim().min(1).optional(),
  type: z.string().trim().min(1).optional(),
  sort: z.enum(['recent', 'rent_asc', 'rent_desc', 'city']).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});
