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
import { createFuelService } from './modules/fuel/fuel.service.js';
import { createFuelController } from './modules/fuel/fuel.controller.js';
import { createFuelRouter } from './modules/fuel/fuel.routes.js';
import { createMaintenanceService } from './modules/maintenance/maintenance.service.js';
import { createMaintenanceRouter } from './modules/maintenance/maintenance.routes.js';
import { createToolsService, createToolsRouter } from './modules/tools/tools.routes.js';
import { createWagesService, createWagesRouter } from './modules/wages/wages.routes.js';
import { createSubsidyService, createSubsidyRouter } from './modules/subsidy/subsidy.routes.js';
import { createBillingExtensionsRouter } from './modules/billing/billingExtensions.routes.js';
import { createReportsRouter } from './modules/reports/reports.routes.js';
import { createNotificationsService, createNotificationsRouter } from './modules/notifications/notifications.service.js';
import { createFarmerPortalRouter } from './modules/farmerPortal/farmerPortal.routes.js';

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

  // Read-only non-PII public overview for the landing page (live DB stats & versioned service rates)
  app.get('/api/public/overview', async (_req, res, next) => {
    try {
      const [{ rows: statsRows }, { rows: serviceRows }] = await Promise.all([
        db.query(`
          SELECT
            (SELECT COUNT(*)::int FROM farmers WHERE is_active = true) AS farmers,
            (SELECT COUNT(*)::int FROM villages WHERE is_active = true) AS villages,
            (SELECT COUNT(*)::int FROM operators WHERE is_active = true) AS operators
        `),
        db.query(`
          SELECT s.id, s.code, s.name, s.description, s.billing_unit, s.image_path,
                 r.rate, r.deposit_amount
            FROM rental_services s
            LEFT JOIN LATERAL (
              SELECT rate, deposit_amount
                FROM rental_rates rr
               WHERE rr.service_id = s.id
                 AND rr.effective_from <= CURRENT_DATE
                 AND (rr.effective_to IS NULL OR rr.effective_to > CURRENT_DATE)
               ORDER BY rr.effective_from DESC
               LIMIT 1
            ) r ON true
           WHERE s.is_active = true
           ORDER BY s.id ASC
        `),
      ]);

      res.status(200).json({
        stats: statsRows[0],
        services: serviceRows.map((s) => ({
          id: String(s.id),
          code: s.code,
          name: s.name,
          description: s.description,
          billingUnit: s.billing_unit,
          imagePath: s.image_path,
          rate: s.rate,
          depositAmount: s.deposit_amount,
        })),
      });
    } catch (err) {
      next(err);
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

  const billingService = createBillingService({ db, env });
  const jobsService = createJobsService({ db, billingService });
  app.use('/api/jobs', createJobsRouter({ jobsService, authenticate }));
  app.use('/api/billing', createBillingRouter({ billingService, authenticate, db, env }));
  app.use('/api/billing', createBillingExtensionsRouter({ db, authenticate }));

  const fuelService = createFuelService({ db });
  const fuelController = createFuelController({ fuelService });
  app.use('/api/fuel', createFuelRouter({ fuelController, authenticate }));

  const maintenanceService = createMaintenanceService({ db });
  app.use('/api/maintenance', createMaintenanceRouter({ maintenanceService, authenticate }));

  const toolsService = createToolsService({ db });
  app.use('/api/tools', createToolsRouter({ toolsService, authenticate }));

  const wagesService = createWagesService({ db });
  app.use('/api/wages', createWagesRouter({ wagesService, authenticate }));

  const subsidyService = createSubsidyService({ db });
  app.use('/api/subsidy', createSubsidyRouter({ subsidyService, authenticate }));

  app.use('/api/reports', createReportsRouter({ db, authenticate }));

  const notificationsService = createNotificationsService({ db });
  app.use('/api/notifications', createNotificationsRouter({ notificationsService, authenticate }));
  app.use('/api/farmer-portal', createFarmerPortalRouter({ db, env, authenticate }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
