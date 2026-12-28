import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged } from '../../middleware/authorize.js';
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

  // Restricted lookup API for forms (no farmer/field counts, no GPS, no config stats).
  // Static routes MUST be registered before /:id.
  router.get('/lookup', villagesController.lookup);

  // Map summary & aggregate stats: OWNER and MANAGER only
  router.get(
    '/map-summary',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ query: mapSummaryQuerySchema }),
    villagesController.mapSummary
  );

  // Management directory: OWNER, MANAGER, and STAFF (read-only) only.
  // FARMER, OPERATOR, and MECHANIC are explicitly denied (403).
  router.get(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: listVillagesQuerySchema }),
    villagesController.list
  );
  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: villageIdParamSchema }),
    villagesController.getById
  );

  // Write operations: OWNER and MANAGER only (STAFF is read-only).
  router.post(
    '/',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ body: createVillageSchema }),
    villagesController.create
  );
  router.patch(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ params: villageIdParamSchema, body: updateVillageSchema }),
    villagesController.update
  );
  router.patch(
    '/:id/deactivate',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ params: villageIdParamSchema, body: villageReasonSchema }),
    villagesController.deactivate
  );
  router.patch(
    '/:id/reactivate',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ params: villageIdParamSchema }),
    villagesController.reactivate
  );

  return router;
}
