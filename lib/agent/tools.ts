import { tool } from 'ai';
import { z } from 'zod';
import { CHORD_QUALITIES, identifyChord, parseChordSymbol, type Chord } from '../theory/chords';
import { INSTRUMENTS, getTuning } from '../theory/instruments';
import { intervalBetween, mod12, noteFromPc, noteId, noteLabel, parseNote, pc } from '../theory/notes';
import { SCALE_BY_ID, SCALE_TYPES, buildScale, diatonicChords, relatedKeys } from '../theory/scales';
import { findVoicings, type Voicing } from '../theory/voicings';
import { QUIZ_TOPICS, generateQuiz } from '../quiz/generate';
import type { Workspace } from './context';

/**
 * Tools give the coach exact theory facts and the ability to change what the
 * user sees. They never interpret the user's words; the model decides when to
 * call them, and every argument is validated by its schema.
 */

const scaleIds = SCALE_TYPES.map((s) => s.id) as [string, ...string[]];
const heptatonicIds = SCALE_TYPES.filter((s) => s.heptatonic).map((s) => s.id) as [string, ...string[]];
const instrumentIds = INSTRUMENTS.map((i) => i.id) as [string, ...string[]];

const chordSymbolDoc =
  'A written chord symbol: root (A–G with optional # or b) + suffix + optional /bass. ' +
  `Suffixes: ${CHORD_QUALITIES.map((q) => (q.id === 'maj' ? '(none)=major' : q.id)).join(', ')}. ` +
  'Examples: "C", "F#m7b5", "Bbmaj7", "E7#9", "G/B".';

function chordOrError(symbol: string): Chord | { error: string } {
  const chord = parseChordSymbol(symbol);
  if (!chord) return { error: `"${symbol}" is not a chord symbol I can read. ${chordSymbolDoc}` };
  return chord;
}

function rootOrError(root: string) {
  const note = parseNote(root);
  return note ?? { error: `"${root}" is not a note name. Use A–G with optional # or b, e.g. "F#", "Bb".` };
}

const chordFacts = (c: Chord) => ({
  symbol: c.symbol,
  written: c.label,
  name: c.name,
  tones: c.tones.map((t) => ({ note: t.id, interval: t.interval, optional: t.optional })),
  bass: c.bass ? noteId(c.bass) : undefined,
});

export const voicingSummary = (v: Voicing) => ({
  id: v.id,
  baseFret: v.baseFret,
  bassInterval: v.bassInterval,
  tags: v.tags,
  notes: v.notes.map((n) => `${n.label}(${n.interval})`).join(' '),
});

export function buildTools(initial: Workspace) {
  // One run's view of the workspace. set_instrument updates it, so later tool
  // calls in the same answer use the new instrument.
  const ws = { ...initial };
  const currentTuning = () => getTuning(ws.instrument, ws.tuning);

  return {
    lookup_chord: tool({
      description:
        "Exact notes and intervals of one or more chords, plus a few playable fingerings for each on the user's current instrument. Look up several chords in one call.",
      inputSchema: z.object({ symbols: z.array(z.string().min(1).max(24)).min(1).max(8).describe(chordSymbolDoc) }),
      execute: async ({ symbols }) =>
        symbols.map((symbol) => {
          const c = chordOrError(symbol);
          if ('error' in c) return { symbol, ...c };
          return { ...chordFacts(c), voicings: findVoicings(c, currentTuning(), { limit: 3 }).map(voicingSummary) };
        }),
    }),

    lookup_scale: tool({
      description: 'Exact spelled notes of a scale or mode on a root, plus its related keys (relative, parallel, parent major).',
      inputSchema: z.object({
        root: z.string().min(1).max(4).describe('Root note, e.g. "A", "F#", "Bb"'),
        scale: z.enum(scaleIds).describe(SCALE_TYPES.map((s) => `${s.id} = ${s.name}`).join('; ')),
      }),
      execute: async ({ root, scale }) => {
        const r = rootOrError(root);
        if ('error' in r) return r;
        const s = buildScale(r, SCALE_BY_ID.get(scale)!);
        return { name: s.label, notes: s.degrees.map((d) => ({ note: d.id, degree: d.interval })), relatedKeys: relatedKeys(s) };
      },
    }),

    key_harmony: tool({
      description:
        'The diatonic chords of a key (triads or sevenths) with Roman numerals and harmonic function, plus related keys. Use for any question about chords in a key, progressions, Roman numerals or key relationships.',
      inputSchema: z.object({
        tonic: z.string().min(1).max(4),
        scale: z.enum(heptatonicIds).default('major'),
        sevenths: z.boolean().default(false),
      }),
      execute: async ({ tonic, scale, sevenths }) => {
        const r = rootOrError(tonic);
        if ('error' in r) return r;
        const s = buildScale(r, SCALE_BY_ID.get(scale)!);
        return {
          key: s.label,
          relatedKeys: relatedKeys(s),
          chords: diatonicChords(s, sevenths ? 4 : 3).map((d) => ({
            degree: d.degree,
            roman: d.roman,
            symbol: d.chord.symbol,
            written: d.chord.label,
            function: d.function,
          })),
        };
      },
    }),

    identify_chord: tool({
      description: 'Name the chord formed by a set of notes (optionally with the lowest note). Returns ranked candidates.',
      inputSchema: z.object({
        notes: z.array(z.string().min(1).max(4)).min(2).max(8),
        bass: z.string().min(1).max(4).optional(),
      }),
      execute: async ({ notes, bass }) => {
        const parsed = notes.map(parseNote);
        if (parsed.some((n) => !n)) return { error: 'Every note must be a note name such as "C", "Eb", "F#".' };
        const b = bass ? parseNote(bass) : null;
        const matches = identifyChord(
          parsed.map((n) => pc(n!)),
          { bassPc: b ? pc(b) : undefined, pref: ws.accidentals },
        );
        return {
          candidates: matches.slice(0, 4).map((m) => ({ symbol: m.chord.symbol, written: m.chord.label, name: m.chord.name, fit: Number(m.score.toFixed(2)) })),
        };
      },
    }),

    chord_from_frets: tool({
      description:
        "Name the chord a fret pattern makes on an instrument: the exact notes on each string and the ranked chord names. Use it whenever the user gives frets (x32010, 3-2-0-0-0-3) or when you have read frets from a diagram or photo. Frets run from the lowest string; use null for a muted string and 0 for open.",
      inputSchema: z.object({
        frets: z.array(z.number().int().min(0).max(24).nullable()).min(3).max(8),
        instrument: z.enum(['guitar', 'bass4', 'bass5', 'ukulele']).optional(),
        tuning: z.string().max(24).optional(),
      }),
      execute: async ({ frets, instrument, tuning }) => {
        const t = instrument ? getTuning(instrument, tuning ?? 'standard') : getTuning(ws.instrument, tuning ?? ws.tuning);
        if (frets.length !== t.strings.length)
          return { error: `${t.name} has ${t.strings.length} strings but ${frets.length} frets were given. List one per string from the lowest. Do not guess the missing one: ask the user which string was left out or muted.` };
        const sounded = frets.map((f, i) => (f === null ? null : t.strings[i] + f));
        const midis = sounded.filter((m): m is number => m !== null);
        if (midis.length < 2) return { error: 'At least two strings must sound.' };
        const lowest = Math.min(...midis);
        const matches = identifyChord(
          midis.map((m) => mod12(m)),
          { bassPc: mod12(lowest), pref: ws.accidentals },
        );
        return {
          instrument: t.name,
          notes: sounded.map((m, i) => (m === null ? { string: t.strings.length - i, muted: true } : { string: t.strings.length - i, fret: frets[i], note: noteLabel(noteFromPc(mod12(m), ws.accidentals)) })),
          candidates: matches.slice(0, 4).map((m) => ({ symbol: m.chord.symbol, written: m.chord.label, name: m.chord.name, fit: Number(m.score.toFixed(2)) })),
        };
      },
    }),

    chord_voicings: tool({
      description:
        "Playable fingerings for a chord on the user's current instrument and tuning (or another one). Frets are listed from the lowest string; x = muted, 0 = open. Never invent fingerings: use this tool.",
      inputSchema: z.object({
        symbol: z.string().min(1).max(24).describe(chordSymbolDoc),
        instrument: z.enum(instrumentIds).optional(),
        fromFret: z.number().int().min(0).max(20).optional().describe('Restrict to a hand position starting at this fret'),
        toFret: z.number().int().min(1).max(24).optional(),
      }),
      execute: async ({ symbol, instrument, fromFret, toFret }) => {
        const c = chordOrError(symbol);
        if ('error' in c) return c;
        const tuning = instrument ? getTuning(instrument, 'standard') : currentTuning();
        const window: [number, number] | undefined =
          fromFret !== undefined || toFret !== undefined ? [fromFret ?? 0, toFret ?? (fromFret ?? 0) + 4] : undefined;
        const v = findVoicings(c, tuning, { limit: 6, window });
        if (!v.length) return { chord: c.symbol, tuning: tuning.name, voicings: [], note: 'No playable voicing in that range.' };
        return { chord: c.symbol, tuning: tuning.name, voicings: v.map(voicingSummary) };
      },
    }),

    fretboard_notes: tool({
      description:
        "Note names at each fret of one or all strings on the user's current instrument and tuning. Use it for questions such as which notes are on a string, where a note sits, or what a capo changes.",
      inputSchema: z.object({
        string: z.number().int().min(1).max(6).optional().describe('String number counted from the highest-pitched string = 1, as players say it. Omit for all strings.'),
        fromFret: z.number().int().min(0).max(24).default(0),
        toFret: z.number().int().min(0).max(24).default(12),
      }),
      execute: async ({ string, fromFret, toFret }) => {
        const t = currentTuning();
        const n = t.strings.length;
        if (string && string > n) return { error: `${t.name} has ${n} strings.` };
        const [a, b] = fromFret <= toFret ? [fromFret, toFret] : [toFret, fromFret];
        const indices = string ? [n - string] : t.strings.map((_, i) => n - 1 - i);
        return {
          tuning: t.name,
          strings: indices.map((i) => ({
            string: n - i,
            open: noteId(noteFromPc(mod12(t.strings[i]), ws.accidentals)),
            frets: Array.from({ length: b - a + 1 }, (_, k) => `${a + k}:${noteId(noteFromPc(mod12(t.strings[i] + a + k), ws.accidentals))}`).join(' '),
          })),
        };
      },
    }),

    interval: tool({
      description: 'The spelled interval from one note up to another (C to E♭ = minor third, C to D♯ = augmented second), with its size in semitones.',
      inputSchema: z.object({ from: z.string().min(1).max(4), to: z.string().min(1).max(4) }),
      execute: async ({ from, to }) => {
        const a = rootOrError(from);
        if ('error' in a) return a;
        const b = rootOrError(to);
        if ('error' in b) return b;
        return { from: noteId(a), to: noteId(b), ...intervalBetween(a, b) };
      },
    }),

    create_quiz: tool({
      description:
        "Put an interactive practice quiz in the chat. The questions, choices and answers are generated and graded by the theory engine in the user's browser; you only choose what to practise. Pick the topic and level from the user's request, their level and the weak or due skills in the workspace. After calling it, say in one short line what the quiz covers and stop: do not repeat questions or answers. When the user shares their results, explain the misses.",
      inputSchema: z.object({
        topic: z
          .enum(QUIZ_TOPICS)
          .describe(
            'neck_notes = name the note at a fret; find_on_string = find a note on a string; intervals = name the interval between two notes; chord_spelling = pick the notes of a chord; scale_degrees = the nth note of a scale; key_chords = the chord for a Roman numeral in a key; mixed = a bit of everything',
          ),
        count: z.number().int().min(3).max(8).default(5),
        level: z.enum(['easy', 'medium', 'hard']).default('medium'),
        root: z.string().max(4).optional().describe('Optional root note to anchor chord, scale and key questions, e.g. "Bb"'),
      }),
      execute: async ({ topic, count, level, root }) => {
        const r = root ? parseNote(root) : null;
        if (root && !r) return { error: `"${root}" is not a note name.` };
        const quiz = generateQuiz({
          topic,
          count,
          level,
          instrument: ws.instrument,
          tuning: ws.tuning,
          accidentals: ws.accidentals,
          rootPc: r ? pc(r) : undefined,
        });
        return { applied: true, quiz };
      },
    }),

    // No execute: the call is the final act of an answer, so the agent loop stops here
    // instead of spending another model round, and the browser renders the options as chips.
    offer_followups: tool({
      description:
        'Offer up to three short follow-up actions as tappable chips under your answer. Call it last, after your written answer, when a natural next step exists. Skip it when the answer is complete or you asked the user a question.',
      inputSchema: z.object({
        options: z
          .array(
            z.object({
              label: z.string().min(2).max(48).describe('The chip text, e.g. "Show it in another position"'),
              message: z.string().min(2).max(200).describe('What the user would say if they chose it, written in first person'),
            }),
          )
          .min(1)
          .max(3),
      }),
    }),

    show_on_fretboard: tool({
      description:
        "Put ONE thing on the user's fretboard: a chord (optionally a specific voicing id), a scale, or a set of notes, optionally within a fret range. The result includes the exact notes, so you do not need a separate lookup. To offer several chords to compare, use show_chord_options instead.",
      inputSchema: z.object({
        kind: z.enum(['chord', 'scale', 'notes']),
        chord: z.string().max(24).optional().describe(`For kind=chord. ${chordSymbolDoc}`),
        voicingId: z.string().max(40).optional().describe('For kind=chord: a voicing id returned by chord_voicings, e.g. "x-3-2-0-1-0"'),
        root: z.string().max(4).optional().describe('For kind=scale'),
        scale: z.enum(scaleIds).optional().describe('For kind=scale'),
        notes: z.array(z.string().max(4)).max(12).optional().describe('For kind=notes'),
        fromFret: z.number().int().min(0).max(24).optional().describe('Set whenever the user names a fret, position or hand area: the lowest fret to show'),
        toFret: z.number().int().min(0).max(24).optional().describe('The highest fret to show (a hand position is about four frets wide)'),
        caption: z.string().max(140).optional().describe('One short line shown above the fretboard'),
      }),
      execute: async (input) => {
        if (input.kind === 'chord') {
          if (!input.chord) return { error: 'kind=chord needs "chord".' };
          const c = chordOrError(input.chord);
          if ('error' in c) return c;
          if (input.voicingId && !/^([0-9]{1,2}|x)(-([0-9]{1,2}|x))*$/.test(input.voicingId)) {
            return { error: 'voicingId must be an id returned by chord_voicings, like "x-3-2-0-1-0".' };
          }
          if (input.voicingId && input.voicingId.split('-').length !== currentTuning().strings.length) {
            return { error: `voicingId must list ${currentTuning().strings.length} strings for the current instrument.` };
          }
          if (input.voicingId && !findVoicings(c, currentTuning(), { limit: 400, maxFret: 24 }).some((v) => v.id === input.voicingId)) {
            return { error: `"${input.voicingId}" is not a fingering of ${c.symbol} on ${currentTuning().name}. Use an id from chord_voicings, or leave voicingId out.` };
          }
          return {
            applied: true,
            display: { kind: 'chord' as const, chord: c.symbol, voicingId: input.voicingId, range: range(input), caption: input.caption },
            facts: chordFacts(c),
            voicings: input.voicingId ? undefined : findVoicings(c, currentTuning(), { limit: 3 }).map(voicingSummary),
          };
        }
        if (input.kind === 'scale') {
          if (!input.root || !input.scale) return { error: 'kind=scale needs "root" and "scale".' };
          const r = rootOrError(input.root);
          if ('error' in r) return r;
          const sc = buildScale(r, SCALE_BY_ID.get(input.scale)!);
          return {
            applied: true,
            display: { kind: 'scale' as const, root: noteId(r), scale: input.scale, range: range(input), caption: input.caption },
            facts: { name: sc.label, notes: sc.degrees.map((d) => `${d.id}(${d.interval})`).join(' ') },
          };
        }
        const notes = (input.notes ?? []).map(parseNote);
        if (!notes.length || notes.some((n) => !n)) return { error: 'kind=notes needs a list of note names.' };
        return { applied: true, display: { kind: 'notes' as const, notes: notes.map((n) => noteId(n!)), range: range(input), caption: input.caption } };
      },
    }),

    show_chord_options: tool({
      description:
        'Present several chords as cards in the chat (for substitutions, alternatives, or "which chord could I use"). Each card shows the chord box and the user taps it to put it on the fretboard and hear it.',
      inputSchema: z.object({
        options: z
          .array(
            z.object({
              symbol: z.string().min(1).max(24).describe(chordSymbolDoc),
              why: z.string().max(140).describe('One short line on what this choice does'),
            }),
          )
          .min(2)
          .max(6),
      }),
      execute: async ({ options }) => {
        const out = options.map((o) => {
          const c = parseChordSymbol(o.symbol);
          if (!c) return { symbol: o.symbol, error: 'unreadable chord symbol' };
          const v = findVoicings(c, currentTuning(), { limit: 1 })[0];
          return { symbol: c.symbol, written: c.label, why: o.why, voicingId: v?.id, notes: c.tones.map((t) => t.id).join(' ') };
        });
        const bad = out.filter((o) => 'error' in o);
        if (bad.length === out.length) return { error: `None of the chords could be read. ${chordSymbolDoc}` };
        return { applied: true, options: out.filter((o) => !('error' in o)), skipped: bad.map((b) => b.symbol) };
      },
    }),

    show_progression: tool({
      description:
        'Load a chord progression into the progression player so the user can step through and hear it. Use chord symbols; give a key if known.',
      inputSchema: z.object({
        title: z.string().max(80),
        chords: z.array(z.string().min(1).max(24)).min(1).max(16),
        key: z.string().max(24).optional().describe('e.g. "G major", "A minor"'),
        bpm: z.number().int().min(40).max(200).optional(),
        beatsPerChord: z.number().int().min(1).max(8).optional(),
      }),
      execute: async ({ title, chords, key, bpm, beatsPerChord }) => {
        const bad = chords.filter((s) => !parseChordSymbol(s));
        if (bad.length) return { error: `Unreadable chord symbols: ${bad.join(', ')}. ${chordSymbolDoc}` };
        return {
          applied: true,
          progression: {
            title,
            key,
            bpm: bpm ?? 80,
            beatsPerChord: beatsPerChord ?? 4,
            chords: chords.map((s) => parseChordSymbol(s)!.symbol),
          },
        };
      },
    }),

    set_instrument: tool({
      description:
        'Switch the instrument and/or tuning shown on the fretboard. Call it on its own, before any other tool that depends on the instrument, so their results use the new one.',
      inputSchema: z.object({
        instrument: z.enum(instrumentIds),
        tuning: z.string().max(20).optional().describe(
          INSTRUMENTS.map((i) => `${i.id}: ${i.tunings.map((t) => t.id).join('|')}`).join('; '),
        ),
      }),
      execute: async ({ instrument, tuning }) => {
        const inst = INSTRUMENTS.find((i) => i.id === instrument)!;
        const t = tuning ? inst.tunings.find((x) => x.id === tuning) : inst.tunings[0];
        if (!t) return { error: `${inst.name} has no tuning "${tuning}". Available: ${inst.tunings.map((x) => `${x.id} (${x.name})`).join(', ')}.` };
        ws.instrument = inst.id;
        ws.tuning = t.id;
        return { applied: true, instrument: inst.id, tuning: t.id, tuningName: t.name };
      },
    }),

    save_practice_plan: tool({
      description:
        "Propose a structured practice plan. It appears as a card with an Add to Practice button; the plan only lands in their Practice tab (checklist, streaks) when they press it, so describe it as proposed, not saved. Cover the whole span the user asked for, one entry per day (a week is five to seven days). Tailor it to their level, goals and recent activity.",
      inputSchema: z.object({
        title: z.string().max(80),
        goal: z.string().max(200),
        minutesPerDay: z.number().int().min(5).max(240),
        days: z
          .array(
            z.object({
              label: z.string().max(40).describe('e.g. "Day 1" or "Monday"'),
              focus: z.string().max(80),
              items: z
                .array(
                  z.object({
                    title: z.string().max(80),
                    minutes: z.number().int().min(1).max(120),
                    detail: z.string().max(160),
                    show: z
                      .object({ chord: z.string().max(24).optional(), root: z.string().max(4).optional(), scale: z.enum(scaleIds).optional() })
                      .optional()
                      .describe('Optional: what to put on the fretboard for this item'),
                  }),
                )
                .min(1)
                .max(4),
            }),
          )
          .min(1)
          .max(7),
      }),
      execute: async (plan) => {
        const bad = plan.days.flatMap((d) => d.items).filter((i) => i.show?.chord && !parseChordSymbol(i.show.chord));
        if (bad.length) return { error: `Unreadable chord symbols in plan: ${bad.map((b) => b.show!.chord).join(', ')}` };
        // The client reads the plan from the call's input; echoing it back would double it in the history.
        return { applied: true, title: plan.title, days: plan.days.length, items: plan.days.reduce((a, d) => a + d.items.length, 0) };
      },
    }),
  };
}

function range(i: { fromFret?: number; toFret?: number }): [number, number] | undefined {
  if (i.fromFret === undefined && i.toFret === undefined) return undefined;
  const a = i.fromFret ?? 0;
  const b = i.toFret ?? a + 4;
  return [Math.min(a, b), Math.max(a, b)];
}

export type CoachTools = ReturnType<typeof buildTools>;
