import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { findVillageByIdForShare } from '../villages/villages.repository.js';
import { listFieldsByFarmer } from '../fields/fields.repository.js';
import { toFieldDto } from '../fields/fields.service.js';
import {
  findFarmerById,
  findFarmerByIdForUpdate,
  findFarmerByUserId,
  findPotentialDuplicates,
  getFarmerCounts,
  insertFarmer,
  listFarmers,
  listUnlinkedFarmerUsers,
  lockFarmerRoleUserForUpdate,
  markUserIdentityVerified,
  setFarmerActive,
  setFarmerUserLink,
  updateFarmerRow,
} from './farmers.repository.js';

function toFarmerDto(row) {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    hasLogin: Boolean(row.user_id),
    villageId: String(row.village_id),
    villageName: row.village_name || null,
    villageBlockName: row.village_block_name || null,
    fullName: row.full_name,
    phone: row.phone,
    phoneOwnerNote: row.phone_owner_note,
    preferredLanguage: row.preferred_language,
    notes: row.notes,
    duplicateAcknowledged: Boolean(row.duplicate_acknowledged),
    isActive: row.is_active,
    deactivatedAt: row.deactivated_at,
    fieldCount: row.field_count ?? 0,
    mappedFieldCount: row.mapped_field_count ?? 0,
    linkedUser: row.user_id
      ? {
          id: String(row.user_id),
          fullName: row.linked_user_full_name || row.full_name,
          phone: row.linked_user_phone || row.phone,
          isActive: Boolean(row.linked_user_is_active),
          ownershipVerified: Boolean(row.linked_user_verified_at),
          verifiedAt: row.linked_user_verified_at || null,
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createFarmersService({ db }) {
  return {
    async getMyProfile(userId) {
      const row = await findFarmerByUserId(db, userId);
      if (!row) return { linked: false, farmer: null };
      return { linked: true, farmer: toFarmerDto(row) };
    },

    async getMyFields(userId, status = 'active') {
      const row = await findFarmerByUserId(db, userId);
      if (!row) return { linked: false, fields: [] };
      const fields = await listFieldsByFarmer(db, row.id, status);
      return { linked: true, fields: fields.map(toFieldDto) };
    },

    async listUnlinkedUsers(query) {
      const { rows, total } = await listUnlinkedFarmerUsers(db, query);
      return {
        users: rows.map((u) => ({
          id: String(u.id),
          fullName: u.full_name,
          phone: u.phone,
          villageName: u.village_name,
          preferredLanguage: u.preferred_language,
          createdAt: u.created_at,
        })),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      };
    },

    async checkDuplicates(input) {
      const matches = await findPotentialDuplicates(db, input);
      return { hasDuplicates: matches.length > 0, matches };
    },

    async listFarmers(filters) {
      const [{ rows, total }, counts] = await Promise.all([
        listFarmers(db, filters),
        getFarmerCounts(db),
      ]);
      return {
        farmers: rows.map(toFarmerDto),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
        counts,
      };
    },

    async getFarmerById(id) {
      const row = await findFarmerById(db, id);
      if (!row) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
      return toFarmerDto(row);
    },

    async createFarmer(data, actorUserId) {
      return withTransaction(async (client) => {
        const village = await findVillageByIdForShare(client, data.villageId);
        if (!village) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
        if (!village.is_active) {
          throw new ConflictError('Cannot assign a farmer to a deactivated village.', 'ENTITY_DEACTIVATED');
        }

        const matches = await findPotentialDuplicates(client, {
          phone: data.phone,
          fullName: data.fullName,
          villageId: data.villageId,
        });

        if (matches.length > 0 && !data.duplicateAcknowledged) {
          throw new ConflictError(
            'Potential duplicate farmer found. Reuse an existing farmer or confirm creating a separate record.',
            'DUPLICATE_FARMER_WARNING',
            { matches }
          );
        }

        const created = await insertFarmer(
          client,
          { ...data, userId: null, duplicateAcknowledged: matches.length > 0 },
          actorUserId
        );

        await recordMasterDataAudit(client, {
          entityType: 'FARMER',
          entityId: created.id,
          action: matches.length > 0 ? 'FARMER_CREATED_DUPLICATE_ACK' : 'FARMER_CREATED',
          actorUserId,
          changes: {
            after: {
              fullName: created.full_name,
              phone: created.phone,
              phoneOwnerNote: created.phone_owner_note,
              preferredLanguage: created.preferred_language,
              notes: created.notes,
              villageId: String(created.village_id),
              duplicateMatchIds: matches.map((m) => m.id),
            },
          },
        });

        return toFarmerDto(await findFarmerById(client, created.id));
      }, db);
    },

    async createFarmerFromUser(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Lock order: users -> farmers -> villages
          const user = await lockFarmerRoleUserForUpdate(client, data.userId);
          if (!user) throw new NotFoundError('User account not found', 'USER_NOT_FOUND');
          if (!user.is_active || user.verification_status !== 'ACTIVE') {
            throw new ConflictError('User account is not active.', 'ENTITY_DEACTIVATED');
          }
          if (!user.roles.includes('FARMER')) {
            throw new BadRequestError(
              'Only FARMER login accounts can be linked to a farmer profile.',
              undefined,
              'NOT_A_FARMER_USER'
            );
          }

          const alreadyLinked = await findFarmerByUserId(client, user.id);
          if (alreadyLinked) {
            throw new ConflictError(
              'This login account is already linked to another farmer profile.',
              'USER_ALREADY_LINKED'
            );
          }

          const targetName = data.fullName || user.full_name;
          const matches = await findPotentialDuplicates(client, {
            phone: user.phone,
            fullName: targetName,
            villageId: data.villageId,
          });
          if (matches.length > 0 && !data.duplicateAcknowledged) {
            throw new ConflictError(
              'Existing farmer record matches this login phone or name. Link to the existing record or acknowledge creating a separate farmer.',
              'DUPLICATE_FARMER_WARNING',
              { matches }
            );
          }

          const village = await findVillageByIdForShare(client, data.villageId);
          if (!village) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
          if (!village.is_active) {
            throw new ConflictError('Cannot assign a farmer to a deactivated village.', 'ENTITY_DEACTIVATED');
          }

          const created = await insertFarmer(
            client,
            {
              userId: user.id,
              villageId: data.villageId,
              fullName: targetName,
              phone: user.phone,
              phoneOwnerNote: data.phoneOwnerNote,
              preferredLanguage: data.preferredLanguage || user.preferred_language || 'hi',
              notes: data.notes,
              duplicateAcknowledged: matches.length > 0,
            },
            actorUserId
          );

          await markUserIdentityVerified(client, user.id, actorUserId);

          await recordMasterDataAudit(client, {
            entityType: 'FARMER',
            entityId: created.id,
            action: 'FARMER_CREATED_FROM_USER',
            actorUserId,
            changes: {
              after: {
                userId: String(user.id),
                fullName: created.full_name,
                villageId: String(created.village_id),
                duplicateMatchIds: matches.map((m) => m.id),
              },
            },
          });

          return toFarmerDto(await findFarmerById(client, created.id));
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('This login account is already linked.', 'USER_ALREADY_LINKED');
        }
        throw err;
      }
    },

    async updateFarmer(id, patch, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findFarmerByIdForUpdate(client, id);
        if (!existing) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');

        const nextPhone = patch.phone ?? existing.phone;
        const nextName = patch.fullName ?? existing.full_name;
        const nextVillageId = patch.villageId ?? String(existing.village_id);

        const identityChanged =
          nextPhone !== existing.phone ||
          nextName !== existing.full_name ||
          String(nextVillageId) !== String(existing.village_id);

        let ackFlag = existing.duplicate_acknowledged;
        if (identityChanged) {
          const matches = await findPotentialDuplicates(client, {
            phone: nextPhone,
            fullName: nextName,
            villageId: nextVillageId,
            excludeFarmerId: id,
          });
          if (matches.length > 0 && !patch.duplicateAcknowledged) {
            throw new ConflictError(
              'Updated details match another existing farmer record. Review matches or acknowledge before saving.',
              'DUPLICATE_FARMER_WARNING',
              { matches }
            );
          }
          ackFlag = matches.length > 0 ? true : existing.duplicate_acknowledged;
        }

        if (String(nextVillageId) !== String(existing.village_id)) {
          const village = await findVillageByIdForShare(client, nextVillageId);
          if (!village) throw new NotFoundError('Village not found', 'VILLAGE_NOT_FOUND');
          if (!village.is_active) {
            throw new ConflictError('Cannot move farmer to a deactivated village.', 'ENTITY_DEACTIVATED');
          }
        }

        const updated = await updateFarmerRow(
          client,
          id,
          {
            villageId: nextVillageId,
            fullName: nextName,
            phone: nextPhone,
            phoneOwnerNote:
              patch.phoneOwnerNote !== undefined ? patch.phoneOwnerNote : existing.phone_owner_note,
            preferredLanguage: patch.preferredLanguage ?? existing.preferred_language,
            notes: patch.notes !== undefined ? patch.notes : existing.notes,
            duplicateAcknowledged: ackFlag,
          },
          actorUserId
        );

        await recordMasterDataAudit(client, {
          entityType: 'FARMER',
          entityId: updated.id,
          action: 'FARMER_UPDATED',
          actorUserId,
          changes: {
            before: {
              fullName: existing.full_name,
              phone: existing.phone,
              phoneOwnerNote: existing.phone_owner_note,
              preferredLanguage: existing.preferred_language,
              notes: existing.notes,
              villageId: String(existing.village_id),
            },
            after: {
              fullName: updated.full_name,
              phone: updated.phone,
              phoneOwnerNote: updated.phone_owner_note,
              preferredLanguage: updated.preferred_language,
              notes: updated.notes,
              villageId: String(updated.village_id),
            },
          },
        });

        return toFarmerDto(await findFarmerById(client, updated.id));
      }, db);
    },

    async linkUser({ farmerId, userId, reason }, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Strict lock order: users FIRST -> farmers SECOND (prevents deadlocks!)
          const user = await lockFarmerRoleUserForUpdate(client, userId);
          if (!user) throw new NotFoundError('User account not found', 'USER_NOT_FOUND');
          if (!user.is_active || user.verification_status !== 'ACTIVE') {
            throw new ConflictError('User account is not active.', 'ENTITY_DEACTIVATED');
          }
          if (!user.roles.includes('FARMER')) {
            throw new BadRequestError(
              'Only FARMER login accounts can be linked to a farmer profile.',
              undefined,
              'NOT_A_FARMER_USER'
            );
          }

          const farmer = await findFarmerByIdForUpdate(client, farmerId);
          if (!farmer) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
          if (!farmer.is_active) {
            throw new ConflictError('Cannot link a login to a deactivated farmer.', 'ENTITY_DEACTIVATED');
          }
          if (farmer.user_id !== null) {
            throw new ConflictError('This farmer already has a linked login account.', 'FARMER_ALREADY_LINKED');
          }

          await setFarmerUserLink(client, farmerId, userId, actorUserId);
          await markUserIdentityVerified(client, userId, actorUserId);

          await recordMasterDataAudit(client, {
            entityType: 'FARMER',
            entityId: farmerId,
            action: 'FARMER_LINKED_USER',
            actorUserId,
            reason: reason ?? null,
            changes: { after: { userId: String(userId) } },
          });

          return toFarmerDto(await findFarmerById(client, farmerId));
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'This login account is already linked to another farmer profile.',
            'USER_ALREADY_LINKED'
          );
        }
        throw err;
      }
    },

    async unlinkUser({ farmerId, reason }, actorUserId) {
      return withTransaction(async (client) => {
        const farmer = await findFarmerByIdForUpdate(client, farmerId);
        if (!farmer) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
        if (farmer.user_id === null) {
          return toFarmerDto(await findFarmerById(client, farmerId));
        }

        const previousUserId = farmer.user_id;
        await setFarmerUserLink(client, farmerId, null, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'FARMER',
          entityId: farmerId,
          action: 'FARMER_UNLINKED_USER',
          actorUserId,
          reason,
          changes: { before: { userId: String(previousUserId) }, after: { userId: null } },
        });

        return toFarmerDto(await findFarmerById(client, farmerId));
      }, db);
    },

    async deactivateFarmer(id, reason, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findFarmerByIdForUpdate(client, id);
        if (!existing) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
        if (!existing.is_active) return toFarmerDto(await findFarmerById(client, id));

        await setFarmerActive(client, id, false, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'FARMER',
          entityId: id,
          action: 'FARMER_DEACTIVATED',
          actorUserId,
          reason: reason ?? null,
        });
        return toFarmerDto(await findFarmerById(client, id));
      }, db);
    },

    async reactivateFarmer(id, actorUserId) {
      return withTransaction(async (client) => {
        const existing = await findFarmerByIdForUpdate(client, id);
        if (!existing) throw new NotFoundError('Farmer not found', 'FARMER_NOT_FOUND');
        if (existing.is_active) return toFarmerDto(await findFarmerById(client, id));

        await setFarmerActive(client, id, true, actorUserId);
        await recordMasterDataAudit(client, {
          entityType: 'FARMER',
          entityId: id,
          action: 'FARMER_REACTIVATED',
          actorUserId,
        });
        return toFarmerDto(await findFarmerById(client, id));
      }, db);
    },
  };
}
