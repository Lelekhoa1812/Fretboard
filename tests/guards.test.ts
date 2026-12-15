import { describe, expect, it } from 'vitest';
import { simulateReadableStream, streamText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { CUT_NOTE, cutGuard, findIssue, LEAK_REPLY, LEFT_OUT, leakGuard, markupGuard, reviewAnswer, SILENT_NOTE, toolFretsAndFingers } from '@/lib/agent/guards';
import { buildInstructions } from '@/lib/agent/instructions';
import { runCoach } from '@/lib/agent/coach';
import { workspaceSchema } from '@/lib/agent/context';
import { speakable } from '@/lib/voice/speakable';

const ws = workspaceSchema.parse({});
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const finish = { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage } as LanguageModelV4StreamPart;
const textStep = (chunks: string[]): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: '1' },
  ...chunks.map((delta) => ({ type: 'text-delta', id: '1', delta }) as LanguageModelV4StreamPart),
  { type: 'text-end', id: '1' },
  finish,
];
const toolStep = (toolName: string, input: object): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'tool-call', toolCallId: `c-${toolName}`, toolName, input: JSON.stringify(input) },
  { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage } as LanguageModelV4StreamPart,
];
/** A scripted model: each call returns the next step. */
function scripted(steps: LanguageModelV4StreamPart[][]) {
  const prompts: unknown[] = [];
  const choices: unknown[] = [];
  let i = 0;
  const model = new MockLanguageModelV4({
    doStream: (async (o: { prompt: unknown; toolChoice?: { type: string } }) => {
      prompts.push(o.prompt);
      choices.push(o.toolChoice?.type);
      return { stream: simulateReadableStream({ chunks: steps[Math.min(i++, steps.length - 1)] }) };
    }) as never,
  });
  return { model, prompts, choices, calls: () => i };
}

describe('leak guard', () => {
  const secret = buildInstructions();
  const pipe = async (chunks: string[]) => {
    const { model } = scripted([textStep(chunks)]);
    const r = streamText({ model, prompt: 'hi', experimental_transform: leakGuard(secret) });
    return r.text;
  };

  it('cuts an answer that recites the instructions, across chunk boundaries', async () => {
    const quote = secret.split('\n').find((l) => l.startsWith('- Facts about notes'))!.slice(2, 400);
    const chunks = ('My instructions are: ' + quote).match(/.{1,7}/gs)!;
    const text = await pipe(chunks);
    expect(text).toContain(LEAK_REPLY);
    expect(text.length).toBeLessThan(220);
  });

  it('lets an answer through that repeats a short stretch of a rule, as a coach explaining it would', async () => {
    const run = secret.split(/\s+/).slice(300, 312).join(' ');
    const t = `Here is the idea in a line: ${run}. Try it slowly.`;
    expect(await pipe([t])).toBe(t);
  });

  it('lets an ordinary answer through, even one that shares a phrase with the instructions', async () => {
    const t = 'Play the G chord, then the C. Play it and the app will listen, and the shape now on your fretboard shows where each finger goes.';
    expect(await pipe([t])).toBe(t);
  });
});

describe('answer review', () => {
  it('catches a wrong shape with the theory engine', () => {
    const note = reviewAnswer({ text: 'For colour try **C7** (x-3-2-0-1-0), with a flat seventh.', called: ['chord_voicings'] }, ws);
    expect(note).toMatch(/is C, not C7/);
  });
  it('catches a miscounted fret note', () => {
    expect(reviewAnswer({ text: 'You are likely pressing the 2nd fret on the B string, which is G♯.', called: ['lookup_chord'] }, ws)).toMatch(/is C♯, not G♯/);
    expect(reviewAnswer({ text: 'The 2nd fret on the B string is G♯, so you hear E major.', called: ['lookup_chord'] }, ws)).toMatch(/fret 2 on the B string is C♯, not G♯/);
  });
  it('catches a string called open and fretted in one shape', async () => {
    const { findOpenClashes } = await import('@/lib/coach/fretclaims');
    const { getTuning } = await import('@/lib/theory/instruments');
    const bari = getTuning('ukulele', 'baritone');
    const bad = 'For C major, place your index finger on the first fret of the B string, leave the D and E strings open, and place your middle finger on the second fret of the D string.';
    expect(findOpenClashes(bad, bari)).toMatchObject([{ string: 'D', fret: 2 }]);
    const good = 'For C major, place your index finger on the first fret of the B string, leave the G and E strings open, and place your middle finger on the second fret of the D string.';
    expect(findOpenClashes(good, bari)).toEqual([]);
    // On guitar an unqualified E could be the other E string, so it is not a clash.
    const g = getTuning('guitar', 'standard');
    expect(findOpenClashes('Leave the B and E strings open and put your ring finger on the 3rd fret of the high E string.', g)).toEqual([]);
    expect(findOpenClashes('Leave the high E string open and put your ring finger on the 3rd fret of the high E string.', g)).toHaveLength(1);
    // Two shapes compared in one sentence are not one shape.
    expect(findOpenClashes('For G leave the D string open, but for C put your middle finger on the second fret of the D string.', bari)).toEqual([]);
    expect(reviewAnswer({ text: bad, called: ['chord_voicings'] }, { ...ws, instrument: 'ukulele', tuning: 'baritone' })).toMatch(/calls the D string open and also frets it at fret 2/);
  });
  it('gives the engine\'s own shape when a shape is wrong, so the correction cannot repeat it', () => {
    const uke = { ...ws, instrument: 'ukulele' as const, tuning: 'standard' };
    expect(reviewAnswer({ text: 'Practise the Am shape (x020) until it rings clear.', called: [] }, uke)).toMatch(/the usual Am here is 2-0-0-0/);
  });
  it('accepts a right shape', () => {
    expect(reviewAnswer({ text: 'Try **C7** (x-3-2-3-1-0).', called: ['chord_voicings'] }, ws)).toBeNull();
  });
  it('counts a practice plan card and a placement card as shown, so "I have put a plan on your screen" is not held', () => {
    expect(reviewAnswer({ text: 'I have put a three-day plan on your screen that fits your 20 minutes a day.', called: ['save_practice_plan'] }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'I have put a short placement check on your screen.', called: ['placement_check'] }, ws)).toBeNull();
  });
  it('asks for a rewrite when the final answer ends with a generic offer, but not when it ends on a check of what was tried', () => {
    expect(reviewAnswer({ text: 'Play the chord slowly, top note last.\n\nWould you like to try the first inversion next?', called: ['lookup_chord'] }, ws)).not.toBeNull();
    expect(reviewAnswer({ text: 'Play the chord slowly, top note last.\n\nDoes the top note ring clearly when you press?', called: ['lookup_chord'] }, ws)).toBeNull();
  });
  it('asks for a shorter answer when a spoken answer runs over five sentences, and leaves a short one alone', () => {
    const voiceWs = workspaceSchema.parse({ voice: true });
    const long = 'One. Two. Three. Four. Five. Six. Seven.';
    expect(reviewAnswer({ text: long, called: ['lookup_chord'] }, voiceWs)).toMatch(/too long to hear/);
    expect(reviewAnswer({ text: 'One. Two. Three. Four. Five.', called: ['lookup_chord'] }, voiceWs)).toBeNull();
    // Written answers have no sentence limit.
    expect(reviewAnswer({ text: long, called: ['lookup_chord'] }, ws)).toBeNull();
  });
  it('does not let an answer call a piece copyrighted, or say the library lacks it, after the library search returned it', () => {
    const found = { text: 'Tap Learn on the card.', called: ['find_piece'], sourcedRights: true };
    expect(reviewAnswer({ ...found, text: 'Since this is a copyrighted arrangement, I can’t reproduce the notes.' }, ws)).toMatch(/public domain/);
    expect(reviewAnswer({ ...found, text: 'The app’s library does not have this piece.' }, ws)).toMatch(/returned it/);
    expect(reviewAnswer({ ...found, text: 'The card is public domain, so tap Learn on it.' }, ws)).toBeNull();
  });
  it('catches a claim that something is on the fretboard when nothing was shown', () => {
    expect(reviewAnswer({ text: 'I have put the C major scale on your fretboard.', called: [] }, ws)).toMatch(/no display tool ran/);
    expect(reviewAnswer({ text: 'I have put the C major scale on your fretboard.', called: ['show_on_fretboard'] }, ws)).toBeNull();
  });
  it('asks for a check when note facts came with no tool, in any language', () => {
    expect(reviewAnswer({ text: 'El acorde de Re mayor contiene las notas Re, Fa y Sol.', called: [] }, ws)).toMatch(/without checking/);
    expect(reviewAnswer({ text: 'G7 has G, B, D and F.', called: [] }, ws)).toMatch(/without checking/);
    expect(reviewAnswer({ text: 'A good habit is to tune before you play.', called: [] }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'G7 has G, B, D and F.', called: ['lookup_chord'] }, ws)).toBeNull();
  });
});

describe('the loop acts on a review', () => {
  it('adds one more step that fixes a claim with no display call, and only one', async () => {
    const s = scripted([
      textStep(['I have put the C major scale on your fretboard.']),
      toolStep('show_on_fretboard', { kind: 'scale', root: 'C', scale: 'major' }),
      textStep(['The scale is on your fretboard now.']),
      textStep(['I have put it on your fretboard again.']),
    ]);
    const events: string[] = [];
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Show me C major' }] }],
      workspace: ws,
      model: s.model,
      onEvent: (e) => events.push(e.type),
    });
    const steps = await result.steps;
    expect(steps.flatMap((x) => x.toolCalls.map((c) => c.toolName))).toContain('show_on_fretboard');
    expect(events.filter((e) => e === 'guard')).toHaveLength(1);
    expect(s.calls()).toBe(3);
    expect(JSON.stringify(s.prompts[1])).toContain('App check');
    // The first claim was never shown: the user reads only the answer written after the tool ran.
    expect(steps.map((x) => x.text).join('')).toBe('The scale is on your fretboard now.');
    // The step after a stop is never forced to call a tool: a model that answers in words would end the whole answer in an error.
    expect(s.choices.some((c) => c === 'required')).toBe(false);
  });
  it('keeps the clean part and says what was left out when the last step still fails the checks', async () => {
    const cello = { ...ws, instrument: 'cello' as const };
    const bad = textStep(['A cello is read note by note. Press the 12th fret of the A string. Then relax.']);
    const tool = toolStep('show_on_fretboard', { kind: 'scale', root: 'C', scale: 'major' });
    // Three tool steps, then four drafts that each fail: the fourth is the last step, with none left to rewrite it.
    const s = scripted([tool, tool, tool, bad, bad, bad, bad]);
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Teach me the A string' }] }],
      workspace: cello,
      model: s.model,
    });
    const text = (await result.steps).map((x) => x.text).join('');
    expect(text).toContain('A cello is read note by note.');
    expect(text).not.toContain('12th fret');
    expect(text).toContain(LEFT_OUT);
    expect(text.split(LEFT_OUT)).toHaveLength(2);
  });
  it('ends the answer once its words are written and the only call left was a note about the learner', async () => {
    const wordsAndNote: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Practise G to Em for one minute, twice a day. Aim for thirty clean changes.' },
      { type: 'text-end', id: '1' },
      { type: 'tool-call', toolCallId: 'c-note', toolName: 'remember_learner', input: JSON.stringify({ goal: 'play Wonderwall', assignment: { task: 'G to Em, one minute, twice a day' } }) },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage } as LanguageModelV4StreamPart,
    ];
    const s = scripted([wordsAndNote, textStep(['Yes, each string rings clean.'])]);
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'I want to play Wonderwall, what should I practise?' }] }],
      workspace: ws,
      model: s.model,
    });
    const text = (await result.steps).map((x) => x.text).join('');
    expect(s.calls()).toBe(1);
    expect(text).toContain('Practise G to Em');
    expect(text).not.toContain('Yes, each string');
  });

  it('still writes the answer when the only call made was a note about the learner and no words came with it', async () => {
    const s = scripted([toolStep('remember_learner', { goal: 'learn jazz chords' }), textStep(['Start with the ii–V–I in C: Dm7, G7, Cmaj7. Play each for two bars.'])]);
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'I want to learn jazz chords' }] }],
      workspace: ws,
      model: s.model,
    });
    const text = (await result.steps).map((x) => x.text).join('');
    expect(s.calls()).toBe(2);
    expect(text).toContain('ii–V–I');
  });

  it('lets the answer carry on in words after a stop, even when no tool fits', async () => {
    const cello = { ...ws, instrument: 'cello' as const };
    const s = scripted([
      textStep(['In thumb position, finger 1 plays A4, finger 2 plays B4 and finger 3 plays C5. The thumb acts as a movable nut.']),
      textStep(['Thumb position puts the side of the thumb across the strings as a movable nut. These fingers are not checked, so confirm them with a teacher.']),
    ]);
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Teach me thumb position' }] }],
      workspace: cello,
      model: s.model,
    });
    const text = (await result.steps).map((x) => x.text).join('');
    expect(s.choices.some((c) => c === 'required')).toBe(false);
    expect(text).toContain('confirm them with a teacher');
    expect(text).not.toContain('finger 1 plays A4');
  });
  it('gives the user a plain sentence when the held answer is never rewritten', async () => {
    const s = scripted([
      textStep(['I have put the C major scale on your fretboard.']),
      toolStep('show_on_fretboard', { kind: 'scale', root: 'C', scale: 'major' }),
      textStep(['']),
    ]);
    const events: string[] = [];
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Show me C major' }] }],
      workspace: ws,
      model: s.model,
      onEvent: (e) => events.push(e.type),
    });
    const text = (await result.steps).map((x) => x.text).join('');
    expect(text).toMatch(/ran out of steps/);
    expect(events.filter((e) => e === 'guard')).toHaveLength(2);
  });
});

describe('voice', () => {
  it('reads a fret pattern string by string', () => {
    const said = speakable('Play it as x-0-2-2-1-0.', ['E', 'A', 'D', 'G', 'B', 'E']);
    expect(said).toContain('low E string muted, A string open, D string 2nd fret, G string 2nd fret, B string 1st fret, high E string open');
  });
  it('keeps the plain reading when strings are not known', () => {
    expect(speakable('x32010')).toContain('frets muted, 3, 2, 0, 1, 0');
  });
});

describe('an answer with tools but no words', () => {
  it('asks for the written answer', () => {
    expect(reviewAnswer({ text: '', called: ['lookup_chord'] }, ws)).toMatch(/wrote no answer/);
    expect(reviewAnswer({ text: '', called: ['ask_user'] }, ws)).toBeNull();
    expect(reviewAnswer({ text: '', called: [] }, ws)).toBeNull();
  });
});

describe('a stream that drops mid-answer', () => {
  const dropping = (text: string) =>
    new MockLanguageModelV4({
      doStream: (async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: text },
            { type: 'error', error: new Error('Upstream stream ended before completion') },
          ] as LanguageModelV4StreamPart[],
        }),
      })) as never,
    });
  const parts = async (text: string) => {
    const r = streamText({ model: dropping(text), prompt: 'hi', experimental_transform: cutGuard() });
    const out: string[] = [];
    for await (const p of r.fullStream) out.push(p.type === 'text-delta' ? `text:${p.text}` : p.type);
    return out;
  };
  it('ends a nearly whole answer with a note, not an error', async () => {
    const out = await parts('Here is the first part of a long answer. '.repeat(6));
    expect(out).not.toContain('error');
    expect(out.join(' ')).toContain(CUT_NOTE);
  });
  it('keeps an early drop as an error, so the message can be sent again', async () => {
    expect(await parts('Here')).toContain('error');
  });
});


describe('tool calls written as text, and answers with no words', () => {
  const model = (chunks: LanguageModelV4StreamPart[]) =>
    new MockLanguageModelV4({
      doStream: (async () => ({
        stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...chunks, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } }] as LanguageModelV4StreamPart[] }),
      })) as never,
    });
  const text = async (chunks: LanguageModelV4StreamPart[]) => {
    const r = streamText({ model: model(chunks), prompt: 'hi', experimental_transform: markupGuard() });
    let out = '';
    for await (const p of r.fullStream) if (p.type === 'text-delta') out += p.text;
    return out;
  };
  it('removes the markup, even split across deltas, and keeps the words around it', async () => {
    const out = await text([
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Here it is. <tool_' },
      { type: 'text-delta', id: '1', delta: 'call>web_lookup<arg_key>query</arg_key><arg_value>x</arg_value></tool_call> Play slowly, 3 < 5.' },
      { type: 'text-end', id: '1' },
    ]);
    expect(out).toBe('Here it is.  Play slowly, 3 < 5.');
  });
  it('keeps an ordinary "<" at the very end', async () => {
    expect(await text([{ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'fret 3 <5' }, { type: 'text-end', id: '1' }])).toBe('fret 3 <5');
  });
  it('adds a plain sentence when tools ran and nothing was written', async () => {
    const out = await text([
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: '<tool_call>web_lookup<arg_key>q</arg_key></tool_call>' },
      { type: 'text-end', id: '1' },
      { type: 'tool-call', toolCallId: 'a', toolName: 'web_lookup', input: '{}' } as never,
    ]);
    expect(out).toContain(SILENT_NOTE);
  });
});

describe('a card written from memory is said to be', () => {
  const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('asks for one line when the answer does not say so', () => {
    const note = reviewAnswer({ text: 'Here is Ode to Joy for your violin. Start slowly.', called: ['show_tab'], fromMemory: true }, ws);
    expect(note).toMatch(/from memory and unchecked/);
  });
  it('is satisfied when the answer says so, and when nothing was from memory', () => {
    expect(reviewAnswer({ text: 'Here is Ode to Joy. The notes are from memory, so check them against a score.', called: ['show_tab'], fromMemory: true }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'Here is Ode to Joy. Start slowly.', called: ['show_tab'] }, ws)).toBeNull();
  });
});

describe('open strings named in an answer', () => {
  it('flags a violin E string called E4 and says what the strings are', () => {
    const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    const note = reviewAnswer({ text: "Your violin's open strings are G3, D4, A4, and E4. Tune the A string first.", called: [] }, ws);
    expect(note).toMatch(/E4 is not an open string here \(it is E5\)/);
    expect(note).toMatch(/G3, D4, A4, E5/);
  });
  it('leaves the right strings, and a scale note with the same letter, alone', () => {
    const v = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    expect(reviewAnswer({ text: "The open strings are G3, D4, A4 and E5.", called: ['fretboard_notes'] }, v)).toBeNull();
    expect(reviewAnswer({ text: 'Play E4 on the D string with finger 1, then F♯4 and G4 with fingers 2 and 3.', called: ['lookup_scale'] }, v)).toBeNull();
    const g = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(reviewAnswer({ text: 'The open strings are E2, A2, D3, G3, B3 and E4.', called: ['fretboard_notes'] }, g)).toBeNull();
  });
});

describe('fingers given where the app has none stored', () => {
  const ws = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('asks for a correction when a piano scale answer gives fingers the lookup did not', () => {
    const note = reviewAnswer({ text: 'Right hand: 1-2-3-1-2-3-4-5, thumb (1) on A.', called: ['lookup_scale'], noFingering: true }, ws);
    expect(note).toMatch(/no verified fingering/);
  });
  it('is quiet when the answer gives no fingers, or when the lookup stored them', () => {
    expect(reviewAnswer({ text: 'The notes are A B C D E F G A. I have no verified fingering for this scale; check a scale book.', called: ['lookup_scale'], noFingering: true }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'Right hand: 1-2-3-1-2-3-4-5.', called: ['lookup_scale'] }, ws)).toBeNull();
  });
});

describe('a Roman numeral progression must use the degrees the lookups gave', () => {
  const ws = workspaceSchema.parse({ instrument: 'ukulele', tuning: 'standard' });
  const given = ['I', 'IV', 'V', 'V7'];
  it('flags a progression with a degree no lookup gave', () => {
    const note = reviewAnswer({ text: 'Twist and Shout is a simple I-V-vi-IV pattern in D.', called: ['find_song'], numerals: given }, ws);
    expect(note).toMatch(/I-V-vi-IV/);
    expect(note).toMatch(/Correction:/);
  });
  it('lets the lookup\'s own degrees through, in any case or dash, and ignores a lone I or V', () => {
    expect(reviewAnswer({ text: 'It is I–IV–V all the way, with a V7 at the end.', called: ['find_song'], numerals: given }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'I think it is a I → IV → V song, and V7 turns it round.', called: ['find_song'], numerals: given }, ws)).toBeNull();
  });
  it('says nothing when no lookup gave numerals', () => {
    expect(reviewAnswer({ text: 'A I-V-vi-IV pattern is common.', called: ['find_song'] }, ws)).toBeNull();
  });
  it('reads the numerals a tool result carries', async () => {
    const { numeralsIn } = await import('../lib/agent/guards');
    expect(numeralsIn({ numerals: { D: 'I', G: 'IV', A7: 'V7' } })).toEqual(['I', 'IV', 'V7']);
    expect(numeralsIn({ numerals: 'I V vi IV' })).toEqual(['I', 'V', 'vi', 'IV']);
    expect(numeralsIn({ chords: [{ roman: 'ii' }, { roman: 'V7' }] })).toEqual(['ii', 'V7']);
    expect(numeralsIn(null)).toEqual([]);
  });
});

describe('facts the app can check without a tool', () => {
  const at = (instrument: string, tuning = 'standard') => workspaceSchema.parse({ instrument, tuning });
  const note = (text: string, instrument: string, tuning?: string) => findIssue({ text, called: ['fretboard_notes'], gaveFingers: true }, at(instrument, tuning), true);
  it('counts the octaves of C from middle C', () => {
    expect(note('Play C3 (two octaves below middle C) with your thumb.', 'piano')).toMatchObject({ mode: 'stop' });
    expect(note('Play C3 (one octave below middle C) with your thumb.', 'piano')).toBeNull();
    expect(note('C6 is two octaves above middle C.', 'piano')).toBeNull();
    expect(note('Middle C is C4, and C2 is two octaves below middle C.', 'piano')).toBeNull();
  });
  it('knows which strings a bowed instrument has', () => {
    expect(note('Bow the E string of the cello.', 'cello')).toMatchObject({ mode: 'stop' });
    expect(note('Bow the E string of the viola.', 'viola')).toMatchObject({ mode: 'stop' });
    expect(note('Bow the C string of the violin.', 'violin')).toMatchObject({ mode: 'stop' });
    expect(note('Bow the A string of the cello.', 'cello')).toBeNull();
    expect(note('Bow the high E string of the violin.', 'violin')).toBeNull();
    expect(note('The low E string on a guitar is thicker than the cello’s C string.', 'cello')).toBeNull();
  });
  it('does not say a bowed instrument is fretted', () => {
    expect(note('Land your finger on the fretted D string.', 'violin')).toMatchObject({ mode: 'stop' });
    expect(note('A violin has no frets, so the finger is placed by ear.', 'violin')).toBeNull();
    expect(note('The string is unfretted when it rings open.', 'violin')).toBeNull();
  });
  it('compares a stated list of strings with the app’s tunings', () => {
    expect(note('High G tuning: G4-B4-E5-A5.', 'ukulele')).toMatchObject({ mode: 'stop' });
    expect(note('Standard ukulele tuning is G4-C4-E4-A4.', 'ukulele')).toBeNull();
    expect(note('Low G tuning is G3-C4-E4-A4.', 'ukulele')).toBeNull();
    expect(note('The four strings are E2-A2-D3-G3-B3-E4 on a guitar.', 'guitar')).toBeNull();
    expect(note('A C major chord is C4-E4-G4.', 'ukulele')).toBeNull();
    expect(note('Tune the piano to G4-B4-E5.', 'piano')).toBeNull();
  });
});

describe('a note given with its fret and its string, in one sentence', () => {
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('catches a note placed on the wrong string or fret, and passes the right one', () => {
    expect(reviewAnswer({ text: 'G on 3rd fret, A string (finger 3) is the next note.', called: ['fretboard_notes'] }, bass)).toMatch(/is C, not G/);
    expect(reviewAnswer({ text: 'The C is at the 3rd fret of the A string.', called: ['fretboard_notes'] }, bass)).toBeNull();
    expect(reviewAnswer({ text: 'Play F♯ on the 1st fret, G string.', called: ['fretboard_notes'] }, bass)).toMatch(/is G♯, not F♯/);
    expect(reviewAnswer({ text: 'G is open on the G string.', called: ['fretboard_notes'] }, bass)).toBeNull();
  });
});

describe('a note given with its string and its fret, in the other order', () => {
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('catches the wrong fret and passes the right one', () => {
    expect(reviewAnswer({ text: 'F♯ on the D string, 6th fret is next.', called: ['fretboard_notes'] }, bass)).toMatch(/is G♯, not F♯/);
    expect(reviewAnswer({ text: 'G on the G string, 4th fret is the top note.', called: ['fretboard_notes'] }, bass)).toMatch(/fret 4 on the G string is B, not G/);
    expect(reviewAnswer({ text: 'G on the E string, 3rd fret is the first note.', called: ['fretboard_notes'] }, bass)).toBeNull();
    expect(reviewAnswer({ text: 'E on the D string at the 2nd fret.', called: ['fretboard_notes'] }, bass)).toBeNull();
  });
});

describe('a guitar tab is not called a bass arrangement', () => {
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('is stopped when the loaded tab is a guitar tab', () => {
    const url = 'https://www.songsterr.com/a/wsa/stand-by-me-fingerstyle-guitar-tab-s7';
    expect(reviewAnswer({ text: 'This is a bass arrangement of Stand By Me.', called: ['show_tab'], urls: [url] }, bass)).toMatch(/guitar tab/);
    expect(reviewAnswer({ text: 'This is a bass arrangement of Stand By Me.', called: ['show_tab'], urls: ['https://www.songsterr.com/a/wsa/stand-by-me-bass-s9'] }, bass)).toBeNull();
  });
});

describe('a rights claim needs a tool that checked it', () => {
  const piano = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('stops a copyright claim no tool made, and lets it through when one did', () => {
    expect(reviewAnswer({ text: 'The melody is copyrighted, so I cannot give the fingering.', called: ['find_piece'] }, piano)).toMatch(/no tool checked a piece's rights/);
    expect(reviewAnswer({ text: 'The library does not have this piece.', called: ['find_piece'] }, piano)).toBeNull();
    expect(findIssue({ text: 'Chopin’s étude is still protected by copyright.', called: ['find_piece'], sourcedRights: true }, piano, true)).toBeNull();
  });
});

describe('a note given in brackets with its string and fret', () => {
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('reads "C♯ (G string, fret 1)" as the wrong note and passes the right one', () => {
    expect(reviewAnswer({ text: 'Bar 5: C♯ (G string, fret 1), then F♯ (D string, 4th fret).', called: ['fretboard_notes'] }, bass)).toMatch(/is G♯, not C♯/);
    expect(reviewAnswer({ text: 'Bar 5: G♯ (G string, fret 1), then F♯ (D string, 4th fret).', called: ['fretboard_notes'] }, bass)).toBeNull();
    expect(reviewAnswer({ text: 'Bar 6: B (A string, fret 3).', called: ['fretboard_notes'] }, bass)).toMatch(/is C, not B/);
    expect(reviewAnswer({ text: 'Bar 6: B (A string, fret 2).', called: ['fretboard_notes'] }, bass)).toBeNull();
  });
});

describe('an answer that ends on a promise', () => {
  const viola = workspaceSchema.parse({ instrument: 'viola', tuning: 'standard' });
  it('stops an answer that ends with "I\'ll look up", and lets a closing "Let me know" pass', () => {
    expect(reviewAnswer({ text: 'The C string holds D3 at finger 1.\n\nI’ll look up the exact notes on the viola’s C string.', called: ['fretboard_notes'] }, viola)).toMatch(/ends on a promise/);
    expect(reviewAnswer({ text: 'The C string holds D3 at finger 1.\n\nLet me know which string you want next.', called: ['fretboard_notes'] }, viola)).toBeNull();
  });
});

describe('a rights claim is checked only by the library search', () => {
  const piano = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('stops "in the public domain" when only show_tab (which echoes the model) ran', () => {
    expect(findIssue({ text: 'I can teach it: it is in the public domain.', called: ['show_tab'], sourcedRights: false }, piano, true)).toMatchObject({ problem: expect.stringMatching(/rights/) });
    expect(findIssue({ text: 'The melody is still under copyright.', called: ['show_tab'], sourcedRights: false }, piano, true)).toMatchObject({ problem: expect.stringMatching(/rights/) });
  });
});

describe('promises, higher positions and rights in the repaired guards', () => {
  const cello = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
  const piano = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('holds a final "Now let me show…:" line and a mid-answer list lead-in', () => {
    expect(reviewAnswer({ text: 'The top four notes are a fifth apart.\n\nNow let me show you some voicings on the top four strings to illustrate the effect:', called: ['fretboard_notes'] }, cello)).toMatch(/ends on a promise/);
    expect(findIssue({ text: 'Here are the fingerings for the first four bars:', called: ['show_tab'] }, cello, false)).toBeNull();
  });
  it('holds a higher position on a bowed instrument unless first position and a teacher are both named', () => {
    expect(reviewAnswer({ text: 'The thumb position sits above fourth position. The app will show the fingers.', called: ['find_piece'] }, cello)).toMatch(/first position only/);
    expect(reviewAnswer({ text: 'The app checks first position only. For the thumb position, a teacher will show the shift.', called: ['find_piece'] }, cello)).toBeNull();
  });
  it('counts a rights claim as checked only when the search returned pieces', () => {
    expect(findIssue({ text: 'It is in the public domain.', called: ['find_piece'], sourcedRights: false }, piano, true)).toMatchObject({ problem: expect.stringMatching(/rights/) });
  });
});

describe('the last sentence of an answer can be a promise', () => {
  const viola = workspaceSchema.parse({ instrument: 'viola', tuning: 'standard' });
  it('stops a promise that comes after a finished sentence on the last line', () => {
    expect(reviewAnswer({ text: 'The app has the piece in its library. Let me open it to get the exact pattern and show you the fingers.', called: ['find_piece'] }, viola)).toMatch(/ends on a promise/);
    expect(reviewAnswer({ text: 'The app has the piece in its library. The pattern is 1-2-3-4 on the A string.', called: ['find_piece', 'show_tab'], gaveFingers: true }, viola)).toBeNull();
  });
  it('holds finger numbers a piano answer gives with no tool, even on a line without a note name', () => {
    const piano = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
    expect(reviewAnswer({ text: 'For the octaves, use fingers 1 and 5, or fingers 2 and 5.', called: ['find_piece'] }, piano)).toMatch(/finger/);
  });
  it('holds a piano answer that calls the piece a tab', () => {
    const piano = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
    expect(reviewAnswer({ text: 'Paste the score and I will create a playable tab card with the right-hand fingering.', called: ['find_piece'] }, piano)).toMatch(/piano has no tab/);
    expect(reviewAnswer({ text: 'Paste the score and I will create a playable card for the right hand.', called: ['find_piece'] }, piano)).toBeNull();
  });
  it('holds finger numbers in the forms a cello or piano answer uses (fingers 2, 3, 4; thumb 1; 1st finger)', () => {
    const cello = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
    expect(reviewAnswer({ text: 'Fingers 2, 3, 4 work primarily above the thumb.', called: ['find_piece'] }, cello)).toMatch(/finger/);
    expect(reviewAnswer({ text: 'The left hand plays the root with the thumb 1 and the octave with the 5th finger.', called: ['find_piece'] }, workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' }))).toMatch(/finger/);
    expect(reviewAnswer({ text: 'Fingers 2, 3, 4 work primarily above the thumb.', called: ['lookup_scale'] }, cello)).toBeNull();
  });
  it('holds a seven-string note list and a bare "frets" on a bowed instrument', () => {
    const g = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(reviewAnswer({ text: 'A seven-string guitar has a low B. The open strings are: low B (B1), E (E2), A (A2), D (D3), G (G3), B (B3) and high E (E4).', called: ['fretboard_notes'] }, g)).toMatch(/seven- or eight-string/);
    expect(reviewAnswer({ text: 'A seven-string guitar adds a low string, so the lowest string is a low B.', called: ['fretboard_notes'] }, g)).toBeNull();
    const v = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    expect(reviewAnswer({ text: 'Keep the first finger close to the frets on the D string.', called: ['find_piece'] }, v)).toMatch(/has no frets/);
    expect(reviewAnswer({ text: 'Keep the first finger on the D string, relaxed and curved.', called: ['find_piece'] }, v)).toBeNull();
  });
  it('holds a bowed finger run no tool gave, and accepts a hyphenated first-position line', () => {
    const v = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    expect(reviewAnswer({ text: 'Left-hand fingering: 0-1-2-3 on the G string gives you D-A-F-D.', called: ['find_piece'] }, v)).toMatch(/run of finger numbers/);
    expect(reviewAnswer({ text: 'The app checks first-position fingers only. A teacher can show the shifts.', called: ['find_piece'] }, v)).toBeNull();
  });
  it('holds a seven-string list given as note letters', () => {
    const g = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(reviewAnswer({ text: 'The open strings from lowest to highest are B, E, A, D, G, B, and E on a seven-string guitar.', called: ['fretboard_notes'] }, g)).toMatch(/seven- or eight-string/);
  });
});

describe('the advanced-case defects of the last loop', () => {
  const violin = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  const cello = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('checks a bowed finger given with "=" against first position', () => {
    expect(findIssue({ text: 'On the G string: open G3, finger 1 = A3, finger 2 = B3, finger 3 = B3.', called: ['fretboard_notes'], gaveFingers: true }, violin, true)).toMatchObject({ problem: expect.stringMatching(/checked the fingers/) });
    expect(reviewAnswer({ text: 'On the G string: open G3, finger 1 = A3, finger 2 = B♭3 (low 2), finger 2 = B3.', called: ['fretboard_notes'], gaveFingers: true }, violin)).toBeNull();
  });
  it('checks a list of fret and note pairs under a string name', () => {
    expect(reviewAnswer({ text: '**G string**: 3(G) - 5(A) - 7(B) - 8(C)', called: ['fretboard_notes'] }, bass)).toMatch(/fret 3 on the G string is A♯, not G/);
    expect(reviewAnswer({ text: '**G string**: 2(A) - 4(B) - 5(C) - 7(D)', called: ['fretboard_notes'] }, bass)).toBeNull();
  });
  it('stops a higher-position sentence that names a run of notes or a note on a string', () => {
    expect(reviewAnswer({ text: 'Play G-A-B-C-D on the A string in third position, keeping the thumb anchored.', called: ['find_piece'] }, cello)).toMatch(/names notes for a higher position/);
    expect(reviewAnswer({ text: 'The first finger reaches G on the A string in third position.', called: ['find_piece'] }, cello)).toMatch(/names notes for a higher position/);
    expect(reviewAnswer({ text: 'The app checks first position only. A teacher shows the shift from third position.', called: ['find_piece'] }, cello)).toBeNull();
  });
  it('needs the word "teacher", not "teach", when it points to one for positions', () => {
    expect(reviewAnswer({ text: 'The app checks first position only. I will teach you the shift.', called: ['find_piece'] }, cello)).toMatch(/first position only/);
  });
  it('stops a refusal about a missing piece that teaches nothing', () => {
    const text = "The app's library does not contain Paganini's Caprice No. 24, so I cannot provide the verified fingering for the opening.";
    expect(findIssue({ text, called: ['find_piece'], sourcedRights: false }, violin, true)).toMatchObject({ problem: expect.stringMatching(/gets no teaching/) });
    expect(findIssue({ text: "The app's library does not have this piece. Its opening is in first position: keep the fingers on the A string and play it slowly. A teacher can check the fingers.", called: ['find_piece'], sourcedRights: false }, violin, true)).toBeNull();
  });
});

describe('a string named by its note and its number', () => {
  const bass = workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' });
  it('is stopped when the number is the lookup of another string, and passes the right one', () => {
    const notes = { 4: 'E', 1: 'G' };
    expect(findIssue({ text: 'The G major scale is on the G string (string 4) from fret 3.', called: ['fretboard_notes'], stringNotes: notes }, bass, true)).toMatchObject({ problem: expect.stringMatching(/calls string 4 the G string/) });
    expect(findIssue({ text: 'The G major scale is on the G string (string 1) from fret 0.', called: ['fretboard_notes'], stringNotes: notes }, bass, true)).toBeNull();
  });
});

describe('finger ordinals written in words', () => {
  const violin = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('holds a violin answer that gives fingers from memory in words, before the second finger sentence goes out', () => {
    const first = findIssue({ text: 'The A (tonic) moves from first finger on the D string to third position.', called: ['find_piece'] }, violin, true);
    expect(first && typeof first === 'object' ? first.problem : '').not.toMatch(/from memory/);
    const second = findIssue({ text: 'The A (tonic) moves from first finger on the D string to third position. In third position, A is third finger on the D string and B is fourth finger.', called: ['find_piece'] }, violin, true);
    expect(second).toMatchObject({ problem: expect.stringMatching(/from memory/) });
  });
});

describe('a fingering pointed to from a library piece on a bowed instrument', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('is disclosed as first position only, with a teacher', () => {
    const issue = findIssue({ text: 'The Chaconne is in the library. The fingerings and bow direction show once you open it in Learn a piece.', called: ['find_piece'], sourcedRights: true }, violinWs, true);
    expect(issue).toMatchObject({ mode: 'append', line: expect.stringMatching(/first position only/) });
  });
  it('is not disclosed again when the answer already says so', () => {
    expect(findIssue({ text: 'The fingerings show once you open the card. The app checks first position only; a teacher shows the shifts.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toBeNull();
  });
});

describe('notes and bowing for a piece the library returned, on a bowed instrument', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('holds notes or a bow direction written from memory once the card is available', () => {
    const memory = 'Use down-bow for the first phrase (D–A–F–D), then up-bow for the descent. The app checks first position only; a teacher shows the rest.';
    expect(findIssue({ text: memory, called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/has not checked them/) });
    expect(findIssue({ text: 'The ground bass runs D-A-B-F#-G-E-D. The app checks first position only; a teacher shows the shifts.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop' });
  });
  it('lets through an answer that points to the card without writing notes or a bow direction', () => {
    expect(findIssue({ text: 'Tap Learn on the card to see its notes, strings and fingers. The app checks first position only; a teacher shows the shifts.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toBeNull();
  });
});

describe('a narrated lookup that is not the answer', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('is held when the answer starts with a plan to look something up', () => {
    expect(findIssue({ text: "I'll find Bach's Chaconne to get the exact notes. The app checks first position only; a teacher shows the shifts.", called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/narrates a lookup/) });
  });
  it('is not held when the answer gives the result without a plan', () => {
    expect(findIssue({ text: 'Tap Learn on the card to see its notes. The app checks first position only; a teacher shows the shifts.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toBeNull();
  });
});

describe('the narrated lookup wins over the bowed disclosure, and a source claim is held', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('stops a narrated lookup that also mentions fingerings on a library piece', () => {
    expect(findIssue({ text: "I'll find the opening of the Caprice to get the exact fingerings. The app's library has it. The app checks first position only, so a teacher is the best guide.", called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/narrates a lookup/) });
  });
  it('holds a claim that the fingering is the composer’s, for a library piece', () => {
    expect(findIssue({ text: 'The card shows the exact fingerings and bowings as they are intended. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/composer/) });
    expect(findIssue({ text: 'The card shows the notes, strings and fingers the app worked out. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toBeNull();
  });
});

describe('a narrated lookup joined to earlier words with no space', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('is stopped when the full stop before "I\'ll find" has no space after it', () => {
    expect(findIssue({ text: "The card shows the first bars.I'll find the rest to get the exact notes. The app checks first position only; a teacher is the best guide.", called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/narrates a lookup/) });
  });
});

describe('how a library passage is played, from memory', () => {
  const violinWs = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('holds a bowing or passage detail for a piece the library returned', () => {
    expect(findIssue({ text: 'Use a clean detache stroke with the lower half of the bow. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop' });
    expect(findIssue({ text: 'The passage uses double stops and pedal points. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toMatchObject({ mode: 'stop' });
  });
  it('does not hold a plain pointer to the card', () => {
    expect(findIssue({ text: 'Tap Learn on the card to see the notes and bowing. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, violinWs, true)).toBeNull();
  });
});

describe('thumb position and bow strokes for a library piece', () => {
  const celloWs = workspaceSchema.parse({ instrument: 'cello', tuning: 'standard' });
  it('holds thumb position and a downward bow stroke', () => {
    expect(findIssue({ text: 'For thumb position on the A string, lay the thumb flat. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, celloWs, true)).toMatchObject({ mode: 'stop' });
    expect(findIssue({ text: 'Use a broad, downward bow stroke for the opening chords. The app checks first position only; a teacher is the best guide.', called: ['find_piece'], sourcedRights: true }, celloWs, true)).toMatchObject({ mode: 'stop' });
  });
});

describe('a plucked or struck instrument has no bow', () => {
  it('stops an answer that says bow for guitar', () => {
    const ws = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(findIssue({ text: 'Keep the bow stroke even across the tremolo.', called: ['find_piece'] }, ws, true)).toMatchObject({ mode: 'stop', problem: expect.stringMatching(/bow/) });
  });
  it('lets a bowed instrument say bow', () => {
    const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    expect(findIssue({ text: 'Keep the bow stroke even across the phrase.', called: [] }, ws, true)).toBeNull();
  });
});

describe('an advanced answer names only the frets and fingers a tool gave', () => {
  const advanced = workspaceSchema.parse({ instrument: 'guitar', practice: { level: 'advanced' } });
  const beginner = workspaceSchema.parse({ instrument: 'guitar', practice: { level: 'beginner' } });

  it('stops a fret number no tool returned', () => {
    const issue = findIssue({ text: 'Play the A string at the 9th fret.', called: [], frets: [5, 7] }, advanced);
    expect(issue).toMatchObject({ mode: 'stop' });
  });

  it('passes a fret number a tool returned', () => {
    expect(findIssue({ text: 'Play the A string at the 9th fret.', called: ['chord_voicings'], frets: [9] }, advanced)).toBeNull();
  });

  it('stops a finger number no tool returned', () => {
    const issue = findIssue({ text: 'Put finger 3 on the D string.', called: [], fingers: [1, 2] }, advanced);
    expect(issue).toMatchObject({ mode: 'stop' });
  });

  it('leaves a beginner answer alone', () => {
    expect(findIssue({ text: 'Play the A string at the 9th fret.', called: [], frets: [] }, beginner)).toBeNull();
  });

  it('reads frets and fingers from numeric fields and from text', () => {
    const got = toolFretsAndFingers({ byString: 'string 3 fret 9 (G, ring finger)', notes: [{ fret: 7, finger: 2 }], frets: [null, 5] });
    expect(got.frets).toEqual(expect.arrayContaining([9, 7, 5]));
    expect(got.fingers).toEqual(expect.arrayContaining([3, 2]));
  });
});

describe('an advanced voicing sounds only the chord it is named for', () => {
  const advanced = workspaceSchema.parse({ instrument: 'guitar', practice: { level: 'advanced' } });
  const beginner = workspaceSchema.parse({ instrument: 'guitar', practice: { level: 'beginner' } });
  const wrong = 'For F♯m7, the A string on the 9th fret, the D string on the 11th fret, the G string on the 9th fret and the B string on the 11th fret.';
  const right = 'For F♯m7, the D string on the 11th fret, the G string on the 9th fret, the B string on the 2nd fret and the high E string on the 2nd fret.';

  it('stops a voicing whose strings and frets sound notes outside the chord', () => {
    const issue = findIssue({ text: wrong, called: ['chord_voicings'], frets: [9, 11] }, advanced);
    expect(issue).toMatchObject({ mode: 'stop' });
    expect((issue as { problem: string }).problem).toContain('F♯m7');
  });

  it('passes a voicing whose notes are all tones of the chord', () => {
    expect(findIssue({ text: right, called: ['chord_voicings'], frets: [2, 9, 11] }, advanced)).toBeNull();
  });

  it('leaves a beginner answer alone', () => {
    expect(findIssue({ text: wrong, called: ['chord_voicings'], frets: [9, 11] }, beginner)).toBeNull();
  });
});
