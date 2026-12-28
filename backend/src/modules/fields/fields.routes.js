import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged } from '../../middleware/authorize.js';
import {
  fieldIdParamSchema,
  fieldReasonSchema,
  mapPinsQuerySchema,
  updateFieldSchema,
} from './fields.schemas.js';

export function createFieldsRouter({ fieldsController, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static route MUST precede /:fieldId
  router.get(
    '/map-pins',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ query: mapPinsQuerySchema }),
    fieldsController.mapPins
  );

  router.get(
    '/:fieldId',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: fieldIdParamSchema }),
    fieldsController.getById
  );
  router.patch(
    '/:fieldId',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: fieldIdParamSchema, body: updateFieldSchema }),
    fieldsController.update
  );
  router.patch(
    '/:fieldId/deactivate',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: fieldIdParamSchema, body: fieldReasonSchema }),
    fieldsController.deactivate
  );
  router.patch(
    '/:fieldId/reactivate',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: fieldIdParamSchema }),
    fieldsController.reactivate
  );

  return router;
}
