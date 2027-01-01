import type Database from 'better-sqlite3';
import { formatCustomNumberPattern, validateNumberPattern } from '../../shared/order-numbering';

export function allocateCustomPatternNumber(args: {
  db: Database.Database;
  getNextSequence: (name: string, bucket: string) => number;
  countryCode: string | null | undefined;
  sequence: string;
  bucket: string;
  table: 'orders' | 'bills';
  column: 'order_number' | 'bill_number';
  pattern: string;
  prefix: string;
  timezone: string;
  fyStartMonth: number;
  fyStartDay: number;
}): string {
  const issued =
    args.table === 'bills'
      ? '(SELECT bill_number FROM bills UNION ALL SELECT bill_number FROM retired_bill_numbers)'
      : args.table;
  const isIssued = args.db.prepare(`SELECT 1 FROM ${issued} WHERE ${args.column} = ?`);
  const instant = new Date();
  for (let attempt = 0; attempt < 500; attempt++) {
    const seq = args.getNextSequence(args.sequence, args.bucket);
    const candidate = formatCustomNumberPattern(args.pattern, {
      prefix: args.prefix,
      seq,
      timezone: args.timezone,
      fyStartMonth: args.fyStartMonth,
      fyStartDay: args.fyStartDay,
      countryCode: args.countryCode,
      instant,
    });
    if (!isIssued.get(candidate)) return candidate;
  }
  throw new Error(`Could not allocate a unique ${args.column}`);
}

export function tryAllocateCustomNumber(
  db: Database.Database,
  getNextSequence: (name: string, bucket: string) => number,
  getSetting: (key: string) => string | undefined | null,
  target: {
    patternKey: 'order_number_pattern' | 'invoice_number_pattern';
    sequence: 'orders' | 'bills';
    bucket: string;
    table: 'orders' | 'bills';
    column: 'order_number' | 'bill_number';
    prefix: string;
    timezone: string;
    fyStartMonth: number;
    fyStartDay: number;
  },
): string | null {
  const pattern = (getSetting(target.patternKey) || '').trim();
  if (!pattern || validateNumberPattern(pattern)) return null;
  return allocateCustomPatternNumber({
    db,
    getNextSequence,
    countryCode: getSetting('country'),
    sequence: target.sequence,
    bucket: target.bucket,
    table: target.table,
    column: target.column,
    pattern,
    prefix: target.prefix,
    timezone: target.timezone,
    fyStartMonth: target.fyStartMonth,
    fyStartDay: target.fyStartDay,
  });
}

export function validateOptionalNumberPattern(value: unknown, field: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') return `${field} must be a string`;
  return validateNumberPattern(value);
}

export function validateOrderNumberPatterns(body: Record<string, unknown>): string | null {
  return (
    validateOptionalNumberPattern(body.order_number_pattern, 'order_number_pattern') ||
    validateOptionalNumberPattern(body.invoice_number_pattern, 'invoice_number_pattern')
  );
}

export function normalizePatternUpdate(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

export function buildOrderNumberingShape(
  s: Record<string, string>,
  helpers: {
    resetPeriods: Set<string>;
    orderIncludesDate: (include: boolean, resetDaily: boolean) => boolean;
    invoiceIncludesPeriod: (include: boolean, period: string) => boolean;
    parseBoundedInt: (v: unknown, min: number, max: number, fallback: number) => number;
  },
) {
  const resetPeriod = helpers.resetPeriods.has(s.invoice_number_reset_period)
    ? s.invoice_number_reset_period
    : 'daily';
  const orderResetDaily = s.order_number_reset_daily !== 'false';
  return {
    order_number_prefix: s.order_number_prefix ?? 'ORD',
    order_number_pattern: s.order_number_pattern ?? '',
    order_number_include_date: helpers.orderIncludesDate(
      s.order_number_include_date !== 'false',
      orderResetDaily,
    ),
    order_number_reset_daily: orderResetDaily,
    invoice_number_prefix: s.invoice_number_prefix ?? 'INV',
    invoice_number_pattern: s.invoice_number_pattern ?? '',
    invoice_number_include_period: helpers.invoiceIncludesPeriod(
      s.invoice_number_include_period !== 'false',
      resetPeriod,
    ),
    invoice_number_reset_period: resetPeriod,
    invoice_financial_year_start_month: helpers.parseBoundedInt(
      s.invoice_financial_year_start_month,
      1,
      12,
      4,
    ),
    invoice_financial_year_start_day: helpers.parseBoundedInt(
      s.invoice_financial_year_start_day,
      1,
      31,
      1,
    ),
  };
}

export function generateOrderNumberWithPattern(deps: {
  db: Database.Database;
  getNextSequence: (name: string, bucket: string) => number;
  getSettingValue: (key: string) => string | undefined | null;
  sanitizedNumberPrefix: (v: string | null | undefined, fallback: string) => string;
  orderNumberIncludesDate: (includeDate: boolean, resetDaily: boolean) => boolean;
  requireTenantTimezone: () => string;
  dateStampInTimezone: (tz: string) => string;
  allocateUniqueNumber: (
    seq: string,
    bucket: string,
    table: 'orders' | 'bills',
    col: 'order_number' | 'bill_number',
    headParts: string[],
  ) => string;
}): string {
  const prefix = deps.sanitizedNumberPrefix(deps.getSettingValue('order_number_prefix'), 'ORD');
  const resetDaily = deps.getSettingValue('order_number_reset_daily') !== 'false';
  const includeDate = deps.orderNumberIncludesDate(
    deps.getSettingValue('order_number_include_date') !== 'false',
    resetDaily,
  );
  const timezone = deps.requireTenantTimezone();
  const dateStamp = deps.dateStampInTimezone(timezone);
  const bucket = resetDaily ? dateStamp : 'ALL';
  return allocateOrderOrFallback(
    deps.db,
    deps.getNextSequence,
    deps.getSettingValue,
    { prefix, bucket, timezone, includeDate, dateStamp },
    (parts) => deps.allocateUniqueNumber('orders', bucket, 'orders', 'order_number', parts),
  );
}

export function generateBillNumberWithPattern(deps: {
  db: Database.Database;
  getNextSequence: (name: string, bucket: string) => number;
  getSettingValue: (key: string) => string | undefined | null;
  sanitizedNumberPrefix: (v: string | null | undefined, fallback: string) => string;
  invoiceNumberIncludesPeriod: (includePeriod: boolean, resetPeriod: string) => boolean;
  requireTenantTimezone: () => string;
  clampFinancialYearStart: (
    m: string | null | undefined,
    d: string | null | undefined,
  ) => { month: number; day: number };
  invoicePeriodSegment: (
    period: 'daily' | 'monthly' | 'financial_year',
    tz: string,
    m: number,
    d: number,
  ) => string;
  allocateUniqueNumber: (
    seq: string,
    bucket: string,
    table: 'orders' | 'bills',
    col: 'order_number' | 'bill_number',
    headParts: string[],
  ) => string;
}): string {
  const prefix = deps.sanitizedNumberPrefix(deps.getSettingValue('invoice_number_prefix'), 'INV');
  const configuredPeriod = deps.getSettingValue('invoice_number_reset_period') || 'daily';
  const resetPeriod = ['never', 'daily', 'monthly', 'financial_year'].includes(configuredPeriod)
    ? (configuredPeriod as 'never' | 'daily' | 'monthly' | 'financial_year')
    : 'daily';
  const includePeriod = deps.invoiceNumberIncludesPeriod(
    deps.getSettingValue('invoice_number_include_period') !== 'false',
    resetPeriod,
  );
  const timezone = deps.requireTenantTimezone();
  const fyStart = deps.clampFinancialYearStart(
    deps.getSettingValue('invoice_financial_year_start_month'),
    deps.getSettingValue('invoice_financial_year_start_day'),
  );
  const periodSegment = deps.invoicePeriodSegment(
    resetPeriod === 'never' ? 'daily' : resetPeriod,
    timezone,
    fyStart.month,
    fyStart.day,
  );
  const bucket = resetPeriod === 'never' ? 'ALL' : periodSegment;
  return allocateBillOrFallback(
    deps.db,
    deps.getNextSequence,
    deps.getSettingValue,
    {
      prefix,
      bucket,
      timezone,
      includePeriod,
      periodSegment,
      fyStartMonth: fyStart.month,
      fyStartDay: fyStart.day,
    },
    (parts) => deps.allocateUniqueNumber('bills', bucket, 'bills', 'bill_number', parts),
  );
}

export function allocateOrderOrFallback(
  db: Database.Database,
  getNextSequence: (name: string, bucket: string) => number,
  getSetting: (key: string) => string | undefined | null,
  ctx: {
    prefix: string;
    bucket: string;
    timezone: string;
    includeDate: boolean;
    dateStamp: string;
  },
  fallback: (parts: string[]) => string,
): string {
  const custom = tryAllocateCustomNumber(db, getNextSequence, getSetting, {
    patternKey: 'order_number_pattern',
    sequence: 'orders',
    bucket: ctx.bucket,
    table: 'orders',
    column: 'order_number',
    prefix: ctx.prefix,
    timezone: ctx.timezone,
    fyStartMonth: 4,
    fyStartDay: 1,
  });
  return custom ?? fallback([ctx.prefix, ctx.includeDate ? ctx.dateStamp : ''].filter(Boolean));
}

export function allocateBillOrFallback(
  db: Database.Database,
  getNextSequence: (name: string, bucket: string) => number,
  getSetting: (key: string) => string | undefined | null,
  ctx: {
    prefix: string;
    bucket: string;
    timezone: string;
    includePeriod: boolean;
    periodSegment: string;
    fyStartMonth: number;
    fyStartDay: number;
  },
  fallback: (parts: string[]) => string,
): string {
  const custom = tryAllocateCustomNumber(db, getNextSequence, getSetting, {
    patternKey: 'invoice_number_pattern',
    sequence: 'bills',
    bucket: ctx.bucket,
    table: 'bills',
    column: 'bill_number',
    prefix: ctx.prefix,
    timezone: ctx.timezone,
    fyStartMonth: ctx.fyStartMonth,
    fyStartDay: ctx.fyStartDay,
  });
  return (
    custom ?? fallback([ctx.prefix, ctx.includePeriod ? ctx.periodSegment : ''].filter(Boolean))
  );
}
