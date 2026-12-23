/** A recording of the learner's own playing, lined up against the piece. */

/** How loud to play a take back: phone microphones record quietly with their gain control off. */
export function takeGain(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak > 0 ? Math.min(6, 0.8 / peak) : 1;
}

/**
 * How far into a recording the music starts: the recorder runs from before the count-in, and what
 * is played along is heard late by the speaker delay.
 */
export function takeOffset(recordedFrom: number, musicFrom: number, outputDelay: number): number {
  return Math.max(0, musicFrom - recordedFrom + outputDelay);
}
