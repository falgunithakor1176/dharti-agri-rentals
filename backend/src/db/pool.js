import pg from 'pg';
import { getEnv } from '../config/env.js';

const { Pool } = pg;

let pool = null;

export function createPool(config) {
  return new Pool({
    connectionString: config.DATABASE_URL,
    max: config.PG_POOL_MAX,
    idleTimeoutMillis: config.PG_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: config.PG_CONNECTION_TIMEOUT_MS,
  });
}

export function getPool() {
  if (!pool) {
    pool = createPool(getEnv());
  }
  return pool;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function checkDbHealth(db = getPool()) {
  const { rows } = await db.query('SELECT 1 AS ok');
  return rows[0]?.ok === 1;
}

export async function withTransaction(fn, db = getPool()) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
