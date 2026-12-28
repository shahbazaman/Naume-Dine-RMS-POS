'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

interface PageBackButtonProps {
  fallbackHref?: string;
  label?: string;
  className?: string;
  showLabel?: boolean;
}

/** Accessible top back button that returns to the previous page or falls back safely. */
export function PageBackButton({
  fallbackHref = '/pos',
  label = 'Previous page',
  className = '',
  showLabel = false,
}: PageBackButtonProps) {
  const router = useRouter();

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallbackHref);
    }
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-foreground transition hover:bg-muted active:scale-[0.98] ${
        showLabel ? 'min-h-9 px-2.5 text-sm font-medium' : 'size-9'
      } ${className}`}
    >
      <ArrowLeft className="size-4 shrink-0 rtl:-scale-x-100" />
      {showLabel && <span>Back</span>}
    </button>
  );
}
