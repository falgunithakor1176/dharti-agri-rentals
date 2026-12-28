import { z } from 'zod';
import {
  emptyToNull,
  latitudeSchema,
  longitudeSchema,
  optionalDecimalString,
  validateLatLngPair,
} from '../../utils/geo.js';

export const villageIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Village id must be numeric'),
});

export const mapSummaryQuerySchema = z.object({
  status: z.enum(['active', 'all']).default('active'),
  configuredOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const listVillagesQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z.enum(['all', 'active', 'deactivated']).default('all'),
  factorStatus: z.enum(['all', 'configured', 'unconfigured']).default('all'),
  gpsStatus: z.enum(['all', 'mapped', 'unmapped']).default('all'),
  sort: z.enum(['name_asc', 'id_asc', 'farmers_desc']).default('name_asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

const acrePerBighaSchema = optionalDecimalString({
  min: 0.000001,
  max: 50,
  label: 'Bigha-to-acre factor',
  maxDecimals: 6,
});

export const createVillageSchema = z
  .object({
    name: z.string().trim().min(2, 'Village name is required').max(120),
    blockName: z.string().trim().max(120).optional().default(''),
    district: z.string().trim().min(2).max(120).optional().default('Indore'),
    state: z.string().trim().min(2).max(120).optional().default('Madhya Pradesh'),
    acrePerBigha: acrePerBighaSchema,
    bighaLabel: z.preprocess(emptyToNull, z.string().trim().max(160).nullable().optional()),
    latitude: latitudeSchema,
    longitude: longitudeSchema,
    locationNote: z.preprocess(emptyToNull, z.string().trim().max(240).nullable().optional()),
  })
  .refine((d) => validateLatLngPair(d.latitude, d.longitude), {
    message: 'Both latitude and longitude must be provided together (or leave both blank).',
    path: ['latitude'],
  });

export const updateVillageSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  blockName: z.string().trim().max(120).optional(),
  district: z.string().trim().min(2).max(120).optional(),
  state: z.string().trim().min(2).max(120).optional(),
  acrePerBigha: acrePerBighaSchema,
  bighaLabel: z.preprocess(emptyToNull, z.string().trim().max(160).nullable().optional()),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  locationNote: z.preprocess(emptyToNull, z.string().trim().max(240).nullable().optional()),
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const villageReasonSchema = z.object({
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});
