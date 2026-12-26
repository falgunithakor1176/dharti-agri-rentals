import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { getPool, closePool, withTransaction } from './pool.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { normalizePhone } from '../utils/phone.js';
import { hashPassword } from '../utils/password.js';

const OWNER_LOCK_KEY = 42081902;

const bootstrapSchema = z.object({
  BOOTSTRAP_OWNER_NAME: z.string().trim().min(2),
  BOOTSTRAP_OWNER_PHONE: z.string().min(10),
  BOOTSTRAP_OWNER_EMAIL: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal('')),
  BOOTSTRAP_OWNER_PASSWORD: z.string().min(12, 'Initial owner password must be at least 12 characters'),
});

export async function bootstrapOwner(pool, rawEnv = process.env, bcryptRounds = 12) {
  const parsed = bootstrapSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid bootstrap owner env vars: ${details}`);
  }

  const name = parsed.data.BOOTSTRAP_OWNER_NAME;
  const phone = normalizePhone(parsed.data.BOOTSTRAP_OWNER_PHONE);
  const email = parsed.data.BOOTSTRAP_OWNER_EMAIL ? parsed.data.BOOTSTRAP_OWNER_EMAIL.toLowerCase() : null;
  const passwordHash = await hashPassword(parsed.data.BOOTSTRAP_OWNER_PASSWORD, bcryptRounds);

  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [OWNER_LOCK_KEY]);

    const { rows: ownerRoleRows } = await client.query(
      `SELECT id FROM roles WHERE code = 'OWNER'`
    );
    if (ownerRoleRows.length === 0) {
      throw new Error('OWNER role missing. Run `npm run seed` before bootstrapping.');
    }
    const ownerRoleId = ownerRoleRows[0].id;

    const { rows: existingOwners } = await client.query(
      `SELECT u.id
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
        WHERE ur.role_id = $1 AND u.is_active = true
        LIMIT 1`,
      [ownerRoleId]
    );
    if (existingOwners.length > 0) {
      return { created: false, reason: 'An active OWNER already exists', ownerId: existingOwners[0].id };
    }

    const { rows: userRows } = await client.query(
      `INSERT INTO users (full_name, phone, email, password_hash, preferred_language, password_changed_at)
       VALUES ($1, $2, $3, $4, 'en', now())
       RETURNING id`,
      [name, phone, email, passwordHash]
    );
    const ownerId = userRows[0].id;

    await client.query(
      `INSERT INTO user_roles (user_id, role_id, assigned_by)
       VALUES ($1, $2, NULL)`,
      [ownerId, ownerRoleId]
    );

    await client.query(
      `INSERT INTO auth_audit_logs (event_type, actor_user_id, target_user_id, metadata)
       VALUES ('OWNER_BOOTSTRAPPED', NULL, $1, $2::jsonb)`,
      [ownerId, JSON.stringify({ roles: ['OWNER'] })]
    );

    return { created: true, ownerId, phone };
  }, pool);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const env = getEnv();
    const result = await bootstrapOwner(getPool(), process.env, env.BCRYPT_ROUNDS);
    logger.info(result, 'Owner bootstrap finished');
  } catch (err) {
    logger.error({ err }, 'Owner bootstrap failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
