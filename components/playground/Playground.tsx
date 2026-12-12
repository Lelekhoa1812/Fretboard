'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { INCOMING_KEY, OPEN_EVENT, readIncoming, type Score } from '@/lib/playground/score';
import { useWorkbench } from '../state';
import { LearnMode, type Open } from './LearnMode';
import { PlayMode } from './PlayMode';
import { Studio } from './Studio';

type PgTab = 'play' | 'learn' | 'studio';
const TAB_KEY = 'fretboard.playground.tab';
const INST_KEY = 'fretboard.playground.instrument';
const TABS: [PgTab, string, string][] = [
  ['play', 'Play', 'Pick an instrument and play it'],
  ['learn', 'Learn a piece', 'Follow a piece note by note'],
  ['studio', 'Write and record', 'Tracks, recording and files'],
];

/**
 * The Playground, in three jobs: Play an instrument now, Learn a piece, or Write and record.
 * Play and Learn share one instrument, picked once (it starts as the app's instrument).
 */
export function Playground() {
  const { state } = useWorkbench();
  const [tab, setTabState] = useState<PgTab>('play');
  const [instrument, setInstrumentState] = useState<string>(state.instrument);
  const [learnOpen, setLearnOpen] = useState<Open | null>(null);
  const [studioIn, setStudioIn] = useState<{ score: Score; n: number } | null>(null);

  const setTab = useCallback((t: PgTab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* not kept */
    }
  }, []);
  const setInstrument = useCallback((id: string) => {
    setInstrumentState(id);
    try {
      localStorage.setItem(INST_KEY, id);
    } catch {
      /* not kept */
    }
  }, []);

  // A piece sent from a coach card or a piece button opens in Learn, on its instrument.
  const receive = useCallback(
    (s: Score, wanted?: string) => {
      const own = s.tracks.map((t) => t.instrument).filter((id) => INSTRUMENT_BY_ID.has(id as never));
      if (wanted && INSTRUMENT_BY_ID.has(wanted as never)) setInstrument(wanted);
      else setInstrumentState((cur) => (own.includes(cur) || !own.length ? cur : own[0]));
      setLearnOpen({ original: s });
      setTab('learn');
    },
    [setTab, setInstrument],
  );
  useEffect(() => {
    try {
      const t = localStorage.getItem(TAB_KEY) as PgTab | null;
      if (t && TABS.some(([id]) => id === t)) setTabState(t);
      const i = localStorage.getItem(INST_KEY);
      if (i && INSTRUMENT_BY_ID.has(i as never)) setInstrumentState(i);
      const raw = sessionStorage.getItem(INCOMING_KEY);
      if (raw) {
        sessionStorage.removeItem(INCOMING_KEY);
        const got = readIncoming(JSON.parse(raw));
        if (got) receive(got.score, got.instrument);
      }
    } catch {
      /* nothing kept */
    }
    const on = (e: Event) => {
      const got = readIncoming((e as CustomEvent).detail);
      try {
        sessionStorage.removeItem(INCOMING_KEY);
      } catch {
        /* nothing */
      }
      if (got) receive(got.score, got.instrument);
    };
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, [receive]);

  // The chosen instrument stays in sight in the row of instruments (it scrolls on a phone).
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const r = row.current;
    const el = r?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (r && el && (el.offsetLeft < r.scrollLeft || el.offsetLeft + el.offsetWidth > r.scrollLeft + r.clientWidth)) r.scrollTo({ left: el.offsetLeft - (r.clientWidth - el.offsetWidth) / 2 });
  }, [instrument, tab]);

  const inst = INSTRUMENT_BY_ID.get(instrument as never) ?? INSTRUMENTS[0];
  const tuning = instrument === state.instrument ? state.tuning : inst.tunings[0].id;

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

      {tab !== 'studio' && (
        <div ref={row} className="pg__insts" role="radiogroup" aria-label="Instrument">
          {INSTRUMENTS.map((x) => (
            <button key={x.id} role="radio" aria-checked={x.id === instrument} className="pg__inst" onClick={() => setInstrument(x.id)}>
              {x.name}
            </button>
          ))}
        </div>
      )}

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
