import { describe, expect, it } from 'vitest';
import { fingerstyle, melodyTab, pitchToMidi, placeLine, tabText, type Tab } from '@/lib/music/tab';
import { getTuning } from '@/lib/theory/instruments';

const g = getTuning('guitar', 'standard');
const NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

describe('pitches', () => {
  it('reads scientific pitch', () => {
    expect(pitchToMidi('C4')).toBe(60);
    expect(pitchToMidi('E2')).toBe(40);
    expect(pitchToMidi('F#3')).toBe(54);
    expect(pitchToMidi('Bb5')).toBe(82);
    expect(pitchToMidi('B#3')).toBe(60);
    expect(pitchToMidi('H4')).toBeNull();
  });
});

describe('placing a melody', () => {
  it('keeps a scale in one hand position', () => {
    const c = [60, 62, 64, 65, 67, 69, 71, 72];
    const p = placeLine(c, g);
    const fretted = p.filter((x) => x!.fret > 0).map((x) => x!.fret);
    expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
    p.forEach((x, i) => expect(g.strings[x!.string] + x!.fret).toBe(c[i]));
  });
});

describe('fingerstyle', () => {
  it('builds p-i-m-a from the standard C shape', () => {
    const t = fingerstyle([{ chord: 'C' }], 'pima-arpeggio', g);
    expect(t.events).toHaveLength(8);
    expect(t.events.slice(0, 4).map((e) => e.notes[0].midi)).toEqual([48, 55, 60, 64]); // C3 G3 C4 E4
    expect(t.events[0].notes[0]).toMatchObject({ string: 1, fret: 3, finger: 'p' });
  });
  it('alternates the bass in Travis picking and pinches beat 1', () => {
    const t = fingerstyle([{ chord: 'G' }], 'travis', g);
    expect(t.events[0].notes.map((n) => n.finger)).toEqual(['p', 'a']);
    expect(t.events[0].notes[0].string).not.toBe(t.events[2].notes[0].string);
  });
  it('fills 3/4 bars for a waltz', () => {
    const t = fingerstyle([{ chord: 'Am' }, { chord: 'E' }], 'waltz-arpeggio', g, [3, 4]);
    expect(t.bars).toBe(2);
    expect(t.events.filter((e) => e.bar === 1)[0].notes[0].midi).toBe(40); // E2 bass
  });
});

describe('chord melody (public-domain tune)', () => {
  // Ode to Joy, first phrase.
  const ode = ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4'].map((p, i) => ({ pitch: p, beats: i === 12 ? 1.5 : i === 13 ? 0.5 : i === 14 ? 2 : 1 }));
  it('puts the bass on beat 1 under the melody, on a lower string', () => {
    const t = melodyTab(ode, g, { chords: [{ chord: 'C' }, { chord: 'G' }, { chord: 'C' }, { chord: 'G' }] }) as Tab;
    expect('error' in t).toBe(false);
    const first = t.events[0];
    expect(first.notes).toHaveLength(2);
    expect(first.notes[0].midi % 12).toBe(0); // C bass
    expect(first.notes[0].string).toBeLessThan(first.notes[1].string);
    expect(t.bars).toBe(4);
    const txt = tabText(t, g, NAMES);
    expect(txt.split('\n')).toHaveLength(6);
    expect(txt.startsWith('e')).toBe(true);
  });
  it('moves a line written an octave too low into range, and says so', () => {
    const t = melodyTab(['C2', 'D2', 'E2', 'F2'].map((p) => ({ pitch: p, beats: 1 })), g) as Tab;
    expect('error' in t).toBe(false);
    expect(t.events.map((e) => e.notes[0].midi)).toEqual([48, 50, 52, 53]);
    expect(t.moved).toMatch(/up 1 octave/);
  });
  it('rejects a line scattered across octaves', () => {
    expect(melodyTab(['C0', 'C8', 'C0', 'C8'].map((p) => ({ pitch: p, beats: 1 })), g)).toMatchObject({ error: expect.stringMatching(/one octave/) });
  });
});

describe('pasted tab', () => {
  it('reads two bars of ASCII tab, high string first', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    const tab = `e|-------0-------|-------3-------|
B|-----1---1-----|-----0---0-----|
G|---0-------0---|---0-------0---|
D|-2-------------|---------------|
A|---------------|---------------|
E|---------------|-3-------------|`;
    const t = readAsciiTab(tab, g) as Tab;
    expect('error' in t).toBe(false);
    expect(t.bars).toBe(2);
    expect(t.events[0].notes[0]).toMatchObject({ string: 2, fret: 2, midi: 52 });
    expect(t.events.find((e) => e.bar === 1)!.notes[0]).toMatchObject({ string: 0, fret: 3 });
    expect(t.events.filter((e) => e.bar === 0)).toHaveLength(6);
  });
  it('explains what it needs when there is no tab', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    expect(readAsciiTab('just some words', g)).toMatchObject({ error: expect.stringMatching(/paste 6 lines/) });
  });
});

describe('compact notes', () => {
  it('reads pitch:beats tokens with rests and fractions', async () => {
    const { readNotes } = await import('@/lib/music/tab');
    expect(readNotes('Bb4:1 G5:3 F5:.5 r:1 Eb5 C#4:1/2')).toEqual([
      { pitch: 'Bb4', beats: 1 }, { pitch: 'G5', beats: 3 }, { pitch: 'F5', beats: 0.5 }, { pitch: 'rest', beats: 1 }, { pitch: 'Eb5', beats: 1 }, { pitch: 'C#4', beats: 0.5 },
    ]);
    expect(readNotes('Bb4:1 banana')).toMatchObject({ error: expect.stringMatching(/banana/) });
  });
});

describe('a playable phrase', () => {
  it('fills short progressions to four bars and ends on a held pinch', async () => {
    const { fingerstyle } = await import('@/lib/music/tab');
    const t = fingerstyle([{ chord: 'G' }, { chord: 'C' }], 'pima-arpeggio', g, [4, 4], 'open', { minBars: 4, cadence: true });
    expect(t.bars).toBe(4);
    expect(t.changes.join(' ')).toMatch(/2 times/);
    const last = t.events.at(-1)!;
    expect(last.bar).toBe(3);
    expect(last.dur).toBe(4);
    expect(last.notes.length).toBeGreaterThanOrEqual(3);
  });
  it('folds quick passing chords for beginners', async () => {
    const { phraseChords } = await import('@/lib/music/tab');
    const r = phraseChords([{ chord: 'D', beats: 1 }, { chord: 'G', beats: 1 }, { chord: 'D', beats: 1 }, { chord: 'A', beats: 1 }], 4, { simplify: true });
    expect(r.chords.every((c) => c.beats >= 2)).toBe(true);
    expect(r.chords.reduce((n, c) => n + c.beats, 0)).toBe(4);
  });
  it('alternates the thumb to the fifth', () => {
    const t = fingerstyle([{ chord: 'C' }], 'travis', g);
    const thumbs = t.events.flatMap((e) => e.notes.filter((n) => n.finger === 'p').map((n) => n.midi % 12));
    expect(new Set(thumbs)).toEqual(new Set([0, 7])); // C and G
  });
});

describe('jazz and rhythm', () => {
  it('keeps the 3rd and 7th in the fingers of a jazz voicing', async () => {
    const { fingerstyle } = await import('@/lib/music/tab');
    const t = fingerstyle(['Am7', 'D7', 'Gmaj7'].map((c) => ({ chord: c })), 'jazz-comp', g, [4, 4], 'neck');
    for (const [k, root] of [[0, 9], [1, 2], [2, 7]] as const) {
      const pcs = new Set(t.events.filter((e) => e.bar === k).flatMap((e) => e.notes.map((n) => (n.midi - root + 120) % 12)));
      expect(pcs.has(3) || pcs.has(4)).toBe(true); // a 3rd
      expect(pcs.has(10) || pcs.has(11)).toBe(true); // a 7th
    }
  });
  it('lets each note last until the next, so a comp bar adds up to four beats', async () => {
    const { fingerstyle } = await import('@/lib/music/tab');
    const t = fingerstyle([{ chord: 'Dm7' }], 'jazz-comp', g, [4, 4], 'neck');
    const total = t.events.filter((e) => e.bar === 0).reduce((n, e) => n + e.dur, 0);
    expect(total).toBeCloseTo(4);
    expect(t.events.map((e) => e.at)).toEqual([0, 1.5, 2]);
  });
});

describe('a pasted tab becomes a lesson', () => {
  const tabText = [
    'e|-------0-------|-------3-------|',
    'B|-----1---1-----|-----0---0-----|',
    'G|---0-------0---|---0-------0---|',
    'D|-2-------------|---------------|',
    'A|-3-------------|---------------|',
    'E|---------------|-3-------------|',
  ].join('\n');
  it('marks thumb and fingers and names each bar', async () => {
    const { readAsciiTab, teachable } = await import('@/lib/music/tab');
    const raw = readAsciiTab(tabText, g);
    if ('error' in raw) throw new Error(raw.error);
    const t = teachable(raw, 6);
    expect(t.events.every((e) => e.notes.every((n) => (n.string <= 2 ? n.finger === 'p' : ['i', 'm', 'a'].includes(n.finger!))))).toBe(true);
    expect(t.events[0].chord).toBe('C');
  });
  it('reads sixteenths when a bar is busier than eighths', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    const busy = ['e|0-0-0-0-0-0-0-0-0-0-|', 'B|--------------------|', 'G|--------------------|', 'D|--------------------|', 'A|--------------------|', 'E|--------------------|'].join('\n');
    const raw = readAsciiTab(busy, g);
    if ('error' in raw) throw new Error(raw.error);
    expect(raw.events.length).toBe(10);
  });
  it('show_tab reads a long tab from the user message when pasted is left out', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const out: any = await (buildTools(ws).show_tab as any).execute(
      { title: 'Mine', kind: 'pasted', source: 'user-supplied', level: 'beginner', bpm: 70 },
      { toolCallId: 't', messages: [{ role: 'user', content: [{ type: 'text', text: `Make this playable:\n${tabText}` }] }] },
    );
    expect(out.applied).toBe(true);
    expect(out.tab.bars).toBe(2);
    expect(out.tab.events[0].notes.some((n: any) => n.finger === 'p')).toBe(true);
  });
});

describe('the copyright gate', () => {
  const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
  const run = async (x: any) => {
    const { buildTools } = await import('@/lib/agent/tools');
    return (buildTools(ws).show_tab as any).execute({ title: 'X', level: 'beginner', bpm: 70, ...x }, { toolCallId: 't', messages: [] });
  };
  const chords = [{ chord: 'Am' }, { chord: 'F' }, { chord: 'C' }, { chord: 'G' }];
  it('turns a melody for a chords-only piece into an accompaniment, even with notes given', async () => {
    const out = await run({ kind: 'chord-melody', source: 'chords-only', chords, notes: 'A4:1 B4:1 C5:2' });
    expect(out.applied).toBe(true);
    expect(out.kind).toBe('fingerstyle');
    expect(out.notes.join(' ')).toMatch(/licensed sheet music/);
  });
  it('asks for the notes of a public-domain melody', async () => {
    const out = await run({ kind: 'chord-melody', source: 'public-domain', composerDied: 1849, chords });
    expect(out.error).toMatch(/public domain, so write its melody/);
  });
});

describe('lesson facts', () => {
  it('names the thumb and finger notes per bar and gives a true reason for the hardest bar', async () => {
    const { readAsciiTab, teachable, lessonFacts } = await import('@/lib/music/tab');
    const raw = readAsciiTab(['e|-----0-----|-----0-----|', 'B|---1---1---|---1---1---|', 'G|-0-------0-|-2-------2-|', 'D|-----------|-----------|', 'A|-3---------|-0---------|', 'E|-----------|-----------|'].join('\n'), g);
    if ('error' in raw) throw new Error(raw.error);
    const f = lessonFacts(teachable(raw, 6), ['E', 'A', 'D', 'G', 'B', 'e']);
    expect(f.bars).toBe(2);
    expect(f.perBar?.[0]).toMatch(/thumb C \(A string, fret 3\)/);
    expect(f.hardestBar).not.toMatch(/inside/);
  });
});

describe('leaked tool markup', () => {
  it('is removed from the reply', async () => {
    const { withoutToolMarkup } = await import('@/lib/agent/markup');
    expect(withoutToolMarkup('Here it is. <arg_key>kind</arg_key><arg_value>chord-melody</arg_value> Play slowly.')).toBe('Here it is. Play slowly.');
    expect(withoutToolMarkup('Streaming <arg_va')).toBe('Streaming');
    expect(withoutToolMarkup('Use the <b>card</b>.')).toBe('Use the <b>card</b>.');
  });
});
describe('ordinary replies', () => {
  it('keep their indentation', async () => {
    const { withoutToolMarkup } = await import('@/lib/agent/markup');
    expect(withoutToolMarkup('- one\n  - nested')).toBe('- one\n  - nested');
  });
});

describe('the copyright gate, harder cases', () => {
  const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
  const chords = [{ chord: 'Am' }, { chord: 'F' }, { chord: 'C' }, { chord: 'G' }];
  const run = async (x: any, userText = 'Teach me this song') => {
    const { buildTools } = await import('@/lib/agent/tools');
    return (buildTools(ws).show_tab as any).execute({ title: 'X', level: 'beginner', bpm: 70, chords, notes: 'A4:1 B4:1 C5:2 E5:1 D5:1', ...x }, { toolCallId: 't', messages: [{ role: 'user', content: userText }] });
  };
  it('does not take a named composer\'s tune as an exercise or a traditional tune', async () => {
    expect((await run({ kind: 'melody', source: 'composed-exercise', composer: 'Yiruma' })).kind).toBe('fingerstyle');
    expect((await run({ kind: 'melody', source: 'traditional', composer: 'Joe Hisaishi' })).kind).toBe('fingerstyle');
    expect((await run({ kind: 'melody', source: 'traditional', composer: 'Traditional' })).kind).toBe('melody');
  });
  it('takes user-supplied notes only when the user gave them', async () => {
    expect((await run({ kind: 'melody', source: 'user-supplied' })).kind).toBe('fingerstyle');
    expect((await run({ kind: 'melody', source: 'user-supplied' }, 'My tune: A4 B4 C5 E5 D5')).kind).toBe('melody');
  });
});

describe('a whole song as fingerstyle', () => {
  const parts = [
    { name: 'Intro', chords: [{ chord: 'Am' }, { chord: 'F' }] },
    { name: 'Verse', chords: [{ chord: 'C' }, { chord: 'G' }, { chord: 'Am' }, { chord: 'F' }], repeats: 2 },
    { name: 'Chorus', chords: [{ chord: 'F' }, { chord: 'G' }, { chord: 'C' }, { chord: 'Am' }] },
  ];
  it('arranges every section in order, as chapters', async () => {
    const { fingerstyleSong, lessonFacts } = await import('@/lib/music/tab');
    const t = fingerstyleSong(parts, 'travis', g);
    expect(t.bars).toBe(10);
    expect(t.sections).toEqual([{ name: 'Intro', from: 0, to: 1 }, { name: 'Verse', from: 2, to: 5, repeats: 2 }, { name: 'Chorus', from: 6, to: 9 }]);
    // Every chapter starts on its own first chord, and only the last ends on a held chord.
    expect(t.events.find((e) => e.bar === 2)!.chord).toBe('C');
    expect(t.events.filter((e) => e.bar === 9).length).toBeLessThan(t.events.filter((e) => e.bar === 5).length);
    for (const e of t.events) expect(e.bar).toBe(Math.floor(e.at / 4));
    const f = lessonFacts(t, ['E', 'A', 'D', 'G', 'B', 'e']);
    expect(f.chapters?.map((c) => c.chapter)).toEqual(['Intro (bars 1–2): Am, F', 'Verse (bars 3–6, played 2 times): C, G, Am, F', 'Chorus (bars 7–10): F, G, C, Am']);
  });
  const run = async (x: any) => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    return (buildTools(ws).show_tab as any).execute({ title: 'X', level: 'intermediate', bpm: 70, ...x }, { toolCallId: 't', messages: [] });
  };
  it('asks for find_song first when wholeSong has nothing to arrange', async () => {
    expect((await run({ kind: 'fingerstyle', source: 'chords-only', wholeSong: true })).error).toMatch(/find_song first/);
  });
  it('is built by show_tab from the sections given', async () => {
    const out = await run({ kind: 'fingerstyle', source: 'chords-only', sections: parts.map((p) => ({ name: p.name, chords: p.chords.map((c) => c.chord), repeats: p.repeats })) });
    expect(out.error).toBeUndefined();
    expect(out.tab.sections.map((c: { name: string }) => c.name)).toEqual(['Intro', 'Verse', 'Chorus']);
    expect(out.note).toMatch(/3 chapters/);
  });
});

describe('a tab in the user message', () => {
  it('is played as written, even when the model asks for a melody with notes of its own', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const tabText = ['e|-------0-------|-------3-------|', 'B|-----1---1-----|-----0---0-----|', 'G|---0-------0---|---0-------0---|', 'D|-2-------------|---------------|', 'A|---------------|---------------|', 'E|---------------|-3-------------|'].join('\n');
    const out = await (buildTools(ws).show_tab as any).execute(
      { title: 'X', level: 'beginner', bpm: 70, kind: 'melody', source: 'composed-exercise', notes: 'E4:1 F#4:1 G4:1 A4:1 B4:4' },
      { toolCallId: 't', messages: [{ role: 'user', content: `Make this playable:\n${tabText}` }] },
    );
    expect(out.kind).toBe('pasted');
    expect(out.tab.bars).toBe(2);
  });
});
