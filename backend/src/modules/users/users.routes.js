import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  createUserSchema,
  listUsersQuerySchema,
  userIdParamSchema,
} from './users.schemas.js';

export function createUsersRouter({ usersController, authenticate }) {
  const router = Router();

  router.use(authenticate);
  router.use(requirePasswordChanged);

  router.get('/roles', requirePermission('users:read'), usersController.listRoles);
  router.get(
    '/',
    requirePermission('users:read'),
    validate({ query: listUsersQuerySchema }),
    usersController.list
  );
  router.post(
    '/',
    requirePermission('users:manage'),
    validate({ body: createUserSchema }),
    usersController.create
  );
  router.post(
    '/:id/reset-password',
    requirePermission('users:manage'),
    validate({ params: userIdParamSchema }),
    usersController.resetPassword
  );
  router.patch(
    '/:id/verify',
    requirePermission('users:verify'),
    validate({ params: userIdParamSchema }),
    usersController.verify
  );
  router.patch(
    '/:id/deactivate',
    requirePermission('users:manage'),
    validate({ params: userIdParamSchema }),
    usersController.deactivate
  );
  router.patch(
    '/:id/reactivate',
    requirePermission('users:manage'),
    validate({ params: userIdParamSchema }),
    usersController.reactivate
  );

  // Role-changing API (PUT /:id/roles) is intentionally disabled for this MVP.
  // Employee roles are assigned only during Owner-controlled creation; FARMER is assigned at public registration.

  return router;
}
