const IST_TIMEZONE = 'Asia/Kolkata';

function getPartsInIst(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return null;

  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  // Normalize midnight "24" from some ICU builds
  const hour = map.hour === '24' ? '00' : map.hour;
  return { year: map.year, month: map.month, day: map.day, hour, minute: map.minute };
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (fixes UTC midnight rollover bug between 00:00–05:30 IST).
 */
export function getIstDateInput(dateInput = new Date()) {
  const p = getPartsInIst(dateInput);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/**
 * Formats an ISO/Date timestamp as YYYY-MM-DDTHH:mm in Asia/Kolkata for <input type="datetime-local">.
 */
export function toIstDateTimeInput(dateInput) {
  const p = getPartsInIst(dateInput);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` : '';
}

/**
 * Converts a YYYY-MM-DDTHH:mm string entered in Asia/Kolkata into an ISO UTC timestamp string.
 */
export function istDateTimeInputToIso(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}:00+05:30`);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

/**
 * Formats an ISO timestamp for display in Asia/Kolkata (DD MMM YYYY, HH:mm IST).
 */
export function formatDateTimeIST(dateInput) {
  if (!dateInput) return '—';
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}
