/**
 * The standard fingerings for one octave of each major scale on the piano, as method books print them
 * (right hand going up, left hand going up; coming down, each hand plays the same fingers in reverse).
 * Fingers: 1 thumb, 2 index, 3 middle, 4 ring, 5 little. They are plain facts of technique, so the coach
 * gets them from here and never from memory. Keyed by the tonic's pitch class.
 */
const MAJOR: Record<number, { rh: number[]; lh: number[] }> = {
  0: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // C
  1: { rh: [2, 3, 1, 2, 3, 4, 1, 2], lh: [3, 2, 1, 4, 3, 2, 1, 3] }, // D♭
  2: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // D
  3: { rh: [3, 1, 2, 3, 4, 1, 2, 3], lh: [3, 2, 1, 4, 3, 2, 1, 3] }, // E♭
  4: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // E
  5: { rh: [1, 2, 3, 4, 1, 2, 3, 4], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // F
  6: { rh: [2, 3, 4, 1, 2, 3, 1, 2], lh: [4, 3, 2, 1, 3, 2, 1, 4] }, // F♯ / G♭
  7: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // G
  8: { rh: [3, 4, 1, 2, 3, 1, 2, 3], lh: [3, 2, 1, 4, 3, 2, 1, 3] }, // A♭
  9: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [5, 4, 3, 2, 1, 3, 2, 1] }, // A
  10: { rh: [4, 1, 2, 3, 1, 2, 3, 4], lh: [3, 2, 1, 4, 3, 2, 1, 3] }, // B♭
  11: { rh: [1, 2, 3, 1, 2, 3, 4, 5], lh: [4, 3, 2, 1, 4, 3, 2, 1] }, // B
};

/**
 * The white-key natural minors whose method-book fingering is the same as the same-named major's
 * (A, E, D, G, C and F minor). The others (B, and every black-key minor) differ, so none is stored.
 */
const MINOR_LIKE_MAJOR = new Set([0, 2, 4, 5, 7, 9]);

/** One octave of a natural minor scale, for the keys where it is stored; null for any other. */
export function pianoMinorFingering(tonicPc: number, labels: string[]): { rightHand: string; leftHand: string; rule: string } | null {
  const pcs = ((tonicPc % 12) + 12) % 12;
  if (!MINOR_LIKE_MAJOR.has(pcs)) return null;
  const f = pianoMajorFingering(pcs, labels);
  return f && { ...f, rule: `This is the natural minor scale; its fingers are the same as the major scale of the same name. ${f.rule}` };
}

/** One octave of a major scale with its fingers for each hand, or null when this is not a major scale. */
export function pianoMajorFingering(tonicPc: number, labels: string[]): { rightHand: string; leftHand: string; rule: string } | null {
  const f = MAJOR[((tonicPc % 12) + 12) % 12];
  if (!f || labels.length !== 7) return null;
  const notes = [...labels, labels[0]];
  const line = (fs: number[]) => notes.map((n, i) => `${n} ${fs[i]}`).join(', ');
  return {
    rightHand: `going up: ${line(f.rh)}`,
    leftHand: `going up: ${line(f.lh)}`,
    rule: 'Coming down, each hand plays the same fingers in reverse. The thumb tucks under (or the hand crosses over the thumb) between the groups of three and four fingers; the thumb never plays a black key in these scales.',
  };
}
