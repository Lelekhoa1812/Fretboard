'use client';

import { useEffect, useRef, useState } from 'react';
import { click, now, outputDelay, stopAll } from '@/lib/audio/synth';
import { BEATS, makeRhythm, scoreTaps, type Difficulty, type TapResult } from '@/lib/practice/rhythm';
import { timingText } from '@/lib/playground/playalong';
import { markActive } from '@/lib/progress/store';
import { useKeepAwake } from '@/lib/device';

type Phase = 'idle' | 'listen' | 'tap' | 'done';

/** Hear two bars, then tap them back in time. */
export function RhythmTap() {
  const [level, setLevel] = useState<Difficulty>('easy');
  const [bpm, setBpm] = useState(80);
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<(TapResult & { rhythm: number[]; at: number[] }) | null>(null);
  const rhythm = useRef<number[] | null>(null);
  const round = useRef({ start: 0, beat: 0, taps: [] as number[] });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const busy = phase === 'listen' || phase === 'tap';
  useKeepAwake(busy);

  const cancel = () => {
    timers.current.splice(0).forEach(clearTimeout);
  };
  useEffect(() => () => cancel(), []);

  const stop = () => {
    cancel();
    stopAll();
    setPhase('idle');
  };

  const start = (again: boolean) => {
    cancel();
    stopAll();
    const notes = again && rhythm.current ? rhythm.current : makeRhythm(level);
    rhythm.current = notes;
    setResult(null);
    const beat = 60 / bpm;
    const first = now() + 0.1;
    // Four to count in, two bars to hear, four to count in again, two bars to answer.
    const played = first + 4 * beat;
    const answer = played + (BEATS + 4) * beat;
    for (let i = 0; i < 4; i++) {
      click(first + i * beat, i === 0);
      click(played + (BEATS + i) * beat, i === 0);
    }
    for (let i = 0; i < BEATS; i++) {
      click(played + i * beat, false, 0.35);
      click(answer + i * beat, false, 0.35);
    }
    for (const n of notes) click(played + n * beat, true);
    round.current = { start: answer, beat, taps: [] };
    setPhase('listen');
    const after = (at: number, f: () => void) => timers.current.push(setTimeout(f, (at - now()) * 1000));
    after(answer - 2 * beat, () => setPhase('tap'));
    after(answer + BEATS * beat + 0.3, () => {
      const { taps, start: from } = round.current;
      const due = notes.map((n) => from + n * beat);
      setResult({ ...scoreTaps(due, taps), rhythm: notes, at: taps.map((t) => (t - from) / beat) });
      setPhase('done');
    });
  };

  const tap = () => {
    if (!busy) return;
    const t = now() - outputDelay();
    // Taps made while the rhythm is still playing are not part of the answer.
    if (t < round.current.start - round.current.beat / 2) return;
    round.current.taps.push(t);
    markActive();
  };

  return (
    <section className="taprhythm" aria-labelledby="taprhythm-h">
      <h3 id="taprhythm-h" className="section-h">Tap the rhythm</h3>
      <p className="practice__note">Hear two bars, then tap them back after the four clicks. Headphones or speakers, not Bluetooth, keep the timing fair.</p>
      <div className="taprhythm__set">
        <label className="field field--inline">
          <span className="field__label">Level</span>
          <select className="select select--sm" value={level} disabled={busy} onChange={(e) => { setLevel(e.target.value as Difficulty); rhythm.current = null; setResult(null); setPhase('idle'); }}>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </label>
        <label className="field field--inline">
          <span className="field__label">Tempo</span>
          <select className="select select--sm" value={bpm} disabled={busy} onChange={(e) => setBpm(Number(e.target.value))}>
            {[60, 80, 100, 120].map((v) => (
              <option key={v} value={v}>
                {v} bpm
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="taprhythm__acts">
        {busy ? (
          <button className="btn btn--secondary btn--sm" onClick={stop}>Stop</button>
        ) : (
          <>
            <button className="btn btn--primary btn--sm" onClick={() => start(false)}>{phase === 'done' ? 'New rhythm' : 'Start'}</button>
            {phase === 'done' && (
              <button className="btn btn--secondary btn--sm" onClick={() => start(true)}>Try it again</button>
            )}
          </>
        )}
      </div>
      {busy && (
        <button
          className={`taprhythm__pad ${phase === 'tap' ? 'taprhythm__pad--go' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            tap();
          }}
          onKeyDown={(e) => {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.preventDefault();
            if (!e.repeat) tap();
          }}
          // A screen reader presses without a pointer or a key.
          onClick={(e) => e.detail === 0 && tap()}
        >
          {phase === 'tap' ? 'Tap here, or press Space' : 'Listen…'}
        </button>
      )}
      <p className="taprhythm__status" role="status">
        {phase === 'listen' ? 'Listen.' : phase === 'tap' ? 'Your turn after the clicks.' : result ? `${result.hit} of ${result.total} notes${result.extra ? `, ${result.extra} extra ${result.extra === 1 ? 'tap' : 'taps'}` : ''}. ${result.hit ? timingText(result.offsetMs) : ''}` : ''}
      </p>
      {result && (
        <figure className="taprhythm__map">
          <svg viewBox="0 0 320 56" preserveAspectRatio="none" role="img" aria-label="The rhythm on top and your taps below, across two bars">
            {Array.from({ length: BEATS + 1 }, (_, i) => (
              <line key={i} className={i % 4 === 0 ? 'taprhythm__bar' : 'taprhythm__beat'} x1={8 + i * 38} x2={8 + i * 38} y1="4" y2="52" />
            ))}
            {result.rhythm.map((n, i) => (
              <rect key={n} className={result.heard[i] ? 'taprhythm__note' : 'taprhythm__missed'} x={8 + n * 38 - 3} y="10" width="6" height="14" rx="2" />
            ))}
            {result.at.map((t, i) => (
              <rect key={i} className="taprhythm__tap" x={8 + Math.max(-0.2, Math.min(BEATS, t)) * 38 - 1.5} y="32" width="3" height="14" />
            ))}
          </svg>
          <figcaption>Top: the rhythm, hollow where missed. Bottom: your taps.</figcaption>
        </figure>
      )}
    </section>
  );
}
