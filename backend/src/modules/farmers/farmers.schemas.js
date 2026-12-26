import { z } from 'zod';
import { normalizePhone } from '../../utils/phone.js';
import { emptyToNull } from '../../utils/geo.js';

export const farmerIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Farmer id must be numeric'),
});

export const listFarmersQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  villageId: z.string().regex(/^\d+$/).optional(),
  status: z.enum(['all', 'active', 'deactivated']).default('all'),
  linkStatus: z.enum(['all', 'linked', 'offline']).default('all'),
  sort: z.enum(['name_asc', 'id_asc', 'created_desc']).default('name_asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const unlinkedUsersQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const duplicateCheckSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().min(1).transform(normalizePhone),
  villageId: z.string().regex(/^\d+$/),
  excludeFarmerId: z.string().regex(/^\d+$/).optional(),
});

export const createFarmerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z.string().min(1, 'Phone number is required').transform(normalizePhone),
  villageId: z.string().regex(/^\d+$/, 'Select a valid village'),
  phoneOwnerNote: z.preprocess(emptyToNull, z.string().trim().max(200).nullable().optional()),
  preferredLanguage: z.enum(['en', 'hi']).default('hi'),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  duplicateAcknowledged: z.boolean().default(false),
});

export const updateFarmerSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().min(1).transform(normalizePhone).optional(),
  villageId: z.string().regex(/^\d+$/).optional(),
  phoneOwnerNote: z.preprocess(emptyToNull, z.string().trim().max(200).nullable().optional()),
  preferredLanguage: z.enum(['en', 'hi']).optional(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  duplicateAcknowledged: z.boolean().default(false),
});

export const createFarmerFromUserSchema = z.object({
  userId: z.string().regex(/^\d+$/, 'Valid user id is required'),
  villageId: z.string().regex(/^\d+$/, 'Select a valid village'),
  fullName: z.string().trim().min(2).max(150).optional(),
  phoneOwnerNote: z.preprocess(emptyToNull, z.string().trim().max(200).nullable().optional()),
  preferredLanguage: z.enum(['en', 'hi']).optional(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  duplicateAcknowledged: z.boolean().default(false),
});

export const linkUserSchema = z.object({
  userId: z.string().regex(/^\d+$/, 'Valid user id is required'),
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

export const unlinkUserSchema = z.object({
  reason: z.string().trim().min(3, 'A reason is required to unlink an account').max(300),
});

export const farmerReasonSchema = z.object({
  reason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});
