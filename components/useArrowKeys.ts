'use client';

import { useEffect } from 'react';

/**
 * Arrow keys, Home and End move between the options of every tab list and radio group in the app,
 * as they do in a native one, and choose the option they land on. One listener covers them all;
 * a group that handles its own keys is left alone.
 */
export function useArrowKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 0, End: 0 }[e.key];
      if (step === undefined) return;
      const el = (e.target as HTMLElement).closest?.<HTMLElement>('[role="tab"], [role="radio"]');
      const group = el?.closest('[role="tablist"], [role="radiogroup"]');
      if (!el || !group) return;
      const all = [...group.querySelectorAll<HTMLElement>(`[role="${el.getAttribute('role')}"]`)].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0);
      if (all.length < 2) return;
      const to = e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : all[(all.indexOf(el) + step + all.length) % all.length];
      e.preventDefault();
      to.focus();
      to.click();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
}
