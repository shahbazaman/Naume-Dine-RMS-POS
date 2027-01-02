'use client';

import { useEffect, useState } from 'react';
import { Copy, MessageSquareHeart, Star } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface RatingRow {
  name: string;
  count: number;
  avg_rating: number;
}

interface FeedbackEntry {
  id: string;
  customer_name: string | null;
  order_number: string | null;
  rating: number | null;
  comment: string;
  created_at: string;
}

export function FeedbackAnalyticsCard() {
  const [data, setData] = useState<{
    summary: { count: number; avg_rating: number | null };
    byItem: RatingRow[];
    byStaff: RatingRow[];
    recent: FeedbackEntry[];
  } | null>(null);

  useEffect(() => {
    api
      .get('/suite/growth/feedback/analytics')
      .then((res) => setData(res.data))
      .catch(() => {});
  }, []);

  const feedbackUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/feedback` : '/feedback';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(feedbackUrl);
      toast.success('Feedback link copied');
    } catch {
      toast.error('Copy failed');
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareHeart className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Customer Feedback & Dish/Staff Ratings
          </h3>
        </div>
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted"
        >
          <Copy className="size-3.5" />
          Copy Public Link
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Public form: <code className="rounded bg-muted px-1">{feedbackUrl}</code> (use this as your
        WhatsApp <code>{'{feedback_link}'}</code>).
      </p>
      {data && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border p-3 space-y-1">
            <div className="text-muted-foreground">Overall Rating</div>
            <div className="text-lg font-bold flex items-center gap-1">
              <Star className="size-4 fill-amber-400 text-amber-400" />
              {data.summary.avg_rating ?? '—'} ({data.summary.count})
            </div>
          </div>
          <div className="rounded-lg border p-3 space-y-1">
            <div className="font-medium text-foreground">Dish Ratings (lowest first)</div>
            {data.byItem.length === 0 ? (
              <div className="text-muted-foreground">No dish ratings yet</div>
            ) : (
              data.byItem.slice(0, 4).map((r) => (
                <div key={r.name} className="flex justify-between">
                  <span className="truncate">{r.name}</span>
                  <span>
                    {r.avg_rating}★ ({r.count})
                  </span>
                </div>
              ))
            )}
          </div>
          <div className="rounded-lg border p-3 space-y-1">
            <div className="font-medium text-foreground">Staff Ratings</div>
            {data.byStaff.length === 0 ? (
              <div className="text-muted-foreground">No staff ratings yet</div>
            ) : (
              data.byStaff.slice(0, 4).map((r) => (
                <div key={r.name} className="flex justify-between">
                  <span className="truncate">{r.name}</span>
                  <span>
                    {r.avg_rating}★ ({r.count})
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
