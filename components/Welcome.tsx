'use client';

import { useEffect, useRef } from 'react';
import { INSTRUMENTS } from '@/lib/theory/instruments';
import { instrumentPatch, useWorkbench } from './state';

export type Door = 'play' | 'learn' | 'basics';

const DOORS: [Door, string, string][] = [
  ['play', 'Play it now', 'On screen, or with your computer keys'],
  ['learn', 'Learn a piece', 'Note by note: the music waits for you'],
  ['basics', 'Learn the basics', 'Short lessons for your level'],
];

/**
 * The first thing a new visitor sees: which instrument they play, then where to start. Each door
 * is a whole section of the app, so after this the sections explain themselves.
 */
export function Welcome({ onDoor, onClose }: { onDoor: (d: Door) => void; onClose: () => void }) {
  const { state, dispatch } = useWorkbench();
  // The chosen instrument stays in sight in the row (it scrolls on a phone).
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const r = row.current;
    const el = r?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (r && el && (el.offsetLeft < r.scrollLeft || el.offsetLeft + el.offsetWidth > r.scrollLeft + r.clientWidth)) r.scrollTo({ left: el.offsetLeft - (r.clientWidth - el.offsetWidth) / 2 });
  }, [state.instrument]);
  return (
    <section className="welcome" aria-labelledby="welcome-h">
      <h2 id="welcome-h" className="welcome__h">
        What do you play?
      </h2>
      <p className="welcome__lead">Everything here follows your instrument: the neck, the pieces and the coach. You can change it at any time.</p>
      <div ref={row} className="pg__insts welcome__insts" role="radiogroup" aria-label="Your instrument">
        {INSTRUMENTS.map((x) => (
          <button key={x.id} role="radio" aria-checked={x.id === state.instrument} className="pg__inst" onClick={() => dispatch({ type: 'set', patch: instrumentPatch(state, x.id) })}>
            {x.name}
          </button>
        ))}
      </div>
      <div className="welcome__doors">
        {DOORS.map(([id, name, sub]) => (
          <button key={id} className="pg__tab welcome__door" onClick={() => onDoor(id)}>
            <span className="pg__tabname">{name}</span>
            <span className="pg__tabsub">{sub}</span>
          </button>
        ))}
      </div>
      <button className="link welcome__skip" onClick={onClose}>
        Just explore the fretboard
      </button>
    </section>
  );
}
