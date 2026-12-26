import { withTransaction } from '../../db/pool.js';
import { generateTemporaryPassword, hashPassword } from '../../utils/password.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAuthAudit } from '../audit/audit.repository.js';
import { revokeAllUserSessions } from '../auth/auth.repository.js';
import {
  countOtherActiveOwners,
  deactivateUserRow,
  findRolesByCodes,
  findUserByIdForUpdate,
  getUserCounts,
  insertUser,
  listRoles,
  listUsers,
  reactivateUserRow,
  replaceUserRoles,
  resetUserPasswordRow,
  verifyPendingFarmerRow,
} from './users.repository.js';

const OWNER_LOCK_KEY = 42081902;
const ASSIGNABLE_EMPLOYEE_ROLE_SET = new Set(['MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC']);

function toUserDto(row, rolesOverride) {
  return {
    id: String(row.id),
    fullName: row.full_name,
    phone: row.phone,
    email: row.email || null,
    preferredLanguage: row.preferred_language,
    isActive: row.is_active,
    mustChangePassword: Boolean(row.must_change_password),
    verificationStatus: row.verification_status,
    verifiedAt: row.verified_at || null,
    villageName: row.village_name || null,
    deactivatedAt: row.deactivated_at || null,
    lastLoginAt: row.last_login_at || null,
    createdAt: row.created_at || null,
    roles: rolesOverride ?? row.roles ?? [],
  };
}

export function createUsersService({ db, env }) {
  return {
    async getAllUsers({ tab = 'internal', search = '', role = '', status = 'all', page = 1, limit = 10 } = {}) {
      const [{ rows, total }, counts] = await Promise.all([
        listUsers(db, { tab, search, role, status, page, limit }),
        getUserCounts(db),
      ]);
      return {
        users: rows.map((r) => toUserDto(r)),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        counts,
      };
    },

    async getAllRoles() {
      const rows = await listRoles(db);
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: r.is_system,
      }));
    },

    async createUser({
      fullName,
      phone,
      email,
      preferredLanguage,
      roleCodes,
      actorUserId,
      ipAddress = null,
      userAgent = null,
    }) {
      const uniqueRoleCodes = [...new Set(roleCodes)];
      const disallowed = uniqueRoleCodes.filter((code) => !ASSIGNABLE_EMPLOYEE_ROLE_SET.has(code));
      if (disallowed.length > 0) {
        throw new BadRequestError(
          `Role(s) cannot be assigned through employee creation: ${disallowed.join(', ')}`,
          undefined,
          'ROLE_NOT_ASSIGNABLE'
        );
      }

      const normalizedEmail = email ? email.toLowerCase() : null;
      const temporaryPassword = generateTemporaryPassword(14);
      const passwordHash = await hashPassword(temporaryPassword, env.BCRYPT_ROUNDS);

      const user = await withTransaction(async (client) => {
        const matchedRoles = await findRolesByCodes(client, uniqueRoleCodes);
        if (matchedRoles.length !== uniqueRoleCodes.length) {
          const foundCodes = new Set(matchedRoles.map((r) => r.code));
          const missing = uniqueRoleCodes.filter((c) => !foundCodes.has(c));
          throw new BadRequestError(`Unknown role code(s): ${missing.join(', ')}`, undefined, 'INVALID_ROLE');
        }

        const created = await insertUser(client, {
          fullName,
          phone,
          email: normalizedEmail,
          passwordHash,
          preferredLanguage,
          mustChangePassword: true,
        });

        await replaceUserRoles(client, {
          userId: created.id,
          roleIds: matchedRoles.map((r) => r.id),
          assignedBy: actorUserId,
        });

        await recordAuthAudit(client, {
          eventType: 'USER_CREATED',
          actorUserId,
          targetUserId: created.id,
          ipAddress,
          userAgent,
          metadata: { roleCodes: uniqueRoleCodes, preferredLanguage, mustChangePassword: true },
        });

        return toUserDto(created, uniqueRoleCodes.sort());
      }, db);

      // Returned strictly ONCE; never stored in plaintext or logged.
      return { user, temporaryPassword };
    },

    async resetUserPassword({ targetUserId, actorUserId, ipAddress = null, userAgent = null }) {
      const temporaryPassword = generateTemporaryPassword(14);
      const passwordHash = await hashPassword(temporaryPassword, env.BCRYPT_ROUNDS);

      const user = await withTransaction(async (client) => {
        const target = await findUserByIdForUpdate(client, targetUserId);
        if (!target) {
          throw new NotFoundError('User not found');
        }
        if (!target.is_active) {
          throw new ConflictError('Cannot reset password for a deactivated account', 'ACCOUNT_INACTIVE');
        }

        const updated = await resetUserPasswordRow(client, {
          userId: target.id,
          passwordHash,
        });

        const revokedSessions = await revokeAllUserSessions(client, {
          userId: target.id,
          reason: 'PASSWORD_RESET',
        });

        await recordAuthAudit(client, {
          eventType: 'PASSWORD_RESET_BY_OWNER',
          actorUserId,
          targetUserId: target.id,
          ipAddress,
          userAgent,
          metadata: { revokedSessions, mustChangePassword: true },
        });

        return toUserDto(updated, target.roles);
      }, db);

      return { user, temporaryPassword };
    },

    async verifyFarmer({ targetUserId, actorUserId, ipAddress = null, userAgent = null }) {
      return withTransaction(async (client) => {
        const target = await findUserByIdForUpdate(client, targetUserId);
        if (!target) {
          throw new NotFoundError('User not found');
        }
        if (!target.roles.includes('FARMER')) {
          throw new BadRequestError('Only farmer accounts use identity verification', undefined, 'NOT_A_FARMER');
        }
        if (!target.is_active || target.verification_status === 'DEACTIVATED') {
          throw new ConflictError('Cannot verify a deactivated account', 'ACCOUNT_INACTIVE');
        }
        if (target.verified_at) {
          return toUserDto(target);
        }

        const updated = await verifyPendingFarmerRow(client, {
          userId: target.id,
          verifiedBy: actorUserId,
        });

        await recordAuthAudit(client, {
          eventType: 'FARMER_VERIFIED',
          actorUserId,
          targetUserId: target.id,
          ipAddress,
          userAgent,
          metadata: { villageName: target.village_name },
        });

        return toUserDto(updated, target.roles);
      }, db);
    },

    async deactivateUser({ targetUserId, actorUserId, ipAddress = null, userAgent = null }) {
      return withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [OWNER_LOCK_KEY]);

        const target = await findUserByIdForUpdate(client, targetUserId);
        if (!target) {
          throw new NotFoundError('User not found');
        }

        if (!target.is_active) {
          return toUserDto(target);
        }

        if (target.roles.includes('OWNER')) {
          const otherOwners = await countOtherActiveOwners(client, target.id);
          if (otherOwners < 1) {
            throw new ConflictError(
              'Cannot deactivate the last active Owner account',
              'LAST_OWNER_PROTECTED'
            );
          }
        }

        const updated = await deactivateUserRow(client, target.id);
        const revokedSessions = await revokeAllUserSessions(client, {
          userId: target.id,
          reason: 'USER_DEACTIVATED',
        });

        await recordAuthAudit(client, {
          eventType: 'USER_DEACTIVATED',
          actorUserId,
          targetUserId: target.id,
          ipAddress,
          userAgent,
          metadata: { previousRoles: target.roles, revokedSessions },
        });

        return toUserDto(updated, target.roles);
      }, db);
    },

    async reactivateUser({ targetUserId, actorUserId, ipAddress = null, userAgent = null }) {
      return withTransaction(async (client) => {
        const target = await findUserByIdForUpdate(client, targetUserId);
        if (!target) {
          throw new NotFoundError('User not found');
        }
        if (target.is_active) {
          return toUserDto(target);
        }

        const updated = await reactivateUserRow(client, target.id);

        await recordAuthAudit(client, {
          eventType: 'USER_REACTIVATED',
          actorUserId,
          targetUserId: target.id,
          ipAddress,
          userAgent,
          metadata: { roles: target.roles },
        });

        return toUserDto(updated, target.roles);
      }, db);
    },
  };
}
