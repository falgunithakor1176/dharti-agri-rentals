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
