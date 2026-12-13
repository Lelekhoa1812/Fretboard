import { describe, expect, it } from 'vitest';
import { findBowedFingerClaims } from '../lib/coach/fretclaims';
import { reviewAnswer, givesFingers } from '../lib/agent/guards';
import { getTuning } from '../lib/theory/instruments';
import { workspaceSchema } from '../lib/agent/context';

const cello = getTuning('cello', 'standard');
const violin = getTuning('violin', 'standard');

describe('fingers an answer gives a bowed note are checked against first position', () => {
  it('accepts the fingers the first-position tool lists', () => {
    const ok = 'C2 (C string, open), D2 (finger 1), E2 (finger 3), G2 (open), A2 (G string, finger 1), B2 (finger 3), C3 (finger 4), D3 (open).';
    expect(findBowedFingerClaims(ok, 'cello', cello)).toEqual([]);
    expect(findBowedFingerClaims('A3 (finger 1), B3 (finger 2), D4: finger 4, E4 (open)', 'violin', violin)).toEqual([]);
  });
  it('reads "finger N on NOTE" and does not pair a comma-separated finger with the note before it', () => {
    const faithful = 'starting on open G2, going up with finger 1 on A2, finger 3 on B2, finger 4 on C3, then open D3, finger 1 on E3, finger 3 on F♯3, and finger 4 on G3.';
    expect(findBowedFingerClaims(faithful, 'cello', cello)).toEqual([]);
    expect(findBowedFingerClaims('finger 3 on A2 and finger 1 on D2', 'cello', cello).map((c) => c.claimed)).toEqual(['A2 with finger 3']);
    expect(findBowedFingerClaims('open G2, finger 1 on A2', 'cello', cello)).toEqual([]);
  });
  it('flags a note the instrument does not have in first position, and a wrong finger', () => {
    const bad = findBowedFingerClaims('Start on G1 (finger 1, fourth fret), then A2 (finger 3), then D2 (finger 3).', 'cello', cello);
    expect(bad.map((b) => b.claimed)).toEqual(['G1 with finger 1', 'A2 with finger 3', 'D2 with finger 3']);
    expect(bad[0]!.actual).toMatch(/not played in first position/);
    expect(bad[1]!.actual).toBe('finger 1 on the G string');
  });
  it('is quiet for notes with no finger, for other instruments, and for fretted ones', () => {
    expect(findBowedFingerClaims('G1 is far below a cello.', 'cello', cello)).toEqual([]);
    expect(findBowedFingerClaims('A2 (finger 3)', 'guitar', getTuning('guitar', 'standard'))).toEqual([]);
  });
  it('catches the round 9 cello two-octave answer that made its own fingering up', () => {
    const text = 'Start on the C string with G1 (finger 1, fourth fret), then play A1 (finger 3), B1 (finger 4), shift to the G string for C2 (finger 1), D2 (finger 3), E2 (finger 4), shift to the D string for F♯2 (finger 1), G2 (finger 2), A2 (finger 4).';
    expect(findBowedFingerClaims(text, 'cello', cello).length).toBeGreaterThanOrEqual(8);
  });
});

describe('the review asks for a correction', () => {
  const cws = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
  const pws = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('names the wrong bowed fingers and what first position says', () => {
    const note = reviewAnswer({ text: 'Start on G1 (finger 1), then D2 (finger 3).', called: ['lookup_scale', 'show_on_fretboard'], gaveFingers: true }, cws);
    expect(note).toMatch(/first position/);
    expect(note).toMatch(/G1 with finger 1/);
  });
  it('asks for a correction when fingers come with no tool that gave any', () => {
    const text = 'Gmaj7: G, B, D, F♯ (fingers 1, 2, 3, 5). Am7: A, C, E, G (fingers 1, 2, 3, 5). Bm7 (fingers 1, 2, 4, 5).';
    expect(reviewAnswer({ text, called: ['key_harmony'], gaveFingers: false }, pws)).toMatch(/no tool this turn returned any/);
    expect(reviewAnswer({ text, called: ['key_harmony', 'lookup_chord'], gaveFingers: true }, pws)).toBeNull();
  });
  it('does not correct a plan that only says to add a finger, or a few unnoted ones', () => {
    const vws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    const plan = 'Week 2: place finger 1 on the A string and the D string. Week 3: add finger 2 a tone above finger 1. Week 4: all four fingers, finger 3 and finger 4 last.';
    expect(reviewAnswer({ text: plan, called: ['save_practice_plan'], gaveFingers: false }, vws)).toBeNull();
  });
  it('leaves guitar alone and ignores a couple of finger mentions', () => {
    const g = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(reviewAnswer({ text: 'Use finger 1 here, finger 2 there, finger 3 on the next, finger 4 last.', called: [], gaveFingers: false }, g)).toBeNull();
    expect(reviewAnswer({ text: 'Use finger 1 on A, then finger 2.', called: ['lookup_scale'], gaveFingers: false }, pws)).toBeNull();
  });
  it('knows which tool results carry fingers', () => {
    expect(givesFingers('lookup_chord', {})).toBe(true);
    expect(givesFingers('key_harmony', {})).toBe(false);
    expect(givesFingers('lookup_scale', { pianoFingering: 'none stored' })).toBe(false);
    expect(givesFingers('lookup_scale', { inOrder: ['C2'] })).toBe(true);
  });
});

describe('a bowed answer that places a note on a fret', () => {
  const vws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('is asked to take the fret back', () => {
    const note = reviewAnswer({ text: 'Lightly touch the 12th fret of the A string and bow it.', called: ['fretboard_notes'], gaveFingers: true }, vws);
    expect(note).toMatch(/no frets/);
    expect(reviewAnswer({ text: 'Press down at fret 3 on the D string.', called: ['fretboard_notes'], gaveFingers: true }, workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' }))).toMatch(/no frets/);
  });
  it('is quiet when it only says there are no frets, and for fretted instruments', () => {
    expect(reviewAnswer({ text: 'A violin has no frets, so you place each finger by ear.', called: [] }, vws)).toBeNull();
    expect(reviewAnswer({ text: 'Press the 3rd fret on the A string.', called: ['lookup_chord'], gaveFingers: true }, workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' }))).toBeNull();
  });
});

describe('a bowed answer that words the finger after the string', () => {
  const cello = getTuning('cello', 'standard');
  it('reads "A2 on the G string, finger 1" as a claim and checks it', () => {
    expect(findBowedFingerClaims('A2 on the G string, finger 1', 'cello', cello)).toEqual([]);
    expect(findBowedFingerClaims('A2 on the G string, finger 4', 'cello', cello)).toHaveLength(1);
    expect(findBowedFingerClaims('A2 is played on the G string using finger 3', 'cello', cello)).toHaveLength(1);
  });
});

describe('there is no finger 5 outside the piano', () => {
  const cws = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
  it('is asked to use fingers 1 to 4', () => {
    for (const t of ['A3 on the D string, finger 5.', 'Use your 5th finger here.', 'Then the fifth finger comes down.', 'Fingers 6 and 7 follow.']) {
      expect(reviewAnswer({ text: t, called: ['fretboard_notes'], gaveFingers: true }, cws), t).toMatch(/fingers 1 to 4/);
    }
    expect(reviewAnswer({ text: 'Press fret 5 with finger 1.', called: ['lookup_chord'], gaveFingers: true }, workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' }))).toBeNull();
  });
  it('leaves the piano alone, where the thumb is 1 and the little finger is 5', () => {
    expect(reviewAnswer({ text: 'Right hand: C with finger 1, then G with finger 5.', called: ['lookup_chord'], gaveFingers: true }, workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' }))).toBeNull();
  });
});

describe('a bowed answer that words the finger as an ordinal', () => {
  const violin = getTuning('violin', 'standard');
  it('reads "first finger: D4" and "3rd finger on G4" as claims', () => {
    // D4 is the open D string on a violin, not a first-finger note.
    expect(findBowedFingerClaims('- **First finger**: D4 (same pitch as the open D)', 'violin', violin)).toHaveLength(1);
    expect(findBowedFingerClaims('Your third finger on G4 lands in tune.', 'violin', violin)).toEqual([]);
    expect(findBowedFingerClaims('Your second finger on G4 lands in tune.', 'violin', violin)).toHaveLength(1);
    expect(findBowedFingerClaims('E4 with the 1st finger, then F♯4 with the 2nd finger', 'violin', violin)).toEqual([]);
  });
});

describe('a finger is not linked to a note on the line above', () => {
  const violin = getTuning('violin', 'standard');
  it('keeps each bullet apart', () => {
    const list = 'G string, low finger 2: B♭3\n- G string, finger 3: C4 (middle C)\n- D string, open: D4\n- D string, low finger 1: E♭4';
    expect(findBowedFingerClaims(list, 'violin', violin)).toEqual([]);
    expect(findBowedFingerClaims('B♭3\n- G string, finger 3', 'violin', violin)).toEqual([]);
    expect(findBowedFingerClaims('B♭3 - G string, finger 3', 'violin', violin)).toHaveLength(1);
  });
});

describe('finger 0 is the open string', () => {
  it('accepts "G2 with finger 0" on the cello G string and refuses a wrong one', () => {
    const cello = getTuning('cello', 'standard');
    expect(findBowedFingerClaims('G2 with finger 0 on the G string', 'cello', cello)).toEqual([]);
    expect(findBowedFingerClaims('G2 with finger 2 on the G string', 'cello', cello)).toHaveLength(1);
  });
});
