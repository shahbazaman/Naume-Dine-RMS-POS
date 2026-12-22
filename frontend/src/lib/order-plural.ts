/** Fixes English singular grammar ("1 order" vs "1 orders") without breaking 32-locale ICU parity. */
export function formatOrdersCountLabel(label: string, count: number, locale?: string): string {
  if (count === 1 && (!locale || locale.toLowerCase().startsWith('en'))) {
    return label.replace(/\borders\b/i, 'order');
  }
  return label;
}
