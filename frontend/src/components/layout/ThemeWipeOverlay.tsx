'use client';

import { useEffect } from 'react';

type Point = { x: number; y: number };
type RecordedOrigin = Point & { at: number };

const ORIGIN_MAX_AGE_MS = 1500;
const TRANSITION_DURATION_MS = 1150;
const KEYFRAME_COUNT = 54;
const BLOB_SAMPLES = 96;

const DROPLETS: ReadonlyArray<{
  angle: number;
  lead: number;
  size: number;
  maxPx: number;
  drift: number;
  start: number;
  end: number;
}> = [
  { angle: -1.42, lead: 1.19, size: 0.068, maxPx: 20, drift: 0.08, start: 0.03, end: 0.88 },
  { angle: -0.95, lead: 1.12, size: 0.048, maxPx: 15, drift: -0.06, start: 0.05, end: 0.92 },
  { angle: -0.58, lead: 1.24, size: 0.062, maxPx: 18, drift: 0.07, start: 0.04, end: 0.9 },
  { angle: -0.22, lead: 1.14, size: 0.042, maxPx: 13, drift: -0.08, start: 0.06, end: 0.94 },
  { angle: 0.14, lead: 1.22, size: 0.072, maxPx: 22, drift: 0.05, start: 0.04, end: 0.89 },
  { angle: 0.52, lead: 1.1, size: 0.05, maxPx: 16, drift: -0.07, start: 0.07, end: 0.93 },
  { angle: 0.92, lead: 1.25, size: 0.058, maxPx: 17, drift: 0.06, start: 0.05, end: 0.91 },
  { angle: 1.38, lead: 1.15, size: 0.066, maxPx: 19, drift: -0.05, start: 0.06, end: 0.87 },
  { angle: 1.85, lead: 1.2, size: 0.046, maxPx: 14, drift: 0.08, start: 0.08, end: 0.9 },
  { angle: 2.32, lead: 1.13, size: 0.07, maxPx: 21, drift: -0.06, start: 0.04, end: 0.88 },
  { angle: 2.78, lead: 1.23, size: 0.054, maxPx: 16, drift: 0.07, start: 0.05, end: 0.92 },
  { angle: -2.72, lead: 1.16, size: 0.06, maxPx: 18, drift: -0.07, start: 0.06, end: 0.9 },
  { angle: -2.25, lead: 1.21, size: 0.044, maxPx: 14, drift: 0.05, start: 0.07, end: 0.94 },
  { angle: -1.82, lead: 1.11, size: 0.064, maxPx: 19, drift: -0.05, start: 0.03, end: 0.89 },
];

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
};

let lastPointerOrigin: RecordedOrigin | null = null;
let activeAnimation: Animation | null = null;
let activeRunId = 0;

function resolveOrigin(): Point {
  if (typeof window === 'undefined') return { x: 0, y: 0 };
  if (lastPointerOrigin && Date.now() - lastPointerOrigin.at <= ORIGIN_MAX_AGE_MS) {
    return { x: lastPointerOrigin.x, y: lastPointerOrigin.y };
  }
  const toggle = document.querySelector<HTMLElement>(
    '[data-testid="sidebar-theme-toggle"], [data-testid="kds-theme-toggle"]',
  );
  if (toggle) {
    const rect = toggle.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

function easeInk(t: number): number {
  const smooth = t * t * (3 - 2 * t);
  return 0.65 * smooth + 0.35 * t;
}

function fmt(n: number): string {
  return n.toFixed(1);
}

function buildBlobPoints(ox: number, oy: number, baseR: number, p: number): Point[] {
  // Multi-harmonic rounded scallops match the organic liquid ink-blot edge; soften past the corners.
  const wobble = 1 - Math.max(0, (p - 0.88) / 0.12) * 0.55;
  const pts: Point[] = [];
  for (let i = 0; i < BLOB_SAMPLES; i += 1) {
    const theta = (i / BLOB_SAMPLES) * Math.PI * 2;
    const ripple =
      0.068 * Math.sin(9 * theta + p * 0.7) +
      0.048 * Math.sin(15 * theta - p * 1.15) +
      0.028 * Math.cos(23 * theta + p * 0.55);
    const r = Math.max(0, baseR * (1 + wobble * ripple));
    pts.push({ x: ox + Math.cos(theta) * r, y: oy + Math.sin(theta) * r });
  }
  return pts;
}

function closedSmoothPath(pts: Point[]): string {
  const n = pts.length;
  let d = `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${fmt(cp1x)} ${fmt(cp1y)} ${fmt(cp2x)} ${fmt(cp2y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
  }
  return `${d} Z`;
}

function buildInkClipPath(ox: number, oy: number, maxR: number, rawP: number): string {
  const p = easeInk(rawP);
  // 1.18x overshoot ensures every corner clears even at inward scalloped troughs.
  const baseR = Math.max(0.5, maxR * 1.18 * p);
  let path = closedSmoothPath(buildBlobPoints(ox, oy, baseR, rawP));

  for (const drop of DROPLETS) {
    const angle = drop.angle + drop.drift * rawP;
    const dist = baseR * drop.lead;
    const cx = ox + Math.cos(angle) * dist;
    const cy = oy + Math.sin(angle) * dist;
    let scale = 0;
    if (rawP > drop.start && rawP < drop.end) {
      const fadeIn = Math.min(1, (rawP - drop.start) / 0.08);
      const fadeOut = Math.min(1, (drop.end - rawP) / 0.14);
      scale = fadeIn * fadeOut;
    }
    const dr = Math.min(drop.maxPx, Math.max(0, baseR * drop.size * scale));
    path += ` M ${fmt(cx + dr)} ${fmt(cy)} A ${fmt(dr)} ${fmt(dr)} 0 1 0 ${fmt(cx - dr)} ${fmt(cy)} A ${fmt(dr)} ${fmt(dr)} 0 1 0 ${fmt(cx + dr)} ${fmt(cy)} Z`;
  }
  return `path('${path}')`;
}

export function runInkBlotThemeTransition(commitTheme: () => void, onComplete?: () => void): void {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => ViewTransitionLike;
  };
  if (typeof doc.startViewTransition !== 'function') {
    commitTheme();
    onComplete?.();
    return;
  }

  const origin = resolveOrigin();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxR = Math.hypot(Math.max(origin.x, vw - origin.x), Math.max(origin.y, vh - origin.y));
  const html = document.documentElement;

  const runId = ++activeRunId;
  if (activeAnimation) {
    activeAnimation.cancel();
    activeAnimation = null;
  }

  html.dataset.floInkTransition = '1';
  const cleanup = () => {
    if (runId !== activeRunId) return;
    if (activeAnimation) {
      activeAnimation.cancel();
      activeAnimation = null;
    }
    delete html.dataset.floInkTransition;
    onComplete?.();
  };

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(() => {
      commitTheme();
    });
  } catch {
    cleanup();
    commitTheme();
    return;
  }

  transition.ready
    .then(() => {
      if (runId !== activeRunId) return;
      const clipPath: string[] = [];
      for (let i = 0; i <= KEYFRAME_COUNT; i += 1) {
        clipPath.push(buildInkClipPath(origin.x, origin.y, maxR, i / KEYFRAME_COUNT));
      }
      activeAnimation = html.animate(
        { clipPath },
        {
          duration: TRANSITION_DURATION_MS,
          easing: 'linear',
          fill: 'forwards',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    })
    .catch(() => {
      // View transition aborted (e.g. tab hidden); theme is already committed.
    });

  transition.finished.finally(cleanup);
}

/** Captures the last pointer click position so ink-blot theme reveals bloom from the clicked control. */
export function ThemeWipeOverlay() {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      lastPointerOrigin = { x: event.clientX, y: event.clientY, at: Date.now() };
    };
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
    };
  }, []);

  return null;
}
