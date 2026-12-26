import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { UnauthorizedError } from './errors.js';

const JWT_ALGORITHM = 'HS256';
const JWT_ISSUER = 'dharti-agri-rentals';
const JWT_AUDIENCE = 'dharti-api';

export function signAccessToken({ userId, sessionId, tokenVersion, roles }, env) {
  // Keep payload minimal — no phone number, email, password hash, or permissions bloat.
  return jwt.sign(
    {
      sub: String(userId),
      sid: sessionId,
      tv: tokenVersion,
      roles,
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    }
  );
}

export function verifyAccessToken(token, env) {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    if (!payload?.sub || !payload?.sid || typeof payload?.tv !== 'number') {
      throw new UnauthorizedError('Invalid access token payload', 'INVALID_TOKEN');
    }
    return payload;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    if (err.name === 'TokenExpiredError') {
      throw new UnauthorizedError('Access token expired', 'TOKEN_EXPIRED');
    }
    throw new UnauthorizedError('Invalid access token', 'INVALID_TOKEN');
  }
}

export function generateRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateSessionId() {
  return crypto.randomUUID();
}

export function getRefreshCookieOptions(env, expiresAt) {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/auth',
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}
