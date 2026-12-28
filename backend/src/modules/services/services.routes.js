import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { createRateSchema, serviceIdParamSchema } from './services.schemas.js';

export function createServicesRouter({ servicesService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/', requirePermission('rates:read'), async (_req, res) => {
    res.status(200).json({ services: await servicesService.listServices() });
  });

  router.get(
    '/:id/rates',
    requirePermission('rates:read'),
    validate({ params: serviceIdParamSchema }),
    async (req, res) => {
      res.status(200).json(await servicesService.listRateHistory(req.validatedParams.id));
    }
  );

  router.post(
    '/:id/rates',
    requirePermission('rates:manage'),
    validate({ params: serviceIdParamSchema, body: createRateSchema }),
    async (req, res) => {
      res.status(201).json({
        rate: await servicesService.addRateVersion(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  return router;
}
