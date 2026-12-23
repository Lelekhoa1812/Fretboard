'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { chroma, smoothChroma } from '@/lib/audio/detect';
import { ChangeCounter } from '@/lib/audio/changes';
import { stopAll, strum } from '@/lib/audio/synth';
import { parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { pc } from '@/lib/theory/notes';
import { bestChanges, logEvent, markActive, useProgress } from '@/lib/progress/store';
import { typeset } from '../Typeset';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { IconMic } from '../icons';
import { voiceChords } from './RhythmPlayer';
import { openMic } from '@/lib/device';

type Phase = 'ready' | 'asking' | 'running' | 'done' | 'nomic';
const SECONDS = 60;

/**
 * One-minute changes: switch between two chords for a minute while the app
 * counts each clean arrival by ear. Without a microphone the learner taps a
 * button for each clean change instead. Scores are kept per chord pair.
 */
export function ChangesCard({ chords, onAsk, interactive = true }: { chords: [string, string]; onAsk: (t: string) => void; interactive?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const a4Ref = useRef(state.a4);
  a4Ref.current = state.a4;
  const { revealNeck } = useShell();
  const progress = useProgress();
  const parsed = chords.map((c) => parseChordSymbol(c));
  const labels = parsed.map((c, n) => c?.label ?? chords[n]);
  const pair = parsed.map((c, n) => c?.symbol ?? chords[n]).join('–');
  const best = bestChanges(progress)[pair];

  const [phase, setPhase] = useState<Phase>('ready');
  const [left, setLeft] = useState(SECONDS);
  const [count, setCount] = useState(0);
  const [next, setNext] = useState(0);
  const [started, setStarted] = useState(false);
  const [byTap, setByTap] = useState(false);
  const [result, setResult] = useState<{ count: number; best?: number } | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const countRef = useRef(0);
  const endRef = useRef(0);

  const release = useCallback(() => {
    clearInterval(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
  }, []);
  useEffect(() => release, [release]);

  const finish = useCallback(() => {
    release();
    const n = countRef.current;
    setResult({ count: n, best });
    setPhase('done');
    if (n > 0) logEvent({ type: 'changes', pair, count: n });
  }, [release, pair, best]);

  const tick = useCallback(
    (t: number) => {
      const remaining = Math.max(0, Math.ceil((endRef.current - t) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        finish();
        return true;
      }
      return false;
    },
    [finish],
  );

  const showChord = (n: number) => {
    const c = parsed[n];
    if (!c) return;
    const v = voiceChords([c], getTuning(state.instrument, state.tuning), state.frets)[0];
    dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: `One-minute changes: ${labels.join(' and ')}`, coachNotes: null } });
    if (v) strum(v.notes.map((x) => x.midi));
    revealNeck();
  };

  const reset = () => {
    countRef.current = 0;
    setCount(0);
    setNext(0);
    setStarted(false);
    setResult(null);
    setLeft(SECONDS);
  };

  const startTapping = () => {
    release();
    reset();
    setByTap(true);
    setPhase('running');
    endRef.current = performance.now() + SECONDS * 1000;
    rafRef.current = setInterval(() => tick(performance.now()), 90);
  };

  const startListening = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setPhase('nomic');
    stopAll();
    reset();
    setByTap(false);
    setPhase('asking');
    let stream: MediaStream;
    try {
      stream = await openMic({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      return setPhase('nomic');
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 16384;
    analyser.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(stream).connect(analyser);
    ctxRef.current = ctx;
    streamRef.current = stream;
    setPhase('running');

    const counter = new ChangeCounter([chords[0], chords[1]], state.accidentals);
    const buf = new Float32Array(analyser.fftSize);
    let sm: number[] | null = null;
    // The minute starts when the first chord rings, so setting up doesn't eat into it.
    endRef.current = Number.POSITIVE_INFINITY;
    const loop = (t: number) => {
      if (counter.hasStarted && tick(t)) return;
      analyser.getFloatTimeDomainData(buf);
      const c = chroma(buf, ctx.sampleRate, undefined, undefined, a4Ref.current);
      sm = c ? smoothChroma(sm, c, 0.45) : null;
      if (c) markActive();
      const wasStarted = counter.hasStarted;
      const counted = counter.push(sm, t);
      if (!wasStarted && counter.hasStarted) {
        endRef.current = t + SECONDS * 1000;
        setStarted(true);
      }
      if (counted) {
        countRef.current = counter.count;
        setCount(counter.count);
      }
      setNext(counter.expect);
    };
    // A timer, not animation frames: listening must go on when the window is covered or in the background.
    rafRef.current = setInterval(() => loop(performance.now()), 90);
  };

  const tap = () => {
    countRef.current += 1;
    setCount(countRef.current);
    setNext((n) => 1 - n);
  };

  const stop = () => {
    release();
    setPhase('ready');
    reset();
  };

  return (
    <section className="changes" aria-label={`One-minute changes: ${labels.join(' and ')}`}>
      <header className="changes__head">
        <span className="lesson__badge">One-minute changes</span>
        <h4 className="changes__title">{typeset(`${labels[0]} ⇄ ${labels[1]}`)}</h4>
        <p className="changes__goal">
          Switch between the two chords for a minute. Each clean change counts.{best ? ` Your best: ${best}.` : ''}
        </p>
      </header>

      <div className="changes__chords">
        {labels.map((l, n) => (
          <button key={n} className={`changes__chord ${phase === 'running' && next === n ? 'is-next' : ''}`} onClick={() => showChord(n)} aria-label={`Show ${l} on the fretboard`}>
            {typeset(l)}
          </button>
        ))}
      </div>

      {phase === 'ready' && interactive && (
        <div className="check__row">
          <button className="btn btn--primary btn--sm" onClick={startListening}>
            <IconMic width={14} height={14} /> Start, and I'll count
          </button>
          <button className="link" onClick={startTapping}>
            Count by tapping instead
          </button>
        </div>
      )}
      {phase === 'asking' && <p className="check__msg">Allow the microphone so I can count. Nothing is recorded or sent anywhere.</p>}
      {phase === 'nomic' && (
        <div className="check__row">
          <p className="check__msg">I can't use the microphone here, so tap once for each clean change.</p>
          <button className="btn btn--secondary btn--sm" onClick={startTapping}>Start the minute</button>
        </div>
      )}
      {phase === 'running' && (
        <div className="changes__run" aria-live="polite">
          <p className="changes__clock">
            <span className="changes__num">{count}</span> <span className="changes__unit">changes</span>
            <span className="changes__time">{!byTap && !started ? `Strum ${labels[0]} to start the clock` : `${left}s left`}</span>
          </p>
          <div className="check__row">
            {byTap && (
              <button className="btn btn--primary" onClick={tap}>
                {typeset(`Changed to ${labels[next]}`)}
              </button>
            )}
            {!byTap && started && <p className="check__msg">{typeset(`Now ${labels[next]}`)}</p>}
            <button className="btn btn--ghost btn--sm" onClick={stop}>Stop</button>
          </div>
        </div>
      )}
      {phase === 'done' && result && (
        <div className="changes__run" aria-live="polite">
          <p className="changes__clock">
            <span className="changes__num">{result.count}</span> <span className="changes__unit">changes in a minute</span>
          </p>
          <p className="check__msg">
            {result.best === undefined
              ? 'Your first score for this pair. Try it again tomorrow and watch it climb.'
              : result.count > result.best
                ? `A new best, up from ${result.best}.`
                : `Your best is ${result.best}. Keep it relaxed; speed comes from clean, unhurried changes.`}
          </p>
          <div className="check__row">
            <button className="btn btn--secondary btn--sm" onClick={byTap ? startTapping : startListening}>Go again</button>
            {interactive && (
              <button className="link" onClick={() => onAsk(`I did ${result.count} changes in a minute between ${labels[0]} and ${labels[1]}${result.best !== undefined ? ` (my best is ${result.best})` : ''}. How can I change faster?`)}>
                How do I get faster?
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
