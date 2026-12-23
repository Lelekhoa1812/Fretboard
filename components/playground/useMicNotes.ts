'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { chroma, detectPitch, nearestNote } from '@/lib/audio/detect';
import { hearsAll } from '@/lib/audio/check';
import { createAttackDetector, createOnsetDetector } from '@/lib/audio/onset';
import { PitchTracker } from '@/lib/audio/tracker';
import { openMic } from '@/lib/device';

export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'unsupported' | 'error';

const FRAME = 4096;
const EVERY_MS = 90;

/**
 * Listens to the microphone for the note the learner plays on a real instrument and reports each note
 * onset (a MIDI note) to `onNote`. Starts only when asked, because the browser asks permission on a tap.
 *
 * One pitch at a time is all a note reading can give, so a chord is judged apart: when `wanted`
 * names two or more different notes, hearing all of them after a fresh stroke calls `onChord`.
 */
export function useMicNotes(onNote: (midi: number, ago: number) => void, chord?: { wanted: () => number[] | null; heard: (ago: number) => void }) {
  const [state, setState] = useState<MicState>('off');
  /** How loud it is, 0 to 1, so the learner can see the microphone is hearing them. */
  const [level, setLevel] = useState(0);
  const chordRef = useRef(chord);
  chordRef.current = chord;
  const stopRef = useRef<(() => void) | null>(null);
  const onNoteRef = useRef(onNote);
  onNoteRef.current = onNote;

  const stop = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    setState('off');
    setLevel(0);
  }, []);

  const start = useCallback(async () => {
    if (stopRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    setState('asking');
    let stream: MediaStream;
    try {
      stream = await openMic({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      setState((e as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'error');
      return;
    }
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 16384;
    analyser.smoothingTimeConstant = 0;
    src.connect(analyser);

    const buf = new Float32Array(analyser.fftSize);
    const tracker = new PitchTracker();
    const onsets = createOnsetDetector();
    const attacked = createAttackDetector();
    // A chord counts once per stroke: still ringing, it must not answer for the next one too.
    let struck = true;
    let chordFrames = 0;
    // When the sound now being read began, so a note can be timed from its stroke, not its reading.
    let began = 0;
    let candidate = -1;
    const agoOf = (t: number) => (t - began) / 1000 + 0.045;
    let raf = 0;
    let last = 0;
    let alive = true;

    const loop = (t: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (t - last < EVERY_MS) return;
      last = t;
      analyser.getFloatTimeDomainData(buf);
      const frame = buf.subarray(buf.length - FRAME);
      let rms = 0;
      for (let i = 0; i < FRAME; i++) rms += frame[i] * frame[i];
      rms = Math.sqrt(rms / FRAME);
      setLevel(Math.round(Math.min(1, rms * 8) * 20) / 20);
      if (attacked(rms)) {
        onsets.rearm();
        struck = true;
        began = t;
      }
      if (rms <= 0.01) struck = true;
      const wanted = chordRef.current?.wanted() ?? null;
      if (wanted && new Set(wanted.map((m) => m % 12)).size > 1) {
        const c = rms > 0.01 ? chroma(buf, ctx.sampleRate) : null;
        chordFrames = struck && c && hearsAll(c, wanted) ? chordFrames + 1 : 0;
        if (chordFrames >= 2) {
          chordFrames = 0;
          struck = false;
          chordRef.current!.heard(agoOf(t));
        }
        return;
      }
      chordFrames = 0;
      // Silence is judged on the raw reading: the tracker keeps its last pitch after a note stops.
      const r = rms > 0.01 ? detectPitch(frame, ctx.sampleRate) : null;
      const clear = r && r.clarity >= 0.85 ? r.hz : null;
      const hz = tracker.push(clear, rms, t);
      if (clear == null) {
        onsets.push(null, 0);
        return;
      }
      // Still settling after a new pluck: neither a note nor silence yet.
      if (hz == null) return;
      const n = nearestNote(hz);
      // A new pitch with no stroke behind it (a slur, a soft bow change) is timed from its first reading.
      if (n.midi !== candidate) {
        candidate = n.midi;
        if (t - began > 400) began = t;
      }
      const heard = onsets.push(n.midi, n.cents);
      if (heard != null) onNoteRef.current(heard, agoOf(t));
    };

    stopRef.current = () => {
      alive = false;
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((tr) => tr.stop());
      void ctx.close();
    };
    setState('on');
    raf = requestAnimationFrame(loop);
  }, []);

  useEffect(() => () => stopRef.current?.(), []);

  return { state, level, start, stop };
}
