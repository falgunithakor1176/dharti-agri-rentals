/**
 * Mirrors backend/src/utils/phone.js validation rules for consistent client-side feedback.
 * Indian mobile numbers (+91, bare 10-digit, 0-prefixed 11-digit, 91-prefixed 12-digit)
 * must start with 6, 7, 8, or 9. Valid explicit non-+91 E.164 inputs are also accepted.
 */
export function isValidPhoneInput(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return false;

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
    return false;
  }

  if (normalized.startsWith('+91')) {
    return /^\+91[6-9][0-9]{9}$/.test(normalized);
  }
  return /^\+[1-9][0-9]{9,14}$/.test(normalized);
}
