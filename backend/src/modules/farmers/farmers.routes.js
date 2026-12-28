import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged } from '../../middleware/authorize.js';
import {
  createFarmerFromUserSchema,
  createFarmerSchema,
  duplicateCheckSchema,
  farmerIdParamSchema,
  farmerReasonSchema,
  linkUserSchema,
  listFarmersQuerySchema,
  unlinkedUsersQuerySchema,
  unlinkUserSchema,
  updateFarmerSchema,
} from './farmers.schemas.js';
import {
  createFieldSchema,
  farmerIdParamSchemaForFields,
  listFieldsQuerySchema,
} from '../fields/fields.schemas.js';

export function createFarmersRouter({ farmersController, fieldsController, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static self-service routes for FARMER role (strictly derived from req.auth.userId; NO :id param!)
  router.get('/me', requireAnyRole('FARMER'), farmersController.me);
  router.get(
    '/me/fields',
    requireAnyRole('FARMER'),
    validate({ query: listFieldsQuerySchema }),
    farmersController.myFields
  );

  // Static internal routes MUST precede /:id (Operators & Mechanics denied full directory!)
  router.get(
    '/unlinked-users',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: unlinkedUsersQuerySchema }),
    farmersController.unlinkedUsers
  );
  router.post(
    '/duplicate-check',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ body: duplicateCheckSchema }),
    farmersController.duplicateCheck
  );
  router.post(
    '/from-user',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ body: createFarmerFromUserSchema }),
    farmersController.createFromUser
  );

  router.get(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: listFarmersQuerySchema }),
    farmersController.list
  );
  router.post(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ body: createFarmerSchema }),
    farmersController.create
  );
  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchema }),
    farmersController.getById
  );
  router.patch(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchema, body: updateFarmerSchema }),
    farmersController.update
  );
  router.patch(
    '/:id/deactivate',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchema, body: farmerReasonSchema }),
    farmersController.deactivate
  );
  router.patch(
    '/:id/reactivate',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchema }),
    farmersController.reactivate
  );
  router.post(
    '/:id/link-user',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchema, body: linkUserSchema }),
    farmersController.linkUser
  );
  router.delete(
    '/:id/link-user',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ params: farmerIdParamSchema, body: unlinkUserSchema }),
    farmersController.unlinkUser
  );

  // Nested fields routes under farmer
  router.get(
    '/:farmerId/fields',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchemaForFields, query: listFieldsQuerySchema }),
    fieldsController.listByFarmer
  );
  router.post(
    '/:farmerId/fields',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: farmerIdParamSchemaForFields, body: createFieldSchema }),
    fieldsController.createForFarmer
  );

  return router;
}
