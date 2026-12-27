import { z } from 'zod';
import { emptyToNull } from '../../utils/geo.js';
import { normalizePhone } from '../../utils/phone.js';

function decimalString({
  min = 0,
  exclusiveMin = false,
  max = 1_000_000,
  maxDecimals = 3,
  label = 'Value',
}) {
  const scaleRegex = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') return undefined;
      if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '__invalid__';
      return typeof val === 'string' ? val.trim() : val;
    },
    z
      .string({ message: `${label} is required.` })
      .regex(scaleRegex, `${label} must be a non-negative number with up to ${maxDecimals} decimal places.`)
      .refine((v) => {
        const n = Number(v);
        return Number.isFinite(n) && (exclusiveMin ? n > min : n >= min) && n <= max;
      }, `${label} must be ${exclusiveMin ? 'greater than' : 'at least'} ${min} and at most ${max}.`)
  );
}

function optionalDecimal({ min = 0, exclusiveMin = false, max = 1_000_000, maxDecimals = 2, label = 'Value' }) {
  const scaleRegex = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') return null;
      if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '__invalid__';
      return typeof val === 'string' ? val.trim() : val;
    },
    z
      .string()
      .regex(scaleRegex, `${label} must be a non-negative number with up to ${maxDecimals} decimal places.`)
      .refine((v) => {
        const n = Number(v);
        return Number.isFinite(n) && (exclusiveMin ? n > min : n >= min) && n <= max;
      }, `${label} must be ${exclusiveMin ? 'greater than' : 'at least'} ${min} and at most ${max}.`)
      .nullable()
      .optional()
  );
}

const optionalPhoneSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null) return null;
    const trimmed = String(val).trim();
    return trimmed === '' ? null : trimmed;
  },
  z
    .string()
    .transform((raw, ctx) => {
      try {
        return normalizePhone(raw);
      } catch (err) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: err.message || 'Invalid Indian mobile number.' });
        return z.NEVER;
      }
    })
    .nullable()
    .optional()
);

const optionalIsoDateTime = z.preprocess(
  (val) => {
    if (val === undefined || val === null || String(val).trim() === '') return undefined;
    return String(val).trim();
  },
  z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date/time value.')
    .optional()
);

const optionalDateOnly = z.preprocess(
  (val) => {
    if (val === undefined || val === null || String(val).trim() === '') return undefined;
    return String(val).trim();
  },
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.').optional()
);

export const numericIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Identifier must be numeric.'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const dateRangeQuerySchema = z.object({
  from: optionalDateOnly,
  to: optionalDateOnly,
});

// --- Suppliers ---
export const listSuppliersQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional().default(''),
  active: z.enum(['all', 'active', 'inactive']).default('active'),
});

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required.').max(120),
  phone: optionalPhoneSchema,
  address: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
});

export const updateSupplierSchema = createSupplierSchema.partial();

// --- Tanks ---
export const createTankSchema = z.object({
  tankCode: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, 'Tank code may only contain letters, digits, hyphens, and underscores.'),
  name: z.string().trim().min(2).max(120),
  locationNote: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  capacityLiters: decimalString({ min: 0, exclusiveMin: true, max: 1_000_000, maxDecimals: 3, label: 'Capacity (L)' }),
  lowStockThresholdLiters: optionalDecimal({
    min: 0,
    exclusiveMin: false,
    max: 1_000_000,
    maxDecimals: 3,
    label: 'Low-stock threshold (L)',
  }),
});

export const updateTankSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  locationNote: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  capacityLiters: decimalString({
    min: 0,
    exclusiveMin: true,
    max: 1_000_000,
    maxDecimals: 3,
    label: 'Capacity (L)',
  }).optional(),
  lowStockThresholdLiters: optionalDecimal({
    min: 0,
    exclusiveMin: false,
    max: 1_000_000,
    maxDecimals: 3,
    label: 'Low-stock threshold (L)',
  }),
});

export const deactivateTankSchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters.').max(300),
});

export const tankAdjustmentSchema = z.object({
  movementType: z.enum(['OPENING_STOCK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SUPPLIER_RETURN_OUT']),
  liters: decimalString({ min: 0, exclusiveMin: true, max: 1_000_000, maxDecimals: 3, label: 'Litres' }),
  unitCost: optionalDecimal({ min: 0, exclusiveMin: true, max: 10_000, maxDecimals: 4, label: 'Unit cost (₹/L)' }),
  supplierId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  reason: z.string().trim().min(3, 'A clear reason (at least 3 characters) is required.').max(400),
  idempotencyKey: z.string().uuid('Valid UUID idempotency key is required.').optional(),
});

// --- Purchases ---
export const listPurchasesQuerySchema = paginationQuerySchema.merge(dateRangeQuerySchema).extend({
  purchaseType: z.enum(['all', 'DEPOT_BULK', 'DIRECT_FILL']).default('all'),
  status: z.enum(['all', 'POSTED', 'REVERSED']).default('all'),
  paymentStatus: z.enum(['all', 'PAID', 'UNPAID']).default('all'),
  supplierId: z.string().regex(/^\d+$/).optional(),
  tankId: z.string().regex(/^\d+$/).optional(),
  search: z.string().trim().max(100).optional().default(''),
});

export const createBulkPurchaseSchema = z.object({
  tankId: z.string().regex(/^\d+$/, 'Select a valid depot tank.'),
  supplierId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  receiptRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  liters: decimalString({ min: 0, exclusiveMin: true, max: 1_000_000, maxDecimals: 3, label: 'Litres' }),
  unitPrice: decimalString({ min: 0, exclusiveMin: true, max: 10_000, maxDecimals: 2, label: 'Unit price (₹/L)' }),
  paymentMethod: z.enum(['CASH', 'UPI', 'CREDIT']),
  purchasedAt: optionalIsoDateTime,
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  idempotencyKey: z.string().uuid('Valid UUID idempotency key is required.').optional(),
});

export const markPurchasePaidSchema = z.object({
  settledMethod: z.enum(['CASH', 'UPI']),
  settledRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  paidAt: optionalIsoDateTime,
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const reverseRecordSchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason must be at least 5 characters.').max(400),
});

// --- Fuel Logs ---
export const listFuelLogsQuerySchema = paginationQuerySchema.merge(dateRangeQuerySchema).extend({
  equipmentId: z.string().regex(/^\d+$/).optional(),
  jobId: z.string().regex(/^\d+$/).optional(),
  operatorId: z.string().regex(/^\d+$/).optional(),
  tankId: z.string().regex(/^\d+$/).optional(),
  sourceType: z.enum(['all', 'DEPOT_TANK', 'DIRECT_PURCHASE']).default('all'),
  status: z.enum(['all', 'POSTED', 'REVERSED']).default('all'),
  search: z.string().trim().max(100).optional().default(''),
});

const baseFuelLogFields = {
  equipmentId: z.string().regex(/^\d+$/, 'Select valid fuel-consuming equipment.'),
  operatorId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  jobId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  bookingId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  liters: decimalString({ min: 0, exclusiveMin: true, max: 10_000, maxDecimals: 3, label: 'Litres' }),
  meterValue: optionalDecimal({ min: 0, exclusiveMin: false, max: 1_000_000, maxDecimals: 2, label: 'Hour meter reading' }),
  isFullTank: z.boolean().default(false),
  fueledAt: optionalIsoDateTime,
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  idempotencyKey: z.string().uuid('Valid UUID idempotency key is required.').optional(),
};

export const createDepotIssueSchema = z.object({
  tankId: z.string().regex(/^\d+$/, 'Select a valid depot tank.'),
  ...baseFuelLogFields,
});

export const createDirectRefuelSchema = z.object({
  supplierId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  receiptRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  unitPrice: decimalString({ min: 0, exclusiveMin: true, max: 10_000, maxDecimals: 2, label: 'Unit price (₹/L)' }),
  paymentMethod: z.enum(['CASH', 'UPI', 'CREDIT']),
  ...baseFuelLogFields,
});

export const consumptionReportQuerySchema = dateRangeQuerySchema.extend({
  equipmentId: z.string().regex(/^\d+$/).optional(),
});

export const listEligibleEquipmentQuerySchema = z.object({
  search: z.string().trim().max(100).optional().default(''),
});

export const listMovementsQuerySchema = paginationQuerySchema.extend({
  movementType: z
    .enum([
      'all',
      'OPENING_STOCK_IN',
      'PURCHASE_IN',
      'ISSUE_OUT',
      'PURCHASE_REVERSAL_OUT',
      'ISSUE_REVERSAL_IN',
      'ADJUSTMENT_IN',
      'ADJUSTMENT_OUT',
      'SUPPLIER_RETURN_OUT',
    ])
    .default('all'),
});
