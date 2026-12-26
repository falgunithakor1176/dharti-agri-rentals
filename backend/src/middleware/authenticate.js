import { getEnv } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { UnauthorizedError } from '../utils/errors.js';
import { getActiveAuthContext } from '../modules/auth/auth.repository.js';

/**
 * Validates the Bearer access JWT AND checks live database state on every protected request
 * (active auth_sessions row, user is_active, matching token_version, and current roles/permissions).
 * This performs one indexed authorization query so revocation and role changes take effect immediately.
 */
export function createAuthenticate({ db, env } = {}) {
  return async function authenticate(req, _res, next) {
    try {
      const resolvedEnv = env || getEnv();
      const resolvedDb = db || getPool();

      const header = req.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing bearer access token', 'MISSING_TOKEN');
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Missing bearer access token', 'MISSING_TOKEN');
      }

      const payload = verifyAccessToken(token, resolvedEnv);
      const context = await getActiveAuthContext(resolvedDb, {
        userId: payload.sub,
        sessionId: payload.sid,
        tokenVersion: payload.tv,
      });

      if (!context) {
        throw new UnauthorizedError('Session is no longer valid', 'SESSION_REVOKED');
      }

      req.auth = {
        userId: context.id,
        sessionId: payload.sid,
        fullName: context.full_name,
        phone: context.phone,
        email: context.email,
        preferredLanguage: context.preferred_language,
        mustChangePassword: context.must_change_password,
        verificationStatus: context.verification_status,
        villageName: context.village_name,
        roles: context.roles,
        permissions: context.permissions,
        permissionSet: new Set(context.permissions),
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

export const authenticate = createAuthenticate();
