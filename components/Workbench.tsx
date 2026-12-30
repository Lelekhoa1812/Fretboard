'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { VOICES, VOICE_BY_ID, type VoiceFamily } from '@/lib/audio/voices';
import { loadVoice, setVoice, tuneTo } from '@/lib/audio/synth';
import { useInstall, useOffline } from '@/lib/pwa';

const FAMILIES: [VoiceFamily, string][] = [
  ['plucked', 'Plucked strings'],
  ['keys', 'Keyboards'],
  ['bowed', 'Bowed strings'],
  ['wind', 'Wind and brass'],
  ['percussion', 'Tuned percussion'],
];
import { markActive, tickEngagement } from '@/lib/progress/store';
import { CoachPanel } from './coach/CoachPanel';
import { Explorer } from './explore/Explorer';
import { ListenPanel } from './listen/ListenPanel';
import { PracticePanel } from './practice/PracticePanel';
import { IconCalendar, IconClose, IconCoach, IconKeys, IconMoon, IconNeck, IconSettings, IconSun, IconWave } from './icons';
import { Playground, openPlaygroundTab } from './playground/Playground';
import { keepMain, openedPiece, readMain } from '@/lib/playground/resume';
import { readOpenLesson } from '@/lib/lessons/current';
import { Welcome, type Door } from './Welcome';
import { OPEN_EVENT } from '@/lib/playground/score';
import { MetronomeButton } from './Metronome';
import { OwnTuning, TuningSelect } from './TuningFields';
import { ShellProvider } from './shell';
import { getTuning, hasStrings } from '@/lib/theory/instruments';
import { readShare } from '@/lib/share';
import { useArrowKeys } from './useArrowKeys';
import { WorkbenchProvider, instrumentPatch, useWorkbench } from './state';

type Tab = 'explore' | 'playground' | 'coach' | 'listen' | 'practice';
type Side = 'coach' | 'listen' | 'practice';
const SIDE_TABS: { id: Side; label: string; Icon: typeof IconCoach }[] = [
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

const WELCOME_KEY = 'fretboard.welcomed';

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

/**
 * Moves keyboard focus to where a choice led, once it is on screen: the control that was pressed
 * (a welcome path, Carry on) disappears, and focus left on the page body loses a keyboard or
 * screen-reader user's place.
 */
function focusSoon(selector: string, tries = 10) {
  requestAnimationFrame(() => {
    // The last match: a chat can hold several lesson cards, and the live one is the latest.
    const el = [...document.querySelectorAll<HTMLElement>(selector)].pop();
    if (el && el.offsetParent !== null) {
      if (!el.matches('button, a[href], input, select, textarea, [tabindex]')) el.setAttribute('tabindex', '-1');
      el.focus();
    } else if (tries > 0) focusSoon(selector, tries - 1);
  });
}

function Shell() {
  const wide = useWide();
  useArrowKeys();
  const [tab, setTab] = useState<Tab>('explore');
  const [side, setSide] = useState<Side>('coach');
  // The wide layout's main column: the fretboard explorer or the Playground.
  const [mainView, setMainView] = useState<'explore' | 'playground'>('explore');
  const [heard, setHeard] = useState<string | undefined>();
  const [prefill, setPrefill] = useState<{ text: string; n: number; send?: boolean } | undefined>();
  const [settings, setSettings] = useState<null | 'open' | 'tuning'>(null);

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

  // Every sound in the app plays on the chosen voice; its samples load on the first touch.
  const { state: ws } = useWorkbench();
  const voice = ws.sound === 'auto' ? INSTRUMENT_BY_ID.get(ws.instrument)?.voice ?? 'guitar-acoustic' : ws.sound;
  useEffect(() => {
    setVoice(voice);
    const warm = () => void loadVoice(voice);
    window.addEventListener('pointerdown', warm, { once: true });
    return () => window.removeEventListener('pointerdown', warm);
  }, [voice]);

  useEffect(() => tuneTo(ws.a4), [ws.a4]);
  useOffline(voice);

  const [seenPlayground, setSeenPlayground] = useState(false);
  // Opening a score from a card switches to the Playground (it reads the score when it mounts).
  useEffect(() => {
    const on = () => {
      if (window.matchMedia('(min-width: 1024px)').matches) setMainView('playground');
      else setTab('playground');
      setSeenPlayground(true);
    };
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
  useEffect(() => {
    if (tab === 'playground' || mainView === 'playground') setSeenPlayground(true);
  }, [tab, mainView]);
  const active: Tab = wide ? (tab === 'explore' || tab === 'playground' ? side : tab) : tab;
  const main: 'explore' | 'playground' = wide ? mainView : tab === 'playground' ? 'playground' : 'explore';

  // A returning visit opens where the learner left off: the Fretboard or the Playground (which
  // reopens its tab and the piece left open). Landing on the Fretboard with a piece still open
  // offers one way back to it.
  // A piece left open in the Playground comes first; otherwise a lesson left part-way in the coach.
  const [carryOn, setCarryOn] = useState<{ kind: 'piece' | 'lesson'; title: string } | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    // A shared link opens on the neck, wherever the last visit ended (the state provider has not yet cleared the address).
    const m = sharedLink() ? null : readMain();
    if (m === 'playground') {
      setMainView('playground');
      setTab('playground');
    } else {
      // No stored place means the learner never left the Fretboard, which is where it starts.
      const piece = openedPiece(ws.instrument)?.title;
      const lesson = readOpenLesson();
      setCarryOn(piece ? { kind: 'piece', title: piece } : lesson ? { kind: 'lesson', title: `${lesson.title}, step ${lesson.step + 1} of ${lesson.steps}` } : null);
    }
    // Read once, at landing: the instrument then is the one the piece is offered on.
  }, []);
  useEffect(() => {
    // The first pass is the default 'explore', before the stored place has been applied.
    if (!restored.current) {
      restored.current = true;
      return;
    }
    keepMain(main);
    if (main !== 'explore') setCarryOn(null);
  }, [main]);
  const closeSettings = useCallback(() => setSettings(null), []);
  const openPanel = useCallback(
    (t: Side) => {
      setSide(t);
      setTab(t);
    },
    [],
  );
  const openLesson = useCallback(() => {
    openPanel('coach');
    focusSoon('#panel-coach .lesson .lesson__steptitle');
  }, [openPanel]);
  const askForPlan = useCallback(() => {
    openPanel('coach');
    setPrefill((p) => ({ text: 'Make me a one-week practice plan, about 20 minutes a day, for ', n: (p?.n ?? 0) + 1 }));
  }, [openPanel]);
  // A request the learner has already made in full (Teach me) goes straight to the coach.
  const askCoach = useCallback(
    (text: string) => {
      openPanel('coach');
      setPrefill((p) => ({ text, n: (p?.n ?? 0) + 1, send: true }));
    },
    [openPanel],
  );

  // The Tune button on an instrument screen leads to the tuner in the Listen panel.
  const [tunerAsk, setTunerAsk] = useState(0);
  const openTuner = useCallback(() => {
    openPanel('listen');
    setTunerAsk((n) => n + 1);
    focusSoon('#panel-listen .panel-title');
  }, [openPanel]);

  // Anything that changes the neck from a side panel must bring the neck into view on phones,
  // with a way straight back to the panel that sent it (its text is out of sight there).
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [cameFrom, setCameFrom] = useState<Side | null>(null);
  const showNeck = useCallback(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      const t = tabRef.current;
      if (t === 'coach' || t === 'listen' || t === 'practice') setCameFrom(t);
      setTab('explore');
    } else setMainView('explore');
  }, []);
  // Going to another section is answer enough to the welcome: it does not come back.
  const leftWelcome = useRef(false);
  const navTo = useCallback((t: Tab) => {
    setCameFrom(null);
    setTab(t);
    if (t !== 'explore') leftWelcome.current = true;
  }, []);
  const onHeard = useCallback((h: string | undefined) => setHeard(h), []);

  // A first visit opens on the welcome: which instrument, then where to start.
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    try {
      setWelcome(!localStorage.getItem(WELCOME_KEY) && !sharedLink());
    } catch {
      /* storage off: no welcome rather than one on every visit */
    }
  }, []);
  useEffect(() => {
    if (welcome && (leftWelcome.current || (wide && mainView !== 'explore'))) {
      setWelcome(false);
      try {
        localStorage.setItem(WELCOME_KEY, '1');
      } catch {
        /* not kept */
      }
    }
  }, [welcome, tab, mainView, wide]);
  const closeWelcome = useCallback(() => {
    setWelcome(false);
    try {
      localStorage.setItem(WELCOME_KEY, '1');
    } catch {
      /* not kept */
    }
  }, []);
  const exploreNow = useCallback(() => {
    closeWelcome();
    focusSoon('#main-explore [aria-pressed="true"]');
  }, [closeWelcome]);
  const door = useCallback(
    (d: Door) => {
      closeWelcome();
      if (d === 'basics') {
        openPanel('practice');
        focusSoon('#panel-practice .panel-title');
        return;
      }
      openPlaygroundTab(d);
      focusSoon(`#pg-tab-${d}`);
      setSeenPlayground(true);
      if (window.matchMedia('(min-width: 1024px)').matches) setMainView('playground');
      else setTab('playground');
    },
    [closeWelcome, openPanel],
  );

  return (
    <ShellProvider showNeck={showNeck} openTuner={openTuner}>
    <div className="app" data-wide={wide || undefined}>
      <a className="skip" href="#main">Skip to the fretboard</a>
      <Header onSettings={(at) => setSettings(at ?? 'open')} calm={welcome} />
      <div className="app__body">
        <main id="main" className={welcome ? 'app__main app__main--welcome' : 'app__main'} hidden={!wide && tab !== 'explore' && tab !== 'playground'}>
          {welcome && main === 'explore' && <Welcome onDoor={door} onClose={exploreNow} />}
          {!welcome && carryOn && main === 'explore' && (
            <div className="carryon">
              <button
                className="btn btn--primary btn--sm"
                onClick={() => {
                  if (carryOn.kind === 'lesson') {
                    setCarryOn(null);
                    openLesson();
                    return;
                  }
                  openPlaygroundTab('learn');
                  focusSoon('#pg-tab-learn');
                  setSeenPlayground(true);
                  if (wide) setMainView('playground');
                  else setTab('playground');
                }}
              >
                Carry on with {carryOn.title}
              </button>
            </div>
          )}
          {/* While the welcome waits for an answer there is nothing to switch between. */}
          {wide && !welcome && (
            <div className="maintabs seg" role="tablist" aria-label="Main area">
              {(
                [
                  ['explore', 'Fretboard'],
                  ['playground', 'Playground'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} role="tab" id={`main-tab-${id}`} aria-controls={`main-${id}`} aria-selected={mainView === id} className="seg__item" onClick={() => setMainView(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {/* Until the welcome is answered it is the one thing to do, so the explorer waits behind it. */}
          <div id="main-explore" role={wide ? 'tabpanel' : undefined} aria-labelledby={wide ? 'main-tab-explore' : undefined} hidden={main !== 'explore' || welcome}>
            <Explorer />
          </div>
          {/* Mounted on first visit, then kept so a score and its playback survive switching away. */}
          {(main === 'playground' || seenPlayground) && (
            <div id="main-playground" role={wide ? 'tabpanel' : undefined} aria-labelledby={wide ? 'main-tab-playground' : undefined} hidden={main !== 'playground'}>
              <Playground />
            </div>
          )}
        </main>
        <aside className="app__side" aria-label="Coach, listening and practice" hidden={!wide && (tab === 'explore' || tab === 'playground')}>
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
              {id === 'coach' && <CoachPanel heard={heard} prefill={prefill} calm={welcome} />}
              {id === 'listen' && <ListenPanel onHeard={onHeard} visible={active === 'listen'} tunerAsk={tunerAsk} />}
              {id === 'practice' && <PracticePanel onAskCoach={askForPlan} onAsk={askCoach} onOpenLesson={openLesson} />}
            </div>
          ))}
        </aside>
      </div>
      {!wide && cameFrom && tab === 'explore' && (
        <div className="backbar">
          <button className="btn btn--secondary btn--sm" onClick={() => navTo(cameFrom)}>
            Back to {cameFrom === 'coach' ? 'the coach' : SIDE_TABS.find((x) => x.id === cameFrom)?.label}
          </button>
        </div>
      )}
      {!wide && <BottomNav tab={tab} setTab={navTo} />}
      {settings && <SettingsSheet at={settings} onClose={closeSettings} />}
    </div>
    </ShellProvider>
  );
}

function BottomNav({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const items: { id: Tab; label: string; Icon: typeof IconCoach }[] = [{ id: 'explore', label: 'Fretboard', Icon: IconNeck }, { id: 'playground', label: 'Playground', Icon: IconKeys }, ...SIDE_TABS];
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

function Header({ onSettings, calm }: { onSettings: (at?: 'tuning') => void; calm?: boolean }) {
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
        {/* The welcome asks for the instrument; the top bar's menu joins once it is answered. */}
        {!calm && <InstrumentFields compact onMakeTuning={() => onSettings('tuning')} />}
        <MetronomeButton />
        <button className="icon-btn topbar__settings" aria-label="Settings" onClick={() => onSettings()}>
          <IconSettings />
        </button>
        <button
          className="icon-btn topbar__theme"
          aria-label={dark ? 'Use light theme' : 'Use dark theme'}
          onClick={() => dispatch({ type: 'set', patch: { theme: dark ? 'light' : 'dark' } })}
        >
          {dark ? <IconSun /> : <IconMoon />}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {inst.name}, {getTuning(state.instrument, state.tuning).name}
      </span>
    </header>
  );
}

function InstrumentFields({ compact = false, ownTuning, onMakeTuning }: { compact?: boolean; ownTuning?: boolean; onMakeTuning?: () => void }) {
  const { state, dispatch } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  return (
    <div className={compact ? 'instfields instfields--compact' : 'instfields'}>
      {/* The top bar always shows the instrument, so Settings does not repeat it. */}
      {compact && <label className="field">
        <span className="field__label">Instrument</span>
        <select
          className="select"
          value={state.instrument}
          onChange={(e) => dispatch({ type: 'set', patch: instrumentPatch(state, e.target.value as typeof state.instrument) })}
        >
          {INSTRUMENTS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </label>}
      {/* On a phone the top bar has room for the instrument only, so the tuning lives in Settings there. */}
      <TuningSelect className={compact ? 'field' : 'field field--phone-only'} onMakeOwn={compact ? onMakeTuning : undefined} />
      {!compact && (
        <>
          <label className="field">
            <span className="field__label">Sound</span>
            <select className="select" value={state.sound} onChange={(e) => dispatch({ type: 'set', patch: { sound: e.target.value } })}>
              <option value="auto">Match the instrument ({VOICE_BY_ID.get(inst.voice)?.name})</option>
              {FAMILIES.map(([fam, label]) => (
                <optgroup key={fam} label={label}>
                  {VOICES.filter((v) => v.family === fam).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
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
          <fieldset className="field">
            <legend className="field__label">Label notes with</legend>
            <div className="seg" role="radiogroup">
              {(['notes', 'intervals'] as const).map((l) => (
                <button key={l} role="radio" aria-checked={state.labels === l} className="seg__item" onClick={() => dispatch({ type: 'set', patch: { labels: l } })}>
                  {l === 'notes' ? 'Names (C, E, G)' : 'Degrees (1, 3, 5)'}
                </button>
              ))}
            </div>
          </fieldset>
          {inst.maxFrets > 0 && <label className="field">
            <span className="field__label">{inst.family === 'bowed' ? 'Semitones shown' : 'Frets shown'}</span>
            <select className="select" value={state.frets} onChange={(e) => dispatch({ type: 'set', patch: { frets: Number(e.target.value) } })}>
              {[12, 15, 17, 19, 21, 24].filter((n) => n <= inst.maxFrets).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>}
          {hasStrings(state.instrument) && <OwnTuning key={state.instrument} open={ownTuning} />}
          <fieldset className="field">
            <legend className="field__label">Theme</legend>
            <div className="seg" role="radiogroup" aria-label="Theme">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button key={t} role="radio" aria-checked={state.theme === t} className="seg__item" onClick={() => dispatch({ type: 'set', patch: { theme: t } })}>
                  {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </fieldset>
          {hasStrings(state.instrument) && <label className="field field--check">
            <input type="checkbox" checked={state.leftHanded} onChange={(e) => dispatch({ type: 'set', patch: { leftHanded: e.target.checked } })} />
            <span>
              Left-handed neck
              <span className="field__hint">Mirrors the neck so it matches a left-handed instrument: the nut on the right, or the lowest string on the right when upright.</span>
            </span>
          </label>}
        </>
      )}
    </div>
  );
}

/** A link that opens something on the neck, read before the state provider clears it from the address. */
let shared: boolean | undefined;
const sharedLink = () => (shared ??= readShare(window.location.search) !== null);

function InstallNote() {
  const { way, install } = useInstall();
  if (way === 'none') return null;
  return (
    <div className="field install">
      <span className="field__label">On this device</span>
      {way === 'button' && (
        <button className="btn btn--secondary btn--sm" onClick={() => void install()}>
          Install Fretboard
        </button>
      )}
      <span className="field__hint">
        {way === 'button'
          ? 'Opens from its own icon. Everything but the coach and song search works without a connection.'
          : way === 'ios'
            ? 'To install, open the Share menu and choose Add to Home Screen. Everything but the coach and song search then works without a connection.'
            : 'Installed. Everything but the coach and song search works without a connection.'}
      </span>
    </div>
  );
}

function SettingsSheet({ at, onClose }: { at: 'open' | 'tuning'; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (at === 'tuning') focusSoon('#own-tuning select');
  }, [at]);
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
        <InstrumentFields ownTuning={at === 'tuning'} />
        <InstallNote />
      </div>
    </dialog>
  );
}
