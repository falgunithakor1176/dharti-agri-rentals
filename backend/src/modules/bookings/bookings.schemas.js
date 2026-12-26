import { z } from 'zod';
import { emptyToNull, optionalDecimalString } from '../../utils/geo.js';

export const bookingIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Booking id must be numeric'),
});

export const listBookingsQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z.enum(['all', 'PENDING', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).default('all'),
  serviceId: z.string().regex(/^\d+$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const availabilityQuerySchema = z.object({
  serviceId: z.string().regex(/^\d+$/),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  travelBufferMins: z.coerce.number().int().min(0).max(240).default(30),
  excludeSlotId: z.string().regex(/^\d+$/).optional(),
});

export const createBookingSchema = z.object({
  farmerId: z.string().regex(/^\d+$/).optional(),
  fieldId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  serviceId: z.string().regex(/^\d+$/, 'Select a valid rental service'),
  preferredDate: z.preprocess(
    emptyToNull,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional()
  ),
  estimatedUnits: optionalDecimalString({ min: 0.01, max: 10000, label: 'Estimated units', maxDecimals: 3 }),
  source: z.enum(['DESK', 'FARMER_PORTAL', 'PHONE', 'WHATSAPP']).default('DESK'),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  idempotencyKey: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
});

export const scheduleBookingSchema = z
  .object({
    startAt: z.string().datetime({ offset: true }),
    endAt: z.string().datetime({ offset: true }),
    travelBufferMins: z.coerce.number().int().min(0).max(240).default(30),
    equipmentIds: z.array(z.string().regex(/^\d+$/)).min(1, 'Select required equipment'),
    operatorId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
    reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
    allowPast: z.boolean().default(false),
  })
  .refine((d) => new Date(d.endAt) > new Date(d.startAt), {
    message: 'End time must be after start time.',
    path: ['endAt'],
  })
  .refine((d) => !d.allowPast || (d.reason && d.reason.trim().length >= 3), {
    message: 'A reason (min 3 characters) is required for historical/past scheduling.',
    path: ['reason'],
  });

export const priorityOverrideSchema = z.object({
  priorityOverrideRank: z.coerce.number().int().min(0).max(100),
  reason: z.string().trim().min(3, 'Override reason is required').max(300),
});

export const cancelBookingSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
});

export const cancelReviewSchema = z.object({
  note: z.string().trim().min(3, 'Review note/reason is required').max(300),
});
