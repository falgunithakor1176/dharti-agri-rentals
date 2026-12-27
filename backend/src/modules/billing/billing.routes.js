import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  createInvoiceFromJobSchema,
  invoiceIdParamSchema,
  jobIdParamSchema,
  paymentIdParamSchema,
  recordPaymentSchema,
} from './billing.schemas.js';

import { mountRazorpay } from './razorpay.js';

export function createBillingRouter({ billingService, authenticate, db, env }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);
  mountRazorpay(router, { billingService, db, env });

  router.get('/invoices', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (req, res) => {
    res.status(200).json(await billingService.listInvoices(req.auth));
  });

  router.get(
    '/invoices/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'),
    validate({ params: invoiceIdParamSchema }),
    async (req, res) => {
      res.status(200).json({
        invoice: await billingService.getInvoiceById(req.validatedParams.id, req.auth),
      });
    }
  );

  router.post(
    '/invoices/from-job/:jobId',
    requirePermission('invoices:create'),
    validate({ params: jobIdParamSchema, body: createInvoiceFromJobSchema }),
    async (req, res) => {
      const { invoice, alreadyExisted } = await billingService.createInvoiceFromJob(
        req.validatedParams.jobId,
        req.validatedBody,
        req.auth.userId
      );
      res.status(alreadyExisted ? 200 : 201).json({ invoice, alreadyExisted });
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

  router.get('/payments', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (req, res) => {
    res.status(200).json({ payments: await billingService.listPayments(req.auth) });
  });

  router.get(
    '/payments/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'),
    validate({ params: paymentIdParamSchema }),
    async (req, res) => {
      res.status(200).json({
        payment: await billingService.getPaymentById(req.validatedParams.id, req.auth),
      });
    }
  );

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
