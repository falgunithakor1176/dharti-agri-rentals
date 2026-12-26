import { describe, it, expect } from 'vitest';
import { isValidPhoneInput } from '../../frontend/src/lib/phone.js';
import { buildEquipmentFormSchema } from '../../frontend/src/features/fleet/equipmentSchemas.js';
import { villageFormSchema, fieldFormSchema } from '../../frontend/src/features/masterData/masterDataSchemas.js';
import {
  DEFAULT_COVERAGE_CENTER,
  DEFAULT_COVERAGE_RADIUS_KM,
  clusterByProjectedGrid,
  haversineDistanceKm,
  parseCoordPair,
  partitionVillagesByCoverage,
} from '../../frontend/src/features/masterData/components/coverageMapUtils.js';
import {
  getIstDateInput,
  istDateTimeInputToIso,
  toIstDateTimeInput,
} from '../../frontend/src/lib/dateTime.js';
import { normalizePhone } from '../src/utils/phone.js';

describe('frontend validation helpers parity (Step 3)', () => {
  it('keeps frontend isValidPhoneInput aligned with backend normalizePhone', () => {
    const cases = [
      ['9876543210', true],
      ['6876543210', true],
      ['78765 43210', true],
      ['088765-43210', true],
      ['91 9876543210', true],
      ['+91 98765-43210', true],
      ['+14155551234', true],
      ['', false],
      ['12345', false],
      ['0123456789', false],
      ['5876543210', false],
      ['05876543210', false],
      ['915876543210', false],
      ['+915876543210', false],
      ['abc', false],
    ];

    for (const [input, expected] of cases) {
      expect(isValidPhoneInput(input)).toBe(expected);
      let backendOk = true;
      try {
        normalizePhone(input);
      } catch {
        backendOk = false;
      }
      expect(backendOk).toBe(expected);
    }
  });

  it('validates equipment form fields, decimals, and BUG-07 status reason rules', () => {
    const createSchema = buildEquipmentFormSchema({ isEdit: false, isHi: false });
    expect(
      createSchema.safeParse({
        categoryId: '1',
        assetCode: 'TR-10',
        name: 'Tractor 10',
        brandModel: 'Mahindra 575 DI',
        status: 'IN_SERVICE',
        tracksHours: true,
        currentHours: '125.50',
        serviceIntervalHours: '250.00',
        purchaseYear: '2024',
        notes: '',
        reason: '',
      }).success
    ).toBe(true);

    // Invalid decimal precision / year / negative hours
    expect(
      createSchema.safeParse({
        categoryId: '1',
        assetCode: 'T',
        name: 'X',
        brandModel: '',
        status: 'IN_SERVICE',
        tracksHours: true,
        currentHours: '-5',
        serviceIntervalHours: '250.123',
        purchaseYear: '1800',
        notes: '',
        reason: '',
      }).success
    ).toBe(false);

    // Edit same status -> reason NOT required
    const editSchema = buildEquipmentFormSchema({
      isEdit: true,
      initialStatus: 'IN_SERVICE',
      isHi: false,
    });
    const base = {
      categoryId: '1',
      assetCode: 'TR-10',
      name: 'Tractor 10',
      brandModel: '',
      tracksHours: true,
      currentHours: '10.00',
      serviceIntervalHours: '250.00',
      purchaseYear: '2024',
      notes: '',
    };
    expect(editSchema.safeParse({ ...base, status: 'IN_SERVICE', reason: '' }).success).toBe(true);

    // Edit changing status -> mandatory reason >= 3 chars
    expect(editSchema.safeParse({ ...base, status: 'OUT_OF_SERVICE', reason: '' }).success).toBe(false);
    expect(
      editSchema.safeParse({ ...base, status: 'OUT_OF_SERVICE', reason: 'Clutch repair' }).success
    ).toBe(true);

    // Retired unit cannot change status in ordinary edit form
    const retiredSchema = buildEquipmentFormSchema({
      isEdit: true,
      initialStatus: 'RETIRED',
      isHi: false,
    });
    expect(
      retiredSchema.safeParse({ ...base, status: 'IN_SERVICE', reason: 'Try bypass' }).success
    ).toBe(false);
    expect(retiredSchema.safeParse({ ...base, status: 'RETIRED', reason: '' }).success).toBe(true);
  });

  it('validates village and field GPS coordinate pairs accurately across all states', () => {
    const baseVillage = {
      name: 'Sanwer',
      blockName: 'Sanwer',
      district: 'Indore',
      state: 'Madhya Pradesh',
      acrePerBigha: '',
      bighaLabel: '',
      locationNote: '',
      reason: '',
    };

    // Both blank or whitespace -> valid (GPS is optional)
    expect(villageFormSchema.safeParse({ ...baseVillage, latitude: '', longitude: '' }).success).toBe(true);
    expect(villageFormSchema.safeParse({ ...baseVillage, latitude: '   ', longitude: ' ' }).success).toBe(true);
    // Both valid coordinates -> valid
    expect(
      villageFormSchema.safeParse({ ...baseVillage, latitude: '22.976200', longitude: '75.833600' }).success
    ).toBe(true);
    // Only one coordinate provided -> pair error on latitude
    const oneLat = villageFormSchema.safeParse({ ...baseVillage, latitude: '22.976200', longitude: '' });
    expect(oneLat.success).toBe(false);
    expect(oneLat.error.issues[0].path).toEqual(['latitude']);
    const oneLng = villageFormSchema.safeParse({ ...baseVillage, latitude: '', longitude: '75.833600' });
    expect(oneLng.success).toBe(false);
    expect(oneLng.error.issues[0].path).toEqual(['latitude']);
    // Out-of-range coordinates -> validation error
    expect(
      villageFormSchema.safeParse({ ...baseVillage, latitude: '95.0', longitude: '75.833600' }).success
    ).toBe(false);
    expect(
      villageFormSchema.safeParse({ ...baseVillage, latitude: '22.976200', longitude: '-185.0' }).success
    ).toBe(false);

    // Same cross-field check on fieldFormSchema + locationSource rule
    const baseField = {
      fieldName: 'North Plot',
      villageId: '1',
      areaValue: '4.5',
      areaUnit: 'ACRE',
      landmark: '',
      soilType: '',
      locationAccuracyM: '',
      locationSource: '',
      reason: '',
    };
    expect(fieldFormSchema.safeParse({ ...baseField, latitude: '', longitude: '' }).success).toBe(true);
    expect(
      fieldFormSchema.safeParse({
        ...baseField,
        latitude: '22.976200',
        longitude: '75.833600',
        locationAccuracyM: '12.50',
        locationSource: 'DEVICE_GPS',
      }).success
    ).toBe(true);
    expect(
      fieldFormSchema.safeParse({
        ...baseField,
        latitude: '22.976200',
        longitude: '75.833600',
        locationSource: '',
      }).success
    ).toBe(false);
    expect(
      fieldFormSchema.safeParse({
        ...baseField,
        latitude: '22.976200',
        longitude: '',
        locationSource: 'DEVICE_GPS',
      }).success
    ).toBe(false);
  });

  it('partitions distant village outliers safely and clusters projected markers deterministically', () => {
    // Coord validation rejects blanks, nulls, and out-of-range values
    expect(parseCoordPair('', '')).toBeNull();
    expect(parseCoordPair(null, 75.85)).toBeNull();
    expect(parseCoordPair(95, 75.85)).toBeNull();
    expect(parseCoordPair(22.9765, 75.8321)).toEqual({ lat: 22.9765, lng: 75.8321 });

    // Distance Indore -> jogan (Lucknow area ~26.783908, 80.991957) is ~680 km
    const dist = haversineDistanceKm(
      { lat: DEFAULT_COVERAGE_CENTER[0], lng: DEFAULT_COVERAGE_CENTER[1] },
      { lat: 26.783908, lng: 80.991957 }
    );
    expect(dist).toBeGreaterThan(650);
    expect(dist).toBeLessThan(710);

    // Partition keeps valid distant outlier accessible without discarding it, skips null coords
    const sample = [
      { id: '1', name: 'Sanwer', latitude: '22.9765', longitude: '75.8321', farmerCount: 35 },
      { id: '2', name: 'Kajlana', latitude: '22.9912', longitude: '75.8742', farmerCount: 30 },
      { id: '31', name: 'Banjari', latitude: null, longitude: null, farmerCount: 28 },
      { id: '41', name: 'jogan', latitude: '26.783908', longitude: '80.991957', farmerCount: 1 },
    ];
    const partitioned = partitionVillagesByCoverage(sample, {
      center: DEFAULT_COVERAGE_CENTER,
      radiusKm: DEFAULT_COVERAGE_RADIUS_KM,
    });
    expect(partitioned.allMapped.map((v) => v.id)).toEqual(['1', '2', '41']);
    expect(partitioned.inRegion.map((v) => v.id)).toEqual(['1', '2']);
    expect(partitioned.outliers.map((v) => v.id)).toEqual(['41']);
    expect(partitioned.missingOrInvalidCount).toBe(1);

    // Nearby points cluster at low scale (small multiplier) and separate when zoomed in
    const zoomedOut = clusterByProjectedGrid(
      partitioned.inRegion,
      (lat, lng) => ({ x: lng * 100, y: lat * 100 }),
      50
    );
    expect(zoomedOut).toHaveLength(1);
    expect(zoomedOut[0].count).toBe(2);

    const zoomedIn = clusterByProjectedGrid(
      partitioned.inRegion,
      (lat, lng) => ({ x: lng * 5000, y: lat * 5000 }),
      50
    );
    expect(zoomedIn).toHaveLength(2);
  });

  it('formats and converts IST (Asia/Kolkata) dates and datetime-local strings without UTC drift', () => {
    // 2026-12-26T20:31:00Z == 2026-12-27 02:01 IST (must NOT roll back to 2026-12-26!)
    const utcNight = '2026-12-26T20:31:00.000Z';
    expect(getIstDateInput(utcNight)).toBe('2026-12-27');
    expect(toIstDateTimeInput(utcNight)).toBe('2026-12-27T02:01');
    expect(istDateTimeInputToIso('2026-12-27T02:01')).toBe(utcNight);
  });
});
