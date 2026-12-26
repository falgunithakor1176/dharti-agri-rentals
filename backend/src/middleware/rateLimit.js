import { rateLimit } from 'express-rate-limit';
import { getEnv } from '../config/env.js';

export function createAuthRateLimiter(options = {}) {
  const env = options.env || getEnv();
  return rateLimit({
    windowMs: options.windowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many authentication attempts. Please try again shortly.',
      },
    },
  });
}

// Separate higher bucket for silent cookie refreshes so multiple staff behind
// a shared office/farm NAT do not exhaust the strict login/register rate limit.
export function createRefreshRateLimiter(options = {}) {
  const env = options.env || getEnv();
  return rateLimit({
    windowMs: options.windowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? Math.max(env.AUTH_RATE_LIMIT_MAX * 6, 120),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many session refresh attempts. Please try again shortly.',
      },
    },
  });
}
