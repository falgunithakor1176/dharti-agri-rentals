import { z } from 'zod';
import { normalizePhone } from '../../utils/phone.js';

export const loginSchema = z.object({
  phone: z.string().min(1, 'Phone number is required').transform(normalizePhone),
  password: z.string().min(1, 'Password is required'),
  deviceLabel: z.string().trim().max(120).optional(),
});

// Strict schema rejects any attempt to submit role, roleCodes, verificationStatus, etc.
export const registerFarmerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    phone: z.string().min(1, 'Phone number is required').transform(normalizePhone),
    villageName: z.string().trim().min(2, 'Village name is required').max(120),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    preferredLanguage: z.enum(['en', 'hi']).default('en'),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
    confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'New passwords do not match',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export const demoLoginSchema = z.object({
  roleCode: z.enum(['OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC', 'FARMER']),
  deviceLabel: z.string().trim().max(120).optional(),
});

// Strict schema: only preferredLanguage is self-editable (never phone, role, or verification status).
export const updatePreferencesSchema = z
  .object({
    preferredLanguage: z.enum(['en', 'hi']),
  })
  .strict();
