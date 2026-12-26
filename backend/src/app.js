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
import { createVillagesService } from './modules/villages/villages.service.js';
import { createVillagesController } from './modules/villages/villages.controller.js';
import { createVillagesRouter } from './modules/villages/villages.routes.js';
import { createFarmersService } from './modules/farmers/farmers.service.js';
import { createFarmersController } from './modules/farmers/farmers.controller.js';
import { createFarmersRouter } from './modules/farmers/farmers.routes.js';
import { createFieldsService } from './modules/fields/fields.service.js';
import { createFieldsController } from './modules/fields/fields.controller.js';
import { createFieldsRouter } from './modules/fields/fields.routes.js';
import { createEquipmentService } from './modules/equipment/equipment.service.js';
import { createEquipmentRouter } from './modules/equipment/equipment.routes.js';
import { createServicesService } from './modules/services/services.service.js';
import { createServicesRouter } from './modules/services/services.routes.js';
import { createOperatorsService } from './modules/operators/operators.service.js';
import { createOperatorsRouter } from './modules/operators/operators.routes.js';
import { createBookingsService } from './modules/bookings/bookings.service.js';
import { createBookingsRouter } from './modules/bookings/bookings.routes.js';
import { createJobsService } from './modules/jobs/jobs.service.js';
import { createJobsRouter } from './modules/jobs/jobs.routes.js';
import { createBillingService } from './modules/billing/billing.service.js';
import { createBillingRouter } from './modules/billing/billing.routes.js';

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

  const villagesService = createVillagesService({ db });
  const villagesController = createVillagesController({ villagesService });
  app.use('/api/villages', createVillagesRouter({ villagesController, authenticate }));

  const fieldsService = createFieldsService({ db });
  const fieldsController = createFieldsController({ fieldsService });

  const farmersService = createFarmersService({ db });
  const farmersController = createFarmersController({ farmersService });
  app.use('/api/farmers', createFarmersRouter({ farmersController, fieldsController, authenticate }));
  app.use('/api/fields', createFieldsRouter({ fieldsController, authenticate }));

  const equipmentService = createEquipmentService({ db });
  app.use('/api/equipment', createEquipmentRouter({ equipmentService, authenticate }));

  const servicesService = createServicesService({ db });
  app.use('/api/services', createServicesRouter({ servicesService, authenticate }));

  const operatorsService = createOperatorsService({ db });
  app.use('/api/operators', createOperatorsRouter({ operatorsService, authenticate }));

  const bookingsService = createBookingsService({ db });
  app.use('/api/bookings', createBookingsRouter({ bookingsService, authenticate }));

  const jobsService = createJobsService({ db });
  app.use('/api/jobs', createJobsRouter({ jobsService, authenticate }));

  const billingService = createBillingService({ db });
  app.use('/api/billing', createBillingRouter({ billingService, authenticate }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
