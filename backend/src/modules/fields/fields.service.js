import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { areDecimalsEqual, getRegionWarning, validateLatLngPair } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { findFarmerById, findFarmerByIdForShare } from '../farmers/farmers.repository.js';
import { findVillageByIdForShare } from '../villages/villages.repository.js';
import {
  findFieldById,
  findFieldByIdForUpdate,
  getMappedFieldPins,
  insertField,
  listFieldsByFarmer,
  setFieldActive,
  updateFieldRow,
} from './fields.repository.js';

export function toFieldDto(row) {
  const regionWarning = getRegionWarning(row.latitude, row.longitude);
  return {
    id: String(row.id),
    farmerId: String(row.farmer_id),
    villageId: String(row.village_id),
    villageName: row.village_name || null,
    villageBlockName: row.village_block_name || null,
    fieldName: row.field_name,
    areaValue: row.area_value,
    areaUnit: row.area_unit,
    acrePerBighaUsed: row.acre_per_bigha_used,
    areaAcres: row.area_acres,
    landmark: row.landmark,
    soilType: row.soil_type,
    latitude: row.latitude,
    longitude: row.longitude,
    locationAccuracyM: row.location_accuracy_m,
    locationSource: row.location_source,
    locationCapturedAt: row.location_captured_at,
    isActive: row.is_active,
    deactivatedAt: row.deactivated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(regionWarning ? { regionWarning } : {}),
  };
}

export function createFieldsService({ db }) {
  return {
    async getMapPins({ villageId = null, limit = 2000 }) {
      const { rows, totalMapped } = await getMappedFieldPins(db, { villageId, limit });
      return {
        pins: rows.map((r) => ({
          id: String(r.id),
          fieldName: r.field_name,
          villageId: String(r.village_id),
          villageName: r.village_name,
          farmerId: String(r.farmer_id),
          farmerName: r.farmer_name,
          areaAcres: r.area_acres,
          areaValue: r.area_value,
          areaUnit: r.area_unit,
          latitude: r.latitude,
          longitude: r.longitude,
          locationSource: r.location_source,
          locationAccuracyM: r.location_accuracy_m,
          landmark: r.landmark,
        })),
        meta: {
          totalMapped,
          returned: rows.length,
          truncated: rows.length < totalMapped,
        },
      };
    },

    async listByFarmer(farmerId, status = 'active') {
      const farmer = await findFarmerById(db, farmerId);
      if (!farmer) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
      const rows = await listFieldsByFarmer(db, farmerId, status);
      return rows.map(toFieldDto);
    },

    async getFieldById(fieldId) {
      const row = await findFieldById(db, fieldId);
      if (!row) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');
      return toFieldDto(row);
    },

    async createField(farmerId, data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Lock order: farmers -> villages -> fields
          const farmer = await findFarmerByIdForShare(client, farmerId);
          if (!farmer) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
          if (!farmer.is_active) {
            throw new ConflictError('Cannot add a field to a deactivated farmer.', 'ENTITY_DEACTIVATED');
          }

          const village = await findVillageByIdForShare(client, data.villageId);
          if (!village) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
          if (!village.is_active) {
            throw new ConflictError('Cannot assign a field to a deactivated village.', 'ENTITY_DEACTIVATED');
          }

          let acrePerBighaUsed = null;
          if (data.areaUnit === 'BIGHA') {
            if (village.acre_per_bigha == null) {
              throw new BadRequestError(
                'Selected village has no bigha-to-acre conversion factor configured. Configure it first or enter area in acres.',
                undefined,
                'VILLAGE_BIGHA_FACTOR_NOT_CONFIGURED'
              );
            }
            acrePerBighaUsed = village.acre_per_bigha;
          }

          const hasCoords = data.latitude != null && data.longitude != null;
          const created = await insertField(
            client,
            {
              farmerId,
              villageId: data.villageId,
              fieldName: data.fieldName,
              areaValue: data.areaValue,
              areaUnit: data.areaUnit,
              acrePerBighaUsed,
              landmark: data.landmark,
              soilType: data.soilType,
              latitude: hasCoords ? data.latitude : null,
              longitude: hasCoords ? data.longitude : null,
              locationAccuracyM: hasCoords ? data.locationAccuracyM ?? null : null,
              locationSource: hasCoords ? data.locationSource : null,
              locationCapturedAt: hasCoords ? new Date() : null,
            },
            actorUserId
          );

          await recordMasterDataAudit(client, {
            entityType: 'FIELD',
            entityId: created.id,
            action: 'FIELD_CREATED',
            actorUserId,
            changes: {
              after: {
                farmerId: String(farmerId),
                villageId: String(data.villageId),
                fieldName: created.field_name,
                areaValue: created.area_value,
                areaUnit: created.area_unit,
                acrePerBighaUsed: created.acre_per_bigha_used,
                areaAcres: created.area_acres,
                latitude: created.latitude,
                longitude: created.longitude,
                locationSource: created.location_source,
              },
            },
          });

          const full = await findFieldById(client, created.id);
          return toFieldDto(full);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'This farmer already has an active field with that name.',
            'DUPLICATE_FIELD_NAME'
          );
        }
        throw err;
      }
    },

    async updateField(fieldId, patch, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Read target village & farmer references first without breaking lock ordering:
          // lock village (if changing) -> field FOR UPDATE
          const peek = await findFieldById(client, fieldId);
          if (!peek) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');

          const targetVillageId = patch.villageId ?? String(peek.village_id);
          const areaUnitChanged = patch.areaUnit !== undefined && patch.areaUnit !== peek.area_unit;
          const areaValueChanged =
            patch.areaValue !== undefined && !areDecimalsEqual(patch.areaValue, peek.area_value);
          const villageChanged = String(targetVillageId) !== String(peek.village_id);

          let village = null;
          if (villageChanged || areaUnitChanged || (areaValueChanged && (patch.areaUnit ?? peek.area_unit) === 'BIGHA')) {
            village = await findVillageByIdForShare(client, targetVillageId);
            if (!village) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
            if (villageChanged && !village.is_active) {
              throw new ConflictError('Cannot move a field to a deactivated village.', 'ENTITY_DEACTIVATED');
            }
          }

          const existing = await findFieldByIdForUpdate(client, fieldId);
          if (!existing) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');

          const nextUnit = patch.areaUnit ?? existing.area_unit;
          const nextAreaValue = patch.areaValue ?? existing.area_value;

          // Preserve historical snapshot unless unit/value/village explicitly changed!
          let nextFactor = existing.acre_per_bigha_used;
          if (nextUnit === 'ACRE') {
            nextFactor = null;
          } else if (areaUnitChanged || areaValueChanged || villageChanged) {
            if (!village || village.acre_per_bigha == null) {
              throw new BadRequestError(
                'Selected village has no bigha-to-acre conversion factor configured.',
                undefined,
                'VILLAGE_BIGHA_FACTOR_NOT_CONFIGURED'
              );
            }
            nextFactor = village.acre_per_bigha;
          }

          const nextLat = patch.latitude !== undefined ? patch.latitude : existing.latitude;
          const nextLng = patch.longitude !== undefined ? patch.longitude : existing.longitude;
          if (!validateLatLngPair(nextLat, nextLng)) {
            throw new BadRequestError(
              'Both latitude and longitude must be provided together (or both cleared).',
              undefined,
              'INVALID_COORDINATES'
            );
          }

          const hasCoords = nextLat != null && nextLng != null;
          const nextSource = hasCoords
            ? patch.locationSource !== undefined
              ? patch.locationSource
              : existing.location_source
            : null;
          const nextAccuracy = hasCoords
            ? patch.locationAccuracyM !== undefined
              ? patch.locationAccuracyM
              : existing.location_accuracy_m
            : null;

          if (hasCoords && !nextSource) {
            throw new BadRequestError(
              'locationSource is required when coordinates are provided.',
              undefined,
              'INVALID_COORDINATES'
            );
          }

          const coordsChanged =
            !areDecimalsEqual(nextLat, existing.latitude) ||
            !areDecimalsEqual(nextLng, existing.longitude) ||
            String(nextSource ?? '') !== String(existing.location_source ?? '');
          const nextCapturedAt = hasCoords
            ? coordsChanged
              ? new Date()
              : existing.location_captured_at
            : null;

          const updated = await updateFieldRow(
            client,
            fieldId,
            {
              villageId: targetVillageId,
              fieldName: patch.fieldName ?? existing.field_name,
              areaValue: nextAreaValue,
              areaUnit: nextUnit,
              acrePerBighaUsed: nextFactor,
              landmark: patch.landmark !== undefined ? patch.landmark : existing.landmark,
              soilType: patch.soilType !== undefined ? patch.soilType : existing.soil_type,
              latitude: nextLat,
              longitude: nextLng,
              locationAccuracyM: nextAccuracy,
              locationSource: nextSource,
              locationCapturedAt: nextCapturedAt,
            },
            actorUserId
          );

          const areaAudit = areaUnitChanged || areaValueChanged || villageChanged;
          await recordMasterDataAudit(client, {
            entityType: 'FIELD',
            entityId: updated.id,
            action: areaAudit
              ? 'FIELD_AREA_UPDATED'
              : coordsChanged
                ? 'FIELD_LOCATION_UPDATED'
                : 'FIELD_UPDATED',
            actorUserId,
            reason: patch.reason ?? null,
            changes: {
              before: {
                fieldName: existing.field_name,
                villageId: String(existing.village_id),
                areaValue: existing.area_value,
                areaUnit: existing.area_unit,
                acrePerBighaUsed: existing.acre_per_bigha_used,
                areaAcres: existing.area_acres,
                landmark: existing.landmark,
                latitude: existing.latitude,
                longitude: existing.longitude,
                locationSource: existing.location_source,
              },
              after: {
                fieldName: updated.field_name,
                villageId: String(updated.village_id),
                areaValue: updated.area_value,
                areaUnit: updated.area_unit,
                acrePerBighaUsed: updated.acre_per_bigha_used,
                areaAcres: updated.area_acres,
                landmark: updated.landmark,
                latitude: updated.latitude,
                longitude: updated.longitude,
                locationSource: updated.location_source,
              },
            },
          });

          const full = await findFieldById(client, updated.id);
          return toFieldDto(full);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'This farmer already has an active field with that name.',
            'DUPLICATE_FIELD_NAME'
          );
        }
        throw err;
      }
    },

    async deactivateField(fieldId, reason, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findFieldByIdForUpdate(client, fieldId);
        if (!existing) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');
        if (!existing.is_active) return toFieldDto(await findFieldById(client, fieldId));

        await setFieldActive(client, fieldId, false, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'FIELD',
          entityId: fieldId,
          action: 'FIELD_DEACTIVATED',
          actorUserId,
          reason: reason ?? null,
        });
        return toFieldDto(await findFieldById(client, fieldId));
      }, db);
    },

    async reactivateField(fieldId, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const existing = await findFieldByIdForUpdate(client, fieldId);
          if (!existing) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');
          if (existing.is_active) return toFieldDto(await findFieldById(client, fieldId));

          await setFieldActive(client, fieldId, true, actorUserId);
          await recordMasterDataAudit(client, {
            entityType: 'FIELD',
            entityId: fieldId,
            action: 'FIELD_REACTIVATED',
            actorUserId,
          });
          return toFieldDto(await findFieldById(client, fieldId));
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'Another active field with this name already exists for this farmer.',
            'DUPLICATE_FIELD_NAME'
          );
        }
        throw err;
      }
    },
  };
}
