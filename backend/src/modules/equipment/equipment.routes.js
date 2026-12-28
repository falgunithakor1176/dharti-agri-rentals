import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  createEquipmentSchema,
  equipmentIdParamSchema,
  equipmentReasonSchema,
  equipmentRequiredReasonSchema,
  listEquipmentQuerySchema,
  updateEquipmentSchema,
} from './equipment.schemas.js';

export function createEquipmentRouter({ equipmentService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/categories', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'MECHANIC'), async (_req, res) => {
    res.status(200).json({ categories: await equipmentService.listCategories() });
  });

  router.get(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'MECHANIC'),
    validate({ query: listEquipmentQuerySchema }),
    async (req, res) => {
      res.status(200).json(await equipmentService.listEquipment(req.validatedQuery));
    }
  );

  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'MECHANIC'),
    validate({ params: equipmentIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ equipment: await equipmentService.getById(req.validatedParams.id) });
    }
  );

  router.post(
    '/',
    requirePermission('equipment:manage'),
    validate({ body: createEquipmentSchema }),
    async (req, res) => {
      res.status(201).json({ equipment: await equipmentService.create(req.validatedBody, req.auth.userId) });
    }
  );

  router.patch(
    '/:id',
    requirePermission('equipment:manage'),
    validate({ params: equipmentIdParamSchema, body: updateEquipmentSchema }),
    async (req, res) => {
      res.status(200).json({
        equipment: await equipmentService.update(
          req.validatedParams.id,
          req.validatedBody,
          req.auth.userId,
          req.auth.roles
        ),
      });
    }
  );

  // Explicit Owner-only restoration for RETIRED -> IN_SERVICE (blocked on ordinary PATCH)
  router.patch(
    '/:id/restore',
    requireAnyRole('OWNER'),
    validate({ params: equipmentIdParamSchema, body: equipmentRequiredReasonSchema }),
    async (req, res) => {
      res.status(200).json({
        equipment: await equipmentService.restoreFromRetired(
          req.validatedParams.id,
          req.validatedBody.reason,
          req.auth.userId
        ),
      });
    }
  );

  router.patch(
    '/:id/deactivate',
    requirePermission('equipment:manage'),
    validate({ params: equipmentIdParamSchema, body: equipmentReasonSchema }),
    async (req, res) => {
      res.status(200).json({
        equipment: await equipmentService.setActive(
          req.validatedParams.id,
          false,
          req.validatedBody?.reason,
          req.auth.userId
        ),
      });
    }
  );

  router.patch(
    '/:id/reactivate',
    requirePermission('equipment:manage'),
    validate({ params: equipmentIdParamSchema }),
    async (req, res) => {
      res.status(200).json({
        equipment: await equipmentService.setActive(req.validatedParams.id, true, null, req.auth.userId),
      });
    }
  );

  return router;
}
