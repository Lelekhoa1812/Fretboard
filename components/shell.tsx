'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

interface ShellApi {
  /** Bring the neck into view: switches to it on phones, scrolls to it on wide screens. */
  revealNeck: () => void;
  /** Open the string tuner. */
  openTuner: () => void;
  toast: (text: string, action?: Toast['action']) => void;
}

const Ctx = createContext<ShellApi>({ revealNeck: () => {}, openTuner: () => {}, toast: () => {} });
export const useShell = () => useContext(Ctx);

export function ShellProvider({ children, showNeck, openTuner }: { children: ReactNode; showNeck: () => void; openTuner: () => void }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showNeckRef = useRef(showNeck);
  showNeckRef.current = showNeck;

  const revealNeck = useCallback(() => {
    showNeckRef.current();
    // after the tab switch has rendered
    requestAnimationFrame(() => {
      const el = document.querySelector('.neck-wrap');
      if (!el) return;
      const r = el.getBoundingClientRect();
      const top = 56; // topbar
      if (r.top < top || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }, []);

  const show = useCallback((text: string, action?: Toast['action']) => {
    clearTimeout(timer.current);
    setToast({ id: Date.now(), text, action });
    timer.current = setTimeout(() => setToast(null), action ? 6000 : 3000);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Ctx.Provider value={{ revealNeck, openTuner, toast: show }}>
      {children}
      <div aria-live="polite" className="sr-only">
        {toast?.text}
      </div>
      {toast && (
        <div className="toast" key={toast.id}>
          <span>{toast.text}</span>
          {toast.action && (
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                toast.action!.run();
                setToast(null);
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </Ctx.Provider>
  );
}
