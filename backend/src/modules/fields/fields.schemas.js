import { z } from 'zod';
import {
  accuracySchema,
  emptyToNull,
  latitudeSchema,
  locationSourceSchema,
  longitudeSchema,
  requiredPositiveDecimalString,
  validateLatLngPair,
} from '../../utils/geo.js';

export const fieldIdParamSchema = z.object({
  fieldId: z.string().regex(/^\d+$/, 'Field id must be numeric'),
});

export const farmerIdParamSchemaForFields = z.object({
  farmerId: z.string().regex(/^\d+$/, 'Farmer id must be numeric'),
});

export const listFieldsQuerySchema = z.object({
  status: z.enum(['active', 'deactivated', 'all']).default('active'),
});

export const mapPinsQuerySchema = z.object({
  villageId: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(2500).default(2000),
});

export const fieldReasonSchema = z.object({
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const createFieldSchema = z
  .object({
    fieldName: z.string().trim().min(2, 'Field name is required').max(120),
    villageId: z.string().regex(/^\d+$/, 'Select a valid village'),
    areaValue: requiredPositiveDecimalString({ max: 10000, label: 'Area value', maxDecimals: 3 }),
    areaUnit: z.enum(['ACRE', 'BIGHA']),
    landmark: z.preprocess(emptyToNull, z.string().trim().max(240).nullable().optional()),
    soilType: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
    latitude: latitudeSchema,
    longitude: longitudeSchema,
    locationAccuracyM: accuracySchema,
    locationSource: locationSourceSchema,
  })
  .refine((d) => validateLatLngPair(d.latitude, d.longitude), {
    message: 'Both latitude and longitude must be provided together (or leave both blank).',
    path: ['latitude'],
  })
  .refine(
    (d) => {
      const hasCoords = d.latitude != null && d.longitude != null;
      if (!hasCoords) {
        return d.locationSource == null && d.locationAccuracyM == null;
      }
      return d.locationSource != null;
    },
    {
      message: 'locationSource is required when coordinates are provided, and must be empty when cleared.',
      path: ['locationSource'],
    }
  );

export const updateFieldSchema = z.object({
  fieldName: z.string().trim().min(2).max(120).optional(),
  villageId: z.string().regex(/^\d+$/).optional(),
  areaValue: requiredPositiveDecimalString({ max: 10000, label: 'Area value', maxDecimals: 3 }).optional(),
  areaUnit: z.enum(['ACRE', 'BIGHA']).optional(),
  landmark: z.preprocess(emptyToNull, z.string().trim().max(240).nullable().optional()),
  soilType: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  locationAccuracyM: accuracySchema,
  locationSource: locationSourceSchema,
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});
