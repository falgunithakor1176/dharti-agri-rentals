import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  assistedCompleteJobSchema,
  assistedConfirmJobSchema,
  assistedStartJobSchema,
  completeJobSchema,
  farmerConfirmJobSchema,
  farmerDisputeJobSchema,
  jobIdParamSchema,
  reviewAdjustJobSchema,
  startJobSchema,
} from './jobs.schemas.js';

export function createJobsRouter({ jobsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static farmer self-service route MUST be mounted before /:id
  router.get('/my', requireAnyRole('FARMER'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    res.status(200).json({
      jobs: await jobsService.listJobs({ status, farmerUserId: req.auth.userId }),
    });
  });

  router.get('/', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const isDesk = req.auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
    res.status(200).json({
      jobs: await jobsService.listJobs({
        status,
        operatorUserId: isDesk ? null : req.auth.userId,
      }),
    });
  });

  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'FARMER'),
    validate({ params: jobIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ job: await jobsService.getById(req.validatedParams.id, req.auth) });
    }
  );

  // Normal operator execution routes (desk supervisors receive 403 USE_ASSISTED_EXECUTION)
  router.post(
    '/start',
    requirePermission('jobs:execute'),
    validate({ body: startJobSchema }),
    async (req, res) => {
      res.status(201).json({ job: await jobsService.startJob(req.validatedBody, req.auth) });
    }
  );

  // Explicit assisted execution routes for OWNER/MANAGER (mandatory confirmOnBehalf + reason)
  router.post(
    '/assisted-start',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ body: assistedStartJobSchema }),
    async (req, res) => {
      res.status(201).json({ job: await jobsService.assistedStartJob(req.validatedBody, req.auth) });
    }
  );

  router.post(
    '/:id/complete',
    requirePermission('jobs:execute'),
    validate({ params: jobIdParamSchema, body: completeJobSchema }),
    async (req, res) => {
      res.status(200).json({
        job: await jobsService.completeJob(req.validatedParams.id, req.validatedBody, req.auth),
      });
    }
  );

  router.post(
    '/:id/assisted-complete',
    requireAnyRole('OWNER', 'MANAGER'),
    validate({ params: jobIdParamSchema, body: assistedCompleteJobSchema }),
    async (req, res) => {
      res.status(200).json({
        job: await jobsService.assistedCompleteJob(
          req.validatedParams.id,
          req.validatedBody,
          req.auth
        ),
      });
    }
  );

  // Independent farmer confirmation & dispute (strict ownership in service)
  router.post(
    '/:id/farmer-confirm',
    requireAnyRole('FARMER'),
    validate({ params: jobIdParamSchema, body: farmerConfirmJobSchema }),
    async (req, res) => {
      const result = await jobsService.farmerConfirmJob(
        req.validatedParams.id,
        req.validatedBody,
        req.auth
      );
      res.status(200).json(result);
    }
  );

  router.post(
    '/:id/farmer-dispute',
    requireAnyRole('FARMER'),
    validate({ params: jobIdParamSchema, body: farmerDisputeJobSchema }),
    async (req, res) => {
      res.status(200).json({
        job: await jobsService.farmerDisputeJob(
          req.validatedParams.id,
          req.validatedBody,
          req.auth
        ),
      });
    }
  );

  // Authorized assisted confirmation for offline farmers
  router.post(
    '/:id/assisted-confirm',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: jobIdParamSchema, body: assistedConfirmJobSchema }),
    async (req, res) => {
      const result = await jobsService.assistedConfirmJob(
        req.validatedParams.id,
        req.validatedBody,
        req.auth
      );
      res.status(200).json(result);
    }
  );

  // Dispute resolution / measurement adjustment (OWNER & MANAGER only via jobs:adjust)
  router.patch(
    '/:id/review-adjust',
    requirePermission('jobs:adjust'),
    validate({ params: jobIdParamSchema, body: reviewAdjustJobSchema }),
    async (req, res) => {
      res.status(200).json({
        job: await jobsService.reviewAdjustJob(
          req.validatedParams.id,
          req.validatedBody,
          req.auth
        ),
      });
    }
  );

  return router;
}
