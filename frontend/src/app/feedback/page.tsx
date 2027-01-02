'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Star } from 'lucide-react';

interface MetaOption {
  id: string;
  name: string;
}

interface FeedbackMeta {
  storeName: string;
  items: MetaOption[];
  staff: MetaOption[];
}

function StarPicker({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-label={`${n} star`}
          className="p-1 transition-transform hover:scale-110"
        >
          <Star
            className={`size-7 ${n <= value ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`}
          />
        </button>
      ))}
    </div>
  );
}

export default function PublicFeedbackPage() {
  const [meta, setMeta] = useState<FeedbackMeta>({ storeName: 'Our Store', items: [], staff: [] });
  const [orderNumber] = useState(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('order') || params.get('bill') || '').trim();
  });
  const [rating, setRating] = useState(5);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [comment, setComment] = useState('');
  const [itemId, setItemId] = useState('');
  const [itemRating, setItemRating] = useState(0);
  const [staffId, setStaffId] = useState('');
  const [staffRating, setStaffRating] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/feedback-public/meta', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.storeName) setMeta(data);
      })
      .catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const chosenItem = meta.items.find((i) => i.id === itemId);
    const chosenStaff = meta.staff.find((s) => s.id === staffId);
    try {
      const res = await fetch('/api/feedback-public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          order_number: orderNumber || undefined,
          customer_name: customerName || undefined,
          customer_phone: customerPhone || undefined,
          comment,
          item_ratings:
            chosenItem && itemRating > 0
              ? [{ id: chosenItem.id, name: chosenItem.name, rating: itemRating }]
              : [],
          staff_ratings:
            chosenStaff && staffRating > 0
              ? [{ id: chosenStaff.id, name: chosenStaff.name, rating: staffRating }]
              : [],
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not submit feedback');
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border bg-card p-8 text-center shadow-sm space-y-3">
          <CheckCircle2 className="size-12 text-emerald-500 mx-auto" />
          <h1 className="text-xl font-bold text-foreground">Thank you for your feedback!</h1>
          <p className="text-sm text-muted-foreground">
            Your review helps {meta.storeName} serve you even better next time.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="max-w-lg w-full rounded-2xl border bg-card p-6 shadow-sm space-y-4"
      >
        <div>
          <h1 className="text-xl font-bold text-foreground">{meta.storeName}</h1>
          <p className="text-sm text-muted-foreground">
            Share your experience{orderNumber ? ` for ${orderNumber}` : ''}
          </p>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium text-foreground">Overall rating</label>
          <StarPicker value={rating} onChange={setRating} label="Overall rating" />
        </div>
        {meta.items.length > 0 && (
          <div className="rounded-lg border p-3 space-y-2">
            <label className="text-xs font-medium text-muted-foreground">
              Rate a dish (optional)
            </label>
            <select
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="">Choose an item...</option>
              {meta.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
            {itemId && (
              <StarPicker value={itemRating} onChange={setItemRating} label="Dish rating" />
            )}
          </div>
        )}
        {meta.staff.length > 0 && (
          <div className="rounded-lg border p-3 space-y-2">
            <label className="text-xs font-medium text-muted-foreground">
              Rate service / staff (optional)
            </label>
            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="">Choose a staff member...</option>
              {meta.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {staffId && (
              <StarPicker value={staffRating} onChange={setStaffRating} label="Staff rating" />
            )}
          </div>
        )}
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={3}
          placeholder="Tell us what you loved or what we can improve..."
          className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Your name (optional)"
            className="rounded-md border bg-background px-3 py-2 text-sm text-foreground"
          />
          <input
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="Phone (optional)"
            className="rounded-md border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-primary text-primary-foreground py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {submitting ? 'Submitting...' : 'Submit Feedback'}
        </button>
      </form>
    </div>
  );
}
