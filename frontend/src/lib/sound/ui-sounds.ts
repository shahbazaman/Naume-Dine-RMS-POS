'use client';

/**
 * Consistent offline Web Audio sound effects across POS (:3001), KDS (:3002),
 * and Server App (:3003). Respects the shared device mute/volume setting
 * managed by SoundAlertCenter (`flo-sound-device`).
 */
import { readDeviceSound } from '@/lib/sound/client';

export type UiSoundKind =
  | 'tap'
  | 'nav'
  | 'toggle'
  | 'add'
  | 'remove'
  | 'success'
  | 'order'
  | 'payment'
  | 'ready'
  | 'print'
  | 'error';

type ToneSpec = {
  at: number;
  dur: number;
  freq: number;
  toFreq?: number;
  type: OscillatorType;
  gain: number;
};

const UI_SOUND_MAP: Record<UiSoundKind, ToneSpec[]> = {
  tap: [{ at: 0, dur: 0.045, freq: 520, toFreq: 280, type: 'sine', gain: 0.08 }],
  nav: [{ at: 0, dur: 0.055, freq: 640, toFreq: 820, type: 'triangle', gain: 0.065 }],
  toggle: [
    { at: 0, dur: 0.04, freq: 480, type: 'sine', gain: 0.075 },
    { at: 0.04, dur: 0.055, freq: 680, type: 'sine', gain: 0.07 },
  ],
  add: [{ at: 0, dur: 0.095, freq: 440, toFreq: 780, type: 'sine', gain: 0.11 }],
  remove: [{ at: 0, dur: 0.11, freq: 390, toFreq: 210, type: 'triangle', gain: 0.1 }],
  success: [
    { at: 0, dur: 0.11, freq: 587.3, type: 'sine', gain: 0.11 },
    { at: 0.09, dur: 0.18, freq: 880, type: 'sine', gain: 0.12 },
  ],
  order: [
    { at: 0, dur: 0.28, freq: 1046.5, type: 'sine', gain: 0.15 },
    { at: 0, dur: 0.18, freq: 1568, type: 'sine', gain: 0.07 },
  ],
  payment: [
    { at: 0, dur: 0.1, freq: 880, type: 'sine', gain: 0.12 },
    { at: 0.08, dur: 0.12, freq: 1174.7, type: 'sine', gain: 0.12 },
    { at: 0.16, dur: 0.24, freq: 1568, type: 'sine', gain: 0.13 },
  ],
  ready: [
    { at: 0, dur: 0.18, freq: 659.3, type: 'sine', gain: 0.14 },
    { at: 0.16, dur: 0.28, freq: 523.3, type: 'sine', gain: 0.14 },
  ],
  print: [
    { at: 0, dur: 0.028, freq: 1200, type: 'square', gain: 0.035 },
    { at: 0.055, dur: 0.028, freq: 1400, type: 'square', gain: 0.035 },
  ],
  error: [
    { at: 0, dur: 0.1, freq: 240, type: 'triangle', gain: 0.13 },
    { at: 0.12, dur: 0.14, freq: 185, type: 'triangle', gain: 0.13 },
  ],
};

let sharedCtx: AudioContext | null = null;
let lastPlayedAt = 0;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedCtx) return sharedCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
  } catch {
    return null;
  }
  return sharedCtx;
}

export function unlockUiAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

export function playUiSound(kind: UiSoundKind): void {
  const device = readDeviceSound();
  if (device.muted || device.volume <= 0) return;

  const nowMs = Date.now();
  if (kind === 'tap' && nowMs - lastPlayedAt < 40) return;
  lastPlayedAt = nowMs;

  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  if (ctx.state !== 'running') return;

  const scale = Math.min(1, device.volume / 100);
  const start = ctx.currentTime + 0.004;
  for (const tone of UI_SOUND_MAP[kind]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = start + tone.at;
    const t1 = t0 + tone.dur;
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.freq, t0);
    if (tone.toFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, tone.toFreq), t1);
    }
    const peak = Math.max(0.0001, tone.gain * scale);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t1 + 0.01);
  }
}

const VALID_KINDS = new Set<string>(Object.keys(UI_SOUND_MAP));

/** Maps any clicked control consistently to its matching UI sound category. */
export function classifyElementSound(el: Element): UiSoundKind {
  const explicit = el.getAttribute('data-sound');
  if (explicit && VALID_KINDS.has(explicit)) return explicit as UiSoundKind;

  const role = (el.getAttribute('role') || '').toLowerCase();
  const tag = el.tagName.toLowerCase();
  const label = [
    el.getAttribute('aria-label') || '',
    el.getAttribute('title') || '',
    (el as HTMLElement).innerText || '',
  ]
    .join(' ')
    .trim()
    .toLowerCase();

  if (role === 'switch' || role === 'checkbox' || role === 'radio') return 'toggle';
  if (tag === 'input') {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio') return 'toggle';
  }
  if (role === 'tab') return 'nav';

  if (/\b(pay|settle|charge|checkout|mark paid|receive payment|cash|upi|card)\b/.test(label)) {
    return 'payment';
  }
  if (/\b(place order|send to kitchen|send kot|fire|create order|kot)\b/.test(label)) {
    return 'order';
  }
  if (/\b(mark ready|bump|served|order ready)\b/.test(label)) {
    return 'ready';
  }
  if (/\b(print|reprint|receipt)\b/.test(label)) {
    return 'print';
  }
  if (
    /\b(delete|remove|void|cancel|clear|trash|revoke|unpin|dismiss|disable|logout|sign out)\b/.test(
      label,
    ) ||
    label === '-' ||
    label === '−'
  ) {
    return 'remove';
  }
  if (
    /\b(save|confirm|complete|apply|submit|done|export|download|copy|generate|link branch|post voucher|sync|test|update)\b/.test(
      label,
    )
  ) {
    return 'success';
  }
  if (/\b(add|create|new|pin link|plus)\b/.test(label) || label === '+') {
    return 'add';
  }
  if (tag === 'a' && el.getAttribute('href')) {
    return 'nav';
  }
  return 'tap';
}
