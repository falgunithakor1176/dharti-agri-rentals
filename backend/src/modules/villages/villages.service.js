import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { areDecimalsEqual, getRegionWarning, validateLatLngPair } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import {
  findVillageById,
  findVillageByIdForUpdate,
  getVillageCounts,
  getVillageMapSummary,
  insertVillage,
  listVillages,
  setVillageActive,
  updateVillageRow,
} from './villages.repository.js';

function toVillageDto(row) {
  const regionWarning = getRegionWarning(row.latitude, row.longitude);
  return {
    id: String(row.id),
    name: row.name,
    blockName: row.block_name,
    district: row.district,
    state: row.state,
    acrePerBigha: row.acre_per_bigha,
    bighaLabel: row.bigha_label,
    latitude: row.latitude,
    longitude: row.longitude,
    locationNote: row.location_note,
    isActive: row.is_active,
    deactivatedAt: row.deactivated_at,
    farmerCount: row.farmer_count ?? 0,
    activeFieldCount: row.active_field_count ?? 0,
    mappedFieldCount: row.mapped_field_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(regionWarning ? { regionWarning } : {}),
  };
}

export function createVillagesService({ db }) {
  return {
    /**
     * Minimal non-sensitive lookup projection for registration/booking/job forms.
     * Deliberately omits farmerCount, activeFieldCount, mappedFieldCount, GPS, and config stats.
     */
    async lookupVillages() {
      const { rows } = await db.query(
        `SELECT id, name, block_name, district, acre_per_bigha
           FROM villages
          WHERE is_active = true
          ORDER BY lower(name) ASC, id ASC`
      );
      return rows.map((r) => ({
        id: String(r.id),
        name: r.name,
        blockName: r.block_name,
        district: r.district,
        acrePerBigha: r.acre_per_bigha,
      }));
    },

    async listVillages(filters) {
      const [{ rows, total }, counts] = await Promise.all([
        listVillages(db, filters),
        getVillageCounts(db),
      ]);
      return {
        villages: rows.map(toVillageDto),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
        counts,
      };
    },

    async getMapSummary(filters) {
      const rows = await getVillageMapSummary(db, filters);
      const mapped = [];
      let totalFarmers = 0;
      let totalActiveFields = 0;
      let totalMappedFields = 0;

      for (const row of rows) {
        totalFarmers += row.farmer_count;
        totalActiveFields += row.active_field_count;
        totalMappedFields += row.mapped_field_count;
        if (row.latitude !== null && row.longitude !== null) {
          mapped.push(toVillageDto(row));
        }
      }

      return {
        villages: mapped,
        stats: {
          totalVillages: rows.length,
          mappedVillages: mapped.length,
          unmappedVillages: rows.length - mapped.length,
          totalFarmers,
          totalActiveFields,
          totalMappedFields,
          unmappedFields: totalActiveFields - totalMappedFields,
        },
      };
    },

    async getVillageById(id) {
      const row = await findVillageById(db, id);
      if (!row) {
        throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
      }
      return toVillageDto(row);
    },

    async createVillage(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const created = await insertVillage(client, { ...data, actorUserId });
          await recordMasterDataAudit(client, {
            entityType: 'VILLAGE',
            entityId: created.id,
            action: 'VILLAGE_CREATED',
            actorUserId,
            changes: {
              after: {
                name: created.name,
                blockName: created.block_name,
                acrePerBigha: created.acre_per_bigha,
                latitude: created.latitude,
                longitude: created.longitude,
              },
            },
          });
          return toVillageDto(created);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'A village with this name, block, and district already exists.',
            'DUPLICATE_VILLAGE'
          );
        }
        throw err;
      }
    },

    async updateVillage(id, patch, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const existing = await findVillageByIdForUpdate(client, id);
          if (!existing) {
            throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
          }

          const merged = {
            name: patch.name ?? existing.name,
            blockName: patch.blockName ?? existing.block_name,
            district: patch.district ?? existing.district,
            state: patch.state ?? existing.state,
            acrePerBigha: patch.acrePerBigha !== undefined ? patch.acrePerBigha : existing.acre_per_bigha,
            bighaLabel: patch.bighaLabel !== undefined ? patch.bighaLabel : existing.bigha_label,
            latitude: patch.latitude !== undefined ? patch.latitude : existing.latitude,
            longitude: patch.longitude !== undefined ? patch.longitude : existing.longitude,
            locationNote: patch.locationNote !== undefined ? patch.locationNote : existing.location_note,
          };

          if (!validateLatLngPair(merged.latitude, merged.longitude)) {
            throw new BadRequestError(
              'Both latitude and longitude must be provided together (or both cleared).',
              undefined,
              'INVALID_COORDINATES'
            );
          }

          const updated = await updateVillageRow(client, id, merged, actorUserId);
          const factorChanged = !areDecimalsEqual(existing.acre_per_bigha, updated.acre_per_bigha);

          await recordMasterDataAudit(client, {
            entityType: 'VILLAGE',
            entityId: updated.id,
            action: factorChanged ? 'VILLAGE_FACTOR_UPDATED' : 'VILLAGE_UPDATED',
            actorUserId,
            reason: patch.reason ?? null,
            changes: {
              before: {
                name: existing.name,
                blockName: existing.block_name,
                acrePerBigha: existing.acre_per_bigha,
                latitude: existing.latitude,
                longitude: existing.longitude,
              },
              after: {
                name: updated.name,
                blockName: updated.block_name,
                acrePerBigha: updated.acre_per_bigha,
                latitude: updated.latitude,
                longitude: updated.longitude,
              },
            },
          });

          return toVillageDto(updated);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'A village with this name, block, and district already exists.',
            'DUPLICATE_VILLAGE'
          );
        }
        throw err;
      }
    },

    async deactivateVillage(id, reason, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findVillageByIdForUpdate(client, id);
        if (!existing) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
        if (!existing.is_active) return toVillageDto(existing);

        const updated = await setVillageActive(client, id, false, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'VILLAGE',
          entityId: updated.id,
          action: 'VILLAGE_DEACTIVATED',
          actorUserId,
          reason: reason ?? null,
        });
        return toVillageDto(updated);
      }, db);
    },

    async reactivateVillage(id, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findVillageByIdForUpdate(client, id);
        if (!existing) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
        if (existing.is_active) return toVillageDto(existing);

        const updated = await setVillageActive(client, id, true, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'VILLAGE',
          entityId: updated.id,
          action: 'VILLAGE_REACTIVATED',
          actorUserId,
        });
        return toVillageDto(updated);
      }, db);
    },
  };
}
