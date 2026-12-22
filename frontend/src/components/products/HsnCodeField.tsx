'use client';

/** Compact HSN/SAC input field for GST-ready product editing. */
export function HsnCodeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-1">HSN / SAC</label>
      <input
        type="text"
        value={value}
        maxLength={16}
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        placeholder="9963"
        className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none font-mono"
      />
      <p className="text-xs text-gray-400 mt-1">Restaurant services default: SAC 9963</p>
    </div>
  );
}
