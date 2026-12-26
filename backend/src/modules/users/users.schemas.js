import { z } from 'zod';
import { normalizePhone } from '../../utils/phone.js';

export const ASSIGNABLE_EMPLOYEE_ROLES = ['MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC'];

export const userIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'User id must be a numeric identifier'),
});

export const listUsersQuerySchema = z.object({
  tab: z.enum(['internal', 'farmers', 'all']).default('internal'),
  search: z.string().trim().max(120).optional().default(''),
  role: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (val) => val === '' || ['OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC', 'FARMER'].includes(val),
      'Invalid role filter'
    )
    .optional()
    .default(''),
  status: z.enum(['all', 'active', 'deactivated']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

// Password is NOT accepted from client on creation — backend generates a cryptographically random
// temporary password, stores only the bcrypt hash, and returns it once for Owner handover.
// OWNER and FARMER cannot be provisioned via the employee creation endpoint.
export const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z.string().min(1, 'Phone number is required').transform(normalizePhone),
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  preferredLanguage: z.enum(['en', 'hi']).default('en'),
  roleCodes: z
    .array(
      z.enum(ASSIGNABLE_EMPLOYEE_ROLES, {
        message: 'Only Manager, Staff, Operator, or Mechanic roles can be assigned',
      })
    )
    .min(1, 'Select a role'),
});
