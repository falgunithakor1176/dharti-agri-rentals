import { z } from 'zod';
import { emptyToNull, optionalDecimalString, requiredPositiveDecimalString } from '../../utils/geo.js';

export const serviceIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Service id must be numeric'),
});

export const createRateSchema = z.object({
  rate: requiredPositiveDecimalString({ max: 1000000, label: 'Rate', maxDecimals: 2 }),
  depositAmount: optionalDecimalString({ min: 0, max: 1000000, label: 'Deposit', maxDecimals: 2 }),
  lateFeePerDay: optionalDecimalString({ min: 0, max: 100000, label: 'Late fee per day', maxDecimals: 2 }),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  effectiveTo: z.preprocess(
    emptyToNull,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format').nullable().optional()
  ),
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});
