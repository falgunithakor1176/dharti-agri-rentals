import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

// Fixed 64-bit advisory lock key for Dharti Agri Rentals migrations
const MIGRATION_LOCK_KEY = 42081901;

const SCHEMA_MIGRATIONS_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename    TEXT PRIMARY KEY,
    checksum    CHAR(64) NOT NULL,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

function computeChecksum(sql) {
  return crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
}

function hasNoTransactionDirective(sql) {
  return /^--\s*no-transaction\b/m.test(sql);
}

export async function runMigrations(pool, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const client = await pool.connect();
  const applied = [];
  const skipped = [];

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(SCHEMA_MIGRATIONS_DDL);

    const entries = await fs.readdir(migrationsDir);
    const files = entries
      .filter((name) => name.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    const { rows: existingRows } = await client.query(
      'SELECT filename, checksum FROM schema_migrations'
    );
    const existingMap = new Map(existingRows.map((r) => [r.filename, r.checksum]));

    for (const filename of files) {
      const fullPath = path.join(migrationsDir, filename);
      const sql = await fs.readFile(fullPath, 'utf8');
      const checksum = computeChecksum(sql);

      if (existingMap.has(filename)) {
        const stored = existingMap.get(filename);
        if (stored !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${filename}. Do not edit already-applied migrations.`
          );
        }
        skipped.push(filename);
        continue;
      }

      if (hasNoTransactionDirective(sql)) {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [filename, checksum]
        );
      } else {
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
            [filename, checksum]
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${filename} failed: ${err.message}`, { cause: err });
        }
      }

      applied.push(filename);
    }

    return { applied, skipped };
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    } catch {
      // Ignore unlock errors on broken connections; PostgreSQL releases session locks on disconnect.
    }
    client.release();
  }
}
