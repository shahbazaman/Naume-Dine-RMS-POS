'use client';

import { Minus, Plus, SquarePen, Trash2 } from 'lucide-react';
import { Ltr } from '@/components/layout/Ltr';

interface ServerDraftItemRowProps {
  title: string;
  addons: Array<{ id: string | number; name: string; quantity?: number }>;
  specialInstructions?: string;
  quantity: number;
  disabled: boolean;
  removeLabel: string;
  decreaseLabel: string;
  increaseLabel: string;
  editLabel: string;
  onRemove: () => void;
  onDecrease: () => void;
  onIncrease: () => void;
  onEdit: () => void;
}

/** Touch-friendly draft ticket row for Server App (mobile, tablet, and desktop). */
export function ServerDraftItemRow({
  title,
  addons,
  specialInstructions,
  quantity,
  disabled,
  removeLabel,
  decreaseLabel,
  increaseLabel,
  editLabel,
  onRemove,
  onDecrease,
  onIncrease,
  onEdit,
}: ServerDraftItemRowProps) {
  return (
    <div data-vaul-no-drag className="rounded-lg border border-border p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          {addons.length > 0 && (
            <div className="mt-0.5 space-y-0.5">
              {addons.map((addon) => (
                <p key={addon.id} className="truncate text-xs text-muted-foreground">
                  + {addon.name}
                  {(addon.quantity || 1) > 1 ? ` x${addon.quantity}` : ''}
                </p>
              ))}
            </div>
          )}
          {specialInstructions && (
            <p className="mt-0.5 truncate text-xs italic text-muted-foreground">
              {specialInstructions}
            </p>
          )}
        </div>
        <button
          type="button"
          data-vaul-no-drag
          disabled={disabled}
          onClick={onRemove}
          aria-label={removeLabel}
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-red-500/10 hover:text-red-500 active:scale-95 disabled:opacity-50"
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-vaul-no-drag
            disabled={disabled}
            onClick={onDecrease}
            aria-label={decreaseLabel}
            className="flex min-h-10 min-w-10 items-center justify-center rounded-md border border-border bg-card active:scale-95 disabled:opacity-50"
          >
            <Minus size={16} />
          </button>
          <span className="w-7 text-center text-sm font-semibold tabular-nums">
            <Ltr>{quantity}</Ltr>
          </span>
          <button
            type="button"
            data-vaul-no-drag
            disabled={disabled}
            onClick={onIncrease}
            aria-label={increaseLabel}
            className="flex min-h-10 min-w-10 items-center justify-center rounded-md border border-border bg-card active:scale-95 disabled:opacity-50"
          >
            <Plus size={16} />
          </button>
        </div>
        <button
          type="button"
          data-vaul-no-drag
          disabled={disabled}
          onClick={onEdit}
          className="flex min-h-10 items-center gap-1.5 rounded-full bg-amber-100 px-3 text-xs font-medium text-amber-700 hover:bg-amber-200 active:scale-95 disabled:opacity-50 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60"
        >
          <SquarePen size={14} />
          {editLabel}
        </button>
      </div>
    </div>
  );
}
