import { getPool, closePool } from './pool.js';
import { runMigrations } from './migrate.js';
import { logger } from '../config/logger.js';

try {
  const result = await runMigrations(getPool());
  logger.info(result, 'Migrations complete');
} catch (err) {
  logger.error({ err }, 'Migration failed');
  process.exitCode = 1;
} finally {
  await closePool();
}
