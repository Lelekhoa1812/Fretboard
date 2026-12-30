'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID, openTuning } from '@/lib/theory/instruments';
import { TuneButton } from '../TuneButton';
import { OPEN_EVENT, clearIncoming, readIncoming, takeIncoming, type Incoming, type Score } from '@/lib/playground/score';
import { instrumentPatch, useWorkbench } from '../state';
import { LearnMode, type Open } from './LearnMode';
import { PlayMode } from './PlayMode';
import { Studio } from './Studio';
import { keepOpen, openedPiece, starterByTitle } from '@/lib/playground/resume';
import { pieceOn } from '@/lib/playground/pieces';

export type PgTab = 'play' | 'learn' | 'studio';
/** Opens the Playground on one of its tabs, from elsewhere in the app (the welcome's doors). */
export const PG_TAB_EVENT = 'fretboard:playground-tab';
export function openPlaygroundTab(t: PgTab) {
  try {
    localStorage.setItem('fretboard.playground.tab', t);
  } catch {
    /* not kept */
  }
  window.dispatchEvent(new CustomEvent(PG_TAB_EVENT, { detail: t }));
}
const TAB_KEY = 'fretboard.playground.tab';
const INST_KEY = 'fretboard.playground.instrument';
const TABS: [PgTab, string, string][] = [
  ['play', 'Play', 'Pick an instrument and play it'],
  ['learn', 'Learn a piece', 'Follow a piece note by note'],
  ['studio', 'Write and record', 'Tracks, recording and files'],
];

/**
 * The Playground, in three jobs: Play an instrument now, Learn a piece, or Write and record.
 * Its row of instruments sets the app's one instrument, the same one the top bar, the fretboard
 * and the coach use: choosing it here or there is the same choice.
 */
export function Playground() {
  const { state, dispatch } = useWorkbench();
  const [tab, setTabState] = useState<PgTab>('play');
  const instrument: string = state.instrument;
  const current = useRef(state);
  current.current = state;
  const [learnOpen, setLearnOpenState] = useState<Open | null>(null);
  // The open piece is remembered, so a returning visit finds it still open.
  const setLearnOpen = useCallback((o: Open | null) => {
    setLearnOpenState(o);
    keepOpen(o?.original.title ?? null);
  }, []);
  const [studioIn, setStudioIn] = useState<{ score: Score; n: number } | null>(null);

  const setTab = useCallback((t: PgTab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* not kept */
    }
  }, []);
  const setInstrument = useCallback(
    (id: string) => {
      if (INSTRUMENT_BY_ID.has(id as never)) dispatch({ type: 'set', patch: instrumentPatch(current.current, id as never) });
    },
    [dispatch],
  );

  // A piece sent from a coach card or a piece button opens in Learn, on its instrument.
  const receive = useCallback(
    ({ score: s, instrument: wanted, movements }: Incoming) => {
      const own = s.tracks.map((t) => t.instrument).filter((id) => INSTRUMENT_BY_ID.has(id as never));
      const cur = current.current.instrument;
      if (wanted && INSTRUMENT_BY_ID.has(wanted as never)) setInstrument(wanted);
      else if (own.length && !own.includes(cur)) setInstrument(own[0]);
      setLearnOpen({ original: s, movements });
      setTab('learn');
    },
    [setTab, setInstrument, setLearnOpen],
  );
  useEffect(() => {
    try {
      const t = localStorage.getItem(TAB_KEY) as PgTab | null;
      if (t && TABS.some(([id]) => id === t)) setTabState(t);
      // The Playground once kept an instrument of its own; there is only the app's now.
      localStorage.removeItem(INST_KEY);
    } catch {
      /* nothing kept */
    }
    const got = takeIncoming();
    if (got) receive(got);
    else {
      // Nothing sent: reopen the piece left open last time, as this instrument plays it.
      const again = openedPiece(current.current.instrument);
      if (again) setLearnOpenState({ original: again });
    }
    const on = (e: Event) => {
      const got = readIncoming((e as CustomEvent).detail);
      clearIncoming();
      if (got) receive(got);
    };
    window.addEventListener(OPEN_EVENT, on);
    const onTab = (e: Event) => {
      const t = (e as CustomEvent).detail as PgTab;
      if (TABS.some(([id]) => id === t)) setTabState(t);
    };
    window.addEventListener(PG_TAB_EVENT, onTab);
    return () => {
      window.removeEventListener(OPEN_EVENT, on);
      window.removeEventListener(PG_TAB_EVENT, onTab);
    };
  }, [receive]);

  // A starter piece follows the instrument: changing it in the top bar gives that instrument's version.
  useEffect(() => {
    setLearnOpenState((o) => {
      const starter = o && !o.movements ? starterByTitle(o.original.title) : undefined;
      if (!o || !starter) return o;
      const score = pieceOn(starter, instrument).score;
      if (score.title === o.original.title && score.notes.length === o.original.notes.length) return o;
      keepOpen(score.title);
      return { original: score };
    });
  }, [instrument]);

  // The chosen instrument stays in sight in the row of instruments (it scrolls on a phone).
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const r = row.current;
    const el = r?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (r && el && (el.offsetLeft < r.scrollLeft || el.offsetLeft + el.offsetWidth > r.scrollLeft + r.clientWidth)) r.scrollTo({ left: el.offsetLeft - (r.clientWidth - el.offsetWidth) / 2 });
  }, [instrument, tab]);

  const inst = INSTRUMENT_BY_ID.get(instrument as never) ?? INSTRUMENTS[0];
  const tuning = openTuning(inst.id, state.tuning).id;

  return (
    <section id="playground" className="pg" aria-label="Playground">
      <div className="pg__tabs" role="tablist" aria-label="What to do">
        {TABS.map(([id, label, sub]) => (
          <button key={id} role="tab" id={`pg-tab-${id}`} aria-selected={tab === id} aria-controls="pg-panel" className="pg__tab" onClick={() => setTab(id)}>
            <span className="pg__tabname">{label}</span>
            <span className="pg__tabsub">{sub}</span>
          </button>
        ))}
      </div>

      {/* Trying instruments is what Play is for, so only Play has the row; elsewhere the top bar's instrument menu is the one control. */}
      {tab === 'play' && (
        <div ref={row} className="pg__insts" role="radiogroup" aria-label="Instrument">
          {INSTRUMENTS.map((x) => (
            <button key={x.id} role="radio" aria-checked={x.id === instrument} className="pg__inst" onClick={() => setInstrument(x.id)}>
              {x.name}
            </button>
          ))}
        </div>
      )}

      <div className="pg__tune">
        <TuneButton className="btn btn--ghost btn--sm" />
      </div>

      <div id="pg-panel" role="tabpanel" aria-labelledby={`pg-tab-${tab}`}>
        {tab === 'play' && <PlayMode key={`${instrument}:${tuning}`} instrument={instrument} tuning={tuning} onKeep={(s) => {
          setStudioIn({ score: s, n: Date.now() });
          setTab('studio');
        }} />}
        {tab === 'learn' && <LearnMode instrument={instrument} open={learnOpen} setOpen={setLearnOpen} />}
        {tab === 'studio' && <Studio incoming={studioIn} onTaken={() => setStudioIn(null)} />}
      </div>
    </section>
  );
}
