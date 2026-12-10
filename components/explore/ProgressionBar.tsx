'use client';

import { useShell } from '../shell';
import { typeset } from '../Typeset';

import { useEffect, useRef, useState } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { pc } from '@/lib/theory/notes';
import { findVoicings } from '@/lib/theory/voicings';
import { stopAll, strum } from '@/lib/audio/synth';
import { playGroove } from '@/lib/audio/groove';
import { GROOVE_BY_ID } from '@/lib/theory/rhythm';
import { IconClose, IconNext, IconPlay, IconPrev, IconStop } from '../icons';
import { useWorkbench } from '../state';

/**
 * Steps through a progression: each chord is put on the neck in a voicing
 * close to the previous one, so the hand moves as little as possible.
 */
export function ProgressionBar() {
  const { toast } = useShell();
  const { state, dispatch } = useWorkbench();
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prog = state.progression;
  const tuning = getTuning(state.instrument, state.tuning);

  const voicingFor = (i: number, prevBase?: number) => {
    const chord = parseChordSymbol(prog!.chords[i]);
    if (!chord) return null;
    const vs = findVoicings(chord, tuning, { maxFret: Math.min(state.frets, 12), limit: 10 });
    if (!vs.length) return { chord, v: null };
    const target = prevBase ?? 1;
    const v = [...vs].sort((a, b) => Math.abs(a.baseFret - target) - Math.abs(b.baseFret - target) || b.score - a.score)[0];
    return { chord, v };
  };

  const select = (i: number, sound: boolean, prevBase?: number) => {
    if (!prog) return;
    const r = voicingFor(i, prevBase);
    if (!r) return;
    dispatch({ type: 'progressionStep', index: i });
    dispatch({
      type: 'set',
      patch: {
        view: 'chords',
        rootPc: pc(r.chord.root),
        chordQuality: r.chord.quality.id,
        voicingId: r.v?.id ?? null,
        range: null,
        caption: `${prog.title} — chord ${i + 1} of ${prog.chords.length}`,
      },
    });
    if (sound && r.v) strum(r.v.notes.map((n) => n.midi));
    return r.v?.baseFret;
  };

  useEffect(() => {
    if (!playing || !prog) return;
    const groove = prog.groove ? GROOVE_BY_ID.get(prog.groove) : undefined;
    if (groove) {
      // Each chord is one bar of the groove; the neck follows the bar.
      const start = state.progressionIndex;
      const order = prog.chords.map((_, k) => (start + k) % prog.chords.length);
      const voiced: { midis: number[]; base?: number }[] = [];
      let prev: number | undefined;
      for (const k of order) {
        const r = voicingFor(k, prev);
        prev = r?.v?.baseFret ?? prev;
        voiced.push({ midis: r?.v ? r.v.notes.map((n) => n.midi) : [], base: r?.v?.baseFret });
      }
      let base: number | undefined;
      const stop = playGroove({
        meter: groove.meter,
        perBeat: groove.perBeat,
        pattern: groove.pattern,
        swing: groove.swing,
        bpm: prog.bpm,
        bars: voiced.map((v) => v.midis),
        click: false,
        onStep: (bar, step) => {
          if (step === 0) base = select(order[bar % order.length], false, base);
        },
      });
      return stop;
    }
    let i = state.progressionIndex;
    let base: number | undefined = select(i, true);
    const beatMs = 60_000 / prog.bpm;
    const step = () => {
      i = (i + 1) % prog.chords.length;
      base = select(i, true, base);
      timer.current = setTimeout(step, beatMs * prog.beatsPerChord);
    };
    timer.current = setTimeout(step, beatMs * prog.beatsPerChord);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, prog?.chords.join(' '), prog?.bpm, prog?.beatsPerChord, prog?.groove, state.instrument, state.tuning]);

  if (!prog || !prog.chords.length) return null;
  const groove = prog.groove ? GROOVE_BY_ID.get(prog.groove) : undefined;

  return (
    <section className="prog" aria-labelledby="prog-h">
      <div className="prog__head">
        <h2 id="prog-h" className="section-h">
          {prog.title}
          {prog.key && <span className="prog__key"> in {prog.key}</span>}
          {groove && <span className="prog__key"> · {groove.name}</span>}
        </h2>
        <button
          className="icon-btn"
          aria-label="Remove progression"
          onClick={() => {
            setPlaying(false);
            const before = prog;
            dispatch({ type: 'set', patch: { progression: null, caption: null } });
            toast('Progression removed', { label: 'Undo', run: () => dispatch({ type: 'set', patch: { progression: before } }) });
          }}
        >
          <IconClose />
        </button>
      </div>
      <ol className="prog__chords">
        {prog.chords.map((c, i) => (
          <li key={`${c}${i}`} className="prog__item">
            <button className="prog__chord" aria-current={state.progressionIndex === i && state.caption?.startsWith(prog.title) ? 'step' : undefined} onClick={() => select(i, true)}>
              {typeset(parseChordSymbol(c)?.label ?? c)}
            </button>
            {prog.chords.length > 1 && (
              <button
                className="prog__drop"
                aria-label={`Remove ${parseChordSymbol(c)?.label ?? c} (chord ${i + 1})`}
                onClick={() => {
                  setPlaying(false);
                  const chords = prog.chords.filter((_, j) => j !== i);
                  dispatch({ type: 'set', patch: { progression: { ...prog, chords }, progressionIndex: Math.min(state.progressionIndex, chords.length - 1) } });
                }}
              >
                <IconClose width={12} height={12} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="prog__controls">
        <button className="icon-btn" aria-label="Previous chord" onClick={() => select((state.progressionIndex - 1 + prog.chords.length) % prog.chords.length, true)}>
          <IconPrev />
        </button>
        <button className="btn btn--primary" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
          {playing ? <IconStop width={16} height={16} /> : <IconPlay width={16} height={16} />} {playing ? 'Stop' : 'Play along'}
        </button>
        <button className="icon-btn" aria-label="Next chord" onClick={() => select((state.progressionIndex + 1) % prog.chords.length, true)}>
          <IconNext />
        </button>
        <label className="field field--inline">
          <span className="field__label">Tempo</span>
          <input
            className="input input--num"
            type="number"
            inputMode="numeric"
            min={40}
            max={200}
            value={prog.bpm}
            onChange={(e) => {
              const bpm = Math.max(40, Math.min(200, Number(e.target.value) || 80));
              dispatch({ type: 'set', patch: { progression: { ...prog, bpm } } });
            }}
          />
          <span className="field__unit">bpm</span>
        </label>
      </div>
    </section>
  );
}
