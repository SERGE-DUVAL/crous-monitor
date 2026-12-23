import { z } from 'zod';

export const requestCodeSchema = z.object({ phone: z.string().trim().min(3).max(40) }).strict();

export const verifyCodeSchema = z
  .object({
    phone: z.string().trim().min(3).max(40),
    code: z.string().trim().min(4).max(12),
  })
  .strict();

export const adminLoginSchema = z.object({ password: z.string().min(1).max(500) }).strict();

export const createUserSchema = z
  .object({
    phone: z.string().trim().min(3).max(40),
    name: z.string().trim().max(60).default(''),
  })
  .strict();

export const updateUserSchema = z
  .object({
    phone: z.string().trim().min(3).max(40).optional(),
    name: z.string().trim().max(60).optional(),
    active: z.boolean().optional(),
    receivesAdminAlerts: z.boolean().optional(),
  })
  .strict();

export const broadcastSchema = z
  .object({ message: z.string().trim().min(1).max(1500) })
  .strict();

export const housingQuerySchema = z.object({
  scope: z.enum(['mine', 'all']).default('all'),
  status: z.enum(['available', 'unavailable', 'disappeared']).optional(),
  sort: z.enum(['recent', 'rent_asc', 'rent_desc', 'city']).optional(),
  limit: z.coerce.number().int().min(1).max(5000).optional(),
});

export const citySearchSchema = z.object({ q: z.string().trim().min(2).max(60) });

export const idParamSchema = z.coerce.number().int().positive();

export const emptyBodySchema = z.object({}).strict();
