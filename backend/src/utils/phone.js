import { BadRequestError } from './errors.js';

/**
 * Normalizes login phone numbers into canonical E.164 format.
 * - 10-digit Indian mobile numbers (e.g. "98765 43210") -> "+919876543210"
 * - 12-digit numbers starting with "91" -> "+919876543210"
 * - Explicit "+<digits>" numbers with 10..15 digits -> "+<digits>"
 */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') {
    throw new BadRequestError('Phone number must be a string', undefined, 'INVALID_PHONE');
  }

  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  if (!digits) {
    throw new BadRequestError('Phone number is required', undefined, 'INVALID_PHONE');
  }

  let normalized;
  if (hasPlus) {
    normalized = `+${digits}`;
  } else if (digits.length === 10) {
    normalized = `+91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('0')) {
    normalized = `+91${digits.slice(1)}`;
  } else if (digits.length === 12 && digits.startsWith('91')) {
    normalized = `+${digits}`;
  } else {
    throw new BadRequestError(
      'Enter a valid 10-digit Indian mobile number starting with 6–9 (or valid E.164 format).',
      undefined,
      'INVALID_PHONE'
    );
  }

  // Indian mobile numbers (+91) must start with 6, 7, 8, or 9.
  if (normalized.startsWith('+91')) {
    if (!/^\+91[6-9][0-9]{9}$/.test(normalized)) {
      throw new BadRequestError(
        'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
        undefined,
        'INVALID_PHONE'
      );
    }
    return normalized;
  }

  if (!/^\+[1-9][0-9]{9,14}$/.test(normalized)) {
    throw new BadRequestError(
      'Enter a valid 10-digit Indian mobile number starting with 6–9 (or valid E.164 format).',
      undefined,
      'INVALID_PHONE'
    );
  }

  return normalized;
}
