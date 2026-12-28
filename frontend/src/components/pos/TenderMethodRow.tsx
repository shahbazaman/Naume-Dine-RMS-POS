import type { KeyboardEvent, ReactElement } from 'react';
import { Smartphone } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface TenderMethodRowProps {
  key?: string;
  label: string;
  amount: string;
  currencyLabel: string;
  step: string | number;
  disabled: boolean;
  icon?: LucideIcon;
  buttonClass: string;
  inputBoxClass: string;
  currencyClass: string;
  inputClass: string;
  badgeText?: string;
  onSelect: () => void;
  onFocus: () => void;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * Shared tender button + amount input row returned directly as elements so
 * shallow render-tree tests in checkout suites continue to inspect the button.
 */
export function renderTenderMethodRow({
  key,
  label,
  amount,
  currencyLabel,
  step,
  disabled,
  icon: Icon,
  buttonClass,
  inputBoxClass,
  currencyClass,
  inputClass,
  badgeText,
  onSelect,
  onFocus,
  onChange,
  onKeyDown,
}: TenderMethodRowProps): ReactElement {
  return (
    <div key={key} className={badgeText ? 'space-y-0.5' : undefined}>
      <div className="flex min-h-12">
        <button
          type="button"
          title={label}
          disabled={disabled}
          onClick={onSelect}
          className={`touch-target w-32 shrink-0 justify-start gap-2 rounded-s-xl border px-3 text-sm font-semibold transition-colors sm:w-36 ${buttonClass}`}
        >
          {Icon && <Icon size={15} />}
          <span className="truncate">{label}</span>
        </button>
        <div
          className={`flex min-w-0 flex-1 items-center rounded-e-xl border border-s-0 transition-colors ${inputBoxClass}`}
        >
          <span className={`ps-3 text-xs ${currencyClass}`}>{currencyLabel}</span>
          <input
            type="number"
            aria-label={`${label} amount`}
            value={amount}
            disabled={disabled}
            onFocus={onFocus}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="0.00"
            inputMode="decimal"
            className={`min-w-0 flex-1 rounded-e-xl bg-transparent px-2.5 py-2 text-end text-base tabular-nums outline-none ${inputClass}`}
            step={step}
            min="0"
          />
        </div>
      </div>
      {badgeText && (
        <p className="px-1 text-[11px] font-semibold text-brand dark:text-indigo-300">
          {badgeText}
        </p>
      )}
    </div>
  );
}

export function isUpiTenderLabel(label: string | undefined | null): boolean {
  return /^upi$/i.test(String(label ?? '').trim());
}

export { Smartphone as UpiTenderIcon };
