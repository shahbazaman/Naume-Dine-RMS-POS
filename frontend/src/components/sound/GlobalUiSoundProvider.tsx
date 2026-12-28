'use client';

import { useEffect } from 'react';
import { classifyElementSound, playUiSound, unlockUiAudio } from '@/lib/sound/ui-sounds';

const BOUND_FLAG = '__naumeUiSoundsBound';
const SELECTOR =
  'button, a[href], [role="button"], [role="tab"], [role="switch"], input[type="checkbox"], input[type="radio"]';

export function GlobalUiSoundProvider() {
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    if (win[BOUND_FLAG]) return;
    win[BOUND_FLAG] = true;

    const handleUnlock = () => unlockUiAudio();

    const handleClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      const control = target.closest(SELECTOR);
      if (!control) return;
      if (
        (control as HTMLButtonElement).disabled ||
        control.getAttribute('aria-disabled') === 'true'
      )
        return;
      if (control.getAttribute('data-sound') === 'none') return;
      unlockUiAudio();
      playUiSound(classifyElementSound(control));
    };

    // Play the gentle error tone automatically whenever an error alert banner/toast appears.
    let lastErrorAt = 0;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          const isError =
            node.getAttribute('role') === 'alert' ||
            node.querySelector('[role="alert"]') !== null ||
            (node.className &&
              typeof node.className === 'string' &&
              /text-destructive/.test(node.className));
          if (isError && Date.now() - lastErrorAt > 400) {
            lastErrorAt = Date.now();
            playUiSound('error');
            return;
          }
        }
      }
    });

    document.addEventListener('pointerdown', handleUnlock, { capture: true, passive: true });
    document.addEventListener('touchstart', handleUnlock, { capture: true, passive: true });
    document.addEventListener('click', handleClick, { capture: true, passive: true });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      win[BOUND_FLAG] = false;
      document.removeEventListener('pointerdown', handleUnlock, { capture: true });
      document.removeEventListener('touchstart', handleUnlock, { capture: true });
      document.removeEventListener('click', handleClick, { capture: true });
      observer.disconnect();
    };
  }, []);

  return null;
}
