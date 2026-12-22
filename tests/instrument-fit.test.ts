import { placeName, stepWord } from '@/lib/theory/instruments';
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
    expect(r.firstPosition).toContain('D string: D3 open, E3 1, F♯3 3, G3 4');
  });
  it('spaces a violinist’s fingers a tone apart', async () => {
    const r = await run('violin');
    expect(r.firstPosition).toContain('D string: D4 open, E4 1, F♯4 2, G4 3, A4 4');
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
    expect(r.firstPosition).toContain('G string: G3 open, C4 3 (middle C)');
    expect(r.firstPosition).toContain('D string: E4 1, G4 3');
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

describe('bowed and fretted facts for scales and shown notes', () => {
  const exec = async (instrument: string, input: object) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await (tools.show_on_fretboard as any).execute(input, { toolCallId: 't', messages: [] })) as { startOn?: string; firstPosition?: string[]; byString?: string[] };
  };
  it('says where a cello G major scale starts, so the notes below the tonic are not the start', async () => {
    const r = await exec('cello', { kind: 'scale', root: 'G', scale: 'major' });
    expect(r.startOn).toMatch(/^start the scale on G2: G string, open/);
  });
  it('marks middle C on the viola and puts octaves on every stop', async () => {
    const r = await exec('viola', { kind: 'chord', chord: 'C' });
    expect(r.firstPosition?.join(' | ')).toMatch(/G string: G3 open, C4 3 \(middle C\)/);
  });
  it('gives an arpeggio shown as notes the same per-string facts, on bowed and fretted instruments', async () => {
    const cello = await exec('cello', { kind: 'notes', notes: ['C', 'E', 'G'] });
    expect(cello.firstPosition?.[0]).toMatch(/^C string: C2 open, E2 3/);
    const bass = await exec('bass4', { kind: 'notes', notes: ['G', 'B', 'D'] });
    expect(bass.byString?.length).toBe(4);
    expect(bass.firstPosition).toBeUndefined();
  });
});

describe('piano scale fingering comes from the app', () => {
  it('gives the standard fingers for each hand in each major scale, in the scale\'s own spelling', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const look = async (root: string, scale = 'major') => (await (tools.lookup_scale as any).execute({ root, scale }, { toolCallId: 't', messages: [] })) as { pianoFingering: { rightHand: string; leftHand: string } | string };
    const g = (await look('G')).pianoFingering as { rightHand: string; leftHand: string };
    expect(g.rightHand).toBe('going up: G 1, A 2, B 3, C 1, D 2, E 3, F♯ 4, G 5');
    expect(g.leftHand).toBe('going up: G 5, A 4, B 3, C 2, D 1, E 3, F♯ 2, G 1');
    const f = (await look('F')).pianoFingering as { rightHand: string };
    expect(f.rightHand).toBe('going up: F 1, G 2, A 3, B♭ 4, C 1, D 2, E 3, F 4');
    // Every scale has exactly one thumb in each group of the right hand and the left hand ends on a thumb or 3 to 5.
    for (const root of ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']) {
      const r = (await look(root)).pianoFingering as { rightHand: string; leftHand: string };
      expect(r.rightHand.match(/ 1(?=,|$)/g)?.length).toBeGreaterThanOrEqual(2);
      expect(r.leftHand.split(', ')).toHaveLength(8);
    }
    // A minor key with no stored fingering says so; the white-key natural minors that match their major now have one.
    expect(typeof (await look('B', 'minor')).pianoFingering).toBe('string');
    expect(typeof (await look('G', 'minor')).pianoFingering).toBe('object');
  });
});

describe('bowed teaching facts are in order and fingered, never counted from frets', () => {
  const tools = async (instrument: string) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    return buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' }));
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = async (t: any, name: string, input: object) => await t[name].execute(input, { toolCallId: 't', messages: [] });
  it('lists a cello C major arpeggio in pitch order with no note skipped', async () => {
    const r = await run(await tools('cello'), 'show_on_fretboard', { kind: 'chord', chord: 'C' });
    expect(r.inOrder).toEqual([
      'C2 (C string, open)',
      'E2 (C string, finger 3)',
      'G2 (G string, open)',
      'C3 (G string, finger 4)',
      'E3 (D string, finger 1)',
      'G3 (D string, finger 4)',
      'C4 (A string, finger 2, middle C)',
    ]);
  });
  it('lists a cello G major scale from its open G string up one octave', async () => {
    const r = await run(await tools('cello'), 'show_on_fretboard', { kind: 'scale', root: 'G', scale: 'major' });
    expect(r.inOrder.slice(0, 3)).toEqual(['G2 (G string, open)', 'A2 (G string, finger 1)', 'B2 (G string, finger 3)']);
    expect(r.inOrder.at(-1)).toMatch(/^G3 /);
    expect(r.inOrder).toHaveLength(8);
  });
  it('puts a violin D major scale in order, preferring the open A string to a fourth finger', async () => {
    const r = await run(await tools('violin'), 'show_on_fretboard', { kind: 'scale', root: 'D', scale: 'major' });
    expect(r.inOrder.join(' | ')).toMatch(/^D4 \(D string, open\) \| E4 \(D string, finger 1\) \| F♯4 \(D string, finger 2\) \| G4 \(D string, finger 3\) \| A4 \(A string, open\)/);
  });
  it('answers "where is a note" on the viola with octaves and fingers, not fret counts', async () => {
    const r = await run(await tools('viola'), 'fretboard_notes', { string: 4, fromFret: 0, toFret: 7 });
    expect(r.firstPosition.join(' | ')).toMatch(/G string: [^|]*C4 3 \(middle C\)/);
    expect(r.firstPosition.join(' | ')).not.toMatch(/C string: [^|]*C4/);
    expect(r.note).toMatch(/NOT a finger number/);
    // Every string is given, so a pitch that sits on two strings is not hidden.
    expect(r.firstPosition).toHaveLength(4);
    expect(r.bySemitone[0].string).toBe('A string');
  });
  it('still gives fretted instruments their fret-by-fret notes', async () => {
    const r = await run(await tools('guitar'), 'fretboard_notes', { string: 1, fromFret: 0, toFret: 3 });
    expect(r.strings[0].frets).toBe('0:E 1:F 2:Gb 3:G');
  });
});

describe('a scale on any string instrument is taught from tonic to octave in order', () => {
  const run = async (instrument: string, tuning: string, name: string, input: object) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const t = buildTools(workspaceSchema.parse({ instrument, tuning }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return await (t as any)[name].execute(input, { toolCallId: 't', messages: [] });
  };
  it('walks a bass G major scale from the low G up one octave, every note once', async () => {
    const r = await run('bass4', 'standard', 'show_on_fretboard', { kind: 'scale', root: 'G', scale: 'major' });
    expect(r.inOrder).toEqual([
      'G1 (E string, fret 3, finger 3)',
      'A1 (A string, open)',
      'B1 (A string, fret 2, finger 2)',
      'C2 (A string, fret 3, finger 3)',
      'D2 (D string, open)',
      'E2 (D string, fret 2, finger 2)',
      'F♯2 (D string, fret 4, finger 4)',
      'G2 (G string, open)',
    ]);
    expect(r.inOrderSpan).toMatch(/^one octave, tonic to tonic, 8 notes/);
  });
  it('spells a sharp key with sharps all the way up', async () => {
    const r = await run('bass4', 'standard', 'show_on_fretboard', { kind: 'scale', root: 'F♯', scale: 'major' });
    expect(r.inOrder.map((x: string) => x.split(' ')[0])).toEqual(['F♯1', 'G♯1', 'A♯1', 'B1', 'C♯2', 'D♯2', 'E♯2', 'F♯2']);
  });
  it('says a ukulele G major scale stops where open position ends instead of padding it', async () => {
    const r = await run('ukulele', 'standard', 'show_on_fretboard', { kind: 'scale', root: 'G', scale: 'major' });
    expect(r.inOrder).toEqual(['G4 (G string, open)', 'A4 (A string, open)', 'B4 (A string, fret 2, finger 2)', 'C5 (A string, fret 3, finger 3)']);
    expect(r.inOrderSpan).toBe('stops at C5 (4 of 8 notes): the rest of the octave needs a higher position, so do not invent fingers for it');
  });
  it('walks a baritone ukulele G major scale across its D G B E strings', async () => {
    const r = await run('ukulele', 'baritone', 'show_on_fretboard', { kind: 'scale', root: 'G', scale: 'major' });
    expect(r.inOrder.map((x: string) => x.split(' (')[0])).toEqual(['G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F♯4', 'G4']);
  });
  it('gives a bowed scale and arpeggio from lookup_scale and lookup_chord too, whichever the coach calls first', async () => {
    const sc = await run('viola', 'standard', 'lookup_scale', { root: 'A', scale: 'major' });
    expect(sc.inOrder).toEqual([
      'A3 (G string, finger 1)',
      'B3 (G string, finger 2)',
      'C♯4 (G string, high finger 3)',
      'D4 (D string, open)',
      'E4 (D string, finger 1)',
      'F♯4 (D string, finger 2)',
      'G♯4 (D string, high finger 3)',
      'A4 (A string, open)',
    ]);
    const ch = await run('cello', 'standard', 'lookup_chord', { symbols: ['C'] });
    expect(ch[0].inOrder[0]).toBe('C2 (C string, open)');
    expect(ch[0].inOrder).toHaveLength(7);
  });
});

describe('a bowed part opens with where the learner starts', () => {
  it('names the first notes with octave, string and finger', async () => {
    const { chordPart, partFacts } = await import('../lib/music/parts');
    const s = chordPart(['G', 'D', 'Em', 'C'].map((chord) => ({ chord, beats: 4 })), 'violin', 'beginner', { title: 't', bpm: 80, meter: [4, 4] });
    const f = partFacts(s, 'violin');
    // Every note is "name+octave (string, open|finger n)", the first being the G chord's root.
    expect(f.opening).toMatch(/^first notes in order: G\d \([A-G][♯♭]? string, (open|finger \d)\)(, [A-G][♯♭]?\d \([A-G][♯♭]? string, (open|finger \d)\))*$/);
    // G4 is the D string's third finger on a violin (D4 and a fourth above).
    if (/^first notes in order: G4/.test(f.opening ?? '')) expect(f.opening).toMatch(/^first notes in order: G4 \(D string, finger 3\)/);
  });
});

describe('staff reading comes from the app, with where to play the note', () => {
  const tools = async (instrument: string, tuning = 'standard') => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    return buildTools(workspaceSchema.parse({ instrument, tuning }));
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = async (t: any, input: object) => await t.read_staff.execute(input, { toolCallId: 't', messages: [] });
  it('gives the viola its alto clef: lines F A C E G, spaces G B D F, middle C on the middle line', async () => {
    const r = await read(await tools('viola'), {});
    expect(r.clef).toBe('alto');
    expect(r.lines).toEqual(['F3', 'A3', 'C4', 'E4', 'G4']);
    expect(r.spaces).toEqual(['G3', 'B3', 'D4', 'F4']);
    expect(r.middleC).toBe('middle C (C4) is written on the third line from the bottom (the middle line)');
    expect(r.yourInstrumentReads).toBe('alto clef, and treble clef for high passages');
  });
  it('answers "where is middle C on the viola" with the staff and the G string, third finger', async () => {
    const r = await read(await tools('viola'), { note: 'C4' });
    expect(r.written).toBe('C4 is written on the third line from the bottom (the middle line)');
    expect(r.onYourInstrument).toEqual(['G string, finger 3']);
  });
  it('places notes above and below the staff with the right ledger lines', async () => {
    const viola = await tools('viola');
    expect((await read(viola, { note: 'G3' })).written).toBe('G3 is written on the first space from the bottom');
    expect((await read(viola, { note: 'A4' })).written).toBe('A4 is written on the space just above the top line');
    expect((await read(viola, { note: 'E3' })).written).toBe('E3 is written on the space just below the bottom line');
    expect((await read(viola, { note: 'D3' })).written).toBe('D3 is written on ledger line 1 below the staff');
    expect((await read(viola, { note: 'C3' })).written).toBe('C3 is written on the space below ledger line 1');
  });
  it('knows the standard clefs: middle C below treble, above bass, fourth line of tenor', async () => {
    const t = await tools('cello');
    expect((await read(t, { clef: 'treble' })).middleC).toMatch(/ledger line 1 below the staff/);
    expect((await read(t, { clef: 'bass' })).middleC).toMatch(/ledger line 1 above the staff/);
    expect((await read(t, { clef: 'tenor' })).middleC).toMatch(/fourth line from the bottom/);
    expect((await read(t, { clef: 'bass' })).lines).toEqual(['G2', 'B2', 'D3', 'F3', 'A3']);
    expect((await read(t, { clef: 'bass' })).spaces).toEqual(['A2', 'C3', 'E3', 'G3']);
    expect((await read(t, { clef: 'treble' })).lines).toEqual(['E4', 'G4', 'B4', 'D5', 'F5']);
    expect((await read(t, {})).yourInstrumentReads).toMatch(/some older editions write it an octave higher than it sounds/);
  });
  it('says a sharp sits at its letter\'s height, and where to play a note on other instruments', async () => {
    const piano = await tools('piano');
    expect((await read(piano, { note: 'F#4' })).written).toBe('F♯4 is written on the first space from the bottom, at the same height as F4, with a sharp sign before it');
    expect((await read(piano, { note: 'C4' })).onYourInstrument).toEqual(['the C4 key (middle C)']);
    const bass = await tools('bass4');
    // The same pitch on three strings: the open string first, then the higher frets.
    expect((await read(bass, { note: 'G2' })).onYourInstrument).toEqual(['G string, open', 'D string, fret 5', 'A string, fret 10']);
    expect((await read(bass, { note: 'G1' })).onYourInstrument).toEqual(['E string, fret 3']);
    expect((await read(bass, {})).yourInstrumentReads).toMatch(/written an octave higher than it sounds/);
    expect((await read(await tools('violin'), { note: 'G6' })).onYourInstrument?.[0]).toMatch(/needs a higher position/);
    expect((await read(bass, { note: 'H9' })).error).toMatch(/Could not read/);
  });
});

describe('bowed result details a teacher relies on', () => {
  const run = async (instrument: string, name: string, input: object) => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const t = buildTools(workspaceSchema.parse({ instrument, tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return await (t as any)[name].execute(input, { toolCallId: 't', messages: [] });
  };
  it('starts a violin D major scale on the open D string, not on a fourth finger of the G string', async () => {
    const r = await run('violin', 'show_on_fretboard', { kind: 'scale', root: 'D', scale: 'major' });
    expect(r.startOn).toMatch(/^start the scale on D4: D string, open;/);
    const a = await run('violin', 'show_on_fretboard', { kind: 'scale', root: 'A', scale: 'major' });
    expect(a.startOn).toMatch(/^start the scale on A3: G string, finger 1/);
  });
  it('explains "high finger 3" once, wherever the ordered list uses it', async () => {
    const r = await run('viola', 'lookup_scale', { root: 'A', scale: 'major' });
    expect(r.fingerKey).toBe('high finger 3 = the third finger a semitone higher than usual, close to the fourth');
    const none = await run('violin', 'show_on_fretboard', { kind: 'scale', root: 'D', scale: 'major' });
    expect(none.fingerKey).toBeUndefined();
  });
  it('gives a cello chord lookup no fret voicings, which a fretless instrument has none of', async () => {
    const r = await run('cello', 'lookup_chord', { symbols: ['C'] });
    expect(r[0].voicings).toBeUndefined();
    expect(r[0].firstPosition).toBeDefined();
    expect(r[0].doubleStops).toBeDefined();
    const g = await run('guitar', 'lookup_chord', { symbols: ['C'] });
    expect(g[0].voicings.length).toBeGreaterThan(0);
  });
});

describe('what a non-guitar teacher is given to say', () => {
  it('names the usual fingers for each piano chord voicing', async () => {
    const { pianoVoicings } = await import('../lib/agent/tools');
    const { parseChordSymbol } = await import('../lib/theory/chords');
    const c = pianoVoicings(parseChordSymbol('C')!);
    expect(c[0].fingers).toBe('right hand 1 3 5 (lowest key to highest); left hand 5 3 1 (lowest key to highest)');
    expect(c[1].fingers).toMatch(/^right hand 1 2 5 /);
    const m7 = pianoVoicings(parseChordSymbol('Cmaj7')!);
    expect(m7[0].fingers).toMatch(/^right hand 1 2 3 5 .*left hand 5 3 2 1 /);
  });
  it('words a bass groove as notes, not strums, and leaves a guitar groove alone', async () => {
    const { groovePlayed, GROOVE_BY_ID, describePattern } = await import('../lib/theory/rhythm');
    const q = GROOVE_BY_ID.get('quarters')!;
    expect(groovePlayed(q, 'bass4')).toEqual({ name: 'Quarter notes', how: expect.stringMatching(/^One note on every beat/) });
    expect(groovePlayed(q, 'guitar').name).toBe('Quarter-note downstrums');
    const fold = groovePlayed(GROOVE_BY_ID.get('blues-shuffle')!, 'cello');
    expect(fold.note).toMatch(/never say strum/);
    expect(describePattern('D-D-D-D-', '4/4', 2, true)).toBe('1 note, 2 note, 3 note, 4 note');
    expect(describePattern('D-D-D-D-', '4/4', 2)).toMatch(/1 down/);
  });
  it('spells a quiz by the root it was given', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const t = buildTools(workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (t as any).create_quiz.execute({ topic: 'neck_notes', count: 3, level: 'easy', root: 'F#' }, { toolCallId: 'q', messages: [] });
    expect(r.applied).toBe(true);
  });
});

describe('a groove is described in the words of the instrument that plays it', () => {
  it('never tells a bass, piano or bowed player to strum, pick or stroke', async () => {
    const { GROOVES, groovePlayed } = await import('../lib/theory/rhythm');
    for (const instrument of ['bass4', 'bass5', 'piano', 'violin', 'viola', 'cello']) {
      for (const g of GROOVES) {
        const p = groovePlayed(g, instrument);
        expect(`${p.name}. ${p.how}`, `${g.id} on ${instrument}`).not.toMatch(/\bstrum|\bstroke|\bdownstroke|\bupstroke|palm-mut|\bthumb\b|\bfingers pluck|\bstring[s]?\b/i);
      }
    }
  });
  it('keeps the guitar wording for a guitar and a ukulele', async () => {
    const { GROOVE_BY_ID, groovePlayed } = await import('../lib/theory/rhythm');
    const g = GROOVE_BY_ID.get('funk-sixteenths')!;
    expect(groovePlayed(g, 'guitar').how).toMatch(/ghost strums/);
    expect(groovePlayed(g, 'ukulele').how).toMatch(/ghost strums/);
  });
});

describe('how a place on a string is said', () => {
  it('counts frets on fretted instruments and semitones on bowed ones, never "position"', () => {
    expect([placeName('fretted', 0), placeName('fretted', 3)]).toEqual(['open', 'fret 3']);
    expect([placeName('bowed', 0), placeName('bowed', 1), placeName('bowed', 5)]).toEqual(['open', '1 semitone up', '5 semitones up']);
    expect([stepWord('fretted'), stepWord('bowed')]).toEqual(['fret', 'semitone']);
  });
});
