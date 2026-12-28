import { z } from 'zod';
import { emptyToNull } from '../../utils/geo.js';

function decStr({ min = 0, exclusiveMin = false, max = 1_000_000, maxDecimals = 3, label = 'Value' }) {
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : String(v).trim()),
    z
      .string({ message: `${label} is required.` })
      .regex(re, `${label} must be numeric with up to ${maxDecimals} decimals.`)
      .refine((s) => {
        const n = Number(s);
        return Number.isFinite(n) && (exclusiveMin ? n > min : n >= min) && n <= max;
      }, `${label} must be ${exclusiveMin ? '>' : '>='} ${min} and <= ${max}.`)
  );
}

function optDec({ min = 0, exclusiveMin = false, max = 1_000_000, maxDecimals = 2, label = 'Value' }) {
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return z.preprocess(
    (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim()),
    z
      .string()
      .regex(re, `${label} must be numeric with up to ${maxDecimals} decimals.`)
      .refine((s) => {
        const n = Number(s);
        return Number.isFinite(n) && (exclusiveMin ? n > min : n >= min) && n <= max;
      }, `${label} must be ${exclusiveMin ? '>' : '>='} ${min} and <= ${max}.`)
      .nullable()
      .optional()
  );
}

export const idParamSchema = z.object({ id: z.string().regex(/^\d+$/) });

export const listTicketsQuerySchema = z.object({
  status: z.enum(['all', 'REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'READY_FOR_VERIFICATION', 'CLOSED', 'CANCELLED']).default('all'),
  ticketType: z.enum(['all', 'BREAKDOWN', 'PREVENTIVE', 'INSPECTION']).default('all'),
  equipmentId: z.string().regex(/^\d+$/).optional(),
  search: z.string().trim().max(120).optional().default(''),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const createTicketSchema = z.object({
  equipmentId: z.string().regex(/^\d+$/, 'Select equipment.'),
  jobId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  ticketType: z.enum(['BREAKDOWN', 'PREVENTIVE', 'INSPECTION']).default('BREAKDOWN'),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  title: z.string().trim().min(3).max(160),
  description: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  meterReading: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'Meter reading' }),
  markOutOfService: z.boolean().default(false),
});

export const assignTicketSchema = z.object({
  mechanicUserId: z.string().regex(/^\d+$/, 'Select a valid mechanic.'),
  note: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const updateProgressSchema = z.object({
  diagnosis: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  repairNotes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  meterReading: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'Meter reading' }),
  laborCost: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'Labor cost' }),
  externalServiceCost: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'External service cost' }),
  nextServiceDueHours: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'Next service due hours' }),
  nextServiceDueDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
});

export const verifyCloseTicketSchema = z.object({
  verificationNote: z.string().trim().min(3).max(500),
  returnToService: z.boolean().default(true),
  nextServiceDueHours: optDec({ min: 0, max: 1_000_000, maxDecimals: 2, label: 'Next service due hours' }),
  nextServiceDueDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
});

export const cancelTicketSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

export const createSparePartSchema = z.object({
  partCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  category: z.preprocess(emptyToNull, z.string().trim().max(60).nullable().optional()),
  unit: z.string().trim().min(1).max(20).default('PCS'),
  lowStockThreshold: optDec({ min: 0, max: 1_000_000, maxDecimals: 3, label: 'Low stock threshold' }),
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
});

export const sparePartMovementSchema = z.object({
  movementType: z.enum(['OPENING_STOCK_IN', 'PURCHASE_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT']),
  qty: decStr({ min: 0, exclusiveMin: true, max: 1_000_000, maxDecimals: 3, label: 'Quantity' }),
  unitCost: optDec({ min: 0, exclusiveMin: true, max: 1_000_000, maxDecimals: 4, label: 'Unit cost' }),
  supplierName: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  receiptRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  reason: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  idempotencyKey: z.string().uuid().optional(),
});

export const consumePartSchema = z.object({
  partId: z.string().regex(/^\d+$/),
  qty: decStr({ min: 0, exclusiveMin: true, max: 100_000, maxDecimals: 3, label: 'Quantity' }),
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  idempotencyKey: z.string().uuid().optional(),
});
