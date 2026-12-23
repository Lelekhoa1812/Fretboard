'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { SAMPLE_NOTES, VOICE_BY_ID } from './audio/voices';
import { keepSaved } from './device';

/** Installing the app and using it without a connection. */

/** Registers the service worker and hands it what this visit used, so the next one works offline. */
export function useOffline(voice: string) {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    let gone = false;
    // An installed app is one the learner means to keep, with what they saved in it.
    if (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone) keepSaved();
    const id = setTimeout(async () => {
      try {
        await navigator.serviceWorker.register('/sw.js');
        const reg = await navigator.serviceWorker.ready;
        if (gone) return;
        const used = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin));
        const notes = (VOICE_BY_ID.get(voice)?.sources ?? []).flatMap((f) => (SAMPLE_NOTES[f] ?? []).map((n) => `/samples/${f}/${n}.mp3`));
        reg.active?.postMessage({ type: 'keep', urls: [...used, ...notes] });
      } catch {
        /* the app works online as before */
      }
    }, 2500);
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [voice]);
}

export const useOnline = () =>
  useSyncExternalStore(
    (l) => {
      window.addEventListener('online', l);
      window.addEventListener('offline', l);
      return () => {
        window.removeEventListener('online', l);
        window.removeEventListener('offline', l);
      };
    },
    () => navigator.onLine,
    () => true,
  );

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const set = (e: InstallEvent | null) => {
  offer = e;
  listeners.forEach((l) => l());
};
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // offered in Settings instead of a banner over the neck
    set(e as InstallEvent);
  });
  window.addEventListener('appinstalled', () => set(null));
}

/** How this browser installs the app: by a button, by its own menu, or already done. */
export function useInstall(): { way: 'button' | 'ios' | 'installed' | 'none'; install: () => Promise<void> } {
  const e = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => offer, () => null);
  const [way, setWay] = useState<'ios' | 'installed' | 'none'>('none');
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone || matchMedia('(display-mode: standalone)').matches) setWay('installed');
    else if (/iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)) setWay('ios');
  }, []);
  return {
    way: e ? 'button' : way,
    install: async () => {
      if (!e) return;
      await e.prompt();
      await e.userChoice;
      set(null);
    },
  };
}
