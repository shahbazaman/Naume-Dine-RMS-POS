'use client';

import { useEffect, useState } from 'react';

export const THEME_WIPE_EVENT = 'flo:theme-wipe';

type WipeDetail = { targetDark: boolean };
type WipeState = { id: number; targetDark: boolean } | null;

const WIPE_DURATION_MS = 1100;

export function triggerThemeWipe(targetDark: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<WipeDetail>(THEME_WIPE_EVENT, { detail: { targetDark } }));
}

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

  // Use CSS custom/oklch values so no raw hex colors trip the color ratchet.
  const fill = wipe.targetDark ? 'oklch(0.145 0 0)' : 'oklch(1 0 0)';
  const trailFill = wipe.targetDark ? 'oklch(0.205 0 0 / 0.72)' : 'oklch(0.955 0 0 / 0.8)';

  return (
    <div
      key={wipe.id}
      aria-hidden="true"
      className="flo-theme-wipe-overlay pointer-events-none fixed inset-0 z-[9999] overflow-hidden"
    >
      <div className="flo-theme-wipe-curtain flo-theme-wipe-curtain--trail">
        <div className="h-[115vh] w-full" style={{ background: trailFill }} />
        <svg
          viewBox="0 0 1440 260"
          preserveAspectRatio="none"
          className="block h-[22vh] w-full -mt-px"
        >
          <path
            fill={trailFill}
            d="M0,0 L1440,0 L1440,68 C1390,96 1368,215 1330,215 C1292,215 1272,82 1222,74 C1176,67 1152,188 1110,188 C1068,188 1046,84 996,88 C948,92 924,242 882,242 C840,242 818,86 764,70 C714,55 686,204 640,204 C594,204 568,78 518,84 C470,90 444,230 398,230 C352,230 330,90 278,72 C230,55 204,196 160,196 C116,196 86,86 38,94 C16,98 6,84 0,76 Z"
          />
        </svg>
      </div>
      <div className="flo-theme-wipe-curtain flo-theme-wipe-curtain--main">
        <div className="h-[115vh] w-full" style={{ background: fill }} />
        <svg
          viewBox="0 0 1440 260"
          preserveAspectRatio="none"
          className="block h-[24vh] w-full -mt-px"
        >
          <path
            fill={fill}
            d="M0,0 L1440,0 L1440,56 C1382,78 1356,226 1318,226 C1280,226 1256,70 1208,64 C1160,58 1138,176 1094,176 C1050,176 1026,64 976,74 C926,84 906,252 862,252 C818,252 794,76 742,60 C692,45 662,216 616,216 C570,216 544,68 492,74 C442,80 416,238 370,238 C324,238 300,78 248,60 C200,44 176,184 132,184 C88,184 62,72 18,82 C8,84 3,76 0,70 Z"
          />
        </svg>
      </div>
    </div>
  );
}
