import { judgeChord } from './check';
import type { AccidentalPreference } from '../theory/notes';

/**
 * Counts clean chord changes for the "one-minute changes" drill: the learner
 * switches between two chords for a minute, and every arrival at the other
 * chord, held long enough to ring, is one change. The first chord only starts
 * the count. Frames that are too quiet or unclear never count.
 */
export class ChangeCounter {
  count = 0;
  /** Index of the chord we are waiting to hear next. */
  expect = 0;
  private held: number | null = null;
  private started = false;

  constructor(
    private chords: [string, string],
    private pref: AccidentalPreference = 'sharps',
    private holdMs = 250,
  ) {}

  /** Feed one smoothed chroma frame (or null for silence) at time t in ms. Returns true when a change was counted. */
  push(chroma: number[] | null, t: number): boolean {
    if (!chroma) {
      this.held = null;
      return false;
    }
    const v = judgeChord(chroma, this.chords[this.expect], this.pref);
    if (v.kind !== 'match') {
      this.held = null;
      return false;
    }
    if (this.held === null) this.held = t;
    if (t - this.held < this.holdMs) return false;
    this.held = null;
    this.expect = 1 - this.expect;
    if (!this.started) {
      this.started = true;
      return false;
    }
    this.count++;
    return true;
  }

  /** The chord the learner should be heading for. */
  get next(): string {
    return this.chords[this.expect];
  }

  get hasStarted(): boolean {
    return this.started;
  }
}
