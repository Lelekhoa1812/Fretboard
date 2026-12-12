import { describe, expect, it } from 'vitest';
import { buildTools, songVersions, stringNames } from '@/lib/agent/tools';
import { writtenChips } from '@/lib/agent/markup';
import { getTuning } from '@/lib/theory/instruments';

const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
const exec = (t: any, input: any) => t.execute(input, { toolCallId: 't', messages: [] });

describe('fixes from the live eval', () => {
  it('gives drop D fingerings once the player is in drop D, even when the model names the instrument', async () => {
    const tools = buildTools(ws);
    await exec(tools.set_instrument, { instrument: 'guitar', tuning: 'dropD' });
    const v = await exec(tools.chord_voicings, { symbol: 'D5', instrument: 'guitar' });
    expect(v.tuning).toMatch(/Drop D/);
    // The first fingering it offers is one show_on_fretboard accepts in that tuning.
    const shown = await exec(tools.show_on_fretboard, { kind: 'chord', chord: 'D5', voicingId: v.voicings[0].id });
    expect(shown).toHaveProperty('applied', true);
  });

  it('names each string of a fingering, so the 1 in E major lands on the G string', async () => {
    expect(stringNames(getTuning('guitar', 'standard'))).toEqual(['low E', 'A', 'D', 'G', 'B', 'high E']);
    expect(stringNames(getTuning('ukulele', 'standard'))).toEqual(['G', 'C', 'E', 'A']);
    const [e] = await exec(buildTools(ws).lookup_chord, { symbols: ['E'] });
    const open = e.voicings.find((v: { id: string }) => v.id === '0-2-2-1-0-0');
    expect(open.byString).toBe('low E open, A fret 2 (B, middle finger), D fret 2 (E, ring finger), G fret 1 (G♯, index finger), B open, high E open');
    // Drop D: the fourth string is the D string, not a "high D"; each fretted stop names its note.
    expect(stringNames(getTuning('guitar', 'dropD'))).toEqual(['low D', 'A', 'D', 'G', 'B', 'E']);
    const [d5] = await exec(buildTools({ ...ws, tuning: 'dropD' }).lookup_chord, { symbols: ['D5'] });
    // Each fretted stop also names its finger, so the coach never puts one finger on two frets.
    const [c] = await exec(buildTools({ ...ws, instrument: 'ukulele', tuning: 'baritone' }).lookup_chord, { symbols: ['C'] });
    expect(c.voicings[0].byString).toBe('D fret 2 (E, middle finger), G open, B fret 1 (C, index finger), E open');
    expect(d5.voicings.map((v: { byString: string }) => v.byString)).toContain('low D muted, A fret 5 (D, index finger), D fret 7 (A, ring finger), G fret 7 (D, little finger), B muted, E muted');
  });

  it('counts an original as a version when one site ranks a cover far above it', () => {
    // Songsterr: Cohen has 7% of Buckley's views; Ultimate Guitar: 16% of the votes.
    const tabs = [
      { title: 'Hallelujah', artist: 'Jeff Buckley', views: 293302 },
      { title: 'Hallelujah', artist: 'Leonard Cohen', views: 21359 },
      { title: 'Hallelujah', artist: 'TheDooo', views: 10952 },
    ];
    const ug = [{ artist: 'Jeff Buckley', votes: 80553 }, { artist: 'Leonard Cohen', votes: 13063 }];
    expect(songVersions('Hallelujah', tabs, ug).map((v) => v.artist)).toEqual(['Jeff Buckley', 'Leonard Cohen']);
    // A one-artist song stays one version.
    expect(songVersions('Wonderwall', [{ title: 'Wonderwall', artist: 'Oasis', views: 9 }], [{ artist: 'Oasis', votes: 100 }, { artist: 'Ryan Adams', votes: 3 }])).toEqual([]);
    // Neither site has two artists: the web results decide.
    expect(songVersions('X', [], [], new Map([['A', 3], ['B', 2], ['C', 1]])).map((v) => v.artist)).toEqual(['A', 'B']);
  });

  it('turns follow-ups written as JSON into chips and hides the code', () => {
    const text = 'It is now on your fretboard.\n\n```json\n{\n  "options": [\n    {"label": "Practise changing to D", "message": "I want to practise changing to D."}\n  ]\n}\n```';
    expect(writtenChips(text)).toEqual({ text: 'It is now on your fretboard.', chips: [{ label: 'Practise changing to D', message: 'I want to practise changing to D.' }] });
    expect(writtenChips('Done.\n\n{\n  "options": [\n    {"label": "Pr').text).toBe('Done.');
    expect(writtenChips('Plain prose about options.').chips).toEqual([]);
  });

  it('asks for a warm-up before the rest of a practice session', async () => {
    const block = (kind: string, minutes: number, extra = {}) => ({ kind, title: kind, minutes, instructions: 'Do it slowly.', ...extra });
    const tools = buildTools(ws);
    const bad = await exec(tools.practice_session, { title: 'S', level: 'beginner', minutes: 10, blocks: [block('changes', 5, { chords: ['G', 'C'] }), block('rhythm', 5)] });
    expect(bad.error).toMatch(/warmup/);
    const good = await exec(tools.practice_session, { title: 'S', level: 'beginner', minutes: 10, blocks: [block('warmup', 2), block('changes', 4, { chords: ['G', 'C'] }), block('rhythm', 4)] });
    expect(good).toHaveProperty('applied', true);
  });
});

describe('chips written as a YAML list', () => {
  it('turns the list into chips and cuts it from the text, also while it streams in', () => {
    const text = 'The folk strum helps.\n\n   options:\n    - label: "Try an easier strum"\n      message: "Show me a simpler pattern"\n    - label: Pick or fingers?\n      message: Should I use a pick?';
    expect(writtenChips(text)).toEqual({
      text: 'The folk strum helps.',
      chips: [{ label: 'Try an easier strum', message: 'Show me a simpler pattern' }, { label: 'Pick or fingers?', message: 'Should I use a pick?' }],
    });
    expect(writtenChips('Done.\n\noptions:').text).toBe('Done.');
  });
  it('leaves prose that only mentions options alone', () => {
    expect(writtenChips('Here are the options:\n- one\n- two').chips).toEqual([]);
    expect(writtenChips('Two options:\n\noptions:\nuse a pick').text).toBe('Two options:\n\noptions:\nuse a pick');
  });
});

describe('show_on_fretboard notes written with octaves', () => {
  it('reads "C2" as the note C and shows it', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const t = buildTools(workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (t as any).show_on_fretboard.execute({ kind: 'notes', notes: ['C2', 'G2', 'D3', 'A3'] }, { toolCallId: 'n', messages: [] });
    expect(r.error).toBeUndefined();
    expect(r.applied).toBe(true);
  });
});

describe('a piano lesson names the keys and fingers of its chords', () => {
  it('returns root-position keys with fingers, and no shapes for a bowed player', async () => {
    const { buildTools } = await import('../lib/agent/tools');
    const { workspaceSchema } = await import('../lib/agent/context');
    const input = { title: 'I IV V', level: 'beginner', objective: 'Play C F G', steps: [{ title: 'C', text: 'Play C', chords: ['C'] }, { title: 'F', text: 'Play F', chords: ['F'] }, { title: 'G', text: 'Play G', chords: ['G'] }] };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const piano = await (buildTools(workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' })) as any).start_lesson.execute(input, { toolCallId: 'l', messages: [] });
    expect(piano.shapes.C.keys).toBe('C4 E4 G4');
    expect(piano.shapes.C.fingers).toMatch(/^right hand 1 3 5/);
    expect(piano.note).toMatch(/keys and fingers exactly/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const violin = await (buildTools(workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' })) as any).start_lesson.execute(input, { toolCallId: 'l', messages: [] });
    expect(violin.shapes).toEqual({});
    expect(violin.note).toMatch(/Do not give a chord fingering/);
  });
});
