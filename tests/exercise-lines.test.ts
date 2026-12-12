import { describe, expect, it } from 'vitest';
import { PIECES, pieceOn } from '@/lib/playground/pieces';
import { arrangeFor } from '@/lib/playground/arrange';

const fourChords = PIECES.find((p) => p.id === 'four-chords')!;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The note names the learner is asked to play, in order. */
const learnerNotes = (instrument: string) => {
  const a = arrangeFor(pieceOn(fourChords, instrument).score, instrument);
  return a.score.notes
    .filter((n) => a.learner.includes(n.track))
    .sort((x, y) => x.start - y.start)
    .map((n) => NAMES[n.midi % 12]);
};

describe('the four-chord exercise on each instrument', () => {
  it('is broken chords on string instruments that play one note at a time', () => {
    for (const inst of ['violin', 'viola', 'cello', 'guitar', 'ukulele']) {
      expect(pieceOn(fourChords, inst).title).toBe('Broken chords: C, G, Am, F');
      expect(learnerNotes(inst).join(' ')).toBe('C E G E B D G D C E A E C F A F C E G');
    }
  });

  it('keeps the app playing the roots under the broken chords', () => {
    const a = arrangeFor(pieceOn(fourChords, 'violin').score, 'violin');
    const app = a.score.notes.filter((n) => !a.learner.includes(n.track)).map((n) => NAMES[n.midi % 12]);
    expect(app).toEqual(['C', 'G', 'A', 'F', 'C']);
  });

  it('is the root notes on bass and both hands on piano', () => {
    expect(pieceOn(fourChords, 'bass4').title).toBe('Four chords: C, G, Am, F');
    expect(learnerNotes('bass4').join(' ')).toBe('C G A F C');
    const piano = pieceOn(fourChords, 'piano');
    expect(piano.title).toBe('Four chords: C, G, Am, F');
    expect(piano.score.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
  });

  it('leaves the other starters as they were', () => {
    const ode = PIECES.find((p) => p.id === 'ode-to-joy')!;
    expect(pieceOn(ode, 'violin').score).toBe(ode.score);
    const scale = PIECES.find((p) => p.id === 'c-major-scale')!;
    expect(pieceOn(scale, 'bass4').title).toBe('C major scale, up and down');
  });
});
