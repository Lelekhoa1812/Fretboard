'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { detectPitch, nearestNote } from '@/lib/audio/detect';
import { createOnsetDetector } from '@/lib/audio/onset';
import { PitchTracker } from '@/lib/audio/tracker';

export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'unsupported' | 'error';

const FRAME = 4096;
const EVERY_MS = 90;

/**
 * Listens to the microphone for the note the learner plays on a real instrument and reports each note
 * onset (a MIDI note) to `onNote`. Starts only when asked, because the browser asks permission on a tap.
 */
export function useMicNotes(onNote: (midi: number) => void) {
  const [state, setState] = useState<MicState>('off');
  const stopRef = useRef<(() => void) | null>(null);
  const onNoteRef = useRef(onNote);
  onNoteRef.current = onNote;

  const stop = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    setState('off');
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
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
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
      const heard = onsets.push(n.midi, n.cents);
      if (heard != null) onNoteRef.current(heard);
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

  return { state, start, stop };
}
