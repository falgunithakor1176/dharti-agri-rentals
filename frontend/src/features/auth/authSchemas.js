import { z } from 'zod';
import { isValidPhoneInput } from '@/lib/phone';

export const loginFormSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine(isValidPhoneInput, 'Enter a valid 10-digit Indian mobile number starting with 6–9'),
  password: z.string().min(1, 'Password is required'),
});

export const registerFarmerFormSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    phone: z
      .string()
      .trim()
      .refine(isValidPhoneInput, 'Enter a valid 10-digit Indian mobile number starting with 6–9'),
    villageName: z.string().trim().min(2, 'Village name is required').max(120),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current temporary password is required'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
    confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'Passwords do not match',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'Choose a password different from your temporary password',
    path: ['newPassword'],
  });

// Internal employees receive a backend-generated one-time temporary password (no manual password field).
// Explicit single role selection required; OWNER and FARMER are excluded.
export const EMPLOYEE_ROLE_OPTIONS = [
  { code: 'MANAGER', label: 'Manager' },
  { code: 'STAFF', label: 'Staff' },
  { code: 'OPERATOR', label: 'Operator' },
  { code: 'MECHANIC', label: 'Mechanic' },
];

export const createUserFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z
    .string()
    .trim()
    .refine(isValidPhoneInput, 'Enter a valid 10-digit Indian mobile number starting with 6–9'),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  preferredLanguage: z.enum(['en', 'hi']).default('en'),
  roleCode: z.enum(['MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC'], {
    message: 'Please select a role',
  }),
});

