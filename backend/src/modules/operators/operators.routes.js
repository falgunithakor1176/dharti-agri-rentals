import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  addUnavailabilitySchema,
  addWageRateSchema,
  createOperatorSchema,
  listOperatorsQuerySchema,
  operatorIdParamSchema,
  unavailIdParamSchema,
  updateOperatorSchema,
} from './operators.schemas.js';

export function createOperatorsRouter({ operatorsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static self-service route before /:id
  router.get('/me', requireAnyRole('OPERATOR'), async (req, res) => {
    const profile = await operatorsService.getMyOperatorProfile(req.auth.userId);
    res.status(200).json({ operator: profile });
  });

  router.get(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: listOperatorsQuerySchema }),
    async (req, res) => {
      res.status(200).json({ operators: await operatorsService.listOperators(req.validatedQuery) });
    }
  );

  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: operatorIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ operator: await operatorsService.getById(req.validatedParams.id) });
    }
  );

  router.post(
    '/',
    requirePermission('operators:manage'),
    validate({ body: createOperatorSchema }),
    async (req, res) => {
      res.status(201).json({ operator: await operatorsService.createOperator(req.validatedBody, req.auth.userId) });
    }
  );

  router.patch(
    '/:id',
    requirePermission('operators:manage'),
    validate({ params: operatorIdParamSchema, body: updateOperatorSchema }),
    async (req, res) => {
      res.status(200).json({
        operator: await operatorsService.updateOperator(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.post(
    '/:id/wage-rates',
    requirePermission('wages:manage'),
    validate({ params: operatorIdParamSchema, body: addWageRateSchema }),
    async (req, res) => {
      res.status(201).json({
        wageRate: await operatorsService.addWageRate(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.post(
    '/:id/unavailability',
    requirePermission('operators:manage'),
    validate({ params: operatorIdParamSchema, body: addUnavailabilitySchema }),
    async (req, res) => {
      res.status(201).json({
        unavailability: await operatorsService.addUnavailability(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.delete(
    '/:id/unavailability/:unavailId',
    requirePermission('operators:manage'),
    validate({ params: unavailIdParamSchema }),
    async (req, res) => {
      res.status(200).json({
        unavailability: await operatorsService.cancelUnavailability(
          req.validatedParams.id,
          req.validatedParams.unavailId,
          req.auth.userId
        ),
      });
    }
  );

  return router;
}
