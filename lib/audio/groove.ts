'use client';

import { stepTimes, voiceStroke, type Meter } from '../theory/rhythm';
import { click, now, stopAll, strum } from './synth';

export interface GrooveRun {
  meter: Meter;
  perBeat: number;
  pattern: string;
  swing?: number;
  bpm: number;
  /** One voicing (MIDI notes, low to high) per bar; loops. */
  bars: number[][];
  click?: boolean;
  onStep?: (bar: number, step: number) => void;
}

/**
 * Plays a groove with a look-ahead scheduler: notes are booked on the audio
 * clock a little ahead of time, so timing stays tight even when the page is
 * busy. Returns a stop function.
 */
export function playGroove(run: GrooveRun): () => void {
  const times = stepTimes(run.meter, run.perBeat, run.bpm, run.swing ?? 0);
  const barLen = (60 / run.bpm) * (times.length / run.perBeat);
  const stepsPerBeat = run.perBeat;
  let barStart = now() + 0.08;
  let bar = 0;
  let step = 0;
  let stopped = false;
  const timeouts: ReturnType<typeof setTimeout>[] = [];

  const schedule = () => {
    if (stopped) return;
    const horizon = now() + 0.15;
    while (barStart + times[step] < horizon) {
      const at = barStart + times[step];
      const voicing = run.bars.length ? run.bars[bar % run.bars.length] : [];
      const sound = voiceStroke(run.pattern[step], voicing);
      if (sound) strum(sound.midis, { when: at, gain: sound.gain, dir: sound.dir, gapMs: sound.gapMs, duration: sound.duration });
      if (run.click && step % stepsPerBeat === 0) click(at, step === 0);
      if (run.onStep) {
        const b = bar;
        const s = step;
        timeouts.push(setTimeout(() => !stopped && run.onStep!(b, s), Math.max(0, (at - now()) * 1000)));
      }
      step += 1;
      if (step >= times.length) {
        step = 0;
        bar += 1;
        barStart += barLen;
      }
    }
    if (timeouts.length > 64) timeouts.splice(0, timeouts.length - 64);
  };

  schedule();
  const timer = setInterval(schedule, 25);
  return () => {
    stopped = true;
    clearInterval(timer);
    timeouts.forEach(clearTimeout);
    stopAll();
  };
}
