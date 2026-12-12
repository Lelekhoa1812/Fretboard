import { describe, expect, it } from 'vitest';
import { findShapes } from '@/lib/coach/shapes';
import { getTuning } from '@/lib/theory/instruments';

const g = getTuning('guitar', 'standard');
const one = (text: string) => {
  const f = findShapes(text, g);
  expect(f).toHaveLength(1);
  return f[0];
};

describe('shapes in coach text', () => {
  it('finds dashed, spaced, compact and backticked shapes', () => {
    expect(one('The open D chord is **x-x-0-2-3-2**.').frets).toEqual([null, null, 0, 2, 3, 2]);
    expect(one('D major: x x 0 2 3 2').verdict).toBe('ok');
    expect(one('Play C as `x32010`.')).toMatchObject({ verdict: 'ok', claimed: 'C' });
    expect(one('An E-shape barre at fret 10: 10-12-12-11-10-10 makes D.').verdict).toBe('unnamed');
  });

  it('checks the shape against the chord named before it', () => {
    expect(one('G major: 3-2-0-0-0-3')).toMatchObject({ verdict: 'ok' });
    expect(one('Em is 0-2-2-0-0-0')).toMatchObject({ verdict: 'ok' });
    expect(one('Am7: x-0-2-0-1-0')).toMatchObject({ verdict: 'ok' });
    expect(one('F: 1-3-3-2-1-1')).toMatchObject({ verdict: 'ok' });
    expect(one('The open A minor chord is x02210')).toMatchObject({ verdict: 'ok' });
  });

  it('flags a shape that is not the named chord, and says what it is', () => {
    const f = one('G major: x-x-0-2-3-2');
    expect(f).toMatchObject({ verdict: 'mismatch', claimed: 'G', actual: 'D' });
    expect(one('Em: 0-2-2-1-0-0')).toMatchObject({ verdict: 'mismatch', actual: 'E' });
  });

  it('takes the chord from the line above when the shape starts its own line', () => {
    expect(one('**Open D major**\nx-x-0-2-3-2')).toMatchObject({ verdict: 'ok', claimed: 'D' });
  });

  it('does not read string names as chords', () => {
    expect(one('Fret the A string at 2 and the D string: x-0-2-2-2-0').verdict).toBe('unnamed');
  });

  it('ignores times, dates, scores and ranges', () => {
    expect(findShapes('Practise for 10-15 minutes on 2026-12-11, aim for 30 changes in 60 seconds, tempo 80-100.', g)).toHaveLength(0);
    expect(findShapes('Call 0412 345 678 or see section 1.2.3.4.5.6', g)).toHaveLength(0);
  });

  it('uses the instrument string count', () => {
    const uke = getTuning('ukulele', 'standard');
    expect(findShapes('C on ukulele: 0-0-0-3', uke)[0]).toMatchObject({ verdict: 'ok' });
    expect(findShapes('In 2026 we...', uke)).toHaveLength(0);
    expect(findShapes('C on ukulele: 0-0-0-3', g)).toHaveLength(0);
  });
});

describe('shapes: claims taken from real coach answers', () => {
  it('reads extended symbols, bold headings and skips note lists', () => {
    expect(one('- **Cmaj7#11** (x-3-4-0-0-0): Raises the 4th')).toMatchObject({ claimed: 'Cmaj7♯11' });
    expect(one('The open D major chord is played as:\n\n**x x 0 2 3 2** (from low E)')).toMatchObject({ verdict: 'ok' });
    expect(one('- **Am9** (ii): A–C–E–G–B — try the 5th-fret shape (x-12-11-12-10-12)')).toMatchObject({ claimed: 'Am9', verdict: 'mismatch' });
    expect(one('- **Cmaj9** (x-3-2-0-0-0): Same shape')).toMatchObject({ verdict: 'mismatch', actual: 'Cmaj7' });
  });
});

describe('shapes: string names in headings', () => {
  it('does not read "low E to high E" as a chord', () => {
    expect(one('The easiest Am chord is the open position:\n\n**Fingering (from low E to high E):**\n\nx 0 2 2 1 0')).toMatchObject({ claimed: 'Am', verdict: 'ok' });
  });
});

describe('the article "A"', () => {
  it('is not read as the chord a shape claims', () => {
    const f = one('The ii chord in Bb major is **Cm7**.\n\nA common fingering is: **x-3-5-3-4-3** (barre at fret 3).');
    expect(f.verdict).not.toBe('mismatch');
    expect(f.claimed).toBeUndefined();
  });
  it('still reads A as the chord when it names one', () => {
    expect(one('A chord: x02220').claimed).toBe('A');
  });
});

describe('tunings and power chords near a shape', () => {
  const dropD = getTuning('guitar', 'dropD');
  it('does not read a tuning list as the chord, and reads "the D power chord" as D5', () => {
    const text = 'In drop D tuning (D A D G B E), the D power chord is:\n\n**x 5 0 2 x x**\n\n- B and high E strings: muted';
    const f = findShapes(text, dropD);
    expect(f).toHaveLength(1);
    expect(f[0].verdict).toBe('ok');
    expect(f[0].claimed).toBe('D5');
  });
  it('still catches a wrong shape named as a chord', () => {
    expect(findShapes('The D chord: x32010', g)[0].verdict).toBe('mismatch');
  });
  it('reads "G5 (5 5 5 x x x)" as naming G5, not an earlier lone D', () => {
    const dropD = getTuning('guitar', 'dropD');
    const f = findShapes('The bottom strings are tuned D, A, and D, so a one-finger barre at fret 5 gives you G5 (5 5 5 x x x).', dropD);
    expect(f[0]).toMatchObject({ verdict: 'ok', claimed: 'G5' });
  });
});
