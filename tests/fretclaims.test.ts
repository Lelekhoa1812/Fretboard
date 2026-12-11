import { describe, expect, it } from 'vitest';
import { findFretClaims } from '@/lib/coach/fretclaims';
import { getTuning } from '@/lib/theory/instruments';

const g = getTuning('guitar', 'standard');

describe('notes claimed for a fret', () => {
  it('catches a miscounted fret', () => {
    const f = findFretClaims('The 2nd fret on the B string is G♯, which would give E major.', g);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ verdict: 'mismatch', fret: 2, actual: 'C♯', claimed: 'G♯' });
  });
  it('accepts right claims in each wording', () => {
    const text = 'The G string at the 1st fret gives G♯. Fret 3 on the low E string is G. The 5th fret of the 2nd string is E.';
    const f = findFretClaims(text, g);
    expect(f.map((x) => x.verdict)).toEqual(['ok', 'ok', 'ok']);
  });
  it('follows the tuning', () => {
    expect(findFretClaims('The 2nd fret on the low D string is E.', getTuning('guitar', 'dropD'))[0].verdict).toBe('ok');
  });
});
