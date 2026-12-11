'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { markActive, tickEngagement } from '@/lib/progress/store';
import { CoachPanel } from './coach/CoachPanel';
import { Explorer } from './explore/Explorer';
import { ListenPanel } from './listen/ListenPanel';
import { PracticePanel } from './practice/PracticePanel';
import { IconCalendar, IconClose, IconCoach, IconMoon, IconNeck, IconSettings, IconSun, IconWave } from './icons';
import { ShellProvider } from './shell';
import { WorkbenchProvider, useWorkbench } from './state';

type Tab = 'explore' | 'coach' | 'listen' | 'practice';
const SIDE_TABS: { id: Exclude<Tab, 'explore'>; label: string; Icon: typeof IconCoach }[] = [
  { id: 'coach', label: 'Coach', Icon: IconCoach },
  { id: 'listen', label: 'Listen', Icon: IconWave },
  { id: 'practice', label: 'Practice', Icon: IconCalendar },
];

export function Workbench() {
  return (
    <WorkbenchProvider>
      <Shell />
    </WorkbenchProvider>
  );
}

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setWide(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  return wide;
}

function Shell() {
  const wide = useWide();
  const [tab, setTab] = useState<Tab>('explore');
  const [side, setSide] = useState<Exclude<Tab, 'explore'>>('coach');
  const [heard, setHeard] = useState<string | undefined>();
  const [prefill, setPrefill] = useState<{ text: string; n: number } | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Engaged-time accounting: activity marks, a half-minute credit every 30 s.
  useEffect(() => {
    const mark = () => markActive();
    window.addEventListener('pointerdown', mark, { passive: true });
    window.addEventListener('keydown', mark);
    const id = setInterval(() => tickEngagement(), 30_000);
    return () => {
      window.removeEventListener('pointerdown', mark);
      window.removeEventListener('keydown', mark);
      clearInterval(id);
    };
  }, []);

  const active: Tab = wide ? (tab === 'explore' ? side : tab) : tab;
  const openPanel = useCallback(
    (t: Exclude<Tab, 'explore'>) => {
      setSide(t);
      setTab(t);
    },
    [],
  );
  const askForPlan = useCallback(() => {
    openPanel('coach');
    setPrefill((p) => ({ text: 'Make me a one-week practice plan, about 20 minutes a day, for ', n: (p?.n ?? 0) + 1 }));
  }, [openPanel]);
  const askCoach = useCallback(
    (text: string) => {
      openPanel('coach');
      setPrefill((p) => ({ text, n: (p?.n ?? 0) + 1 }));
    },
    [openPanel],
  );

  // Anything that changes the neck from a side panel must bring the neck into view on phones.
  const showNeck = useCallback(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) setTab('explore');
  }, []);
  const onHeard = useCallback((h: string | undefined) => setHeard(h), []);

  return (
    <ShellProvider showNeck={showNeck}>
    <div className="app" data-wide={wide || undefined}>
      <a className="skip" href="#main">Skip to the fretboard</a>
      <Header onSettings={() => setSettingsOpen(true)} />
      <div className="app__body">
        <main id="main" className="app__main" hidden={!wide && tab !== 'explore'}>
          <Explorer />
        </main>
        <aside className="app__side" aria-label="Coach, listening and practice" hidden={!wide && tab === 'explore'}>
          {wide && (
            <div className="sidetabs" role="tablist" aria-label="Side panel">
              {SIDE_TABS.map(({ id, label }) => (
                <button key={id} role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={side === id} className="sidetabs__item" onClick={() => openPanel(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {SIDE_TABS.map(({ id }) => (
            <div key={id} id={`panel-${id}`} role="tabpanel" aria-labelledby={wide ? `tab-${id}` : `nav-${id}`} className="app__panel" hidden={active !== id}>
              {id === 'coach' && <CoachPanel heard={heard} prefill={prefill} />}
              {id === 'listen' && <ListenPanel onHeard={onHeard} />}
              {id === 'practice' && <PracticePanel onAskCoach={askForPlan} onAsk={askCoach} />}
            </div>
          ))}
        </aside>
      </div>
      {!wide && <BottomNav tab={tab} setTab={setTab} />}
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
    </ShellProvider>
  );
}

function BottomNav({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const items: { id: Tab; label: string; Icon: typeof IconCoach }[] = [{ id: 'explore', label: 'Fretboard', Icon: IconNeck }, ...SIDE_TABS];
  return (
    <nav className="bottomnav" aria-label="Sections">
      {items.map(({ id, label, Icon }) => (
        <button key={id} id={`nav-${id}`} className="bottomnav__item" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
          <Icon />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function Header({ onSettings }: { onSettings: () => void }) {
  const { state, dispatch } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  // The system preference is only known in the browser, so it is read after mount: the first
  // render matches the server's and the button label corrects itself straight after.
  const [systemDark, setSystemDark] = useState(true);
  useEffect(() => {
    const q = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(q.matches);
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const dark = state.theme === 'dark' || (state.theme === 'system' && systemDark);
  return (
    <header className="topbar">
      <a className="brand" href="/" aria-label="Fretboard home">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className="brand__mark">
          <path d="M3 4.5h16M3 9h16M3 13.5h16M3 18h16" />
          <path d="M7 3v17M14 3v17" className="brand__fret" />
          <ellipse cx="10.5" cy="11.25" rx="2.6" ry="2" transform="rotate(-18 10.5 11.25)" className="brand__head" />
        </svg>
        <span className="brand__name">Fretboard</span>
      </a>
      <div className="topbar__controls">
        <InstrumentFields compact />
        <button className="icon-btn topbar__settings" aria-label="Settings" onClick={onSettings}>
          <IconSettings />
        </button>
        <button
          className="icon-btn"
          aria-label={dark ? 'Use light theme' : 'Use dark theme'}
          onClick={() => dispatch({ type: 'set', patch: { theme: dark ? 'light' : 'dark' } })}
        >
          {dark ? <IconSun /> : <IconMoon />}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {inst.name}, {inst.tunings.find((t) => t.id === state.tuning)?.name}
      </span>
    </header>
  );
}

function InstrumentFields({ compact = false }: { compact?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  return (
    <div className={compact ? 'instfields instfields--compact' : 'instfields'}>
      <label className="field">
        <span className="field__label">Instrument</span>
        <select
          className="select"
          value={state.instrument}
          onChange={(e) => {
            const next = INSTRUMENT_BY_ID.get(e.target.value as typeof state.instrument)!;
            dispatch({ type: 'set', patch: { instrument: next.id, tuning: next.tunings[0].id, frets: Math.min(state.frets, next.maxFrets), voicingId: null, range: null } });
          }}
        >
          {INSTRUMENTS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Tuning</span>
        <select className="select" value={state.tuning} onChange={(e) => dispatch({ type: 'set', patch: { tuning: e.target.value, voicingId: null } })}>
          {inst.tunings.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {!compact && (
        <>
          <fieldset className="field">
            <legend className="field__label">Accidentals</legend>
            <div className="seg" role="radiogroup">
              {(['flats', 'sharps'] as const).map((a) => (
                <button key={a} role="radio" aria-checked={state.accidentals === a} className="seg__item" onClick={() => dispatch({ type: 'set', patch: { accidentals: a } })}>
                  {a === 'flats' ? 'Flats (B♭, E♭)' : 'Sharps (A♯, D♯)'}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span className="field__label">Frets shown</span>
            <select className="select" value={state.frets} onChange={(e) => dispatch({ type: 'set', patch: { frets: Number(e.target.value) } })}>
              {[12, 15, 17, 19, 21, 24].filter((n) => n <= inst.maxFrets).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="field field--check">
            <input type="checkbox" checked={state.leftHanded} onChange={(e) => dispatch({ type: 'set', patch: { leftHanded: e.target.checked } })} />
            <span>
              Left-handed neck
              <span className="field__hint">Mirrors the neck so it matches a left-handed instrument: the nut on the right, or the lowest string on the right when upright.</span>
            </span>
          </label>
        </>
      )}
    </div>
  );
}

function SettingsSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    const close = () => onClose();
    d.addEventListener('close', close);
    return () => d.removeEventListener('close', close);
  }, [onClose]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="settings-h"
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="sheet__inner">
        <div className="sheet__head">
          <h2 id="settings-h" className="panel-title">Settings</h2>
          <button className="icon-btn" aria-label="Close settings" onClick={() => ref.current?.close()}>
            <IconClose />
          </button>
        </div>
        <InstrumentFields />
      </div>
    </dialog>
  );
}
