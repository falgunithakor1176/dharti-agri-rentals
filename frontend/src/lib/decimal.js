/**
 * Exact string-based decimal equality helper mirroring backend/src/utils/geo.js.
 * Avoids IEEE-754 floating-point quirks and treats equivalent representations
 * (e.g. "12", "12.0", "12.000", "012.00") as equal.
 */
function normalizeDecimalForComparison(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === '') return null;
  const match = s.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) return s;
  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2].replace(/^0+(?=\d)/, '');
  const fracPart = (match[3] || '').replace(/0+$/, '');
  const normalized = fracPart ? `${intPart}.${fracPart}` : intPart;
  if (normalized === '0') return '0';
  return `${sign}${normalized}`;
}

export function areDecimalsEqual(a, b) {
  return normalizeDecimalForComparison(a) === normalizeDecimalForComparison(b);
}
