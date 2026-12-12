import { describe, expect, it } from 'vitest';
import { milestones, type ProgressData } from '@/lib/progress/store';
import { planExample } from '@/components/practice/PracticePanel';

const empty = (events: ProgressData['events'] = []): ProgressData => ({ version: 1, level: null, minutes: {}, events, plan: null }) as unknown as ProgressData;

describe('practice milestones follow the instrument', () => {
  it('asks guitar, ukulele and piano players to have chords named', () => {
    for (const inst of ['guitar', 'ukulele', 'piano']) expect(milestones(empty(), inst).some((m) => m.id === 'heard')).toBe(true);
  });

  it('asks bass and bowed players to tune every open string instead', () => {
    const tuned = [
      { type: 'tuned' as const, note: 'G', t: 1 },
      { type: 'tuned' as const, note: 'D', t: 2 },
      { type: 'tuned' as const, note: 'C', t: 3 }, // not an open string on a violin
    ];
    const violin = milestones(empty(tuned), 'violin');
    expect(violin.some((m) => m.id === 'heard')).toBe(false);
    const t = violin.find((m) => m.id === 'tuned')!;
    expect(t.progress).toEqual([2, 4]);
    expect(t.detail).toMatch(/4 open strings/);
    expect(milestones(empty(), 'bass5').find((m) => m.id === 'tuned')!.progress).toEqual([0, 5]);
  });
});

describe('the plan example suits the instrument', () => {
  it('names something each instrument practises', () => {
    expect(planExample('guitar')).toMatch(/open chords/);
    expect(planExample('violin')).toMatch(/bowing/);
    expect(planExample('bass4')).toMatch(/bass lines/);
    expect(planExample('piano')).toMatch(/hands together/);
    expect(planExample('violin')).not.toMatch(/triad inversions/);
  });
});

describe('lesson steps keep fretting fingers to 1–4', () => {
  it('finds a fret number written as a finger', async () => {
    const { badFinger } = await import('@/lib/agent/tools');
    expect(badFinger('open A, finger 2 for B, finger 3 for C, finger 5 for D.')).toBe('finger 5');
    expect(badFinger('Use your 5th finger')).toBe('5th finger');
    expect(badFinger('fingers 1, 2 and 6')).toBe('fingers 1, 2 and 6');
    expect(badFinger('Fret 5 with finger 4, then fret 7 with finger 1.')).toBeNull();
    expect(badFinger('Play fret 5 on the A string.')).toBeNull();
  });
});

describe('starter pieces opened in Write and record', () => {
  it('names the instrument without nested brackets', async () => {
    const { PIECES, pieceFor, pieceOn } = await import('@/lib/playground/pieces');
    const ode = PIECES.find((p) => p.id === 'ode-to-joy')!;
    const on = pieceOn(ode, 'bass4');
    expect(pieceFor({ ...on.score, title: on.title }, 'bass4').title).toBe('Ode to Joy (4-string bass)');
    const g = pieceOn(ode, 'guitar');
    const s = pieceFor({ ...g.score, title: g.title }, 'guitar');
    expect(s.title).toBe('Ode to Joy (guitar)');
    expect(s.tracks[0].instrument).toBe('guitar');
  });
});

describe('the chord listener explains itself for the instrument', () => {
  it('does not ask a violinist or bassist to strum', async () => {
    const { chordsIntro } = await import('@/components/listen/ListenPanel');
    expect(chordsIntro('fretted', 'guitar')).toMatch(/^Strum/);
    expect(chordsIntro('bowed', 'violin')).toMatch(/^Bow two strings/);
    expect(chordsIntro('fretted', 'bass4')).toMatch(/hint/);
    expect(chordsIntro('keyboard', 'piano')).toMatch(/on the keys/);
  });
});

describe('coach starters on the Notes view', () => {
  it('name the lowest string of the instrument in hand', async () => {
    const { notesStarters } = await import('@/components/coach/CoachPanel');
    expect(notesStarters('guitar', 'standard')).toContain('Teach me the notes on the low E string');
    expect(notesStarters('bass4', 'standard')).toContain('Teach me the notes on the low E string');
    expect(notesStarters('violin', 'standard')).toEqual(['Which note am I playing?', 'Show me every C on the neck', 'Teach me the notes on the G string']);
    expect(notesStarters('cello', 'standard')).toContain('Teach me the notes on the C string');
    expect(notesStarters('ukulele', 'standard')).toContain('Teach me the notes on the G string');
    expect(notesStarters('piano', 'standard').join()).not.toMatch(/neck|string/);
  });
});

describe('the learning path speaks the instrument', () => {
  it('keeps frets, strings and capos out of piano and bowed goals', async () => {
    const { unitsFor, LEVELS } = await import('@/lib/lessons/curriculum');
    for (const inst of ['piano', 'violin', 'cello'])
      for (const lv of LEVELS)
        for (const u of unitsFor(lv, inst)) {
          const text = `${u.title} ${u.goals.join(' ')}`;
          expect(text, `${inst} ${u.id}`).not.toMatch(/\b(capo|barre|fret|frets|neck|box|6th and 5th strings|octave shape)\b/i);
        }
    expect(unitsFor('intermediate', 'guitar').find((u) => u.id === 'i4-sevenths')!.goals[1]).toMatch(/6th and 5th strings/);
  });
});

describe('surfaceName', () => {
  it('names where notes show in each instrument’s own words', async () => {
    const { surfaceName } = await import('../lib/theory/instruments');
    expect(surfaceName('guitar')).toBe('fretboard');
    expect(surfaceName('bass5')).toBe('fretboard');
    expect(surfaceName('violin')).toBe('fingerboard');
    expect(surfaceName('cello')).toBe('fingerboard');
    expect(surfaceName('piano')).toBe('keys');
  });
});

describe('first-position fingers for bowed scales', () => {
  const run = async (instrument: string) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await (tools.show_on_fretboard as any).execute({ kind: 'scale', root: 'D', scale: 'major' }, { toolCallId: 't', messages: [] })) as { firstPosition?: string[] };
  };
  it('spaces a cellist’s fingers a semitone apart', async () => {
    const r = await run('cello');
    expect(r.firstPosition).toContain('D string: D open, E 1, F♯ 3, G 4');
  });
  it('spaces a violinist’s fingers a tone apart', async () => {
    const r = await run('violin');
    expect(r.firstPosition).toContain('D string: D open, E 1, F♯ 2, G 3, A 4');
  });
  it('gives no list for fretted instruments', async () => {
    expect((await run('guitar')).firstPosition).toBeUndefined();
  });
});

describe('first-position fingers and double stops for bowed chords', () => {
  const run = async (instrument: string) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await (tools.show_on_fretboard as any).execute({ kind: 'chord', chord: 'C' }, { toolCallId: 't', messages: [] })) as { firstPosition?: string[]; doubleStops?: string[] };
  };
  it('names a violin’s C, E and G with the fingers that stop them', async () => {
    const r = await run('violin');
    expect(r.firstPosition).toContain('G string: G open, C 3');
    expect(r.firstPosition).toContain('D string: E 1, G 3');
    expect(r.doubleStops).toContain('G (G string, open) with E (D string, finger 1)');
    // Every double stop is two different chord notes, never a note outside C major.
    for (const d of r.doubleStops ?? []) expect(d).not.toMatch(/\b[ABDF][♯♭]? \(/);
  });
  it('gives no list for fretted instruments', async () => {
    const r = await run('guitar');
    expect(r.firstPosition).toBeUndefined();
    expect(r.doubleStops).toBeUndefined();
  });
});

describe('a fretted scale by string', () => {
  it('lists the ukulele’s A minor pentatonic in first position string by string', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument: 'ukulele', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = (await (tools.show_on_fretboard as any).execute({ kind: 'scale', root: 'A', scale: 'pentatonicMinor', fromFret: 0, toFret: 3 }, { toolCallId: 't', messages: [] })) as { byString?: string[]; stringOrder?: string };
    expect(r.stringOrder).toMatch(/G string is tuned high, so the C string is the lowest-pitched/);
    expect(r.byString).toEqual(['G string (string 4): G open, A fret 2 finger 2', 'C string (string 3): C open, D fret 2 finger 2', 'E string (string 2): E open, G fret 3 finger 3', 'A string (string 1): A open, C fret 3 finger 3']);
  });
  it('counts fingers from the lowest fret shown higher up the neck', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = (await (tools.show_on_fretboard as any).execute({ kind: 'scale', root: 'A', scale: 'pentatonicMinor', fromFret: 5, toFret: 8 }, { toolCallId: 't', messages: [] })) as { byString?: string[] };
    expect(r.byString?.[0]).toBe('E string (string 6): A fret 5 finger 1, C fret 8 finger 4');
    expect((r as { stringOrder?: string }).stringOrder).toBeUndefined();
  });

  it('a window wider than the hand puts the little finger on the top fret', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const tools = buildTools({ instrument: 'bass5' as never, tuning: 'standard', accidentals: 'flats', view: 'scale' } as never);
    const r = (await (tools.show_on_fretboard as any).execute({ kind: 'scale', root: 'E', scale: 'pentatonicMinor', fromFret: 0, toFret: 5 }, { toolCallId: 't', messages: [] })) as { byString?: string[] };
    expect(r.byString).toContain('A string (string 3): A open, B fret 2 finger 1, D fret 5 finger 4');
    expect(r.byString).toContain('B string (string 5): B open, D fret 3 finger 2, E fret 5 finger 4');
    expect(r.byString!.join(' ')).not.toMatch(/finger [05-9]/);
  });
  it('gives no list on piano', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = (await (tools.show_on_fretboard as any).execute({ kind: 'scale', root: 'A', scale: 'pentatonicMinor' }, { toolCallId: 't', messages: [] })) as { byString?: string[] };
    expect(r.byString).toBeUndefined();
  });
});

describe('bass root and fifth', () => {
  it('places each root low and its fifth in the same hand position', async () => {
    const { describeRootFifth } = await import('../lib/theory/bass');
    const { parseChordSymbol } = await import('../lib/theory/chords');
    const bass4 = [28, 33, 38, 43];
    expect(describeRootFifth(parseChordSymbol('G')!, bass4)).toBe('G: root G on the E string, fret 3; fifth D on the A string, fret 5');
    expect(describeRootFifth(parseChordSymbol('C')!, bass4)).toBe('C: root C on the A string, fret 3; fifth G on the D string, fret 5');
    expect(describeRootFifth(parseChordSymbol('E')!, bass4)).toBe('E: root E on the E string, open; fifth B on the A string, fret 2');
    expect(describeRootFifth(parseChordSymbol('Bdim')!, bass4)).toMatch(/fifth F on/);
    // Same pitch on two strings: the open string wins.
    expect(describeRootFifth(parseChordSymbol('Am')!, bass4)).toMatch(/^Am: root A on the A string, open;/);
  });
  it('is in the progression result on bass only', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = async (instrument: string) => (await (buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' })).show_progression as any).execute({ title: 'x', chords: ['G', 'C'] }, { toolCallId: 't', messages: [] })) as { bassPositions?: string[] };
    expect((await call('bass4')).bassPositions).toHaveLength(2);
    expect((await call('guitar')).bassPositions).toBeUndefined();
  });
});
