import { withTransaction } from '../../db/pool.js';
import { hashPassword, verifyPassword, dummyVerifyPassword } from '../../utils/password.js';
import {
  generateRefreshToken,
  generateSessionId,
  hashRefreshToken,
  signAccessToken,
} from '../../utils/tokens.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../../utils/errors.js';
import { recordAuthAudit } from '../audit/audit.repository.js';
import {
  createAuthSession,
  createFarmerUser,
  findSessionByHashForUpdate,
  findUserByIdForShare,
  findUserByIdWithPassword,
  findUserByPhone,
  getUserRolesAndPermissions,
  incrementTokenVersion,
  markSessionRotated,
  recordFailedLoginAttempt,
  resetLoginAttemptsOnSuccess,
  revokeAllUserSessions,
  revokeSessionByHash,
  revokeSessionFamily,
  updateUserPasswordAfterChange,
} from './auth.repository.js';

function formatUserResponse(user, roles, permissions) {
  return {
    id: String(user.id),
    fullName: user.full_name,
    phone: user.phone,
    email: user.email || null,
    preferredLanguage: user.preferred_language,
    mustChangePassword: Boolean(user.must_change_password),
    verificationStatus: user.verification_status,
    villageName: user.village_name || null,
    roles,
    permissions,
  };
}

function computeRefreshExpiry(ttlDays) {
  return new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
}

export function createAuthService({ db, env }) {
  return {
    async registerFarmer({
      fullName,
      phone,
      villageName,
      password,
      preferredLanguage = 'en',
      ipAddress = null,
      userAgent = null,
    }) {
      const passwordHash = await hashPassword(password, env.BCRYPT_ROUNDS);

      try {
        return await withTransaction(async (client) => {
          const existing = await findUserByPhone(client, phone);
          if (existing) {
            throw new ConflictError(
              'An account with this mobile number already exists. Please sign in or contact Dharti staff.',
              'PHONE_ALREADY_REGISTERED'
            );
          }

          const created = await createFarmerUser(client, {
            fullName,
            phone,
            villageName,
            passwordHash,
            preferredLanguage,
          });

          await recordAuthAudit(client, {
            eventType: 'FARMER_REGISTERED',
            actorUserId: created.id,
            targetUserId: created.id,
            ipAddress,
            userAgent,
            metadata: { role: 'FARMER', villageName, identityLinked: false },
          });

          return {
            id: String(created.id),
            fullName: created.full_name,
            phone: created.phone,
            villageName: created.village_name,
            preferredLanguage: created.preferred_language,
            verificationStatus: created.verification_status,
            verifiedAt: created.verified_at || null,
            roles: ['FARMER'],
          };
        }, db);
      } catch (err) {
        if (err?.code === '23505' && err?.constraint === 'users_phone_key') {
          throw new ConflictError(
            'An account with this mobile number already exists. Please sign in or contact Dharti staff.',
            'PHONE_ALREADY_REGISTERED'
          );
        }
        throw err;
      }
    },

    async login({ phone, password, deviceLabel = null, ipAddress = null, userAgent = null }) {
      const user = await findUserByPhone(db, phone);

      if (!user) {
        await dummyVerifyPassword(password, env.BCRYPT_ROUNDS);
        await recordAuthAudit(db, {
          eventType: 'LOGIN_FAILED_UNKNOWN_USER',
          ipAddress,
          userAgent,
          metadata: { phoneSuffix: phone.slice(-4) },
        });
        throw new UnauthorizedError('Invalid phone number or password', 'INVALID_CREDENTIALS');
      }

      if (!user.is_active || user.verification_status === 'DEACTIVATED') {
        await dummyVerifyPassword(password, env.BCRYPT_ROUNDS);
        await recordAuthAudit(db, {
          eventType: 'LOGIN_BLOCKED_INACTIVE',
          targetUserId: user.id,
          ipAddress,
          userAgent,
        });
        // Generic error avoids leaking whether a phone belongs to a deactivated account.
        throw new UnauthorizedError('Invalid phone number or password', 'INVALID_CREDENTIALS');
      }

      if (user.verification_status === 'PENDING_VERIFICATION') {
        await dummyVerifyPassword(password, env.BCRYPT_ROUNDS);
        await recordAuthAudit(db, {
          eventType: 'LOGIN_BLOCKED_PENDING_VERIFICATION',
          targetUserId: user.id,
          ipAddress,
          userAgent,
        });
        throw new ForbiddenError(
          'Your farmer account is waiting for verification by Dharti staff.',
          'ACCOUNT_PENDING_VERIFICATION'
        );
      }

      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        await recordAuthAudit(db, {
          eventType: 'LOGIN_BLOCKED_LOCKED',
          targetUserId: user.id,
          ipAddress,
          userAgent,
          metadata: { lockedUntil: user.locked_until },
        });
        throw new UnauthorizedError(
          'Account is temporarily locked due to repeated failed attempts. Try again later.',
          'ACCOUNT_LOCKED'
        );
      }

      const passwordMatches = await verifyPassword(password, user.password_hash);
      if (!passwordMatches) {
        const result = await recordFailedLoginAttempt(db, {
          userId: user.id,
          maxAttempts: env.AUTH_MAX_FAILED_ATTEMPTS,
          lockoutMinutes: env.AUTH_LOCKOUT_MINUTES,
        });
        const justLocked =
          result.failed_login_attempts >= env.AUTH_MAX_FAILED_ATTEMPTS && result.locked_until;
        await recordAuthAudit(db, {
          eventType: justLocked ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED_BAD_PASSWORD',
          targetUserId: user.id,
          ipAddress,
          userAgent,
          metadata: { failedAttempts: result.failed_login_attempts },
        });
        if (justLocked) {
          throw new UnauthorizedError(
            'Account is temporarily locked due to repeated failed attempts. Try again later.',
            'ACCOUNT_LOCKED'
          );
        }
        throw new UnauthorizedError('Invalid phone number or password', 'INVALID_CREDENTIALS');
      }

      return withTransaction(async (client) => {
        await resetLoginAttemptsOnSuccess(client, user.id);
        const { roles, permissions } = await getUserRolesAndPermissions(client, user.id);

        const sessionId = generateSessionId();
        const tokenFamilyId = generateSessionId();
        const refreshToken = generateRefreshToken();
        const refreshTokenHash = hashRefreshToken(refreshToken);
        const expiresAt = computeRefreshExpiry(env.REFRESH_TOKEN_TTL_DAYS);

        await createAuthSession(client, {
          id: sessionId,
          userId: user.id,
          refreshTokenHash,
          tokenFamilyId,
          deviceLabel,
          ipAddress,
          userAgent,
          expiresAt,
        });

        await recordAuthAudit(client, {
          eventType: 'LOGIN_SUCCEEDED',
          actorUserId: user.id,
          targetUserId: user.id,
          sessionId,
          ipAddress,
          userAgent,
          metadata: { mustChangePassword: Boolean(user.must_change_password) },
        });

        const accessToken = signAccessToken(
          {
            userId: user.id,
            sessionId,
            tokenVersion: user.token_version,
            roles,
          },
          env
        );

        return {
          accessToken,
          refreshToken,
          refreshExpiresAt: expiresAt,
          user: formatUserResponse(user, roles, permissions),
        };
      }, db);
    },

    async changePassword({
      userId,
      currentPassword,
      newPassword,
      deviceLabel = null,
      ipAddress = null,
      userAgent = null,
    }) {
      const newHash = await hashPassword(newPassword, env.BCRYPT_ROUNDS);

      return withTransaction(async (client) => {
        const user = await findUserByIdWithPassword(client, userId);
        if (!user || !user.is_active) {
          throw new UnauthorizedError('Account is no longer active', 'ACCOUNT_INACTIVE');
        }

        const matches = await verifyPassword(currentPassword, user.password_hash);
        if (!matches) {
          await recordAuthAudit(client, {
            eventType: 'PASSWORD_CHANGE_FAILED_BAD_CURRENT',
            actorUserId: user.id,
            targetUserId: user.id,
            ipAddress,
            userAgent,
          });
          throw new UnauthorizedError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
        }

        const updated = await updateUserPasswordAfterChange(client, {
          userId: user.id,
          passwordHash: newHash,
        });

        const revokedCount = await revokeAllUserSessions(client, {
          userId: user.id,
          reason: 'PASSWORD_CHANGED',
        });

        const sessionId = generateSessionId();
        const tokenFamilyId = generateSessionId();
        const refreshToken = generateRefreshToken();
        const refreshTokenHash = hashRefreshToken(refreshToken);
        const expiresAt = computeRefreshExpiry(env.REFRESH_TOKEN_TTL_DAYS);

        await createAuthSession(client, {
          id: sessionId,
          userId: updated.id,
          refreshTokenHash,
          tokenFamilyId,
          deviceLabel,
          ipAddress,
          userAgent,
          expiresAt,
        });

        await recordAuthAudit(client, {
          eventType: 'PASSWORD_CHANGED',
          actorUserId: updated.id,
          targetUserId: updated.id,
          sessionId,
          ipAddress,
          userAgent,
          metadata: { revokedSessions: revokedCount },
        });

        const { roles, permissions } = await getUserRolesAndPermissions(client, updated.id);
        const accessToken = signAccessToken(
          {
            userId: updated.id,
            sessionId,
            tokenVersion: updated.token_version,
            roles,
          },
          env
        );

        return {
          accessToken,
          refreshToken,
          refreshExpiresAt: expiresAt,
          user: formatUserResponse(updated, roles, permissions),
        };
      }, db);
    },

    /**
     * Rotates the refresh token inside a transaction protected by row-level locking (`FOR UPDATE`).
     * IMPORTANT: If reuse of an already-rotated token is detected, the family revocation and
     * token_version bump are COMMITTED before returning the error.
     */
    async refresh({ rawRefreshToken, ipAddress = null, userAgent = null }) {
      if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
        throw new UnauthorizedError('Missing refresh token', 'MISSING_REFRESH');
      }

      const incomingHash = hashRefreshToken(rawRefreshToken);

      const outcome = await withTransaction(async (client) => {
        const session = await findSessionByHashForUpdate(client, incomingHash);
        if (!session) {
          return {
            ok: false,
            error: new UnauthorizedError('Invalid refresh session', 'INVALID_REFRESH'),
          };
        }

        if (session.revoked_at !== null) {
          if (session.revoked_reason === 'ROTATED') {
            const revokedCount = await revokeSessionFamily(client, {
              tokenFamilyId: session.token_family_id,
              reason: 'REUSE_DETECTED',
            });
            await incrementTokenVersion(client, session.user_id);
            await recordAuthAudit(client, {
              eventType: 'REFRESH_REUSE_DETECTED',
              targetUserId: session.user_id,
              sessionId: session.id,
              ipAddress,
              userAgent,
              metadata: { tokenFamilyId: session.token_family_id, revokedCount },
            });
            return {
              ok: false,
              error: new UnauthorizedError(
                'Session invalidated due to refresh token reuse. Please sign in again.',
                'TOKEN_REUSE_DETECTED'
              ),
            };
          }

          return {
            ok: false,
            error: new UnauthorizedError('Refresh session is no longer active', 'SESSION_REVOKED'),
          };
        }

        if (new Date(session.expires_at) <= new Date()) {
          return {
            ok: false,
            error: new UnauthorizedError('Refresh session has expired', 'REFRESH_EXPIRED'),
          };
        }

        const user = await findUserByIdForShare(client, session.user_id);
        if (!user || !user.is_active || user.verification_status !== 'ACTIVE') {
          await revokeSessionFamily(client, {
            tokenFamilyId: session.token_family_id,
            reason: 'USER_DEACTIVATED',
          });
          await recordAuthAudit(client, {
            eventType: 'REFRESH_BLOCKED_INACTIVE',
            targetUserId: session.user_id,
            sessionId: session.id,
            ipAddress,
            userAgent,
          });
          return {
            ok: false,
            error: new UnauthorizedError('Account is not active', 'ACCOUNT_INACTIVE'),
          };
        }

        const newSessionId = generateSessionId();
        const newRefreshToken = generateRefreshToken();
        const newRefreshHash = hashRefreshToken(newRefreshToken);
        const expiresAt = computeRefreshExpiry(env.REFRESH_TOKEN_TTL_DAYS);

        await createAuthSession(client, {
          id: newSessionId,
          userId: user.id,
          refreshTokenHash: newRefreshHash,
          tokenFamilyId: session.token_family_id,
          deviceLabel: session.device_label,
          ipAddress,
          userAgent,
          expiresAt,
        });

        await markSessionRotated(client, {
          sessionId: session.id,
          replacedBySessionId: newSessionId,
        });

        const { roles, permissions } = await getUserRolesAndPermissions(client, user.id);
        const accessToken = signAccessToken(
          {
            userId: user.id,
            sessionId: newSessionId,
            tokenVersion: user.token_version,
            roles,
          },
          env
        );

        return {
          ok: true,
          accessToken,
          refreshToken: newRefreshToken,
          refreshExpiresAt: expiresAt,
          user: formatUserResponse(user, roles, permissions),
        };
      }, db);

      if (!outcome.ok) {
        throw outcome.error;
      }

      return outcome;
    },

    async logout({ rawRefreshToken, ipAddress = null, userAgent = null }) {
      if (!rawRefreshToken) {
        return { revoked: false };
      }

      const tokenHash = hashRefreshToken(rawRefreshToken);
      return withTransaction(async (client) => {
        const revoked = await revokeSessionByHash(client, {
          refreshTokenHash: tokenHash,
          reason: 'LOGOUT',
        });

        if (revoked) {
          await recordAuthAudit(client, {
            eventType: 'LOGOUT',
            actorUserId: revoked.user_id,
            targetUserId: revoked.user_id,
            sessionId: revoked.id,
            ipAddress,
            userAgent,
          });
        }

        return { revoked: Boolean(revoked) };
      }, db);
    },

    async updatePreferences({ userId, preferredLanguage }) {
      const { rows } = await db.query(
        `UPDATE users SET preferred_language = $2 WHERE id = $1 RETURNING preferred_language`,
        [userId, preferredLanguage]
      );
      await db.query(
        `UPDATE farmers SET preferred_language = $2 WHERE user_id = $1`,
        [userId, preferredLanguage]
      );
      return { preferredLanguage: rows[0]?.preferred_language || preferredLanguage };
    },
  };
}
