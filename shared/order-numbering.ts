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
