import { z } from 'zod';

const optionalDecimal = ({ min, max, label, maxDecimals = 2 }) =>
  z
    .string()
    .trim()
    .refine(
      (s) => s === '' || /^\d+(\.\d+)?$/.test(s),
      `${label} must be a valid non-negative decimal number`
    )
    .refine(
      (s) => {
        if (s === '') return true;
        const frac = s.split('.')[1];
        return !frac || frac.length <= maxDecimals;
      },
      `${label} supports at most ${maxDecimals} decimal places`
    )
    .refine(
      (s) => {
        if (s === '') return true;
        const n = Number(s);
        return Number.isFinite(n) && n >= min && n <= max;
      },
      `${label} must be between ${min} and ${max}`
    );

/**
 * Mirrors backend/src/modules/equipment/equipment.schemas.js and BUG-07 transition rules.
 * Accepts optional context ({ isEdit, initialStatus, isHi }) via factory so inline errors
 * respect localization and mandatory reason requirements only when status changes.
 */
export function buildEquipmentFormSchema({ isEdit = false, initialStatus = 'IN_SERVICE', isHi = false } = {}) {
  return z
    .object({
      categoryId: z
        .string()
        .regex(/^\d+$/, isHi ? 'कृपया मान्य श्रेणी चुनें।' : 'Select a valid category.'),
      assetCode: z
        .string()
        .trim()
        .min(2, isHi ? 'एसेट कोड कम से कम 2 अक्षरों का हो।' : 'Asset code must be at least 2 characters.')
        .max(30, isHi ? 'एसेट कोड अधिकतम 30 अक्षरों का हो सकता है।' : 'Asset code cannot exceed 30 characters.'),
      name: z
        .string()
        .trim()
        .min(2, isHi ? 'उपकरण का नाम कम से कम 2 अक्षरों का हो।' : 'Equipment name must be at least 2 characters.')
        .max(120, isHi ? 'उपकरण का नाम अधिकतम 120 अक्षरों का हो सकता है।' : 'Equipment name cannot exceed 120 characters.'),
      brandModel: z.string().trim().max(120, isHi ? 'अधिकतम 120 अक्षर।' : 'Maximum 120 characters.'),
      status: z.enum(['IN_SERVICE', 'OUT_OF_SERVICE', 'RETIRED']),
      tracksHours: z.boolean(),
      consumesFuel: z.boolean().optional(),
      currentHours: optionalDecimal({
        min: 0,
        max: 1000000,
        label: isHi ? 'वर्तमान घंटे' : 'Current hours',
        maxDecimals: 2,
      }),
      serviceIntervalHours: optionalDecimal({
        min: 1,
        max: 100000,
        label: isHi ? 'सर्विस अंतराल' : 'Service interval',
        maxDecimals: 2,
      }),
      purchaseYear: z
        .string()
        .trim()
        .refine(
          (s) => s === '' || (/^\d{4}$/.test(s) && Number(s) >= 1980 && Number(s) <= 2100),
          isHi ? 'खरीद वर्ष 1980 से 2100 के बीच होना चाहिए।' : 'Purchase year must be between 1980 and 2100.'
        ),
      notes: z.string().trim().max(500, isHi ? 'नोट्स अधिकतम 500 अक्षरों के हो सकते हैं।' : 'Notes cannot exceed 500 characters.'),
      reason: z.string().trim().max(300, isHi ? 'कारण अधिकतम 300 अक्षरों का हो सकता है।' : 'Reason cannot exceed 300 characters.'),
    })
    .superRefine((data, ctx) => {
      if (isEdit && data.status !== initialStatus) {
        if (initialStatus === 'RETIRED') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['status'],
            message: isHi
              ? 'सेवानिवृत्त उपकरण की स्थिति केवल ओनर के पुनर्स्थापन विकल्प से बदली जा सकती है।'
              : 'Retired equipment status can only be restored via the Owner-only Restore action.',
          });
          return;
        }
        if (data.reason.length < 3) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['reason'],
            message: isHi
              ? 'स्थिति बदलने के लिए कम से कम 3 अक्षरों का कारण आवश्यक है।'
              : 'A reason (at least 3 characters) is required when changing status.',
          });
        }
      }
    });
}
