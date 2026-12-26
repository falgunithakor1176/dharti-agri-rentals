import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  createInvoiceFromJobSchema,
  invoiceIdParamSchema,
  jobIdParamSchema,
  recordPaymentSchema,
} from './billing.schemas.js';

export function createBillingRouter({ billingService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/invoices', requireAnyRole('OWNER', 'MANAGER', 'STAFF'), async (_req, res) => {
    res.status(200).json(await billingService.listInvoices());
  });

  router.get(
    '/invoices/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: invoiceIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ invoice: await billingService.getInvoiceById(req.validatedParams.id) });
    }
  );

  router.post(
    '/invoices/from-job/:jobId',
    requirePermission('invoices:create'),
    validate({ params: jobIdParamSchema, body: createInvoiceFromJobSchema }),
    async (req, res) => {
      res.status(201).json({
        invoice: await billingService.createInvoiceFromJob(
          req.validatedParams.jobId,
          req.validatedBody,
          req.auth.userId
        ),
      });
    }
  );

  router.post(
    '/invoices/:id/issue',
    requirePermission('invoices:issue'),
    validate({ params: invoiceIdParamSchema }),
    async (req, res) => {
      res.status(200).json({
        invoice: await billingService.issueInvoice(req.validatedParams.id, req.auth.userId),
      });
    }
  );

  router.get('/payments', requireAnyRole('OWNER', 'MANAGER', 'STAFF'), async (_req, res) => {
    res.status(200).json({ payments: await billingService.listPayments() });
  });

  router.post(
    '/payments',
    requirePermission('payments:record'),
    validate({ body: recordPaymentSchema }),
    async (req, res) => {
      res.status(201).json({ payment: await billingService.recordPayment(req.validatedBody, req.auth.userId) });
    }
  );

  return router;
}
