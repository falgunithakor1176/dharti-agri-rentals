import { z } from 'zod';
import { isValidPhoneInput } from '../../lib/phone.js';

const optionalDecimal = ({ min, max, label, maxDecimals = 6 }) =>
  z
    .string()
    .trim()
    .refine(
      (s) => s === '' || /^-?\d+(\.\d+)?$/.test(s),
      `${label} must be a valid decimal number`
    )
    .refine(
      (s) => {
        if (s === '') return true;
        const frac = s.split('.')[1];
        return !frac || frac.length <= maxDecimals;
      },
      `${label} supports at most ${maxDecimals} decimal places`
    )
    .refine(
      (s) => {
        if (s === '') return true;
        const n = Number(s);
        return Number.isFinite(n) && n >= min && n <= max;
      },
      `${label} must be between ${min} and ${max}`
    );

export const villageFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Village name is required').max(120),
    blockName: z.string().trim().max(120),
    district: z.string().trim().min(2, 'District is required').max(120),
    state: z.string().trim().min(2, 'State is required').max(120),
    acrePerBigha: optionalDecimal({
      min: 0.000001,
      max: 50,
      label: 'Bigha-to-acre factor',
      maxDecimals: 6,
    }),
    bighaLabel: z.string().trim().max(160),
    latitude: optionalDecimal({ min: -90, max: 90, label: 'Latitude', maxDecimals: 6 }),
    longitude: optionalDecimal({ min: -180, max: 180, label: 'Longitude', maxDecimals: 6 }),
    locationNote: z.string().trim().max(240),
    reason: z.string().trim().max(300),
  })
  .refine((d) => (d.latitude === '') === (d.longitude === ''), {
    message: 'Enter both latitude and longitude together, or leave both blank.',
    path: ['latitude'],
  });

export const farmerFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z
    .string()
    .trim()
    .refine(isValidPhoneInput, 'Enter a valid 10-digit Indian mobile number starting with 6–9'),
  villageId: z.string().regex(/^\d+$/, 'Please select a home village'),
  preferredLanguage: z.enum(['en', 'hi']),
  phoneOwnerNote: z.string().trim().max(200),
  notes: z.string().trim().max(500),
});

export const fieldFormSchema = z
  .object({
    fieldName: z.string().trim().min(2, 'Field name is required').max(120),
    villageId: z.string().regex(/^\d+$/, 'Please select a village'),
    areaValue: z
      .string()
      .trim()
      .refine((s) => /^\d+(\.\d+)?$/.test(s), 'Enter a valid positive number')
      .refine((s) => {
        const frac = s.split('.')[1];
        return !frac || frac.length <= 3;
      }, 'Supports at most 3 decimal places')
      .refine((s) => Number(s) > 0 && Number(s) <= 10000, 'Must be between 0.001 and 10,000'),
    areaUnit: z.enum(['BIGHA', 'ACRE']),
    landmark: z.string().trim().max(240),
    soilType: z.string().trim().max(80),
    latitude: optionalDecimal({ min: -90, max: 90, label: 'Latitude', maxDecimals: 6 }),
    longitude: optionalDecimal({ min: -180, max: 180, label: 'Longitude', maxDecimals: 6 }),
    locationAccuracyM: optionalDecimal({ min: 0, max: 100000, label: 'Accuracy', maxDecimals: 2 }),
    locationSource: z.enum(['', 'DEVICE_GPS', 'MAP_PIN', 'MANUAL_ENTRY']),
    reason: z.string().trim().max(300),
  })
  .refine((d) => (d.latitude === '') === (d.longitude === ''), {
    message: 'Enter both latitude and longitude together, or leave both blank.',
    path: ['latitude'],
  })
  .refine(
    (d) => {
      const hasCoords = d.latitude !== '' && d.longitude !== '';
      if (!hasCoords) return true;
      return d.locationSource !== '';
    },
    {
      message: 'Select how these coordinates were captured.',
      path: ['locationSource'],
    }
  );
