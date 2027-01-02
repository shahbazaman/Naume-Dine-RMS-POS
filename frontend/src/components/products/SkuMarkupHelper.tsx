'use client';

import { useState } from 'react';
import { Calculator, Copy, Hash } from 'lucide-react';
import toast from 'react-hot-toast';

export function SkuMarkupHelper() {
  const [prefix, setPrefix] = useState('ITEM');
  const [startNum, setStartNum] = useState('1001');
  const [cost, setCost] = useState('');
  const [markupPct, setMarkupPct] = useState('40');

  const generatedSku = `${
    prefix
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || 'SKU'
  }-${String(Number(startNum || 1)).padStart(4, '0')}`;
  const costVal = Number(cost || 0);
  const markupVal = Number(markupPct || 0);
  const suggestedPrice =
    costVal > 0 && Number.isFinite(markupVal) ? costVal * (1 + markupVal / 100) : 0;

  const copySku = async () => {
    try {
      await navigator.clipboard.writeText(generatedSku);
      setStartNum(String(Number(startNum || 1000) + 1));
      toast.success(`Copied ${generatedSku}`);
    } catch {
      toast.error('Copy failed');
    }
  };

  return (
    <div className="rounded-xl border bg-card p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Hash className="size-3.5 text-primary" />
          Auto-SKU Generator
        </div>
        <div className="flex items-center gap-2">
          <input
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder="Prefix"
            className="w-24 rounded-md border bg-background px-2 py-1"
          />
          <input
            type="number"
            value={startNum}
            onChange={(e) => setStartNum(e.target.value)}
            placeholder="Start #"
            className="w-24 rounded-md border bg-background px-2 py-1"
          />
          <button
            type="button"
            onClick={copySku}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono hover:bg-muted"
          >
            <Copy className="size-3" />
            {generatedSku}
          </button>
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Calculator className="size-3.5 text-primary" />
          Markup Price Calculator
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            placeholder="Cost price"
            className="w-24 rounded-md border bg-background px-2 py-1"
          />
          <input
            type="number"
            value={markupPct}
            onChange={(e) => setMarkupPct(e.target.value)}
            placeholder="Markup %"
            className="w-20 rounded-md border bg-background px-2 py-1"
          />
          <span className="font-semibold text-foreground">
            → Selling: {suggestedPrice > 0 ? suggestedPrice.toFixed(2) : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}
