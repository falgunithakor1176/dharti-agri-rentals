import { z } from 'zod';
import { emptyToNull, optionalDecimalString } from '../../utils/geo.js';

export const equipmentIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Equipment id must be numeric'),
});

export const listEquipmentQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  categoryId: z.string().regex(/^\d+$/).optional(),
  kind: z.enum(['all', 'MACHINE', 'IMPLEMENT', 'TOOL']).default('all'),
  status: z.enum(['all', 'IN_SERVICE', 'OUT_OF_SERVICE', 'RETIRED']).default('all'),
  active: z.enum(['all', 'active', 'deactivated']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const createEquipmentSchema = z.object({
  categoryId: z.string().regex(/^\d+$/, 'Select a valid category'),
  assetCode: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(120),
  brandModel: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  status: z.enum(['IN_SERVICE', 'OUT_OF_SERVICE', 'RETIRED']).default('IN_SERVICE'),
  tracksHours: z.boolean().optional(),
  consumesFuel: z.boolean().optional(),
  currentHours: optionalDecimalString({ min: 0, max: 1000000, label: 'Current hours', maxDecimals: 2 }),
  serviceIntervalHours: optionalDecimalString({ min: 1, max: 100000, label: 'Service interval', maxDecimals: 2 }),
  purchaseYear: z.preprocess(
    emptyToNull,
    z.coerce.number().int().min(1980).max(2100).nullable().optional()
  ),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
});

export const updateEquipmentSchema = createEquipmentSchema.partial().extend({
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const equipmentReasonSchema = z.object({
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const equipmentRequiredReasonSchema = z.object({
  reason: z
    .string({ message: 'A reason is required for this action.' })
    .trim()
    .min(3, 'Reason must be at least 3 characters.')
    .max(300),
});
