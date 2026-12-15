import { describe, expect, it, vi } from 'vitest';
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
    expect(out.error).toMatch(/Write one phrase \(4 to 8 bars\)/);
    expect(out.error).not.toMatch(/public domain/);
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

describe('tab with rhythm lines and sections', () => {
  // Builds one system: notes on the top string at the given columns, the rhythm marks above them.
  const system = (label: string, bars: Array<Array<[number, string, number]>>) => {
    const width = 12;
    const top: string[] = Array.from({ length: bars.length * (width + 1) }, (_, i) => ((i + 1) % (width + 1) === 0 ? '|' : '-'));
    const marks = Array.from({ length: 2 + top.length }, () => ' ');
    bars.forEach((notes, b) => {
      for (const [col, mark, fret] of notes) {
        const at = b * (width + 1) + col;
        top[at] = String(fret);
        [...mark].forEach((ch, k) => (marks[2 + at + k] = ch));
      }
    });
    const empty = top.map((c) => (c === '|' ? '|' : '-')).join('');
    return [label, `[tab]${marks.join('').trimEnd()}`, `e|${top.join('')}`, ...['B', 'G', 'D', 'A', 'E'].map((s) => `${s}|${empty}`), '[/tab]', 'some words between systems'].join('\n');
  };
  const waltz = [[[1, 'Q.', 0], [5, 'E', 2], [9, 'Q', 3]], [[1, 'H', 5], [9, 'Q', 3]]] as Array<Array<[number, string, number]>>;
  const text = [system('[Intro]', waltz), system('[Verse]', waltz), system('[Verse]', waltz)].join('\n\n');

  it('times every note by the rhythm written above it and finds the time signature', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    const t = readAsciiTab(text, g) as Tab;
    expect(t.meter).toEqual([3, 4]);
    expect(t.bars).toBe(6);
    expect(t.events.slice(0, 5).map((e) => [e.at, e.dur])).toEqual([[0, 1.5], [1.5, 0.5], [2, 1], [3, 2], [5, 1]]);
  });
  it('makes chapters from the tab’s own section names', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    const t = readAsciiTab(text, g) as Tab;
    expect(t.sections).toEqual([{ name: 'Intro', from: 0, to: 1 }, { name: 'Verse', from: 2, to: 3 }, { name: 'Verse 2', from: 4, to: 5 }]);
  });
  it('reads the tab from an Ultimate Guitar page', async () => {
    const { readUltimateGuitar, tabLinkIn } = await import('@/lib/songs/tabpage');
    const store = JSON.stringify({ store: { page: { data: { tab: { song_name: 'Waltz', artist_name: 'Me', type: 'Tabs' }, tab_view: { wiki_tab: { content: text } } } } } });
    const html = `<div class="js-store" data-content="${store.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`;
    const got = readUltimateGuitar(html)!;
    expect(got.title).toBe('Waltz');
    expect(got.text).not.toMatch(/\[tab\]/);
    expect(tabLinkIn('play this https://tabs.ultimate-guitar.com/tab/me/waltz-tabs-1 please')).toBe('https://tabs.ultimate-guitar.com/tab/me/waltz-tabs-1');
    expect(tabLinkIn('see https://example.com/about')).toBeNull();
  });
  it('show_tab loads only a link the user gave, and plays that tab', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const store = JSON.stringify({ store: { page: { data: { tab: { song_name: 'Waltz', artist_name: 'Me', type: 'Tabs' }, tab_view: { wiki_tab: { content: text } } } } } });
    const page = `<div class="js-store" data-content="${store.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`;
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      seen.push(String(u));
      return new Response(page, { status: 200, headers: { 'content-type': 'text/html' } });
    });
    try {
      const run = (said: string, extra: object = {}) =>
        (buildTools(ws).show_tab as any).execute({ title: 'Waltz', level: 'intermediate', bpm: 90, kind: 'fingerstyle', source: 'chords-only', chords: [{ chord: 'C' }], ...extra }, { toolCallId: 't', messages: [{ role: 'user', content: said }] });
      const out = await run('Teach me this: https://tabs.ultimate-guitar.com/tab/me/waltz-tabs-1');
      expect(out.kind).toBe('pasted');
      expect(out.from.site).toBe('tabs.ultimate-guitar.com');
      expect(out.tab.sections.map((c: { name: string }) => c.name)).toEqual(['Intro', 'Verse', 'Verse 2']);
      expect((await run('Teach me Waltz', { kind: 'pasted', url: 'http://169.254.169.254/latest' })).error).toMatch(/Only a link the user gave/);
      expect(seen).toEqual(['https://tabs.ultimate-guitar.com/tab/me/waltz-tabs-1']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('show_tab without a source', () => {
  it('treats a pasted tab as the user’s and a melody as not free to write', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const tool = buildTools(ws).show_tab as any;
    expect(tool.inputSchema.safeParse({ title: 'X', level: 'beginner', bpm: 72, kind: 'pasted', url: 'https://tabs.ultimate-guitar.com/tab/a/b-tabs-1' }).success).toBe(true);
    const out = await tool.execute({ title: 'X', level: 'beginner', bpm: 70, kind: 'melody', notes: 'C4:1 D4:1 E4:2', chords: [{ chord: 'C' }] }, { toolCallId: 't', messages: [] });
    expect(out.kind).toBe('fingerstyle');
  });
});

describe('Songsterr note data', () => {
  const n = (string: number, fret: number, extra: object = {}) => ({ string, fret, ...extra });
  const beat = (d: [number, number], notes: object[]) => ({ duration: d, notes });
  // Bar A: melody on top in voice 1, bass in voice 2. Bar B: a dotted note and a tie. Bar C: a 2/4 bar.
  const track = {
    tuning: [64, 59, 55, 50, 45, 40],
    capo: 2,
    automations: { tempo: [{ measure: 0, bpm: 66 }] },
    measures: [
      { signature: [4, 4], voices: [{ beats: [beat([1, 4], [n(0, 0)]), beat([1, 4], [n(1, 1)]), beat([1, 2], [n(0, 3)])] }, { beats: [beat([1, 1], [n(4, 3)])] }] },
      { repeatStart: true, voices: [{ beats: [beat([3, 8], [n(0, 5)]), beat([1, 8], [n(0, 5, { tie: true })]), beat([1, 2], [n(2, 2)])] }, { beats: [beat([1, 1], [n(5, 0)])] }] },
      { repeat: 2, alternateEnding: [1], voices: [{ beats: [beat([1, 1], [n(0, 1)])] }] },
      { alternateEnding: [2], voices: [{ beats: [beat([1, 1], [n(0, 2)])] }] },
      { signature: [2, 4], voices: [{ beats: [beat([1, 2], [n(0, 0)])] }] },
      { signature: [2, 4], voices: [{ beats: [beat([1, 2], [n(0, 0)])] }] },
    ],
  };
  it('plays repeats with their endings in order', async () => {
    const { playingOrder } = await import('@/lib/songs/songsterr');
    expect(playingOrder(track.measures as any)).toEqual([0, 1, 2, 1, 3, 4, 5]);
  });
  it('places every note with its true length, the bass on the thumb, and keeps 2/4 bars in time', async () => {
    const { readSongsterrTrack } = await import('@/lib/songs/songsterr');
    const got = readSongsterrTrack(track as any) as any;
    expect(got.capo).toBe(2);
    expect(got.bpm).toBe(66);
    const t = got.tab;
    // Five bars of 4/4 (one played twice), then two 2/4 bars that make one full bar: 6 bars.
    expect(t.bars).toBe(6);
    const first = t.events.filter((e: any) => e.bar === 0);
    expect(first.map((e: any) => [e.at, e.dur])).toEqual([[0, 4], [1, 1], [2, 2]]);
    expect(first[0].notes.map((x: any) => [x.string, x.finger])).toEqual([[1, 'p'], [5, 'a']]);
    // The dotted quarter lasts 1.5 beats; the tied note is not picked again.
    const second = t.events.filter((e: any) => e.bar === 1);
    expect(second.map((e: any) => e.at - 4)).toEqual([0, 2]);
    expect(second[0].notes.find((x: any) => x.string === 5).fret).toBe(5);
    expect(t.events.filter((e: any) => e.bar === 5).map((e: any) => e.at)).toEqual([20, 22]);
  });
  it('loads a Songsterr link through its page and its part data', async () => {
    const { gzipSync } = await import('node:zlib');
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const state = { meta: { current: { songId: 1, revisionId: 2, image: 'img.v1', title: 'Song', artist: 'Band', defaultTrack: 0, tracks: [{ partId: 0, isGuitar: true, tuning: track.tuning }] } } };
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      seen.push(String(u));
      if (String(u).includes('songsterr.com')) return new Response(`<html><script id="state" type="application/json">${JSON.stringify(state)}</script></html>`, { status: 200 });
      return new Response(gzipSync(JSON.stringify(track)), { status: 200 });
    });
    try {
      const out = await (buildTools(ws).show_tab as any).execute({ title: 'Song', level: 'intermediate', bpm: 90, kind: 'pasted' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Learn this: https://www.songsterr.com/a/wsa/band-song-tab-s1' }] });
      expect(out.error).toBeUndefined();
      expect(out.capo).toBe(2);
      expect(out.bpm).toBe(66);
      expect(out.from.artist).toBe('Band');
      expect(seen).toEqual(['https://www.songsterr.com/a/wsa/band-song-tab-s1', 'https://dqsljvtekg760.cloudfront.net/1/2/img.v1/0.json']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('bar chord names', () => {
  it('names a bar by what rings, not by quick passing notes', async () => {
    const { barChords } = await import('@/lib/music/tab');
    const n = (string: number, fret: number, midi: number, finger?: string) => ({ string, fret, midi, ...(finger ? { finger } : {}) });
    // C in the bass for the whole bar, C-E-G ringing above it, then two quick passing notes (D and A).
    const tab = {
      meter: [4, 4] as [number, number],
      bars: 1,
      maxFret: 3,
      events: [
        { at: 0, dur: 2, bar: 0, notes: [n(1, 3, 48, 'p'), n(3, 0, 55, 'i')] },
        { at: 2, dur: 1, bar: 0, notes: [n(4, 1, 60, 'm'), n(2, 2, 52, 'i')] },
        { at: 3, dur: 0.25, bar: 0, notes: [n(5, 0, 64, 'a')] },
        { at: 3.25, dur: 0.25, bar: 0, notes: [n(4, 3, 62, 'm')] },
        { at: 3.5, dur: 0.25, bar: 0, notes: [n(3, 2, 57, 'i')] },
      ],
    };
    expect(barChords(tab as any)).toEqual(['C']);
  });
});

describe('easier version of a tab', () => {
  it('keeps the melody and the bass, drops inner notes, and thins the bass for a beginner', async () => {
    const { easierTab } = await import('@/lib/music/tab');
    const n = (string: number, fret: number, midi: number, finger?: string) => ({ string, fret, midi, ...(finger ? { finger } : {}) });
    const tab = {
      meter: [4, 4] as [number, number],
      bars: 1,
      maxFret: 5,
      events: [
        { at: 0, dur: 1, bar: 0, notes: [n(1, 3, 48, 'p'), n(3, 2, 57, 'i'), n(4, 1, 60, 'm'), n(5, 0, 64, 'a')] },
        { at: 1, dur: 1, bar: 0, notes: [n(0, 3, 43, 'p')] },
        { at: 2, dur: 1, bar: 0, notes: [n(1, 3, 48, 'p'), n(5, 5, 69, 'a')] },
        { at: 3, dur: 1, bar: 0, notes: [n(2, 2, 52, 'p'), n(5, 3, 67, 'a')] },
      ],
    };
    const mid = easierTab(tab as any, 6, 'intermediate');
    expect(mid.events.map((e) => e.notes.map((x) => x.midi))).toEqual([[48, 64], [43], [48, 69], [52, 67]]);
    const easy = easierTab(tab as any, 6, 'beginner');
    // The lone bass on beat 2 goes; the bass on beat 4 goes; every melody note stays where it was.
    expect(easy.events.map((e) => [e.at, e.notes.map((x) => x.midi)])).toEqual([[0, [48, 64]], [2, [48, 69]], [3, [67]]]);
    expect(easy.maxFret).toBe(5);
  });
});

describe('show_tab input the model sends loosely', () => {
  it('reads a chord list sent as JSON text and section chords sent as objects', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const schema = (buildTools(ws).show_tab as any).inputSchema;
    const a = schema.safeParse({ title: 'Song', kind: 'fingerstyle', level: 'beginner', bpm: 70, chords: '[{"chord": "Em", "beats": 4}, {"chord": "D"}]' });
    expect(a.success).toBe(true);
    expect(a.data.chords).toEqual([{ chord: 'Em', beats: 4 }, { chord: 'D' }]);
    const b = schema.safeParse({ title: 'Song', kind: 'fingerstyle', level: 'expert', bpm: 120, sections: [{ name: 'A', chords: [{ chord: 'Cm7', beats: 2 }, 'F7'] }] });
    expect(b.success).toBe(true);
    expect(b.data.sections[0].chords).toEqual(['Cm7', 'F7']);
  });
});

describe('finding a real tab for a song', () => {
  const list = [
    { songId: 11, artist: 'Band', title: 'Song Two', isJunk: false, tracks: [{ instrument: 'Acoustic Guitar (steel)', difficulty: 2, views: 50, tuning: [64, 59, 55, 50, 45, 40] }] },
    { songId: 12, artist: 'Band', title: 'Song (Fingerstyle)', isJunk: false, tracks: [{ instrument: 'Acoustic Guitar (nylon)', difficulty: 4, views: 9000, tuning: [64, 59, 55, 50, 45, 40] }] },
    { songId: 13, artist: 'Band', title: 'Song', isJunk: false, tracks: [{ instrument: 'Electric Guitar (clean)', difficulty: 1, views: 300, tuning: [64, 59, 55, 50, 45, 40] }, { instrument: 'Drums' }] },
    { songId: 14, artist: 'Band', title: 'Song', isJunk: true, tracks: [{ instrument: 'Acoustic Guitar (steel)', views: 99999 }] },
    { songId: 15, artist: 'Band', title: 'Song', isJunk: false, tracks: [{ instrument: 'Electric Bass (finger)', tuning: [43, 38, 33, 28] }] },
    { songId: 16, artist: 'Other', title: 'Different Tune', isJunk: false, tracks: [{ instrument: 'Acoustic Guitar (steel)' }] },
  ];
  const stub = (track?: object) => async (u: string) => {
    const url = String(u);
    if (url.includes('/api/songs')) return new Response(JSON.stringify(list), { status: 200 });
    if (url.includes('songsterr.com/a/')) return new Response(`<script id="state" type="application/json">${JSON.stringify({ meta: { current: { songId: 12, revisionId: 3, image: 'img', title: 'Song (Fingerstyle)', artist: 'Band', defaultTrack: 0, tracks: [{ partId: 0, isGuitar: true, tuning: [64, 59, 55, 50, 45, 40] }] } } })}</script>`, { status: 200 });
    if (url.includes('cloudfront') && track) return new Response(JSON.stringify(track), { status: 200 });
    return new Response('', { status: 404 });
  };
  it('keeps guitar parts that match every word of the title, not junk, bass or other songs', async () => {
    const { searchSongsterr } = await import('@/lib/songs/tabpage');
    const got = await searchSongsterr('Song', 'Band', { fetchImpl: stub() as any });
    // "Song Two" is another song, not an arrangement of "Song".
    expect(got.map((t) => t.url.match(/s(\d+)$/)![1])).toEqual(['12', '13']);
    const easy = await searchSongsterr('Song', 'Band', { level: 'beginner', fetchImpl: stub() as any });
    expect(easy[0].url).toMatch(/s13$/);
    expect(await searchSongsterr('Nothing Like It', undefined, { fetchImpl: stub() as any })).toEqual([]);
  });
  it('lets show_tab load a tab the search found, and still refuses any other address', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const track = { tuning: [64, 59, 55, 50, 45, 40], measures: [{ signature: [4, 4], voices: [{ beats: [{ duration: [1, 2], notes: [{ string: 0, fret: 0 }] }, { duration: [1, 2], notes: [{ string: 1, fret: 1 }] }] }] }] };
    vi.stubGlobal('fetch', stub(track));
    try {
      const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
      const tools = buildTools(ws) as any;
      const ctx = { toolCallId: 't', messages: [{ role: 'user', content: 'Teach me Song by Band fingerstyle' }] };
      const found = await tools.find_song.execute({ title: 'Song', artist: 'Band' }, ctx);
      expect(found.guitarTabs[0].url).toMatch(/s12$/);
      const out = await tools.show_tab.execute({ title: 'Song', level: 'intermediate', bpm: 80, kind: 'pasted', url: found.guitarTabs[0].url }, ctx);
      expect(out.error).toBeUndefined();
      expect(out.from.site).toMatch(/songsterr/);
      const bad = await tools.show_tab.execute({ title: 'Song', level: 'intermediate', bpm: 80, kind: 'pasted', url: 'https://www.songsterr.com/a/wsa/x-tab-s99' }, ctx);
      expect(bad.error).toMatch(/Only a link|not one find_song returned/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('tab facts off the guitar', () => {
  it('lists each bar in the order played, with string and fret, and no picking fingers', async () => {
    const { lessonFacts } = await import('../lib/music/tab');
    const tab = {
      meter: [4, 4] as [number, number],
      bars: 1,
      maxFret: 7,
      events: [
        { at: 0, bar: 0, dur: 1, notes: [{ string: 1, fret: 7, midi: 52, finger: 'm' as const }] },
        { at: 1, bar: 0, dur: 1, notes: [{ string: 1, fret: 10, midi: 55, finger: 'm' as const }] },
        { at: 2, bar: 0, dur: 1, notes: [{ string: 0, fret: 3, midi: 31, finger: 'p' as const }] },
      ],
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const f = lessonFacts(tab as any, ['E', 'A', 'D', 'G'], { picking: false }) as { perBar: string[] };
    expect(f.perBar[0]).toBe('bar 1: notes in order E (A string, fret 7), G (A string, fret 10), G (E string, fret 3)');
    expect(f.perBar[0]).not.toMatch(/thumb|fingers/);
  });
});

describe('a pasted tab must be the user\'s', () => {
  const ws = { instrument: 'bass4' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
  const riff = ['G|---------|', 'D|---------|', 'A|-7-7-7-3-|', 'E|---------|'].join('\n');
  it('refuses a tab the coach wrote itself', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const out: any = await (buildTools(ws).show_tab as any).execute(
      { title: 'Song', kind: 'pasted', level: 'beginner', bpm: 100, pasted: riff },
      { toolCallId: 't', messages: [{ role: 'user', content: 'Find me a tab for a song and teach me the bass line' }] },
    );
    expect(out.error).toMatch(/not one the user gave/);
  });
  it('accepts the same tab when the user pasted it, spacing aside', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const out: any = await (buildTools(ws).show_tab as any).execute(
      { title: 'Song', kind: 'pasted', level: 'beginner', bpm: 100, pasted: riff },
      { toolCallId: 't', messages: [{ role: 'user', content: `Teach me this:\nG|---------|\nD|---------|\nA|-7-7-7-3-|\nE|---------|` }] },
    );
    expect(out.error).toBeUndefined();
  });
  it('matches lines with their string names retyped', async () => {
    const { tabFromUser } = await import('@/lib/agent/tools');
    expect(tabFromUser('A|-7-7-7-3-|', 'a |-7-7-7-3-|')).toBe(true);
    expect(tabFromUser('A|-7-7-7-3-|', 'play me something')).toBe(false);
  });
});

describe('a guitar tab on a bass', () => {
  it('plays the guitar tab\'s low notes an octave down, near the nut, not up at fret 7 to 12', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const ws = { instrument: 'bass4' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
    const ascii = ['e|-----------------|', 'B|-----------------|', 'G|-----------------|', 'D|-----------------|', 'A|-----------------|', 'E|-0---3---5---3---|'].join('\n');
    const out = await (buildTools(ws).show_tab as any).execute({ title: 'Riff', level: 'beginner', bpm: 90, kind: 'pasted', source: 'user-supplied', pasted: ascii }, { toolCallId: 't', messages: [{ role: 'user', content: `Learn this:\n${ascii}` }] });
    expect(out.error).toBeUndefined();
    const notes = out.tab.events.flatMap((e: any) => e.notes);
    expect(notes[0].midi).toBe(28);
    expect(notes[0].fret).toBe(0);
    expect(out.tab.maxFret).toBeLessThanOrEqual(5);
    expect(out.notes.join(' ')).toMatch(/an octave lower than the guitar plays them/);
  });
});
