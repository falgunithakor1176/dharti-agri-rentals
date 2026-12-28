import { z } from 'zod';

/**
 * Converts empty/whitespace strings to null BEFORE numeric coercion so
 * blank optional inputs (e.g. GPS latitude/longitude) NEVER coerce to 0.
 */
export function emptyToNull(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  return val;
}

export const optionalDecimalString = ({ min, max, label, maxDecimals = 6 }) =>
  z.preprocess(
    emptyToNull,
    z
      .union([z.string(), z.number()])
      .transform((val) => String(val).trim())
      .refine((s) => /^-?\d+(\.\d+)?$/.test(s), `${label} must be a valid decimal number`)
      .refine((s) => {
        const parts = s.split('.');
        return !parts[1] || parts[1].length <= maxDecimals;
      }, `${label} supports at most ${maxDecimals} decimal places`)
      .refine((s) => Number.isFinite(Number(s)) && Number(s) >= min && Number(s) <= max, `${label} must be between ${min} and ${max}`)
      .nullable()
      .optional()
  );

export const requiredPositiveDecimalString = ({ max = 10000, label = 'Value', maxDecimals = 3 }) =>
  z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((s) => /^\d+(\.\d+)?$/.test(s), `${label} must be a valid positive number`)
    .refine((s) => {
      const parts = s.split('.');
      return !parts[1] || parts[1].length <= maxDecimals;
    }, `${label} supports at most ${maxDecimals} decimal places`)
    .refine(
      (s) => Number.isFinite(Number(s)) && Number(s) > 0 && Number(s) <= max,
      `${label} must be greater than 0 and at most ${max}`
    );

export const latitudeSchema = optionalDecimalString({
  min: -90,
  max: 90,
  label: 'Latitude',
  maxDecimals: 6,
});

export const longitudeSchema = optionalDecimalString({
  min: -180,
  max: 180,
  label: 'Longitude',
  maxDecimals: 6,
});

export const accuracySchema = optionalDecimalString({
  min: 0,
  max: 100000,
  label: 'Location accuracy',
  maxDecimals: 2,
});

export const locationSourceSchema = z.preprocess(
  emptyToNull,
  z.enum(['DEVICE_GPS', 'MAP_PIN', 'MANUAL_ENTRY']).nullable().optional()
);

/**
 * Soft non-blocking sanity check for Indore / western Madhya Pradesh operating region.
 * Catches accidental swapped latitude/longitude inputs like (75.8, 22.7).
 */
export function getRegionWarning(latitude, longitude) {
  if (latitude == null || longitude == null) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (lat < 21 || lat > 25 || lng < 74 || lng > 78) {
    return 'COORDINATES_OUTSIDE_MP_REGION';
  }
  return null;
}

export function validateLatLngPair(latitude, longitude) {
  const hasLat = latitude !== null && latitude !== undefined;
  const hasLng = longitude !== null && longitude !== undefined;
  return hasLat === hasLng;
}

/**
 * Exact string-based decimal equality helper (avoids IEEE-754 float rounding).
 * Treats null/undefined as equal, and treats equivalent decimals like
 * "22.977" and "22.977000" (or "-0" and "0.00") as equal.
 */
function normalizeDecimalForComparison(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === '') return null;
  const match = s.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) return s;
  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2].replace(/^0+(?=\d)/, '');
  const fracPart = (match[3] || '').replace(/0+$/, '');
  const normalized = fracPart ? `${intPart}.${fracPart}` : intPart;
  if (normalized === '0') return '0';
  return `${sign}${normalized}`;
}

export function areDecimalsEqual(a, b) {
  return normalizeDecimalForComparison(a) === normalizeDecimalForComparison(b);
}
