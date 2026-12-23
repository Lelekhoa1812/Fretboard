'use client';

import { click, now, playNote } from '../audio/synth';
import { barBeats, scoreEnd, type Score } from './score';

/**
 * Plays a score through the voices, scheduled a little ahead on the audio clock so timing holds
 * even when the page is busy drawing. The beat it reports drives the falling notes and cursor.
 */
export interface Player {
  play: (fromBeat?: number) => void;
  pause: () => void;
  /** The beat now, from the audio clock while playing. */
  beat: () => number;
  playing: () => boolean;
  setScore: (s: Score) => void;
  setSpeed: (x: number) => void;
  setMetronome: (on: boolean) => void;
  /** Tracks that do not sound (practising one hand while the app plays the other, or a mute). */
  setSilent: (tracks: Set<number>) => void;
  setLoop: (range: [number, number] | null) => void;
  /** While recording the clock runs on past the last written note, until stopped. */
  setOpenEnded: (on: boolean) => void;
  dispose: () => void;
}

const LOOKAHEAD = 0.2;

export function createPlayer(initial: Score, o: { onEnd?: () => void } = {}): Player {
  let score = initial;
  let speed = 1;
  let metronome = false;
  let silent = new Set<number>();
  let loop: [number, number] | null = null;
  let running = false;
  /** A loop has been booked ahead: until its start is reached, the old pass is still sounding. */
  let wrapped = false;
  let openEnded = false;
  let t0 = 0; // audio time at beat b0
  let b0 = 0;
  let scheduledTo = 0; // beats already handed to the audio engine
  let timer: ReturnType<typeof setInterval> | undefined;
  const pending: { at: number; cancel: () => void }[] = [];

  const bps = () => (score.bpm * speed) / 60;
  const beatAt = (time: number) => b0 + (time - t0) * bps();
  const timeAt = (beat: number) => t0 + (beat - b0) / bps();

  const cancelPending = () => {
    for (const p of pending.splice(0)) p.cancel();
  };

  const schedule = () => {
    if (!running) return;
    const horizon = beatAt(now() + LOOKAHEAD);
    const end = loop && !openEnded ? loop[1] : openEnded ? Infinity : scoreEnd(score);
    const upTo = Math.min(horizon, end);
    if (upTo > scheduledTo) {
      for (const n of score.notes) {
        if (n.start < scheduledTo - 1e-9 || n.start >= upTo - 1e-9 || silent.has(n.track)) continue;
        const track = score.tracks.find((t) => t.id === n.track);
        if (!track || track.muted) continue;
        const at = timeAt(n.start);
        const h = playNote(n.midi, { when: Math.max(now(), at), duration: Math.max(0.05, n.dur / bps()), voice: track.voice, gain: 0.75 });
        pending.push({ at, cancel: h.cancel });
      }
      if (metronome) {
        const bar = barBeats(score.meter);
        const step = bar / score.meter[0];
        for (let b = Math.ceil(scheduledTo / step - 1e-9) * step; b < upTo - 1e-9; b += step) click(timeAt(b), Math.abs(b / bar - Math.round(b / bar)) < 1e-6);
      }
      scheduledTo = upTo;
    }
    // Forget notes that have started: they finish on their own.
    const t = now();
    for (let i = pending.length - 1; i >= 0; i--) if (pending[i].at < t - 0.1) pending.splice(i, 1);
    if (horizon >= end) {
      if (loop) {
        // Jump back to the loop's start exactly when its end is reached.
        const at = timeAt(loop[1]);
        b0 = loop[0];
        t0 = at;
        scheduledTo = loop[0];
        wrapped = true;
      } else if (beatAt(now()) >= end) {
        running = false;
        clearInterval(timer);
        b0 = end;
        o.onEnd?.();
      }
    }
  };

  const restart = (from: number) => {
    cancelPending();
    wrapped = false;
    b0 = from;
    t0 = now() + 0.05;
    scheduledTo = from;
  };

  return {
    play(from) {
      restart(from ?? (running ? beatAt(now()) : b0));
      running = true;
      clearInterval(timer);
      timer = setInterval(schedule, 25);
      schedule();
    },
    pause() {
      // In the moment before a loop comes round, the clock has not yet reached its start again.
      if (running) b0 = Math.max(b0, beatAt(now()));
      wrapped = false;
      running = false;
      clearInterval(timer);
      cancelPending();
    },
    beat: () => {
      if (!running) return b0;
      const beat = beatAt(now());
      if (beat >= b0) return beat;
      return wrapped && loop ? beat + loop[1] - loop[0] : b0;
    },
    playing: () => running,
    setScore(s) {
      score = s;
      if (running) restart(beatAt(now()));
    },
    setSpeed(x) {
      const b = running ? beatAt(now()) : b0;
      speed = Math.max(0.25, Math.min(2, x));
      if (running) restart(b);
    },
    setMetronome(on) {
      metronome = on;
    },
    setSilent(t) {
      silent = t;
    },
    setOpenEnded(on) {
      openEnded = on;
    },
    setLoop(r) {
      loop = r && r[1] > r[0] ? r : null;
    },
    dispose() {
      running = false;
      clearInterval(timer);
      cancelPending();
    },
  };
}
