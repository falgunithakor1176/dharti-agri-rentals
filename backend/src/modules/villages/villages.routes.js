import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  createVillageSchema,
  listVillagesQuerySchema,
  mapSummaryQuerySchema,
  updateVillageSchema,
  villageIdParamSchema,
  villageReasonSchema,
} from './villages.schemas.js';

export function createVillagesRouter({ villagesController, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static route MUST be registered before /:id
  router.get(
    '/map-summary',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ query: mapSummaryQuerySchema }),
    villagesController.mapSummary
  );

  router.get(
    '/',
    requirePermission('villages:read'),
    validate({ query: listVillagesQuerySchema }),
    villagesController.list
  );
  router.get(
    '/:id',
    requirePermission('villages:read'),
    validate({ params: villageIdParamSchema }),
    villagesController.getById
  );

  router.post(
    '/',
    requirePermission('villages:manage'),
    validate({ body: createVillageSchema }),
    villagesController.create
  );
  router.patch(
    '/:id',
    requirePermission('villages:manage'),
    validate({ params: villageIdParamSchema, body: updateVillageSchema }),
    villagesController.update
  );
  router.patch(
    '/:id/deactivate',
    requirePermission('villages:manage'),
    validate({ params: villageIdParamSchema, body: villageReasonSchema }),
    villagesController.deactivate
  );
  router.patch(
    '/:id/reactivate',
    requirePermission('villages:manage'),
    validate({ params: villageIdParamSchema }),
    villagesController.reactivate
  );

  return router;
}
