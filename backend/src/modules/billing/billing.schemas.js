import { z } from 'zod';
import { emptyToNull, requiredPositiveDecimalString } from '../../utils/geo.js';

export const jobIdParamSchema = z.object({
  jobId: z.string().regex(/^\d+$/),
});

export const invoiceIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/),
});

export const paymentIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/),
});

export const createInvoiceFromJobSchema = z.object({
  autoIssue: z.boolean().default(true),
  dueDate: z.preprocess(
    emptyToNull,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional()
  ),
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
});

export const recordPaymentSchema = z.object({
  invoiceId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  bookingId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  paymentKind: z.enum(['INVOICE_PAYMENT', 'DEPOSIT_RECEIVED', 'DEPOSIT_REFUND']).default('INVOICE_PAYMENT'),
  method: z.enum(['CASH', 'UPI']),
  amount: requiredPositiveDecimalString({ max: 10000000, label: 'Amount', maxDecimals: 2 }),
  referenceNo: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  idempotencyKey: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
});
