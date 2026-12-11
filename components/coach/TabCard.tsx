'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { click, now, stopAll, strum } from '@/lib/audio/synth';
import type { Tab, TabEvent } from '@/lib/music/tab';
import { typeset } from '../Typeset';
import { IconPlay, IconStop } from '../icons';

export interface TabInput {
  title: string;
  composer?: string;
  section?: string;
  kind: 'fingerstyle' | 'melody' | 'chord-melody' | 'pasted';
  source?: string;
  level: string;
  bpm: number;
  key?: string;
}
export interface TabOutput {
  tab: Tab;
  capo: number;
  chords: string[];
  strings: string[];
  text: string;
  pattern: { id: string; name: string; how: string } | null;
  notes: string[];
  fromMemory: boolean;
}

const ROW = 13; // px between strings
const PAD_X = 10;
const TOP = 20; // room for the chord name
const LEVEL_NEXT: Record<string, string> = { beginner: 'intermediate', intermediate: 'advanced', advanced: 'expert' };
const KIND_LABEL: Record<TabInput['kind'], string> = { fingerstyle: 'Fingerstyle', melody: 'Melody', 'chord-melody': 'Chord melody', pasted: 'Your tab' };

let stopOther: (() => void) | null = null;

/**
 * Tab the app worked out, drawn bar by bar with picking-hand fingers, that
 * plays at any speed and loops any bars, with the note playing highlighted.
 */
export function TabCard({ input, output, onSend, interactive }: { input: TabInput; output: TabOutput; onSend: (t: string) => void; interactive: boolean }) {
  const { tab, strings } = output;
  const n = strings.length;
  const beatsPerBar = tab.meter[0] === 12 ? 4 : tab.meter[0] === 6 ? 2 : tab.meter[0];
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(input.level === 'beginner' ? 60 : 80);
  const [countIn, setCountIn] = useState(true);
  const [loop, setLoop] = useState<[number, number] | null>(null);
  const [cur, setCur] = useState<number | null>(null);
  const timer = useRef<number | null>(null);

  const bars = useMemo(() => {
    const out: TabEvent[][] = Array.from({ length: tab.bars }, () => []);
    tab.events.forEach((e) => out[Math.min(e.bar, tab.bars - 1)]?.push(e));
    return out;
  }, [tab]);
  const index = useMemo(() => new Map(tab.events.map((e, i) => [e, i])), [tab]);
  // Space by the shortest gap between notes, so quarter-note melodies stay compact and fast picking stays legible.
  const perBeat = useMemo(() => {
    let gap = 1;
    for (let i = 1; i < tab.events.length; i++) {
      const d = tab.events[i].at - tab.events[i - 1].at;
      if (d > 0.01) gap = Math.min(gap, d);
    }
    return Math.max(26, Math.ceil(17 / gap));
  }, [tab]);

  const stop = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stopAll();
    setPlaying(false);
    setCur(null);
  };
  useEffect(() => () => { if (timer.current !== null) window.clearInterval(timer.current); }, []);

  const start = () => {
    stopOther?.();
    stopOther = stop;
    const spb = 60 / ((input.bpm * speed) / 100);
    const [a, b] = loop ?? [0, tab.bars - 1];
    const events = tab.events.filter((e) => e.bar >= a && e.bar <= b);
    if (!events.length) return;
    const offset = a * beatsPerBar;
    const length = (b - a + 1) * beatsPerBar;
    const lead = countIn ? beatsPerBar : 0;
    const t0 = now() + 0.1;
    if (countIn) for (let k = 0; k < beatsPerBar; k++) click(t0 + k * spb, k === 0);
    // A short look-ahead scheduler: it keeps time on the audio clock and lets the loop run until stopped.
    let pass = 0;
    let k = 0;
    const startOf = (p: number, e: TabEvent) => t0 + (lead + p * length + (e.at - offset)) * spb;
    const tick = () => {
      const horizon = now() + 0.35;
      for (;;) {
        if (k >= events.length) {
          if (!loop) break;
          pass++;
          k = 0;
        }
        const e = events[k];
        const at = startOf(pass, e);
        if (at > horizon) break;
        const ring = input.kind === 'melody' || input.kind === 'chord-melody' ? e.dur * spb * 1.1 + 0.05 : undefined;
        strum(e.notes.map((x) => x.midi), { when: at, gapMs: e.notes.length > 1 ? 12 : 0, duration: ring, gain: 0.8 });
        k++;
      }
      // Highlight the latest event that has started.
      const t = now();
      let shown: number | null = null;
      const p = Math.max(0, Math.floor((t - t0 - lead * spb) / (length * spb)));
      for (const e of events) if (startOf(loop ? p : 0, e) <= t) shown = index.get(e) ?? null;
      setCur(t < t0 + lead * spb ? null : shown);
      const end = startOf(0, events.at(-1)!) + events.at(-1)!.dur * spb + 0.4;
      if (!loop && t > end) stop();
    };
    tick();
    timer.current = window.setInterval(tick, 50);
    setPlaying(true);
  };

  const hear = (e: TabEvent) => strum(e.notes.map((x) => x.midi), { gapMs: e.notes.length > 1 ? 12 : 0 });

  const pickBar = (i: number) => {
    if (playing) stop();
    if (!loop) setLoop([i, i]);
    else if (i >= loop[0] && i <= loop[1]) setLoop(null);
    else setLoop([Math.min(loop[0], i), Math.max(loop[1], i)]);
  };

  const hasFingers = tab.events.some((e) => e.notes.some((x) => x.finger));
  const height = TOP + (n - 1) * ROW + (hasFingers ? 26 : 12);
  const label = (sym: string) => parseChordSymbol(sym)?.label ?? sym;

  return (
    <section className="tabc" aria-label={`Tab: ${input.title}`}>
      <header className="tabc__head">
        <h3 className="tabc__title">{typeset(input.title)}</h3>
        <p className="tabc__meta">
          {[KIND_LABEL[input.kind], input.section, input.composer, input.key && `key of ${parseChordSymbol(input.key)?.label ?? input.key}`, `${tab.meter.join('/')}`, `${input.bpm} bpm`].filter(Boolean).join(' · ')}
        </p>
        {output.fromMemory && <p className="tabc__unverified">From the coach’s memory, not checked against a source</p>}
        {input.kind === 'fingerstyle' && input.source !== 'user-supplied' && (
          <p className="tabc__meta">An accompaniment built from the chords. The melody is in the published sheet music; paste a tab you have and the coach will make it playable.</p>
        )}
      </header>

      {(output.capo > 0 || output.notes.length > 0 || output.pattern) && (
        <ul className="tabc__notes">
          {output.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
          {output.pattern && (
            <li>
              <strong>{output.pattern.name}.</strong> {typeset(output.pattern.how)}
            </li>
          )}
        </ul>
      )}

      <div className="tabc__bars" role="group" aria-label="Tab, bar by bar. Select a bar number to loop it.">
        {bars.map((evs, i) => {
          const w = PAD_X * 2 + beatsPerBar * perBeat;
          const chordAt = evs.filter((e, j) => e.chord && (j === 0 || evs[j - 1].chord !== e.chord));
          const inLoop = loop && i >= loop[0] && i <= loop[1];
          return (
            <figure key={i} className={`tabc__bar ${inLoop ? 'is-loop' : ''}`}>
              <button className="tabc__barno" onClick={() => pickBar(i)} aria-pressed={!!inLoop} aria-label={`Bar ${i + 1}${inLoop ? ', looping' : ', loop this bar'}`}>
                {i + 1}
              </button>
              <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={`Bar ${i + 1}: ${evs.map((e) => e.notes.map((x) => `${strings[x.string]} string fret ${x.fret}`).join(' with ')).join(', then ')}`}>
                {strings.map((_, s) => (
                  <line key={s} x1={0} x2={w} y1={TOP + (n - 1 - s) * ROW} y2={TOP + (n - 1 - s) * ROW} className="tabc__string" />
                ))}
                <line x1={w - 0.5} x2={w - 0.5} y1={TOP} y2={TOP + (n - 1) * ROW} className="tabc__barline" />
                {chordAt.map((e) => (
                  <text key={`c${e.at}`} x={PAD_X + (e.at - i * beatsPerBar) * perBeat} y={11} className="tabc__chord">
                    {label(e.chord!)}
                  </text>
                ))}
                {evs.map((e) => {
                  const cx = PAD_X + (e.at - i * beatsPerBar) * perBeat + 6;
                  const on = cur !== null && index.get(e) === cur;
                  return (
                    <g key={e.at} className={`tabc__ev ${on ? 'is-on' : ''}`} onClick={() => hear(e)}>
                      {e.notes.map((nt) => {
                        const y = TOP + (n - 1 - nt.string) * ROW;
                        const wide = String(nt.fret).length > 1;
                        return (
                          <g key={nt.string}>
                            <rect x={cx - (wide ? 8 : 5.5)} y={y - 6.5} width={wide ? 16 : 11} height={13} rx={3} className="tabc__nbg" />
                            <text x={cx} y={y + 4} className="tabc__fret" textAnchor="middle">
                              {nt.fret}
                            </text>
                          </g>
                        );
                      })}
                      {hasFingers && (
                        <text x={cx} y={TOP + (n - 1) * ROW + 18} className="tabc__finger" textAnchor="middle">
                          {[...new Set(e.notes.map((x) => x.finger).filter(Boolean))].join('')}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </figure>
          );
        })}
      </div>

      <div className="tabc__controls">
        <button className="btn btn--primary btn--sm" onClick={playing ? stop : start} aria-label={playing ? 'Stop' : loop ? `Play bars ${loop[0] + 1} to ${loop[1] + 1} on a loop` : 'Play'}>
          {playing ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />}
          {playing ? 'Stop' : loop ? (loop[0] === loop[1] ? `Loop bar ${loop[0] + 1}` : `Loop bars ${loop[0] + 1}–${loop[1] + 1}`) : 'Play'}
        </button>
        <label className="tabc__speed">
          <span>Speed {speed}%</span>
          <input type="range" min={25} max={100} step={5} value={speed} onChange={(e) => { if (playing) stop(); setSpeed(Number(e.target.value)); }} aria-valuetext={`${speed} percent, ${Math.round((input.bpm * speed) / 100)} bpm`} />
        </label>
        <label className="tabc__check">
          <input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} /> Count-in
        </label>
      </div>

      <details className="tabc__text">
        <summary>Tab as text</summary>
        <pre>{output.text}</pre>
      </details>

      {interactive && (
        <div className="tabc__actions">
          {LEVEL_NEXT[input.level] && (
            <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Give me the ${LEVEL_NEXT[input.level]} version of "${input.title}"${input.section ? ` (${input.section})` : ''}.`)}>
              Make it harder
            </button>
          )}
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Next phrase of "${input.title}", please.`)}>
            Next phrase
          </button>
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`I'm stuck on ${loop ? `bar${loop[0] === loop[1] ? '' : 's'} ${loop[0] + 1}${loop[0] === loop[1] ? '' : `–${loop[1] + 1}`}` : 'the hardest part'} of "${input.title}". How should I practise it?`)}>
            Help with {loop ? (loop[0] === loop[1] ? `bar ${loop[0] + 1}` : `bars ${loop[0] + 1}–${loop[1] + 1}`) : 'the hard part'}
          </button>
        </div>
      )}
    </section>
  );
}
