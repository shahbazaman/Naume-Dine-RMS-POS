'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, UtensilsCrossed } from 'lucide-react';

interface PublicMenuVariant {
  name: string;
  price: number;
  soldOut: boolean;
}

interface PublicMenuAddon {
  name: string;
  price: number;
}

interface PublicMenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  categoryId: string | null;
  dietaryTags: string[];
  soldOut: boolean;
  hasImage: boolean;
  featured?: boolean;
  variants: PublicMenuVariant[];
  addons: Array<{ groupName: string; options: PublicMenuAddon[] }>;
}

interface PublicMenuCategory {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
}

interface PublicMenuPayload {
  storeName: string;
  logoDataUrl: string | null;
  currencySymbol: string;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
  featuredIds?: string[];
  promoBanner?: { enabled: boolean; title: string; subtitle: string };
}

function money(val: number, symbol: string): string {
  return `${symbol}${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default function PublicQrMenuPage() {
  const [menu, setMenu] = useState<PublicMenuPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('all');
  const [tableLabel, setTableLabel] = useState<string>('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tbl = (params.get('table') || '').trim();

    fetch('/api/qr-menu/public', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Menu unavailable');
        return (await res.json()) as PublicMenuPayload;
      })
      .then((data) => {
        if (tbl) setTableLabel(tbl);
        setMenu(data);
        setLoading(false);
      })
      .catch(() => {
        setError('Could not load the menu right now. Please try again in a moment.');
        setLoading(false);
      });
  }, []);

  const filteredSections = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    const matches = (item: PublicMenuItem, catName: string) => {
      if (!q) return true;
      return `${item.name} ${item.description} ${catName} ${item.dietaryTags.join(' ')}`
        .toLowerCase()
        .includes(q);
    };

    const byCat = new Map<string, PublicMenuItem[]>();
    for (const item of menu.items) {
      const key = item.categoryId || '__uncat__';
      const list = byCat.get(key) || [];
      list.push(item);
      byCat.set(key, list);
    }

    const out: Array<{ id: string; name: string; items: PublicMenuItem[] }> = [];
    for (const cat of menu.categories) {
      if (activeCat !== 'all' && activeCat !== cat.id) continue;
      const list = (byCat.get(cat.id) || []).filter((item) => matches(item, cat.name));
      if (list.length > 0) out.push({ id: cat.id, name: cat.name, items: list });
    }
    if (activeCat === 'all' || activeCat === '__uncat__') {
      const uncat = (byCat.get('__uncat__') || []).filter((item) => matches(item, 'More Items'));
      if (uncat.length > 0) out.push({ id: '__uncat__', name: 'More Items', items: uncat });
    }
    return out;
  }, [menu, search, activeCat]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-sm text-muted-foreground">
        Loading digital menu...
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <UtensilsCrossed className="size-8 text-muted-foreground" />
        <p className="text-sm text-destructive">{error || 'Menu unavailable'}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-16 text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {menu.logoDataUrl ? (
                <img
                  src={menu.logoDataUrl}
                  alt={menu.storeName}
                  className="size-11 shrink-0 rounded-xl border border-border object-contain bg-background p-0.5"
                />
              ) : (
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <UtensilsCrossed className="size-5" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold leading-tight">{menu.storeName}</h1>
                <p className="text-xs text-muted-foreground">Digital Menu</p>
              </div>
            </div>
            {tableLabel && (
              <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                Table {tableLabel}
              </span>
            )}
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes, drinks..."
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-none focus:border-primary"
            />
          </div>

          {menu.categories.length > 0 && (
            <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCat('all')}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                  activeCat === 'all'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                All ({menu.items.length})
              </button>
              {menu.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCat(cat.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                    activeCat === cat.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-5">
        {menu.promoBanner?.enabled && (menu.promoBanner.title || menu.promoBanner.subtitle) && (
          <div className="rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-center">
            {menu.promoBanner.title && (
              <div className="text-sm font-bold text-foreground">{menu.promoBanner.title}</div>
            )}
            {menu.promoBanner.subtitle && (
              <div className="text-xs text-muted-foreground mt-0.5">
                {menu.promoBanner.subtitle}
              </div>
            )}
          </div>
        )}
        {menu.items.some((i) => i.featured) && activeCat === 'all' && !search.trim() && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-foreground">★ Chef Specials & Best Sellers</h2>
            <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
              {menu.items
                .filter((i) => i.featured)
                .map((item) => (
                  <div
                    key={`feat-${item.id}`}
                    className="min-w-44 shrink-0 snap-start rounded-xl border border-amber-500/40 bg-card p-3 shadow-sm space-y-1"
                  >
                    <span className="inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      Chef&apos;s Special
                    </span>
                    <div className="text-sm font-semibold leading-tight">{item.name}</div>
                    <div className="text-xs font-bold text-primary">
                      {money(item.price, menu.currencySymbol)}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        )}
        {filteredSections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            {menu.items.length === 0
              ? 'No menu items have been added yet.'
              : 'No dishes match your search.'}
          </div>
        ) : (
          filteredSections.map((section) => (
            <section key={section.id} className="space-y-3">
              <h2 className="border-b border-border pb-1.5 text-base font-bold">{section.name}</h2>
              <div className="space-y-2.5">
                {section.items.map((item) => (
                  <article
                    key={item.id}
                    className={`flex gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm ${
                      item.soldOut ? 'opacity-65' : ''
                    }`}
                  >
                    {item.hasImage && (
                      <img
                        src={`/api/products/${encodeURIComponent(item.id)}/image`}
                        alt={item.name}
                        loading="lazy"
                        className="size-20 shrink-0 rounded-lg border border-border object-cover bg-muted"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold leading-snug">{item.name}</h3>
                          {item.dietaryTags.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.dietaryTags.map((tag) => {
                                const isNonVeg = /non[\s-]?veg/i.test(tag);
                                const isVeg = !isNonVeg && /veg/i.test(tag);
                                return (
                                  <span
                                    key={tag}
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                      isVeg
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                        : isNonVeg
                                          ? 'bg-red-500/10 text-red-700 dark:text-red-300'
                                          : 'bg-muted text-muted-foreground'
                                    }`}
                                  >
                                    {tag}
                                  </span>
                                );
                              })}
                              {item.soldOut && (
                                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                                  Sold out
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 text-sm font-bold tabular-nums">
                          {money(item.price, menu.currencySymbol)}
                        </span>
                      </div>

                      {item.description && (
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {item.description}
                        </p>
                      )}

                      {item.variants.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.variants.map((v) => (
                            <span
                              key={v.name}
                              className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums"
                            >
                              {v.name}: {money(v.price, menu.currencySymbol)}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.addons.map((g) => (
                        <p key={g.groupName} className="mt-1.5 text-[11px] text-muted-foreground">
                          <span className="font-medium text-foreground">{g.groupName}:</span>{' '}
                          {g.options
                            .map((o) => `${o.name} (+${money(o.price, menu.currencySymbol)})`)
                            .join(', ')}
                        </p>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))
        )}
      </main>

      <footer className="border-t border-border py-5 text-center text-xs text-muted-foreground">
        Powered by Naume RMS and POS
      </footer>
    </div>
  );
}
