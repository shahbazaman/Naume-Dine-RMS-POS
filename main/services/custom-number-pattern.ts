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

export function validateOptionalNumberPattern(value: unknown, field: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') return `${field} must be a string`;
  return validateNumberPattern(value);
}
