/** Store-timezone date parts for consistent order/invoice numbering and previews. */
export function datePartsInStoreTimezone(
  timezone?: string,
  instant: Date = new Date(),
): { year: number; month: number; day: number } {
  const safeTz = timezone?.trim();
  if (safeTz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: safeTz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(instant);
      const year = Number(parts.find((p) => p.type === 'year')?.value);
      const month = Number(parts.find((p) => p.type === 'month')?.value);
      const day = Number(parts.find((p) => p.type === 'day')?.value);
      if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
        return { year, month, day };
      }
    } catch {
      // Fall back to local date when timezone string is invalid.
    }
  }
  return {
    year: instant.getFullYear(),
    month: instant.getMonth() + 1,
    day: instant.getDate(),
  };
}

export function formatDateStampInTimezone(timezone?: string, instant: Date = new Date()): string {
  const { year, month, day } = datePartsInStoreTimezone(timezone, instant);
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

/**
 * Formats the financial-year segment for bill numbers.
 * India uses compact YYZZ (e.g. 2627) so INV-2627-0001 stays within GST Rule 46's 16-char cap.
 */
export function formatFinancialYearSegment(
  current: { year: number; month: number; day: number },
  startMonth: number,
  startDay: number,
  countryCode?: string | null,
): string {
  const startsThisYear =
    current.month > startMonth || (current.month === startMonth && current.day >= startDay);
  const startYear = startsThisYear ? current.year : current.year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  if (countryCode === 'IN') {
    return `${String(startYear % 100).padStart(2, '0')}${endShort}`;
  }
  return `FY${startYear}-${endShort}`;
}

export function formatInvoicePreviewSegment(
  period: 'daily' | 'monthly' | 'financial_year' | 'never',
  startMonth: number,
  startDay: number,
  timezone?: string,
  countryCode?: string | null,
): string {
  const current = datePartsInStoreTimezone(timezone);
  if (period === 'monthly') {
    return `${current.year}${String(current.month).padStart(2, '0')}`;
  }
  if (period === 'financial_year') {
    return formatFinancialYearSegment(current, startMonth, startDay, countryCode);
  }
  return `${current.year}${String(current.month).padStart(2, '0')}${String(current.day).padStart(2, '0')}`;
}

export type NumberPatternPreset = { label: string; pattern: string };
export const NUMBER_PATTERN_PRESETS: readonly NumberPatternPreset[] = [
  { label: 'Default', pattern: '' },
  { label: 'ORD-001', pattern: '{PREFIX}-{SEQ:3}' },
  { label: 'ORDER-JAN-001', pattern: 'ORDER-{MON}-{SEQ:3}' },
  { label: 'ORD-MON-12-45-PM-0001', pattern: '{PREFIX}-{DAY}-{hh}-{mm}-{AMPM}-{SEQ:4}' },
  { label: 'ORD-2027-01-0001', pattern: '{PREFIX}-{YYYY}-{MM}-{SEQ:4}' },
  { label: 'FY-0001', pattern: '{PREFIX}-{FY}-{SEQ:4}' },
];

export const INVOICE_PATTERN_PRESETS: ReadonlyArray<{ label: string; pattern: string }> = [
  { label: 'Default', pattern: '' },
  { label: 'INV-001', pattern: '{PREFIX}-{SEQ:3}' },
  { label: 'INV-JAN-001', pattern: '{PREFIX}-{MON}-{SEQ:3}' },
  { label: 'INV-FY-0001', pattern: '{PREFIX}-{FY}-{SEQ:4}' },
  { label: 'INV-MON-12-45-PM-0001', pattern: '{PREFIX}-{DAY}-{hh}-{mm}-{AMPM}-{SEQ:4}' },
];

const MONTHS_SHORT = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

const DAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

const ALLOWED_PATTERN_RE = /^[A-Za-z0-9\-_/#{}:\s]{0,64}$/;
const SEQ_TOKEN_RE = /\{SEQ(?::([1-9]))?\}/;

/** Validates a custom order/invoice numbering pattern. Returns an error message or null if valid. */
export function validateNumberPattern(pattern: string): string | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  if (trimmed.length > 64) return 'Pattern must be 64 characters or fewer';
  if (!ALLOWED_PATTERN_RE.test(trimmed)) {
    return 'Pattern can only contain letters, numbers, -, _, /, #, and {TOKEN} placeholders';
  }
  if (!SEQ_TOKEN_RE.test(trimmed)) {
    return 'Pattern must include {SEQ} or {SEQ:3} / {SEQ:4} so every number stays unique';
  }
  return null;
}

function fullTimePartsInTimezone(timezone?: string, instant: Date = new Date()) {
  const dateParts = datePartsInStoreTimezone(timezone, instant);
  const safeTz = timezone?.trim();
  let hour24 = instant.getHours();
  let minute = instant.getMinutes();
  let weekdayIndex = instant.getDay();
  if (safeTz) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: safeTz,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        weekday: 'short',
      }).formatToParts(instant);
      const h = Number(parts.find((p) => p.type === 'hour')?.value);
      const m = Number(parts.find((p) => p.type === 'minute')?.value);
      const wd = String(parts.find((p) => p.type === 'weekday')?.value || '').toUpperCase();
      if (Number.isInteger(h)) hour24 = h === 24 ? 0 : h;
      if (Number.isInteger(m)) minute = m;
      const foundWd = DAYS_SHORT.indexOf(wd as (typeof DAYS_SHORT)[number]);
      if (foundWd >= 0) weekdayIndex = foundWd;
    } catch {
      // Fall back to local system clock when timezone string is invalid.
    }
  }
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { ...dateParts, hour24, hour12, minute, ampm, weekdayIndex };
}

/** Formats a custom order/invoice number from tokens like {PREFIX}, {MON}, {DAY}, {hh}, {mm}, {AMPM}, {SEQ:3}. */
export function formatCustomNumberPattern(
  pattern: string,
  options: {
    prefix: string;
    seq: number;
    timezone?: string;
    fyStartMonth?: number;
    fyStartDay?: number;
    countryCode?: string | null;
    instant?: Date;
  },
): string {
  const t = fullTimePartsInTimezone(options.timezone, options.instant);
  const fy = formatFinancialYearSegment(
    { year: t.year, month: t.month, day: t.day },
    options.fyStartMonth ?? 4,
    options.fyStartDay ?? 1,
    options.countryCode,
  );
  const replacements: Record<string, string> = {
    '{PREFIX}': options.prefix,
    '{YYYY}': String(t.year),
    '{YY}': String(t.year % 100).padStart(2, '0'),
    '{MM}': String(t.month).padStart(2, '0'),
    '{MON}': MONTHS_SHORT[Math.max(0, Math.min(11, t.month - 1))],
    '{DD}': String(t.day).padStart(2, '0'),
    '{DAY}': DAYS_SHORT[t.weekdayIndex] ?? 'MON',
    '{HH}': String(t.hour24).padStart(2, '0'),
    '{hh}': String(t.hour12).padStart(2, '0'),
    '{mm}': String(t.minute).padStart(2, '0'),
    '{AMPM}': t.ampm,
    '{FY}': fy,
  };
  let out = pattern.trim();
  for (const [token, value] of Object.entries(replacements)) {
    out = out.split(token).join(value);
  }
  out = out.replace(/\{SEQ(?::([1-9]))?\}/g, (_match, digits) => {
    const width = digits ? Number(digits) : 4;
    return String(options.seq).padStart(width, '0');
  });
  return out.replace(/\s+/g, '-');
}
