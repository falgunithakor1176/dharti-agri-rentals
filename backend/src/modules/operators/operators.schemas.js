import { z } from 'zod';
import { normalizePhone } from '../../utils/phone.js';
import { emptyToNull, requiredPositiveDecimalString } from '../../utils/geo.js';

export const operatorIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Operator id must be numeric'),
});

export const unavailIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/),
  unavailId: z.string().regex(/^\d+$/),
});

export const listOperatorsQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z.enum(['all', 'ACTIVE', 'ON_LEAVE', 'INACTIVE']).default('all'),
  categoryId: z.string().regex(/^\d+$/).optional(),
});

export const createOperatorSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().min(1).transform(normalizePhone),
  licenseNo: z.preprocess(emptyToNull, z.string().trim().max(40).nullable().optional()),
  employmentStatus: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).default('ACTIVE'),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  skillCategoryIds: z.array(z.string().regex(/^\d+$/)).optional().default([]),
});

export const updateOperatorSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().min(1).transform(normalizePhone).optional(),
  licenseNo: z.preprocess(emptyToNull, z.string().trim().max(40).nullable().optional()),
  employmentStatus: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  skillCategoryIds: z.array(z.string().regex(/^\d+$/)).optional(),
});

export const addWageRateSchema = z.object({
  basis: z.enum(['HOUR', 'ACRE', 'DAY']),
  rate: requiredPositiveDecimalString({ max: 100000, label: 'Wage rate', maxDecimals: 2 }),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const addUnavailabilitySchema = z
  .object({
    startAt: z.string().datetime({ offset: true }),
    endAt: z.string().datetime({ offset: true }),
    kind: z.enum(['LEAVE', 'SICK', 'TRAINING', 'OTHER']).default('LEAVE'),
    reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  })
  .refine((d) => new Date(d.endAt) > new Date(d.startAt), {
    message: 'End time must be after start time.',
    path: ['endAt'],
  });
