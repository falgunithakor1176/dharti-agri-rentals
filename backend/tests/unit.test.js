import jwt from 'jsonwebtoken';
import { describe, it, expect } from 'vitest';
import { normalizePhone } from '../src/utils/phone.js';
import {
  hashPassword,
  verifyPassword,
  dummyVerifyPassword,
  generateTemporaryPassword,
} from '../src/utils/password.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
  getRefreshCookieOptions,
} from '../src/utils/tokens.js';
import { parseEnv } from '../src/config/env.js';
import {
  requirePermission,
  requireAnyPermission,
  requirePasswordChanged,
  assertSelfOrPermission,
} from '../src/middleware/authorize.js';
import { registerFarmerSchema, changePasswordSchema } from '../src/modules/auth/auth.schemas.js';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../src/utils/errors.js';
import { recordAuthAudit } from '../src/modules/audit/audit.repository.js';
import { classifyUserSearch, escapeLikePattern } from '../src/modules/users/users.repository.js';

const testEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://postgres:test@localhost:5432/dharti_test',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-secret-key-with-at-least-32-characters!!',
  JWT_ACCESS_EXPIRES_IN: '15m',
  REFRESH_TOKEN_TTL_DAYS: '7',
  REFRESH_COOKIE_NAME: 'dharti_refresh',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  BCRYPT_ROUNDS: '10',
};

describe('normalizePhone', () => {
  it('normalizes 10-digit Indian numbers, spaces, hyphens, and leading 0 to E.164', () => {
    expect(normalizePhone('9876543210')).toBe('+919876543210');
    expect(normalizePhone('6876543210')).toBe('+916876543210');
    expect(normalizePhone('7876543210')).toBe('+917876543210');
    expect(normalizePhone('8876543210')).toBe('+918876543210');
    expect(normalizePhone(' 98765 43210 ')).toBe('+919876543210');
    expect(normalizePhone('098765-43210')).toBe('+919876543210');
    expect(normalizePhone('91 9876543210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('+14155551234')).toBe('+14155551234');
  });

  it('rejects empty, malformed, and Indian mobile numbers not starting with 6–9', () => {
    expect(() => normalizePhone('')).toThrow(BadRequestError);
    expect(() => normalizePhone('12345')).toThrow(BadRequestError);
    expect(() => normalizePhone('abc')).toThrow(BadRequestError);
    expect(() => normalizePhone('0123456789')).toThrow(BadRequestError);
    expect(() => normalizePhone('5876543210')).toThrow(BadRequestError);
    expect(() => normalizePhone('05876543210')).toThrow(BadRequestError);
    expect(() => normalizePhone('915876543210')).toThrow(BadRequestError);
    expect(() => normalizePhone('+915876543210')).toThrow(BadRequestError);
  });
});

describe('password utilities', () => {
  it('hashes and verifies passwords with bcryptjs', async () => {
    const hash = await hashPassword('StrongPass!23', 10);
    expect(hash).not.toBe('StrongPass!23');
    expect(await verifyPassword('StrongPass!23', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!23', hash)).toBe(false);
    await expect(dummyVerifyPassword('any', 10)).resolves.toBeUndefined();
  });

  it('generates strong unique temporary passwords meeting complexity rules', () => {
    const p1 = generateTemporaryPassword(14);
    const p2 = generateTemporaryPassword(14);
    expect(p1).toHaveLength(14);
    expect(p1).not.toBe(p2);
    expect(p1).toMatch(/[A-Z]/);
    expect(p1).toMatch(/[a-z]/);
    expect(p1).toMatch(/[0-9]/);
    expect(p1).toMatch(/[!@#$%&*?]/);
  });
});

describe('auth policy schemas', () => {
  it('rejects privileged role injection in public farmer registration', () => {
    const result = registerFarmerSchema.safeParse({
      fullName: 'Ramesh Patel',
      phone: '9876543210',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
      roleCodes: ['OWNER'],
    });
    expect(result.success).toBe(false);
  });

  it('validates clean public farmer registration and normalizes phone', () => {
    const parsed = registerFarmerSchema.parse({
      fullName: 'Ramesh Patel',
      phone: '98765 43210',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    expect(parsed.phone).toBe('+919876543210');
    expect(parsed).not.toHaveProperty('roleCodes');
  });

  it('rejects reusing the same password in changePasswordSchema', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'SamePassword!1',
      newPassword: 'SamePassword!1',
      confirmNewPassword: 'SamePassword!1',
    });
    expect(result.success).toBe(false);
  });
});

describe('token utilities', () => {
  it('signs and verifies minimal HS256 access tokens', () => {
    const env = parseEnv(testEnv);
    const token = signAccessToken(
      { userId: 42, sessionId: 'sess-1', tokenVersion: 3, roles: ['OWNER'] },
      env
    );
    const payload = verifyAccessToken(token, env);
    expect(payload.sub).toBe('42');
    expect(payload.sid).toBe('sess-1');
    expect(payload.tv).toBe(3);
    expect(payload.roles).toEqual(['OWNER']);
    expect(payload.phone).toBeUndefined();
  });

  it('rejects expired and tampered tokens', () => {
    const env = parseEnv({ ...testEnv, JWT_ACCESS_EXPIRES_IN: '-1s' });
    const expired = signAccessToken(
      { userId: 1, sessionId: 's', tokenVersion: 1, roles: ['STAFF'] },
      env
    );
    expect(() => verifyAccessToken(expired, env)).toThrow(UnauthorizedError);
    try {
      verifyAccessToken(expired, env);
    } catch (err) {
      expect(err.code).toBe('TOKEN_EXPIRED');
    }

    expect(() => verifyAccessToken(`${expired}tamper`, env)).toThrow(UnauthorizedError);

    // Reject JWT signed with the same secret but wrong issuer/audience
    const wrongAud = jwt.sign(
      { sub: '1', sid: 's', tv: 1, roles: ['OWNER'] },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', issuer: 'other-service', audience: 'other-api', expiresIn: '15m' }
    );
    expect(() => verifyAccessToken(wrongAud, env)).toThrow(UnauthorizedError);
  });

  it('generates opaque refresh tokens and 64-char hex SHA-256 hashes', () => {
    const t1 = generateRefreshToken();
    const t2 = generateRefreshToken();
    expect(t1).not.toBe(t2);
    const h1 = hashRefreshToken(t1);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(hashRefreshToken(t1));
  });

  it('sets hardened HttpOnly refresh cookie options scoped to /api/auth', () => {
    const env = parseEnv({ ...testEnv, NODE_ENV: 'production', COOKIE_SECURE: 'true' });
    const opts = getRefreshCookieOptions(env, new Date('2030-01-01T00:00:00Z'));
    expect(opts.httpOnly).toBe(true);
    expect(opts.secure).toBe(true);
    expect(opts.sameSite).toBe('lax');
    expect(opts.path).toBe('/api/auth');
  });
});

describe('parseEnv validation', () => {
  it('fails if production uses insecure cookies or short JWT secret', () => {
    expect(() => parseEnv({ ...testEnv, NODE_ENV: 'production', COOKIE_SECURE: 'false' })).toThrow();
    expect(() => parseEnv({ ...testEnv, JWT_ACCESS_SECRET: 'too-short' })).toThrow();
    expect(() => parseEnv({ ...testEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow();
  });
});

describe('RBAC & anti-IDOR middleware', () => {
  const makeReq = (userId, permissions) => ({
    auth: {
      userId,
      mustChangePassword: false,
      permissions,
      permissionSet: new Set(permissions),
    },
  });

  it('allows matching permission and blocks missing permission', () => {
    let errAllowed = null;
    requirePermission('users:read')(makeReq(1, ['users:read']), {}, (e) => {
      errAllowed = e || null;
    });
    expect(errAllowed).toBeNull();

    let errDenied = null;
    requirePermission('users:manage')(makeReq(1, ['users:read']), {}, (e) => {
      errDenied = e || null;
    });
    expect(errDenied).toBeInstanceOf(ForbiddenError);

    let errAny = null;
    requireAnyPermission('roles:manage', 'users:read')(makeReq(1, ['users:read']), {}, (e) => {
      errAny = e || null;
    });
    expect(errAny).toBeNull();
  });

  it('blocks access with PASSWORD_CHANGE_REQUIRED when mustChangePassword is true', () => {
    let errBlocked = null;
    requirePasswordChanged(
      { auth: { userId: 5, mustChangePassword: true, permissions: ['users:read'] } },
      {},
      (e) => {
        errBlocked = e || null;
      }
    );
    expect(errBlocked).toBeInstanceOf(ForbiddenError);
    expect(errBlocked.code).toBe('PASSWORD_CHANGE_REQUIRED');

    let errOk = null;
    requirePasswordChanged(
      { auth: { userId: 5, mustChangePassword: false, permissions: ['users:read'] } },
      {},
      (e) => {
        errOk = e || null;
      }
    );
    expect(errOk).toBeNull();
  });

  it('enforces self-or-override object-level authorization', () => {
    expect(() => assertSelfOrPermission(makeReq(10, []), 10, 'users:manage')).not.toThrow();
    expect(() => assertSelfOrPermission(makeReq(10, ['users:manage']), 99, 'users:manage')).not.toThrow();
    expect(() => assertSelfOrPermission(makeReq(10, ['users:read']), 99, 'users:manage')).toThrow(
      ForbiddenError
    );
  });
});

describe('classifyUserSearch index routing', () => {
  it('routes exact ID, exact normalized phone, partial phone, and text queries accurately', () => {
    expect(classifyUserSearch('')).toEqual({ kind: 'none' });
    expect(classifyUserSearch('42')).toEqual({ kind: 'id', id: '42' });
    expect(classifyUserSearch('#15')).toEqual({ kind: 'id', id: '15' });
    expect(classifyUserSearch('#12345')).toEqual({ kind: 'id', id: '12345' });
    expect(classifyUserSearch('930000')).toEqual({
      kind: 'phone_partial',
      id: '930000',
      pattern: '%930000%',
    });
    expect(classifyUserSearch('92000 00099')).toEqual({
      kind: 'phone_exact',
      phone: '+919200000099',
    });
    expect(classifyUserSearch('+919200000099')).toEqual({
      kind: 'phone_exact',
      phone: '+919200000099',
    });
    expect(classifyUserSearch('+919200')).toEqual({
      kind: 'phone_partial',
      pattern: '%+919200%',
    });
    expect(classifyUserSearch('patid')).toEqual({
      kind: 'text',
      pattern: '%patid%',
    });
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    expect(classifyUserSearch('%_')).toEqual({
      kind: 'text',
      pattern: '%\\%\\_%',
    });
  });
});

describe('recordAuthAudit credential stripping', () => {
  it('strips sensitive keys from audit metadata before inserting', async () => {
    let capturedParams = null;
    const fakeDb = {
      query: async (_sql, params) => {
        capturedParams = params;
        return { rows: [] };
      },
    };
    await recordAuthAudit(fakeDb, {
      eventType: 'USER_CREATED',
      actorUserId: 1,
      targetUserId: 2,
      metadata: {
        roleCodes: ['STAFF'],
        password: 'secret',
        password_hash: 'hash',
        refreshToken: 'rt',
        access_token: 'at',
        secret: 's',
      },
    });
    const stored = JSON.parse(capturedParams[6]);
    expect(stored).toEqual({ roleCodes: ['STAFF'] });
  });
});
