'use client';

import { useEffect, useState } from 'react';

export const THEME_WIPE_EVENT = 'flo:theme-wipe';

type WipeDetail = { targetDark: boolean };
type WipeState = { id: number; targetDark: boolean } | null;

const WIPE_DURATION_MS = 950;

export function triggerThemeWipe(targetDark: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<WipeDetail>(THEME_WIPE_EVENT, { detail: { targetDark } }));
}

// Diagonal rounded liquid streaks matching the Alex Deakin wipe reference:
// staggered pill fingers sweep bottom-left → top-right, fuse solid, then peel away.
const STREAKS: ReadonlyArray<{
  y: number;
  h: number;
  delay: number;
  dur: number;
  lead: number;
}> = [
  { y: -14, h: 16, delay: 0, dur: 900, lead: 4 },
  { y: 0, h: 18, delay: 45, dur: 880, lead: 14 },
  { y: 15, h: 13, delay: 15, dur: 910, lead: 8 },
  { y: 26, h: 20, delay: 65, dur: 870, lead: 18 },
  { y: 44, h: 15, delay: 25, dur: 900, lead: 6 },
  { y: 57, h: 22, delay: 0, dur: 890, lead: 20 },
  { y: 76, h: 14, delay: 55, dur: 880, lead: 12 },
  { y: 88, h: 18, delay: 20, dur: 900, lead: 16 },
  { y: 103, h: 22, delay: 40, dur: 890, lead: 10 },
];

const DROPLETS: ReadonlyArray<{
  x: number;
  y: number;
  w: number;
  h: number;
  delay: number;
}> = [
  { x: 64, y: 18, w: 6, h: 2.2, delay: 90 },
  { x: 76, y: 34, w: 4.5, h: 1.8, delay: 140 },
  { x: 58, y: 62, w: 7, h: 2.4, delay: 75 },
  { x: 82, y: 74, w: 5, h: 2.0, delay: 120 },
  { x: 70, y: 86, w: 6, h: 2.1, delay: 160 },
];

export function ThemeWipeOverlay() {
  const [wipe, setWipe] = useState<WipeState>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onWipe = (event: Event) => {
      const detail = (event as CustomEvent<WipeDetail>).detail;
      if (!detail || typeof detail.targetDark !== 'boolean') return;
      if (
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      if (timer) clearTimeout(timer);
      setWipe({ id: Date.now(), targetDark: detail.targetDark });
      timer = setTimeout(() => setWipe(null), WIPE_DURATION_MS);
    };
    window.addEventListener(THEME_WIPE_EVENT, onWipe);
    return () => {
      window.removeEventListener(THEME_WIPE_EVENT, onWipe);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!wipe) return null;

  // Use CSS oklch values so no raw hex colors trip the color ratchet.
  const fill = wipe.targetDark ? 'oklch(0.145 0 0)' : 'oklch(1 0 0)';
  const edgeFill = wipe.targetDark ? 'oklch(0.22 0 0)' : 'oklch(0.955 0 0)';

  return (
    <div
      key={wipe.id}
      aria-hidden="true"
      className="flo-liquid-wipe pointer-events-none fixed inset-0 z-[9999] overflow-hidden"
    >
      <div className="flo-liquid-wipe__stage">
        {STREAKS.map((s, idx) => (
          <div
            key={idx}
            className="flo-liquid-wipe__streak"
            style={{
              top: `${s.y}%`,
              height: `${s.h}%`,
              background: fill,
              boxShadow: `0 0 0 2px ${edgeFill}`,
              animationDuration: `${s.dur}ms`,
              animationDelay: `${s.delay}ms`,
              marginLeft: `${-s.lead}%`,
            }}
          />
        ))}
        <div className="flo-liquid-wipe__sheet" style={{ background: fill }} />
        {DROPLETS.map((d, idx) => (
          <div
            key={`d-${idx}`}
            className="flo-liquid-wipe__drop"
            style={{
              left: `${d.x}%`,
              top: `${d.y}%`,
              width: `${d.w}%`,
              height: `${d.h}%`,
              background: fill,
              animationDelay: `${d.delay}ms`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
