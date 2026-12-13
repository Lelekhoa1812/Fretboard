import { describe, expect, it, vi } from 'vitest';
import type { UIMessage } from 'ai';
import { answeredQuestion } from '@/lib/agent/ask';
import { askLead, askQuestions, askSummary } from '@/components/coach/AskCard';
import { aboutSong, artistInTitle, confidenceOf, rankSheets, siteTrust } from '@/lib/songs/sources';

const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };

describe('ask_user, the question card', () => {
  it('takes loose input from the model and puts the recommended option first', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const schema = (buildTools(ws).ask_user as any).inputSchema;
    const raw = {
      questions: JSON.stringify([
        { question: 'Which song do you mean?', header: 'Song', options: [{ label: 'Song by A', description: 'The original' }, { label: 'Song by B', description: 'A later cover', recommended: true }] },
      ]),
    };
    const parsed = schema.safeParse(raw);
    expect(parsed.success).toBe(true);
    const qs = askQuestions(parsed.data);
    expect(qs[0].options.map((o) => o.label)).toEqual(['Song by B', 'Song by A']);
    expect(qs[0].options.filter((o) => o.recommended)).toHaveLength(1);
    expect(schema.safeParse({ questions: [{ question: 'Pick one?', header: 'X', options: [{ label: 'only' }] }] }).success).toBe(false);
  });

  it('cuts a lead-in that lists the options again', () => {
    const qs = askQuestions({ questions: [{ question: 'Which?', header: 'Song', options: [{ label: 'Song by A' }, { label: 'Song by B' }] }] });
    expect(askLead('Two songs share that name. Which one?\n\n1. **Song by A** - the original\n2. **Song by B** - the cover', qs)).toBe('Two songs share that name. Which one?');
    expect(askLead('Which one do you mean?', qs)).toBe('Which one do you mean?');
  });

  it('repairs a question list sent as text with its closing brackets miscounted', async () => {
    const { buildTools, balanced } = await import('@/lib/agent/tools');
    const schema = (buildTools(ws).ask_user as any).inputSchema;
    const q = '[{"question": "Which version?", "header": "Song", "options": [{"label": "A by X", "description": "one [x]"}, {"label": "A by Y", "description": "two", "recommended": true}';
    for (const tail of ['', '}', '}]', ']}]', '}]}]', ']}]}']) expect(schema.safeParse({ questions: q + tail }).success, tail).toBe(true);
    expect(JSON.parse(balanced('{"a": "b}]"'))).toEqual({ a: 'b}]' });
  });

  it('summarises answers and skips', () => {
    expect(askSummary({ answers: [{ header: 'Song', question: 'q', picked: ['Song by A'] }] })).toBe('Song: Song by A');
    expect(askSummary({ answers: [{ header: 'Song', question: 'q', picked: [], other: 'the live one' }] })).toBe('Song: the live one');
    expect(askSummary({ answers: [], skipped: true })).toBe('Skipped');
  });

  it('sends again only for the step where the question was just answered', () => {
    const asked = (state: string, after: UIMessage['parts'] = []): UIMessage[] => [
      { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Teach me Song' }] },
      { id: 'a', role: 'assistant', parts: [{ type: 'step-start' }, { type: 'tool-ask_user', toolCallId: 't', state, input: {}, output: state === 'output-available' ? { answers: [] } : undefined } as any, ...after] },
    ];
    expect(answeredQuestion({ messages: asked('input-available') })).toBe(false);
    expect(answeredQuestion({ messages: asked('output-available') })).toBe(true);
    // Once the coach has replied in a new step, the answer is not sent a second time.
    expect(answeredQuestion({ messages: asked('output-available', [{ type: 'step-start' }, { type: 'text', text: 'Here is Song by A' }]) })).toBe(false);
  });
});

describe('how far a chord source is trusted', () => {
  it('ranks rated sites over unrated, machine-detected and non-transcription pages', () => {
    expect(siteTrust('https://tabs.ultimate-guitar.com/tab/a/b-chords-1').trust).toBe(3);
    expect(siteTrust('https://www.e-chords.com/chords/a/b').trust).toBe(2);
    expect(siteTrust('https://someblog.example/b').trust).toBe(1);
    expect(siteTrust('https://chordify.net/chords/b').trust).toBe(1);
    expect(siteTrust('https://www.youtube.com/watch?v=x').trust).toBe(0);
  });
  it('checks a page is about the song, and reads the artist from a chord-site title', () => {
    expect(aboutSong({ title: 'Perfect Chords by Ed Sheeran', url: 'https://x.test/p' }, 'Perfect', 'Ed Sheeran')).toEqual({ song: true, artist: 1 });
    expect(aboutSong({ title: 'Perfect Strangers Chords', url: 'https://x.test/p' }, 'Perfect Day').song).toBe(false);
    expect(artistInTitle('HALLELUJAH CHORDS by Jeff Buckley @ Ultimate-Guitar.Com')).toBe('Jeff Buckley');
    expect(artistInTitle('Some page')).toBeNull();
  });
  it('prefers a rated sheet that others agree with over a fuller lone one', () => {
    const sheet = (url: string, chords: string[], sections: number) => ({ url, title: 'Song Chords by Band', chords, sections });
    const ranked = rankSheets(
      [sheet('https://chordify.net/x', ['C', 'F', 'G', 'Am', 'E', 'B'], 9), sheet('https://tabs.ultimate-guitar.com/x', ['C', 'G', 'Am', 'F'], 4), sheet('https://www.e-chords.com/x', ['C', 'G', 'Am', 'F'], 3)],
      'Song',
      'Band',
    );
    expect(ranked[0].item.url).toMatch(/ultimate-guitar/);
    expect(confidenceOf(ranked[0])).toBe('high');
    expect(confidenceOf({ trust: 1, agree: 0 })).toBe('low');
  });
});

describe('a title that belongs to more than one artist', () => {
  const track = (views: number) => ({ instrument: 'Acoustic Guitar (steel)', difficulty: 2, views, tuning: [64, 59, 55, 50, 45, 40] });
  const list = [
    { songId: 1, artist: 'Singer A', title: 'Song', tracks: [track(5000)] },
    { songId: 2, artist: 'Band B', title: 'Song', tracks: [track(3000)] },
    { songId: 3, artist: 'Fingerstyle Guitar', title: 'Song (Fingerstyle)', tracks: [track(9000)] },
    { songId: 4, artist: 'Tiny C', title: 'Song', tracks: [track(10)] },
  ];
  const stub = async (u: string) => (String(u).includes('/api/songs') ? new Response(JSON.stringify(list), { status: 200 }) : new Response('', { status: 404 }));

  it('lists the recordings by how often they are played, leaving out arrangers', async () => {
    const { searchSongsterrFull } = await import('@/lib/songs/tabpage');
    const { versions, tabs } = await searchSongsterrFull('Song', undefined, { fetchImpl: stub as any });
    expect(versions.map((v) => v.artist)).toEqual(['Singer A', 'Band B', 'Tiny C']);
    expect(tabs.length).toBeGreaterThan(0);
  });

  it('find_song asks which one before teaching when no artist was named', async () => {
    vi.stubGlobal('fetch', stub);
    try {
      const { buildTools } = await import('@/lib/agent/tools');
      const out = await (buildTools(ws) as any).find_song.execute({ title: 'Song' }, { toolCallId: 't', messages: [] });
      expect(out.needsChoice).toBe(true);
      // Tiny C is under 8% of the most played: not worth asking about.
      expect(out.versions.map((v: { artist: string }) => v.artist)).toEqual(['Singer A', 'Band B']);
      expect(out.note).toMatch(/ask_user/);
      // An artist only the model supplied does not count; one the user typed or picked does.
      const tools = buildTools(ws) as any;
      const guessed = await tools.find_song.execute({ title: 'Song', artist: 'Singer A' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Teach me Song' }] });
      expect(guessed.needsChoice).toBe(true);
      // A song the coach chose itself (the user asked for songs in general) is not put to the user.
      const chosen = await tools.find_song.execute({ title: 'Song', artist: 'Singer A', suggested: true }, { toolCallId: 't', messages: [{ role: 'user', content: 'Name three easy songs' }] });
      expect(chosen.needsChoice).toBeUndefined();
      // Even with no artist given: the coach picked the song, so there is nothing to ask.
      const bare = await tools.find_song.execute({ title: 'Song', suggested: true }, { toolCallId: 't', messages: [{ role: 'user', content: 'Name three easy songs' }] });
      expect(bare.needsChoice).toBeUndefined();
      const typed = await tools.find_song.execute({ title: 'Song', artist: 'Singer A' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Teach me Song by singer a' }] });
      expect(typed.needsChoice).toBeUndefined();
      const picked = await tools.find_song.execute({ title: 'Song', artist: 'Singer A' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Teach me Song' }, { role: 'tool', content: [{ type: 'tool-result', toolName: 'ask_user', toolCallId: 'q', output: { type: 'json', value: { answers: [{ header: 'Song', question: 'Which?', picked: ['Song by Singer A'] }] } } }] }] });
      expect(picked.needsChoice).toBeUndefined();
      // Asked to fingerpick it, the tabs are arrangements of one piece: no question, the most played tab leads.
      const picking = await tools.find_song.execute({ title: 'Song' }, { toolCallId: 't', messages: [{ role: 'user', content: 'How do I play Song fingerstyle?' }] });
      expect(picking.needsChoice).toBeUndefined();
      expect(picking.guitarTabs?.length).toBeGreaterThan(0);
      // An earlier fingerstyle request does not decide a later strumming one.
      const later = await tools.find_song.execute({ title: 'Song' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Something fingerstyle please' }, { role: 'user', content: 'Teach me to strum Song' }] });
      expect(later.needsChoice).toBe(true);
      // The question the model then writes gets the most played version tagged if it left the tag off.
      const asking = buildTools(ws) as any;
      await asking.find_song.execute({ title: 'Song' }, { toolCallId: 't', messages: [] });
      const q = asking.ask_user.inputSchema.parse({ questions: [{ question: 'Which Song?', header: 'Song', options: [{ label: 'Song by Band B' }, { label: 'Song by Singer A' }] }] });
      expect(q.questions[0].options.map((o: { recommended?: boolean }) => !!o.recommended)).toEqual([false, true]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('simplified sheets', () => {
  it('rank below a sheet of the chords as played, on the same kind of site', async () => {
    const { rankSheets } = await import('@/lib/songs/sources');
    const base = { chords: ['Em7', 'G', 'Dsus4', 'A7sus4', 'Cadd9'], sections: 5 };
    const ranked = rankSheets(
      [
        { ...base, url: 'https://chordsite-a.com/wonderwall-easy-version', title: 'Wonderwall Chords Easy Version by Oasis' },
        { ...base, url: 'https://chordsite-b.com/wonderwall', title: 'Wonderwall Chords by Oasis' },
      ],
      'Wonderwall',
      'Oasis',
    );
    expect(ranked[0].item.url).toContain('chordsite-b');
  });
});
