'use client';

type DietaryKind = 'veg' | 'non_veg' | 'egg' | 'jain';

const BADGE_STYLE: Record<DietaryKind, { border: string; fill: string; label: string }> = {
  veg: { border: 'border-emerald-600', fill: 'bg-emerald-600', label: 'Veg' },
  non_veg: { border: 'border-red-600', fill: 'bg-red-600', label: 'Non-Veg' },
  egg: { border: 'border-amber-600', fill: 'bg-amber-600', label: 'Egg' },
  jain: { border: 'border-sky-600', fill: 'bg-sky-600', label: 'Jain' },
};

export function resolveDietaryKinds(tags?: string[] | null): DietaryKind[] {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  const normalized = new Set(tags.map((t) => String(t).trim().toLowerCase().replace(/[\s-]+/g, '_')));
  const kinds: DietaryKind[] = [];
  if (normalized.has('non_veg') || normalized.has('nonveg')) kinds.push('non_veg');
  else if (normalized.has('egg') || normalized.has('eggetarian')) kinds.push('egg');
  else if (normalized.has('veg') || normalized.has('vegetarian') || normalized.has('vegan')) {
    kinds.push('veg');
  }
  if (normalized.has('jain')) kinds.push('jain');
  return kinds;
}

/** FSSAI-style square dietary indicator dots for Indian menu & POS surfaces. */
export function DietaryBadges({ tags, className = '' }: { tags?: string[] | null; className?: string }) {
  const kinds = resolveDietaryKinds(tags);
  if (kinds.length === 0) return null;
  return (
    <span className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      {kinds.map((kind) => {
        const style = BADGE_STYLE[kind];
        return kind === 'jain' ? (
          <span
            key={kind}
            title={style.label}
            aria-label={style.label}
            className="inline-flex h-4 items-center rounded border border-sky-600 bg-sky-50 px-1 text-[9px] font-bold leading-none text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
          >
            J
          </span>
        ) : (
          <span
            key={kind}
            title={style.label}
            aria-label={style.label}
            className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border bg-card ${style.border}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${style.fill}`} />
          </span>
        );
      })}
    </span>
  );
}
