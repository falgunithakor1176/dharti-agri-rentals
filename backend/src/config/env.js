import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const booleanString = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true');

const envSchema = z.object({
  RAZORPAY_KEY_ID: z.string().trim().optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a postgres:// or postgresql:// URL'
    ),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  PG_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  PG_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).default(5000),

  CORS_ORIGINS: z.string().min(1).default('http://localhost:5173'),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_ACCESS_EXPIRES_IN: z.string().min(2).default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  REFRESH_COOKIE_NAME: z.string().min(1).default('dharti_refresh'),
  COOKIE_SECURE: booleanString.default(false),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),

  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(20),

  // Optional business identity displayed on invoices & payment receipts (never fabricated when blank)
  BUSINESS_NAME: z.string().trim().min(1).max(120).default('Dharti Agri Rentals'),
  BUSINESS_PHONE: z.string().trim().max(40).optional().default(''),
  BUSINESS_ADDRESS: z.string().trim().max(300).optional().default(''),

  // Explicit hackathon/evaluator demo login switch (disabled by default!)
  DEMO_LOGIN_ENABLED: booleanString.default(false),
  ALLOW_PUBLIC_DEMO_MODE: booleanString.default(false),
  DEMO_LOGIN_PASSWORD: z.string().optional().default(''),
  DEMO_USER_PASSWORD: z.string().optional().default(''),
});

export function parseEnv(raw = process.env) {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production' && !data.COOKIE_SECURE) {
    throw new Error('COOKIE_SECURE must be true in production');
  }
  if (data.COOKIE_SAME_SITE === 'none' && !data.COOKIE_SECURE) {
    throw new Error('COOKIE_SECURE must be true when COOKIE_SAME_SITE=none');
  }
  if (data.NODE_ENV === 'production' && data.DEMO_LOGIN_ENABLED && !data.ALLOW_PUBLIC_DEMO_MODE) {
    throw new Error('DEMO_LOGIN_ENABLED cannot be true in production without ALLOW_PUBLIC_DEMO_MODE=true');
  }

  return {
    ...data,
    demoLoginPassword: data.DEMO_LOGIN_PASSWORD || data.DEMO_USER_PASSWORD || '',
    corsOrigins: data.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}

let cachedEnv = null;

export function getEnv() {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}
