'use client';

import { useEffect, useState } from 'react';
import { Flame, Save, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface ProductLite {
  id: string;
  name: string;
  price: number;
}

export function QrMenuSpecialsCard() {
  const [products, setProducts] = useState<ProductLite[]>([]);
  const [featuredIds, setFeaturedIds] = useState<string[]>([]);
  const [bannerEnabled, setBannerEnabled] = useState(false);
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/suite/growth/qr-menu-extras')
      .then((res) => {
        setProducts(Array.isArray(res.data?.products) ? res.data.products : []);
        setFeaturedIds(Array.isArray(res.data?.featuredIds) ? res.data.featuredIds : []);
        setBannerEnabled(Boolean(res.data?.promoBanner?.enabled));
        setBannerTitle(String(res.data?.promoBanner?.title || ''));
        setBannerSubtitle(String(res.data?.promoBanner?.subtitle || ''));
      })
      .catch(() => {});
  }, []);

  const toggle = (id: string) => {
    setFeaturedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/suite/growth/qr-menu-extras', {
        featuredIds,
        promoBanner: {
          enabled: bannerEnabled,
          title: bannerTitle,
          subtitle: bannerSubtitle,
        },
      });
      toast.success('QR Menu specials & banner saved');
    } catch {
      toast.error('Failed to save QR Menu specials');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            QR Menu — Chef Specials, Moving Items & Offer Banner
          </h3>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          <Save className="size-3.5" />
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
      <div className="rounded-lg border p-3 space-y-2">
        <button
          type="button"
          role="switch"
          aria-checked={bannerEnabled}
          onClick={() => setBannerEnabled((prev) => !prev)}
          className="flex items-center gap-2 text-xs font-medium text-foreground"
        >
          <span
            className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
              bannerEnabled ? 'bg-primary justify-end' : 'bg-muted justify-start'
            }`}
          >
            <span className="size-3 rounded-full bg-background shadow-sm" />
          </span>
          Show top promo / offer banner on public QR Menu
        </button>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            value={bannerTitle}
            onChange={(e) => setBannerTitle(e.target.value)}
            placeholder="Banner title (e.g. Weekend Chai Combo!)"
            className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
          />
          <input
            value={bannerSubtitle}
            onChange={(e) => setBannerSubtitle(e.target.value)}
            placeholder="Subtitle (e.g. 2 Teas + Bun Maska ₹79)"
            className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Flame className="size-3.5 text-amber-500" />
          Select Chef Specials / Fast-Moving Items ({featuredIds.length} selected)
        </div>
        <p className="text-xs text-muted-foreground">
          Selected items appear inside a highlighted featured strip & badge at the top of
          `/qr-menu`.
        </p>
        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-1">
          {products.map((p) => {
            const active = featuredIds.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggle(p.id)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-background hover:bg-muted text-foreground'
                }`}
              >
                {active ? '★ ' : ''}
                {p.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
