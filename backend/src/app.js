import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import crypto from 'node:crypto';
import { getEnv } from './config/env.js';
import { logger as defaultLogger } from './config/logger.js';
import { getPool, checkDbHealth } from './db/pool.js';
import { createAuthenticate } from './middleware/authenticate.js';
import { createAuthRateLimiter, createRefreshRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createAuthController } from './modules/auth/auth.controller.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createUsersService } from './modules/users/users.service.js';
import { createUsersController } from './modules/users/users.controller.js';
import { createUsersRouter } from './modules/users/users.routes.js';

export function createApp({ db = getPool(), env = getEnv(), logger = defaultLogger, rateLimitOptions } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers['x-request-id'] || crypto.randomUUID(),
    })
  );

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      const ok = await checkDbHealth(db);
      res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded' });
    } catch {
      res.status(503).json({ status: 'degraded' });
    }
  });

  const authenticate = createAuthenticate({ db, env });
  const authLimiter = createAuthRateLimiter({ env, ...rateLimitOptions });
  const refreshLimiter = createRefreshRateLimiter({ env, ...rateLimitOptions });

  const authService = createAuthService({ db, env });
  const authController = createAuthController({ authService, env });
  app.use(
    '/api/auth',
    createAuthRouter({ authController, authenticate, authLimiter, refreshLimiter })
  );

  const usersService = createUsersService({ db, env });
  const usersController = createUsersController({ usersService });
  app.use('/api/users', createUsersRouter({ usersController, authenticate }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
