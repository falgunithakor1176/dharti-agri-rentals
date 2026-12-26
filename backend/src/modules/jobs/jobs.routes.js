import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { completeJobSchema, jobIdParamSchema, startJobSchema } from './jobs.schemas.js';

export function createJobsRouter({ jobsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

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
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR'),
    validate({ params: jobIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ job: await jobsService.getById(req.validatedParams.id) });
    }
  );

  router.post(
    '/start',
    requirePermission('jobs:execute'),
    validate({ body: startJobSchema }),
    async (req, res) => {
      res.status(201).json({ job: await jobsService.startJob(req.validatedBody, req.auth.userId) });
    }
  );

  router.post(
    '/:id/complete',
    requirePermission('jobs:execute'),
    validate({ params: jobIdParamSchema, body: completeJobSchema }),
    async (req, res) => {
      res.status(200).json({
        job: await jobsService.completeJob(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  return router;
}
