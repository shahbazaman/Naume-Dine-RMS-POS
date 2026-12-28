'use client';

import { useEffect, useRef, useState } from 'react';
import { playUiSound } from '@/lib/sound/ui-sounds';

interface TokenItem {
  id: string;
  token: string;
  type: string;
  status: string;
  elapsedMinutes: number;
  slaState: 'ok' | 'warn' | 'crit';
}

interface TokenBoard {
  storeName: string;
  sla: { warnMinutes: number; critMinutes: number; soundEnabled: boolean };
  preparing: TokenItem[];
  ready: TokenItem[];
}

export default function TokenDisplayPage() {
  const [board, setBoard] = useState<TokenBoard | null>(null);
  const prevReadyIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch('/api/suite/modern/token-board')
        .then((r) => r.json())
        .then((data: TokenBoard) => {
          if (!active || !data?.ready) return;
          const nextReady = new Set(data.ready.map((x) => x.id));
          if (
            data.sla?.soundEnabled &&
            prevReadyIds.current.size > 0 &&
            data.ready.some((x) => !prevReadyIds.current.has(x.id))
          ) {
            playUiSound('ready');
          }
          prevReadyIds.current = nextReady;
          setBoard(data);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="min-h-dvh bg-slate-950 text-white p-6 flex flex-col gap-6">
      <header className="flex items-center justify-between border-b border-slate-800 pb-4">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          {board?.storeName || 'Naume RMS and POS'} — Token Display
        </h1>
        <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
          LIVE
        </span>
      </header>

      <div className="grid flex-1 gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="mb-4 text-xl font-bold text-amber-400">Preparing</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(board?.preparing || []).map((t) => (
              <div
                key={t.id}
                className={`rounded-xl border p-4 text-center ${
                  t.slaState === 'crit'
                    ? 'border-red-500 bg-red-500/20'
                    : t.slaState === 'warn'
                      ? 'border-amber-500 bg-amber-500/20'
                      : 'border-slate-700 bg-slate-800/80'
                }`}
              >
                <p className="text-2xl font-extrabold tabular-nums">{t.token}</p>
                <p className="mt-1 text-xs text-slate-300">{t.elapsedMinutes} min</p>
              </div>
            ))}
            {(!board || board.preparing.length === 0) && (
              <p className="col-span-full text-slate-400">No active kitchen orders</p>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-5">
          <h2 className="mb-4 text-xl font-bold text-emerald-400">Ready to Collect</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(board?.ready || []).map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-emerald-400 bg-emerald-500/25 p-5 text-center"
              >
                <p className="text-3xl font-extrabold tabular-nums text-emerald-200">{t.token}</p>
                <p className="mt-1 text-xs font-semibold text-emerald-300">READY</p>
              </div>
            ))}
            {(!board || board.ready.length === 0) && (
              <p className="col-span-full text-slate-400">Waiting for ready tokens</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
