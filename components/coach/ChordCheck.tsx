'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { chroma, smoothChroma } from '@/lib/audio/detect';
import { judgeChord, verdictText, type Verdict } from '@/lib/audio/check';
import { stopAll } from '@/lib/audio/synth';
import { parseChordSymbol } from '@/lib/theory/chords';
import { logEvent, markActive } from '@/lib/progress/store';
import { typeset } from '../Typeset';
import { useWorkbench } from '../state';
import { IconMic, IconStop } from '../icons';
import { openMic } from '@/lib/device';

type Phase = 'idle' | 'asking' | 'listening' | 'done' | 'denied' | 'unsupported' | 'timeout';

/** How long a verdict must hold before it is shown, and how long to listen in all. */
const HOLD_MS = 700;
const GIVE_UP_MS = 20000;

/**
 * "Play it, I'll listen": checks the chords of a lesson step one at a time
 * through the microphone. Everything stays on the device; nothing is recorded.
 */
export function ChordCheck({ chords, onAsk }: { chords: string[]; onAsk: (text: string) => void }) {
  const { state } = useWorkbench();
  const a4Ref = useRef(state.a4);
  a4Ref.current = state.a4;
  const [phase, setPhase] = useState<Phase>('idle');
  const [idx, setIdx] = useState(0);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [misses, setMisses] = useState(0);
  const [level, setLevel] = useState(0);
  const target = chords[idx];
  const label = parseChordSymbol(target)?.label ?? target;

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const targetRef = useRef(target);
  targetRef.current = target;
  const prefRef = useRef(state.accidentals);
  prefRef.current = state.accidentals;

  const stop = useCallback(() => {
    clearInterval(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
    setLevel(0);
  }, []);
  useEffect(() => stop, [stop]);

  const listen = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setPhase('unsupported');
    stopAll(); // the app's own sound would be heard as the chord
    setPhase('asking');
    setVerdict(null);
    let stream: MediaStream;
    try {
      stream = await openMic({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      return setPhase((e as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'unsupported');
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 16384;
    analyser.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(stream).connect(analyser);
    ctxRef.current = ctx;
    streamRef.current = stream;
    setPhase('listening');

    const buf = new Float32Array(analyser.fftSize);
    let smoothed: number[] | null = null;
    const began = performance.now();
    let held: { key: string; since: number } | null = null;
    const loop = (t: number) => {
      if (t - began > GIVE_UP_MS) {
        stop();
        setPhase('timeout');
        return;
      }
      analyser.getFloatTimeDomainData(buf);
      let rms = 0;
      for (let i = buf.length - 4096; i < buf.length; i++) rms += buf[i] * buf[i];
      rms = Math.sqrt(rms / 4096);
      setLevel(Math.min(1, rms * 8));
      const c = chroma(buf, ctx.sampleRate, undefined, undefined, a4Ref.current);
      if (!c) {
        smoothed = null;
        held = null;
        return;
      }
      markActive();
      smoothed = smoothChroma(smoothed, c, 0.45);
      const v = judgeChord(smoothed, targetRef.current, prefRef.current);
      if (v.kind === 'unclear') return;
      const key = v.kind === 'match' ? 'match' : `${v.kind}:${v.heard}`;
      if (!held || held.key !== key) held = { key, since: t };
      else if (t - held.since > HOLD_MS) {
        stop();
        setVerdict(v);
        setPhase('done');
        if (v.kind === 'match') logEvent({ type: 'heard', chord: targetRef.current, confidence: 1 });
        else setMisses((m) => m + 1);
      }
    };
    // A timer, not animation frames: listening must go on when the window is covered or in the background.
    rafRef.current = setInterval(() => loop(performance.now()), 90);
  }, [stop]);

  const next = () => {
    setIdx((n) => n + 1);
    setVerdict(null);
    setMisses(0);
    setPhase('idle');
  };

  const allDone = verdict?.kind === 'match' && idx === chords.length - 1;

  return (
    <div className="check" aria-live="polite">
      {phase === 'idle' && (
        <button className="btn btn--secondary btn--sm" onClick={listen}>
          <IconMic width={14} height={14} /> {chords.length > 1 && idx > 0 ? `Now play ${label}` : `Play ${label}, I'll listen`}
        </button>
      )}
      {phase === 'asking' && <p className="check__msg">Allow the microphone to let me listen. Nothing is recorded or sent anywhere.</p>}
      {phase === 'listening' && (
        <div className="check__row">
          <span className="check__meter" aria-hidden="true">
            <span style={{ transform: `scaleX(${level})` }} />
          </span>
          <p className="check__msg">{typeset(`Strum ${label} and let it ring…`)}</p>
          <button className="icon-btn icon-btn--sm" onClick={() => { stop(); setPhase('idle'); }} aria-label="Stop listening">
            <IconStop width={14} height={14} />
          </button>
        </div>
      )}
      {phase === 'done' && verdict && (
        <div className="check__row">
          <p className={`check__msg ${verdict.kind === 'match' ? 'check__msg--ok' : ''}`}>{typeset(verdictText(verdict, label))}</p>
          {verdict.kind === 'match' ? (
            allDone ? (
              chords.length > 1 ? <span className="check__msg check__msg--ok">All {chords.length} chords ✓</span> : null
            ) : (
              <button className="btn btn--secondary btn--sm" onClick={next}>Next chord</button>
            )
          ) : (
            <>
              <button className="btn btn--secondary btn--sm" onClick={listen}>Try again</button>
              {misses >= 2 && (
                <button
                  className="link"
                  onClick={() =>
                    onAsk(
                      `I keep playing ${label} but the listener hears ${'heard' in verdict ? verdict.heard : 'something else'}${
                        verdict.kind === 'root' && verdict.notes ? `: it hears ${verdict.notes.heard} where ${label} needs ${verdict.notes.wanted}` : ''
                      }. What am I likely doing wrong, and how do I fix it?`,
                    )
                  }
                >
                  Ask the coach why
                </button>
              )}
            </>
          )}
        </div>
      )}
      {phase === 'timeout' && (
        <div className="check__row">
          <p className="check__msg">I couldn't hear a clear chord. Move closer to the mic and strum all the strings.</p>
          <button className="btn btn--secondary btn--sm" onClick={listen}>Listen again</button>
        </div>
      )}
      {phase === 'denied' && <p className="check__msg">The microphone is blocked. Allow it in your browser's site settings to use this.</p>}
      {phase === 'unsupported' && <p className="check__msg">This browser can't use the microphone here.</p>}
    </div>
  );
}
