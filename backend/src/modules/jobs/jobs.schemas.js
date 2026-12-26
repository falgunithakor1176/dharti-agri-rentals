import { z } from 'zod';
import { emptyToNull, optionalDecimalString } from '../../utils/geo.js';

export const jobIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Job id must be numeric'),
});

export const startJobSchema = z.object({
  bookingId: z.string().regex(/^\d+$/),
  startMeter: optionalDecimalString({ min: 0, max: 1000000, label: 'Start meter', maxDecimals: 2 }),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
});

export const assistedStartJobSchema = startJobSchema.extend({
  confirmOnBehalf: z.literal(true, {
    message: 'Confirm that you are starting this job on behalf of the assigned operator.',
  }),
  reason: z
    .string({ message: 'A reason is required for assisted execution.' })
    .trim()
    .min(3, 'Reason must be at least 3 characters.')
    .max(300),
  allowEarlyStart: z.boolean().default(false),
});

// Completion records field measurements ONLY; independent farmer confirmation is a separate step.
export const completeJobSchema = z.object({
  endMeter: optionalDecimalString({ min: 0, max: 1000000, label: 'End meter', maxDecimals: 2 }),
  downtimeHours: optionalDecimalString({ min: 0, max: 500, label: 'Downtime hours', maxDecimals: 2 }),
  billableHours: optionalDecimalString({ min: 0, max: 500, label: 'Billable hours', maxDecimals: 2 }),
  completedAreaAcres: optionalDecimalString({ min: 0, max: 10000, label: 'Completed area', maxDecimals: 3 }),
  rentalDays: optionalDecimalString({ min: 0.5, max: 365, label: 'Rental days', maxDecimals: 2 }),
  dieselLiters: optionalDecimalString({ min: 0, max: 5000, label: 'Diesel liters', maxDecimals: 2 }),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
});

export const assistedCompleteJobSchema = completeJobSchema.extend({
  confirmOnBehalf: z.literal(true, {
    message: 'Confirm that you are completing this job on behalf of the assigned operator.',
  }),
  reason: z
    .string({ message: 'A reason is required for assisted completion.' })
    .trim()
    .min(3, 'Reason must be at least 3 characters.')
    .max(300),
});

export const farmerConfirmJobSchema = z.object({
  note: z.preprocess(emptyToNull, z.string().trim().max(240).nullable().optional()),
});

export const farmerDisputeJobSchema = z.object({
  reason: z
    .string({ message: 'Describe the issue or measurement discrepancy.' })
    .trim()
    .min(5, 'Dispute reason must be at least 5 characters.')
    .max(500),
});

export const assistedConfirmJobSchema = z.object({
  confirmationMethod: z.enum(['PAPER_SLIP', 'PHONE_VERBAL', 'IN_PERSON']),
  explicitAcknowledgement: z.literal(true, {
    message: 'Explicit acknowledgement of farmer confirmation is required.',
  }),
  note: z
    .string({ message: 'A supporting note describing how the farmer confirmed is required.' })
    .trim()
    .min(3, 'Supporting note must be at least 3 characters.')
    .max(300),
});

export const reviewAdjustJobSchema = z.object({
  endMeter: optionalDecimalString({ min: 0, max: 1000000, label: 'End meter', maxDecimals: 2 }),
  downtimeHours: optionalDecimalString({ min: 0, max: 500, label: 'Downtime hours', maxDecimals: 2 }),
  billableHours: optionalDecimalString({ min: 0, max: 500, label: 'Billable hours', maxDecimals: 2 }),
  completedAreaAcres: optionalDecimalString({ min: 0, max: 10000, label: 'Completed area', maxDecimals: 3 }),
  rentalDays: optionalDecimalString({ min: 0.5, max: 365, label: 'Rental days', maxDecimals: 2 }),
  dieselLiters: optionalDecimalString({ min: 0, max: 5000, label: 'Diesel liters', maxDecimals: 2 }),
  reason: z
    .string({ message: 'A review reason is required.' })
    .trim()
    .min(3, 'Reason must be at least 3 characters.')
    .max(400),
});
