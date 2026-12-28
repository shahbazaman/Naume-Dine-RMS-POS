'use client';

export type ChartMode = 'column' | 'area' | 'line';

export interface ChannelPoint {
  label: string;
  dineIn: number;
  pickUp: number;
  delivery: number;
}

export function formatInr(value: number): string {
  return `₹ ${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function SalesChannelChart({ data, mode }: { data: ChannelPoint[]; mode: ChartMode }) {
  const width = 620;
  const height = 220;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 48;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const totals = data.map((d) =>
    mode === 'column' ? d.dineIn + d.pickUp + d.delivery : Math.max(d.dineIn, d.pickUp, d.delivery),
  );
  const maxVal = Math.max(100, ...totals) * 1.15;
  const stepX = data.length > 0 ? plotW / data.length : plotW;

  const yPos = (val: number) => padT + plotH - (val / maxVal) * plotH;
  const xCenter = (i: number) => padL + stepX * i + stepX / 2;

  const linePath = (vals: number[]) =>
    vals
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xCenter(i).toFixed(1)} ${yPos(v).toFixed(1)}`)
      .join(' ');

  const areaPath = (vals: number[]) => {
    if (vals.length === 0) return '';
    return `${linePath(vals)} L ${xCenter(vals.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xCenter(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[220px] w-full min-w-[420px]"
        role="img"
        aria-label="Sales channel chart"
      >
        {yTicks.map((tv) => (
          <g key={tv}>
            <line
              x1={padL}
              x2={width - padR}
              y1={yPos(tv)}
              y2={yPos(tv)}
              className="stroke-border"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text
              x={padL - 8}
              y={yPos(tv) + 4}
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {tv >= 1000 ? `${(tv / 1000).toFixed(tv % 1000 === 0 ? 0 : 1)}k` : tv}
            </text>
          </g>
        ))}

        {mode === 'column' &&
          data.map((d, i) => {
            const bw = Math.min(34, stepX * 0.55);
            const x = xCenter(i) - bw / 2;
            const h1 = (d.dineIn / maxVal) * plotH;
            const h2 = (d.pickUp / maxVal) * plotH;
            const h3 = (d.delivery / maxVal) * plotH;
            const y1 = padT + plotH - h1;
            const y2 = y1 - h2;
            const y3 = y2 - h3;
            return (
              <g key={d.label}>
                {h1 > 0 && (
                  <rect x={x} y={y1} width={bw} height={h1} rx={2} className="fill-blue-500" />
                )}
                {h2 > 0 && (
                  <rect x={x} y={y2} width={bw} height={h2} rx={2} className="fill-emerald-500" />
                )}
                {h3 > 0 && (
                  <rect x={x} y={y3} width={bw} height={h3} rx={2} className="fill-orange-500" />
                )}
              </g>
            );
          })}

        {mode === 'area' && (
          <>
            <path d={areaPath(data.map((d) => d.dineIn))} className="fill-blue-500/20" />
            <path d={areaPath(data.map((d) => d.pickUp))} className="fill-emerald-500/20" />
            <path d={areaPath(data.map((d) => d.delivery))} className="fill-orange-500/20" />
          </>
        )}

        {(mode === 'line' || mode === 'area') && (
          <>
            <path
              d={linePath(data.map((d) => d.dineIn))}
              fill="none"
              strokeWidth={2.2}
              className="stroke-blue-500"
            />
            <path
              d={linePath(data.map((d) => d.pickUp))}
              fill="none"
              strokeWidth={2.2}
              className="stroke-emerald-500"
            />
            <path
              d={linePath(data.map((d) => d.delivery))}
              fill="none"
              strokeWidth={2.2}
              className="stroke-orange-500"
            />
            {data.map((d, i) => (
              <g key={d.label}>
                <circle cx={xCenter(i)} cy={yPos(d.dineIn)} r={3} className="fill-blue-500" />
                <circle cx={xCenter(i)} cy={yPos(d.pickUp)} r={3} className="fill-emerald-500" />
                <circle cx={xCenter(i)} cy={yPos(d.delivery)} r={3} className="fill-orange-500" />
              </g>
            ))}
          </>
        )}

        {data.map((d, i) => (
          <text
            key={d.label}
            x={xCenter(i)}
            y={padT + plotH + 16}
            textAnchor="end"
            transform={`rotate(-22 ${xCenter(i)} ${padT + plotH + 16})`}
            className="fill-muted-foreground text-[9.5px]"
          >
            {d.label}
          </text>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-blue-500" />
          Dine In
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-emerald-500" />
          Pick Up
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-orange-500" />
          Delivery
        </span>
      </div>
    </div>
  );
}

export function StackedTenderBar({ tenders }: { tenders: Record<string, number> }) {
  const segments = [
    { key: 'cash', label: 'Cash', color: 'bg-blue-500' },
    { key: 'card', label: 'Card', color: 'bg-emerald-500' },
    { key: 'upi', label: 'UPI', color: 'bg-teal-500' },
    { key: 'other', label: 'Other', color: 'bg-orange-500' },
    { key: 'due', label: 'Due Payment', color: 'bg-amber-400' },
    { key: 'notPaid', label: 'Not Paid', color: 'bg-slate-400' },
  ];
  const total = Math.max(
    0.01,
    segments.reduce((s, seg) => s + Number(tenders[seg.key] || 0), 0),
  );
  const hasData = segments.some((seg) => Number(tenders[seg.key] || 0) > 0);

  return (
    <div className="space-y-3">
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
        {hasData &&
          segments.map((seg) => {
            const val = Number(tenders[seg.key] || 0);
            if (val <= 0) return null;
            return (
              <div
                key={seg.key}
                className={`${seg.color} h-full`}
                style={{ width: `${(val / total) * 100}%` }}
                title={`${seg.label}: ${formatInr(val)}`}
              />
            );
          })}
      </div>
      <div className="divide-y divide-border text-sm">
        {segments.map((seg) => {
          const val = Number(tenders[seg.key] || 0);
          const pct = hasData ? ((val / total) * 100).toFixed(1) : '0.0';
          return (
            <div key={seg.key} className="flex items-center justify-between py-2">
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <span className={`size-2.5 rounded-full ${seg.color}`} />
                {seg.label}
              </span>
              <span className="flex items-center gap-3 tabular-nums">
                <span className="font-semibold text-foreground">{formatInr(val)}</span>
                <span className="w-11 text-right text-xs text-muted-foreground">{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
