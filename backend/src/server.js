import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { closePool, getPool } from './db/pool.js';
import { createApp } from './app.js';

const env = getEnv();
const db = getPool();
const app = createApp({ db, env, logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Dharti Agri Rentals API listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down gracefully');
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
