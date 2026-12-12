import { describe, expect, it } from 'vitest';
import { buildTools } from '@/lib/agent/tools';
import { mod12 } from '@/lib/theory/notes';

const wsFor = (instrument: string, tuning = 'standard') => ({ instrument: instrument as never, tuning, accidentals: 'flats' as const, view: 'chords' as const, practice: { level: 'beginner' as const } });
const exec = (t: any, input: any) => t.execute(input, { toolCallId: 't', messages: [] });
const SONG = { title: 'Test Song', artist: 'Band', capo: 0, sections: [{ name: 'Verse', chords: ['Bb', 'Eb', 'Gm', 'F'] }, { name: 'Chorus', chords: ['Eb', 'Bb', 'F', 'Gm'] }] };

describe('songs and pieces follow the instrument', () => {
  it('guitar keeps capo arrangements and no part', async () => {
    const r = await exec(buildTools(wsFor('guitar')).show_song, SONG);
    expect(r.parts).toBeUndefined();
    expect(r.arrangements[0].capo).toBeGreaterThan(0);
  });

  it('ukulele gets ukulele-open shapes and never a guitar capo reasoning', async () => {
    const r = await exec(buildTools(wsFor('ukulele')).show_song, SONG);
    expect(r.parts).toBeUndefined();
    // Every beginner chord has an open ukulele shape after any capo.
    expect(r.arrangements[0].open).toBe(r.arrangements[0].chords.length);
  });

  for (const id of ['piano', 'bass4', 'violin', 'viola', 'cello']) {
    it(`${id}: a part for every level, no capo, chord tones only`, async () => {
      const r = await exec(buildTools(wsFor(id)).show_song, SONG);
      expect(r.parts, id).toBeDefined();
      expect(r.arrangements.every((a: { capo: number }) => a.capo === 0)).toBe(true);
      expect(r.note).not.toMatch(/capo on fret|strumming feel|tap a chord/i);
      expect(r.note).toMatch(/never give guitar chord shapes or a capo/);
      const pcs = [[10, 2, 5], [3, 7, 10], [7, 10, 2], [5, 9, 0], [3, 7, 10], [10, 2, 5], [5, 9, 0], [7, 10, 2]];
      for (const lv of ['beginner', 'intermediate', 'advanced', 'expert']) {
        const s = r.parts[lv];
        expect(s.notes.length).toBeGreaterThan(0);
        // Beginner chords are triads, so every part-track note is in its bar's chord.
        if (lv === 'beginner') for (const n of s.notes.filter((n: { track: number }) => n.track === 0)) expect(pcs[Math.floor(n.start / 4)]).toContain(mod12(n.midi));
      }
      expect(r.facts.beginner.tracks.length).toBeGreaterThan(0);
    });
  }

  it('a bass part names each chord\'s root and fifth on the bass\'s own strings', async () => {
    const r = await exec(buildTools(wsFor('bass4')).show_song, SONG);
    expect(r.bassPositions).toContain('F: root F on the E string, fret 1; fifth C on the A string, fret 3');
    expect(r.bassPositions.join(' ')).not.toMatch(/B string|6th|fifth string/);
    expect((await exec(buildTools(wsFor('piano')).show_song, SONG)).bassPositions).toBeUndefined();
    // The opening facts are the card's own notes: B♭ then E♭, each with its bass string and fret.
    expect(r.facts.beginner.opening).toMatch(/^first notes in order: B♭ \((E|A) string, (fret \d+|open)\), E♭ /);
  });

  it('show_tab on piano turns a public-domain melody into two hands', async () => {
    const r = await exec(buildTools(wsFor('piano')).show_tab, {
      title: 'Ode to Joy', composer: 'Beethoven', kind: 'chord-melody', source: 'public-domain', composerDied: 1827, level: 'beginner', bpm: 96,
      notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2', chords: [{ chord: 'C' }, { chord: 'G' }, { chord: 'C' }, { chord: 'G' }],
    });
    expect(r.error).toBeUndefined();
    expect(r.parts.beginner.tracks.map((t: { name: string }) => t.name)).toEqual(['Right hand', 'Left hand']);
    const rh = r.parts.beginner.notes.filter((n: { track: number }) => n.track === 0).map((n: { midi: number }) => n.midi);
    expect(rh.slice(0, 4)).toEqual([64, 64, 65, 67]);
    expect(r.note).toMatch(/falling notes/);
  });

  it('show_tab on violin gives the melody with strings and fingers, and the piano plays the chords', async () => {
    const r = await exec(buildTools(wsFor('violin')).show_tab, {
      title: 'Twinkle', kind: 'chord-melody', source: 'traditional', level: 'beginner', bpm: 90,
      notes: 'C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2', chords: [{ chord: 'C' }, { chord: 'C' }, { chord: 'F' }, { chord: 'C' }],
    });
    expect(r.error).toBeUndefined();
    const line = r.parts.beginner.notes.filter((n: { track: number }) => n.track === 0);
    expect(line.every((n: { string?: number; fret?: number }) => n.string !== undefined && n.fret! <= 7)).toBe(true);
    expect(r.parts.beginner.tracks[1].name).toMatch(/Piano/);
    expect(r.facts.fingers).toMatch(/fingers used/);
  });

  it('show_tab fingerstyle on bass becomes a bass line, on guitar stays tab', async () => {
    const chords = [{ chord: 'Am' }, { chord: 'F' }, { chord: 'C' }, { chord: 'G' }];
    const b = await exec(buildTools(wsFor('bass4')).show_tab, { title: 'Song', kind: 'fingerstyle', source: 'chords-only', level: 'intermediate', bpm: 100, chords });
    expect(b.parts.intermediate.tracks[0].name).toBe('Bass');
    expect(b.tab).toBeUndefined();
    const g = await exec(buildTools(wsFor('guitar')).show_tab, { title: 'Song', kind: 'fingerstyle', source: 'chords-only', level: 'intermediate', bpm: 100, chords });
    expect(g.tab).toBeDefined();
    expect(g.parts).toBeUndefined();
  });

  it('a ukulele melody fits the ukulele (C4 to A5), not a guitar range', async () => {
    const r = await exec(buildTools(wsFor('ukulele')).show_tab, { title: 'Twinkle', kind: 'melody', source: 'traditional', level: 'beginner', bpm: 90, notes: 'C4 C4 G4 G4 A4 A4 G4:2' });
    expect(r.error).toBeUndefined();
    expect(r.tab.events.length).toBe(7);
  });
});

describe('ukulele songs use ukulele shapes and the key they really sound in', () => {
  it('a baritone ukulele takes the top four strings of a guitar', async () => {
    const { commonVoicing, findVoicings } = await import('@/lib/theory/voicings');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const { getTuning } = await import('@/lib/theory/instruments');
    const bari = getTuning('ukulele', 'baritone');
    const at = (s: string) => commonVoicing(parseChordSymbol(s)!, bari)!;
    expect(at('C').frets).toEqual([2, 0, 1, 0]);
    expect(at('G').frets).toEqual([0, 0, 0, 3]);
    expect(at('D7').frets).toEqual([0, 2, 1, 2]);
    expect(at('Am').frets).toEqual([2, 2, 1, 0]);
    expect(at('C').fingers).toEqual([2, 0, 1, 0]);
    // The chord cards take the first voicing, which must be the same open shape.
    expect(findVoicings(parseChordSymbol('C')!, bari, { limit: 1 })[0]!.frets).toEqual([2, 0, 1, 0]);
  });
  it('teaches the method-book ukulele fingers', async () => {
    const { commonVoicing } = await import('@/lib/theory/voicings');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const { getTuning } = await import('@/lib/theory/instruments');
    const uke = getTuning('ukulele', 'standard');
    const at = (s: string) => commonVoicing(parseChordSymbol(s)!, uke)!;
    expect(at('C').frets).toEqual([0, 0, 0, 3]);
    expect(at('C').fingers).toEqual([0, 0, 0, 3]);
    expect(at('G').fingers).toEqual([0, 1, 3, 2]);
    expect(at('Am').fingers).toEqual([2, 0, 0, 0]);
  });
  it('a stated minor key settles the relative-minor question, and the capo moves it', async () => {
    const { soundingKey } = await import('@/lib/songs/harmony');
    const riff = ['Am', 'G', 'C', 'F'];
    expect(soundingKey(riff, 1, 'Am')).toBe('Bbm');
    expect(soundingKey(riff, 1, 'Bbm')).toBe('Bbm');
    expect(soundingKey(['G', 'C', 'D', 'G'], 2, undefined)).toBe('A');
  });
  it('show_song gives the sounding key and how each change moves the fingers on ukulele', async () => {
    const r = await exec(buildTools(wsFor('ukulele')).show_song, { title: 'R', artist: 'V', key: 'Am', capo: 1, sections: [{ name: 'V', chords: ['Am', 'G', 'C', 'F'] }] });
    expect(r.key).toBe('Bbm');
    const gc = r.changes.find((c: { pair: string }) => c.pair === 'G–C');
    expect(gc.moves.join(' ')).toMatch(/ring finger: string 2 fret 3 → string 1 fret 3/);
  });
});

describe('a piano part names the chord shapes the card plays', () => {
  it('gives each right-hand chord its inversion and fingers over the left-hand root', async () => {
    const { chordPart, partFacts } = await import('@/lib/music/parts');
    const s = chordPart(['C', 'G', 'Am', 'F'].map((chord) => ({ chord, beats: 4 })), 'piano', 'beginner', { title: 't', bpm: 70, meter: [4, 4] });
    expect(partFacts(s, 'piano').opening).toBe(
      'right-hand chords in order: C4 E4 G4 (root position, fingers 1 3 5) over C3 in the left hand; B3 D4 G4 (first inversion, fingers 1 2 5) over G2 in the left hand; C4 E4 A4 (first inversion, fingers 1 2 5) over A2 in the left hand; C4 F4 A4 (second inversion, fingers 1 3 5) over F2 in the left hand',
    );
  });
});

describe('a part spells its notes as its key does', () => {
  it('uses sharps in sharp keys and flats in flat keys', async () => {
    const { chordPart, partFacts } = await import('@/lib/music/parts');
    const s = chordPart(['B', 'G#m', 'E', 'F#'].map((chord) => ({ chord, beats: 4 })), 'bass4', 'beginner', { title: 't', bpm: 100, meter: [4, 4] });
    expect(partFacts(s, 'bass4', 'sharps').opening).toMatch(/G♯ \(E string, fret 4\)/);
    expect(partFacts(s, 'bass4', 'sharps').opening).not.toMatch(/A♭/);
    expect(partFacts(s, 'bass4', 'flats').opening).toMatch(/A♭ \(E string, fret 4\)/);
  });
});

describe('a song found with a capo is taught on a capo-less instrument as it sounds', () => {
  it('turns the sheet shapes into the chords that sound, a capo higher', async () => {
    const { soundingChordsOf } = await import('@/lib/songs/arrange');
    // Stand By Me as one sheet writes it: A F♯m D E with a capo on 2 sounds in B.
    expect(soundingChordsOf(['A', 'F#m', 'D', 'E'], 2)).toEqual(['B', 'G#m', 'E', 'F#']);
    expect(soundingChordsOf(['A', 'F#m'], 0)).toEqual(['A', 'F#m']);
  });
  it('drops a headerless chord legend but keeps a real intro that the song uses', async () => {
    const { isChordLegend } = await import('@/lib/songs/arrange');
    const song = { name: 'Song', chords: ['B', 'G', 'E'] };
    const verse = { name: 'Verse 1', chords: ['A', 'F#m', 'D', 'E', 'A'] };
    expect(isChordLegend(song, [song, verse])).toBe(true);
    const intro = { name: 'Song', chords: ['A', 'D', 'E'] };
    expect(isChordLegend(intro, [intro, verse])).toBe(false);
    // With nothing else to compare against, nothing is dropped.
    expect(isChordLegend(intro, [intro])).toBe(false);
  });
  it('has nothing to arrange without a found song', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const { workspaceSchema } = await import('@/lib/agent/context');
    const tools = buildTools(workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const none = await (tools as any).show_tab.execute({ title: 'x', kind: 'fingerstyle', source: 'chords-only', level: 'beginner', wholeSong: true }, { toolCallId: 't', messages: [] });
    expect(none.error).toMatch(/No sections to arrange/);
  });
});

describe('a stated capo the other sheets contradict is not credited', () => {
  it('drops the capo when two other sheets sound these chords with none', async () => {
    const { creditableCapo } = await import('@/lib/songs/arrange');
    // Stand By Me: one sheet lists the sounding chords yet carries a capo line; another writes G Em C D with a capo on 2.
    const own = { chords: ['A', 'F#m', 'D', 'E'], capo: 2 };
    expect(creditableCapo(own, [{ chords: ['G', 'Em', 'C', 'D'], capo: 2 }, { chords: ['A', 'F#m', 'D', 'E'], capo: undefined }])).toBeUndefined();
  });
  it('keeps a capo the other sheets share, and one with too little to compare', async () => {
    const { creditableCapo } = await import('@/lib/songs/arrange');
    const own = { chords: ['G', 'Em', 'C', 'D'], capo: 2 };
    expect(creditableCapo(own, [{ chords: ['G', 'Em', 'C', 'D'], capo: 2 }, { chords: ['G', 'Em', 'C', 'D'], capo: 2 }])).toBe(2);
    expect(creditableCapo(own, [{ chords: ['A', 'F#m', 'D', 'E'], capo: undefined }, { chords: ['A', 'F#m', 'D', 'E'], capo: undefined }])).toBe(2);
    expect(creditableCapo(own, [{ chords: ['A', 'F#m', 'D', 'E'], capo: undefined }])).toBe(2);
    expect(creditableCapo({ chords: ['A', 'D'], capo: undefined }, [])).toBeUndefined();
  });
});

describe('a loaded tab teaches from what the card plays', () => {
  it('spells the lesson notes with sharps when the song is in a sharp key', async () => {
    const { lessonFacts } = await import('@/lib/music/tab');
    const tab = { meter: [4, 4] as [number, number], bars: 1, maxFret: 4, events: [{ bar: 0, start: 0, chord: 'A', notes: [{ string: 0, fret: 4, midi: 32, finger: undefined }] }] } as never;
    expect(JSON.stringify(lessonFacts(tab, ['E', 'A', 'D', 'G'], { picking: false, spelling: 'sharps' }))).toMatch(/G♯ \(E string, fret 4\)/);
    expect(JSON.stringify(lessonFacts(tab, ['E', 'A', 'D', 'G'], { picking: false }))).toMatch(/A♭ \(E string, fret 4\)/);
  });
});
