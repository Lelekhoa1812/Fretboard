'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { chordOnPc, getQuality, parseChordSymbol, type Chord } from '@/lib/theory/chords';
import { getTuning, type Tuning } from '@/lib/theory/instruments';
import { pc } from '@/lib/theory/notes';
import { findVoicings, type Voicing } from '@/lib/theory/voicings';
import { STROKE_GLYPH, STROKE_NAME, countLabels, patternKey, type Meter } from '@/lib/theory/rhythm';
import { playGroove } from '@/lib/audio/groove';
import { typeset } from '../Typeset';
import { IconPlay, IconStop } from '../icons';
import { useWorkbench, type WorkbenchState } from '../state';

export interface Rhythm {
  id: string;
  name: string;
  meter: Meter;
  perBeat: 2 | 3 | 4;
  pattern: string;
  swing?: number;
  bpm: number;
  chords?: string[];
  how?: string;
  tip?: string;
}

/** The chord on the fretboard right now, if the chords view is showing one. */
function fretboardChord(s: WorkbenchState): Chord | null {
  if (s.view !== 'chords') return null;
  const q = getQuality(s.chordQuality);
  return q ? chordOnPc(s.rootPc, q, s.accidentals) : null;
}

/** One voicing per chord, each close to the last so the hand barely moves. */
export function voiceChords(chords: Chord[], tuning: Tuning, frets: number, firstId?: string | null): Voicing[] {
  const out: Voicing[] = [];
  let base = 1;
  for (const [i, c] of chords.entries()) {
    const vs = findVoicings(c, tuning, { maxFret: Math.min(frets, 12), limit: 10 });
    if (!vs.length) continue;
    const pick = (i === 0 && firstId && vs.find((v) => v.id === firstId)) || [...vs].sort((a, b) => Math.abs(a.baseFret - base) - Math.abs(b.baseFret - base) || b.score - a.score)[0];
    base = pick.baseFret;
    out.push(pick);
  }
  return out;
}

let stopCurrent: (() => void) | null = null;

/**
 * A bar of strumming or picking drawn step by step with its count, playable
 * on the given chords (one bar each) or on the chord already on the
 * fretboard, with a metronome and a tempo control.
 */
export function RhythmPlayer({ rhythm, compact = false }: { rhythm: Rhythm; compact?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const [playing, setPlaying] = useState(false);
  const [bpm, setBpm] = useState(rhythm.bpm);
  const [withClick, setWithClick] = useState(true);
  const [pos, setPos] = useState<{ bar: number; step: number } | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const labels = useMemo(() => countLabels(rhythm.meter, rhythm.perBeat), [rhythm.meter, rhythm.perBeat]);

  const given = useMemo(() => (rhythm.chords ?? []).map((s) => parseChordSymbol(s)).filter((c): c is Chord => !!c), [rhythm.chords]);
  const onBoard = fretboardChord(state);
  const chords = given.length ? given : onBoard ? [onBoard] : parseChordSymbol(state.instrument.startsWith('bass') ? 'E5' : 'G') ? [parseChordSymbol(state.instrument.startsWith('bass') ? 'E5' : 'G')!] : [];
  const tuning = getTuning(state.instrument, state.tuning);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    if (stopCurrent === stop) stopCurrent = null;
    setPlaying(false);
    setPos(null);
  };

  const start = () => {
    // Only one groove plays at a time across the app.
    stopCurrent?.();
    const voicings = voiceChords(chords, tuning, state.frets, given.length ? null : state.voicingId);
    if (!voicings.length) return;
    const n = voicings.length;
    stopRef.current = playGroove({
      meter: rhythm.meter,
      perBeat: rhythm.perBeat,
      pattern: rhythm.pattern,
      swing: rhythm.swing,
      bpm,
      bars: voicings.map((v) => v.notes.map((x) => x.midi)),
      click: withClick,
      onStep: (bar, step) => {
        setPos({ bar, step });
        if (step === 0 && given.length > 1) {
          const c = given[bar % n];
          dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: voicings[bar % n].id, range: null, caption: `${rhythm.name}: ${c.label}`, coachNotes: null } });
        }
      },
    });
    stopCurrent = stop;
    setPlaying(true);
  };

  // Restart with new settings while playing; stop when the card goes away.
  useEffect(() => {
    if (!playing) return;
    stopRef.current?.();
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bpm, withClick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stopRef.current?.(), []);

  const described = [...rhythm.pattern]
    .map((c, i) => (c === '-' ? null : `${STROKE_NAME[c]} on ${labels[i] || 'the beat'}`))
    .filter(Boolean)
    .join(', ');
  const playingOn = given.length ? given.map((c) => c.label).join(' – ') : chords[0]?.label;
  const bar = pos ? pos.bar % Math.max(1, chords.length) : -1;

  return (
    <section className={`rhythm ${compact ? 'rhythm--compact' : ''}`} aria-label={`Rhythm: ${rhythm.name}`}>
      {!compact && (
        <p className="rhythm__head">
          <strong>{rhythm.name}</strong>
          <span className="rhythm__meta"> · {rhythm.meter}{rhythm.swing ? ' swing' : ''}</span>
        </p>
      )}
      <div className="rhythm__grid" data-steps={rhythm.pattern.length} role="img" aria-label={`One bar of ${rhythm.meter}: ${described}`} style={{ ['--steps' as string]: rhythm.pattern.length }}>
        {[...rhythm.pattern].map((c, i) => (
          <span
            key={i}
            className={`rhythm__step ${i % rhythm.perBeat === 0 ? 'rhythm__step--beat' : ''} ${c === '-' ? 'rhythm__step--rest' : ''} ${c === c.toLowerCase() && c !== '-' && c !== 'b' ? 'rhythm__step--light' : ''} ${pos?.step === i ? 'rhythm__step--now' : ''}`}
            aria-hidden
          >
            <span className="rhythm__glyph">{STROKE_GLYPH[c] ?? c}</span>
            <span className="rhythm__count">{labels[i]}</span>
          </span>
        ))}
      </div>
      {patternKey(rhythm.pattern) && (
        <p className="rhythm__key" aria-hidden>
          {patternKey(rhythm.pattern)}
        </p>
      )}
      <div className="rhythm__controls">
        <button className="btn btn--secondary btn--sm" onClick={() => (playing ? stop() : start())} aria-pressed={playing}>
          {playing ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />} {playing ? 'Stop' : 'Play'}
        </button>
        <span className="rhythm__tempo" role="group" aria-label="Tempo">
          <button className="icon-btn icon-btn--sm" aria-label="Slower" onClick={() => setBpm((b) => Math.max(40, b - 5))}>−</button>
          <span className="rhythm__bpm" aria-live="polite">{bpm} bpm</span>
          <button className="icon-btn icon-btn--sm" aria-label="Faster" onClick={() => setBpm((b) => Math.min(220, b + 5))}>+</button>
        </span>
        <label className="rhythm__click">
          <input type="checkbox" checked={withClick} onChange={(e) => setWithClick(e.target.checked)} /> Click
        </label>
      </div>
      {playingOn && (
        <p className="rhythm__on">
          On{' '}
          {given.length > 1
            ? given.map((c, i) => (
                <span key={i} className={i === bar ? 'rhythm__chord rhythm__chord--now' : 'rhythm__chord'}>
                  {typeset(c.label)}
                  {i < given.length - 1 ? ' – ' : ''}
                </span>
              ))
            : typeset(playingOn)}
          {!given.length && ' (the chord on your fretboard)'}
        </p>
      )}
      {!compact && (rhythm.tip || rhythm.how) && <p className="rhythm__how">{rhythm.tip ?? rhythm.how}</p>}
    </section>
  );
}
