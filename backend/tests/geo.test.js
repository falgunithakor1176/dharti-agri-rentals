import { describe, it, expect } from 'vitest';
import {
  emptyToNull,
  latitudeSchema,
  longitudeSchema,
  accuracySchema,
  locationSourceSchema,
  requiredPositiveDecimalString,
  getRegionWarning,
  validateLatLngPair,
  areDecimalsEqual,
} from '../src/utils/geo.js';
import { createVillageSchema } from '../src/modules/villages/villages.schemas.js';
import { createFieldSchema } from '../src/modules/fields/fields.schemas.js';
import { areDecimalsEqual as frontendAreDecimalsEqual } from '../../frontend/src/lib/decimal.js';

describe('geo & decimal utilities', () => {
  it('converts blank/whitespace strings to null and never coerces to 0', () => {
    expect(emptyToNull('')).toBeNull();
    expect(emptyToNull('   ')).toBeNull();
    expect(emptyToNull(null)).toBeNull();
    expect(emptyToNull(undefined)).toBeUndefined();
    expect(emptyToNull('0')).toBe('0');

    expect(latitudeSchema.parse('')).toBeNull();
    expect(latitudeSchema.parse('   ')).toBeNull();
    expect(longitudeSchema.parse('')).toBeNull();
    expect(accuracySchema.parse('')).toBeNull();
    expect(locationSourceSchema.parse('')).toBeNull();
  });

  it('validates decimal strings, precision limits, and coordinate bounds', () => {
    expect(latitudeSchema.parse('22.719568')).toBe('22.719568');
    expect(longitudeSchema.parse(75.857727)).toBe('75.857727');
    expect(latitudeSchema.parse('0')).toBe('0');
    expect(latitudeSchema.safeParse('91').success).toBe(false);
    expect(latitudeSchema.safeParse('-90.1').success).toBe(false);
    expect(longitudeSchema.safeParse('180.0001').success).toBe(false);
    expect(latitudeSchema.safeParse('22.1234567').success).toBe(false);
    expect(latitudeSchema.safeParse('abc').success).toBe(false);
    expect(accuracySchema.safeParse('-5').success).toBe(false);
  });

  it('validates positive area decimal strings with exact precision', () => {
    const areaSchema = requiredPositiveDecimalString({ max: 10000, label: 'Area', maxDecimals: 3 });
    expect(areaSchema.parse('12.500')).toBe('12.500');
    expect(areaSchema.parse('0.125')).toBe('0.125');
    expect(areaSchema.safeParse('0').success).toBe(false);
    expect(areaSchema.safeParse('-2').success).toBe(false);
    expect(areaSchema.safeParse('1.2345').success).toBe(false);
    expect(areaSchema.safeParse('10001').success).toBe(false);
  });

  it('validates lat/lng pairs together and flags swapped MP coordinates', () => {
    expect(validateLatLngPair(null, null)).toBe(true);
    expect(validateLatLngPair(undefined, undefined)).toBe(true);
    expect(validateLatLngPair('22.7', '75.8')).toBe(true);
    expect(validateLatLngPair('22.7', null)).toBe(false);
    expect(validateLatLngPair(null, '75.8')).toBe(false);

    expect(getRegionWarning(null, null)).toBeNull();
    expect(getRegionWarning('22.7196', '75.8577')).toBeNull();
    expect(getRegionWarning('75.8577', '22.7196')).toBe('COORDINATES_OUTSIDE_MP_REGION');
    expect(getRegionWarning('28.6139', '77.2090')).toBe('COORDINATES_OUTSIDE_MP_REGION');
  });

  it('enforces schema-level GPS pair and locationSource rules', () => {
    const villageNoGps = createVillageSchema.parse({
      name: 'Sanwer',
      latitude: '',
      longitude: '   ',
      acrePerBigha: '',
    });
    expect(villageNoGps.latitude).toBeNull();
    expect(villageNoGps.longitude).toBeNull();
    expect(villageNoGps.acrePerBigha).toBeNull();

    const halfVillage = createVillageSchema.safeParse({
      name: 'Sanwer',
      latitude: '22.97',
      longitude: '',
    });
    expect(halfVillage.success).toBe(false);

    const fieldNoGps = createFieldSchema.parse({
      fieldName: 'North Plot',
      villageId: '1',
      areaValue: '4.250',
      areaUnit: 'BIGHA',
      latitude: '',
      longitude: '',
      locationAccuracyM: '',
      locationSource: '',
    });
    expect(fieldNoGps.latitude).toBeNull();
    expect(fieldNoGps.longitude).toBeNull();
    expect(fieldNoGps.locationSource).toBeNull();

    const fieldMissingSource = createFieldSchema.safeParse({
      fieldName: 'North Plot',
      villageId: '1',
      areaValue: '4.250',
      areaUnit: 'BIGHA',
      latitude: '22.7196',
      longitude: '75.8577',
    });
    expect(fieldMissingSource.success).toBe(false);

    const fieldSourceWithoutCoords = createFieldSchema.safeParse({
      fieldName: 'North Plot',
      villageId: '1',
      areaValue: '4.250',
      areaUnit: 'ACRE',
      latitude: '',
      longitude: '',
      locationSource: 'MAP_PIN',
    });
    expect(fieldSourceWithoutCoords.success).toBe(false);
  });

  it('compares equivalent decimal coordinates accurately without float rounding', () => {
    expect(areDecimalsEqual('22.977', '22.977000')).toBe(true);
    expect(areDecimalsEqual('075.8340', '75.834')).toBe(true);
    expect(areDecimalsEqual('0', '0.000000')).toBe(true);
    expect(areDecimalsEqual('-0.0', '0')).toBe(true);
    expect(areDecimalsEqual(null, undefined)).toBe(true);
    expect(areDecimalsEqual('22.977000', '22.977001')).toBe(false);
    expect(areDecimalsEqual('22.977000', null)).toBe(false);
  });

  it('keeps frontend decimal equality helper aligned with backend for field snapshots (BUG-04)', () => {
    for (const [a, b, expected] of [
      ['12', '12.0', true],
      ['12', '12.000', true],
      ['012.00', '12.000', true],
      ['12.000', '12.001', false],
      ['0', '-0.0', true],
      ['', null, true],
      ['12.50', '12.5', true],
    ]) {
      expect(frontendAreDecimalsEqual(a, b)).toBe(expected);
      expect(areDecimalsEqual(a, b)).toBe(expected);
    }
  });
});
