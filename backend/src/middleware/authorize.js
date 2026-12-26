import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

function getPermissionSet(req) {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }
  return req.auth.permissionSet || new Set(req.auth.permissions || []);
}

export function requirePermission(permissionCode) {
  return (req, _res, next) => {
    try {
      const perms = getPermissionSet(req);
      if (!perms.has(permissionCode)) {
        throw new ForbiddenError(`Missing required permission: ${permissionCode}`);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAnyPermission(...permissionCodes) {
  return (req, _res, next) => {
    try {
      const perms = getPermissionSet(req);
      const allowed = permissionCodes.some((code) => perms.has(code));
      if (!allowed) {
        throw new ForbiddenError('You do not have permission to access this resource');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAnyRole(...roleCodes) {
  return (req, _res, next) => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const userRoles = new Set(req.auth.roles || []);
      const allowed = roleCodes.some((role) => userRoles.has(role));
      if (!allowed) {
        throw new ForbiddenError('You do not have permission to access this resource');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePasswordChanged(req, _res, next) {
  try {
    if (!req.auth) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }
    if (req.auth.mustChangePassword) {
      throw new ForbiddenError(
        'You must change your temporary password before accessing this resource.',
        'PASSWORD_CHANGE_REQUIRED'
      );
    }
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Reusable object-level authorization check (anti-IDOR):
 * allows access if the caller owns the resource OR holds the override permission.
 */
export function assertSelfOrPermission(req, ownerUserId, overridePermission) {
  const perms = getPermissionSet(req);
  if (String(req.auth.userId) === String(ownerUserId)) {
    return;
  }
  if (overridePermission && perms.has(overridePermission)) {
    return;
  }
  throw new ForbiddenError('You are not authorized to access this record');
}
