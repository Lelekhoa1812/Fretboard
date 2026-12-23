import { tool } from 'ai';
import { z } from 'zod';
import { CHORD_QUALITIES, identifyChord, parseChordSymbol, type Chord } from '../theory/chords';
import { INSTRUMENTS, INSTRUMENT_BY_ID, MAX_CAPO, getTuning, hasStrings, openTuning, surfaceName, takesCapo, withCapo, type Tuning } from '../theory/instruments';
import { pianoMajorFingering, pianoMinorFingering } from '../theory/piano-scales';
import { parsePitch, READS, staffFacts } from '../theory/staff';
import { bestRootSpelling, intervalBetween, mod12, noteFromPc, noteId, noteLabel, parseInterval, parseNote, pc } from '../theory/notes';
import { SCALE_BY_ID, SCALE_TYPES, buildScale, diatonicChords, relatedKeys } from '../theory/scales';
import { commonVoicing, findVoicings, type Voicing } from '../theory/voicings';
import { keyName, pianoChord } from '../theory/piano';
import { describeRootFifth } from '../theory/bass';
import { QUIZ_TOPICS, generateQuiz } from '../quiz/generate';
import { placementQuiz } from '../quiz/placement';
import { readPages, webSearch, siteOf } from './search';
import { findTabs, loadTabPage, songsterrIdOf, tabLinkIn, type FoundTab, type TabPage } from '../songs/tabpage';
import { analyseTab, creditOf, namesSong, TEXTURE_LABEL } from '../songs/tabqa';
import { keyOfChords, keyOfNotes, keysMatch, numeralsOf, sameHarmony, soundingKey } from '../songs/harmony';
import { ugSearch, ugSheet, type UgSheet, type UgStrum } from '../songs/ultimate';
import { aboutSong, artistInTitle, confidenceOf, rankSheets, siteTrust, TRUSTED_SITES } from '../songs/sources';
import { loopOf, readChordSheet } from '../songs/sheet';
import { arrange, bestCapo, creditableCapo, isChordLegend, shapeUnderCapo, simplifyChord, soundingChordsOf, usesCapo } from '../songs/arrange';
import { chordPart, melodyPart, needsPart, partFacts, PART_LEVELS, type PartLevel } from '../music/parts';
import type { Score } from '../playground/score';
import { LIBRARY_INSTRUMENT, type LibraryPiece } from '../playground/library';
import { searchLibrary } from '../playground/library-server';
import { FINGER_PATTERNS, barChords, fingerstyleSong, lessonFacts, looksLikeTab, melodyTab, readAsciiTab, readNotes, tabText, teachable, type MelodyNote, type Tab } from '../music/tab';
import { GROOVES, GROOVE_BY_ID, METERS, STRUMMED_INSTRUMENTS, checkPattern, describePattern, groovePlayed, type Meter } from '../theory/rhythm';
import { STYLES, STYLE_BY_ID, realiseNumeral } from '../theory/styles';
import { LEVELS, nextLevel, unitsFor } from '../lessons/curriculum';
import type { Workspace } from './context';
import { learnerPatchSchema } from '../coach/learner';

/**
 * Tools give the coach exact theory facts and the ability to change what the
 * user sees. They never interpret the user's words; the model decides when to
 * call them, and every argument is validated by its schema.
 */

const scaleIds = SCALE_TYPES.map((s) => s.id) as [string, ...string[]];
const heptatonicIds = SCALE_TYPES.filter((s) => s.heptatonic).map((s) => s.id) as [string, ...string[]];
const instrumentIds = INSTRUMENTS.map((i) => i.id) as [string, ...string[]];
const grooveIds = GROOVES.map((g) => g.id) as [string, ...string[]];
const styleIds = STYLES.map((s) => s.id) as [string, ...string[]];
const levelIds = LEVELS as [string, ...string[]];
const patternIds = Object.keys(FINGER_PATTERNS) as [string, ...string[]];
const quizTopicIds = QUIZ_TOPICS.filter((t) => t !== 'mixed') as unknown as [string, ...string[]];

const grooveDoc = GROOVES.map((g) => `${g.id} (${g.meter}, ${g.level}, ${g.genres.slice(0, 2).join('/')})`).join('; ');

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

/**
 * Each string by name, lowest first ("low E open, A 2, ..., G 1, ..."), so an explanation names
 * the right string: models counting along "0-2-2-1-0-0" put the 1 on the B string.
 */
/** The first "finger 5" (or "5th finger", "finger 6"…) in a step: a fretting hand has fingers 1 to 4. */
export function badFinger(text: string): string | null {
  const m = text.match(/\bfingers?[^\S\n]+(?:\d\s*(?:,|and|or)\s*)*([5-9]|\d{2,})\b|\b([5-9])(?:st|nd|rd|th)[^\S\n]+finger\b/i);
  return m ? m[0] : null;
}

export function stringNames(t: Tuning): string[] {
  const names = t.strings.map((m) => noteId(noteFromPc(mod12(m), 'sharps')));
  return names.map((n, i) => {
    if (names.filter((x) => x === n).length < 2) return n;
    const same = t.strings.filter((_, j) => names[j] === n);
    // "high" only for the top string (a guitar's high E): drop D's fourth string is the D string, not a "high D".
    const top = t.strings[i] === Math.max(...t.strings);
    return t.strings[i] === Math.min(...same) ? `low ${n}` : top ? `high ${n}` : n;
  });
}

/** A chord on the piano: close position from the root around middle C, then its inversions. */
export function pianoVoicings(c: Chord): Array<{ name: string; keys: string; fingers?: string }> {
  const tones = [...new Set(c.tones.map((t) => t.pc))];
  const name = (m: number) => keyName(m, (p) => noteId(noteFromPc(p, 'sharps')));
  const labels = ['root position', 'first inversion', 'second inversion', 'third inversion'];
  return tones.slice(0, 4).map((_, i) => {
    const midis = pianoChord(tones, pc(c.root), i);
    // The usual fingering: thumb on the lowest key and little finger on the highest in the right hand; a triad with a wide top gap uses 1 2 5, a close one 1 3 5, a four-note chord 1 2 3 5.
    const rh = midis.length === 3 ? (midis[2] - midis[1] >= 5 ? [1, 2, 5] : [1, 3, 5]) : midis.length === 4 ? [1, 2, 3, 5] : null;
    return { name: labels[i], keys: midis.map(name).join(' '), ...(rh ? { fingers: `right hand ${rh.join(' ')} (lowest key to highest); left hand ${[...rh].reverse().join(' ')} (lowest key to highest)` } : {}) };
  });
}

/** Keys written with sharps, major and minor. */
const SHARP_KEY = /^(?:[GDAEB]|F[#♯]|C[#♯])$|^(?:[EBA]|F[#♯]|C[#♯]|G[#♯]|D[#♯]|A[#♯])m$/;

export const voicingSummary = (v: Voicing, t?: Tuning) => ({
  id: v.id,
  baseFret: v.baseFret,
  bassInterval: v.bassInterval,
  tags: v.tags,
  notes: v.notes.map((n) => `${n.label}(${n.interval})`).join(' '),
  // Each fretted stop carries its note, so a shape cannot be retold as another ("a barre at fret 5").
  // and the finger that holds it (1 index, 2 middle, 3 ring, 4 little), so the coach never assigns fingers itself.
  ...(t ? { byString: stringNames(t).map((name, i) => { const f = v.frets[i]; const fg = v.fingers[i]; return `${name} ${f === null ? 'muted' : f === 0 ? 'open' : `fret ${f} (${v.notes.find((n) => n.string === i)?.label ?? noteId(noteFromPc(mod12(t.strings[i] + f), 'sharps'))}${fg && fg >= 1 && fg <= 4 ? `, ${['', 'index', 'middle', 'ring', 'little'][fg]} finger` : ''})`}`; }).join(', ') } : {}),
});

/** The text of the latest user message in a tool call's context. */
/** The most notes one card carries (a whole song or a pasted piece), so the chat history stays small. */
const MAX_SONG_EVENTS = 2000;

/** A list the model sometimes sends as JSON text: read it as the list it meant. */
/** JSON text with its brackets balanced: stray closers dropped, missing ones added in order. */
export function balanced(text: string): string {
  const want: string[] = [];
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') want.push(ch === '[' ? ']' : '}');
    else if (ch === ']' || ch === '}') {
      if (want[want.length - 1] !== ch) continue;
      want.pop();
    }
    out += ch;
  }
  return out + (inString ? '"' : '') + want.reverse().join('');
}

const listOf = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => {
    if (typeof v !== 'string' || !/^\s*\[/.test(v)) return v;
    try {
      return JSON.parse(v);
    } catch {
      // Models sometimes miscount the closing brackets of a long list sent as text.
      try {
        return JSON.parse(balanced(v));
      } catch {
        return v;
      }
    }
  }, schema);
/** A bar's chord, given as a name or as { chord, beats }: the name is what a section needs. */
const chordName = z.preprocess((v) => (v && typeof v === 'object' && 'chord' in v ? (v as { chord: unknown }).chord : v), z.string().min(1).max(24));
/** A chord with its length, given as { chord, beats } or as a bare name (one bar). */
const chordBeats = z.preprocess((v) => (typeof v === 'string' ? { chord: v } : v), z.object({ chord: z.string().min(1).max(24), beats: z.number().min(0.5).max(12).optional() }));

function lastUserText(messages: unknown): string {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: string; content?: unknown };
    if (m?.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) return m.content.map((p: { type?: string; text?: string }) => (p?.type === 'text' ? p.text ?? '' : '')).join('\n');
    return '';
  }
  return '';
}

/**
 * Everything the user has said in this conversation: their messages and the
 * answers they picked on question cards. Used to tell a fact they gave from
 * one the model assumed.
 */
function userSaid(messages: unknown): string {
  if (!Array.isArray(messages)) return '';
  const out: string[] = [];
  for (const m of messages as Array<{ role?: string; content?: unknown }>) {
    if (m?.role === 'user') {
      if (typeof m.content === 'string') out.push(m.content);
      else if (Array.isArray(m.content)) for (const p of m.content as Array<{ type?: string; text?: string }>) if (p?.type === 'text') out.push(p.text ?? '');
    } else if (m?.role === 'tool' && Array.isArray(m.content)) {
      for (const p of m.content as Array<{ type?: string; toolName?: string; output?: { value?: unknown } }>) if (p?.type === 'tool-result' && p.toolName === 'ask_user') out.push(JSON.stringify(p.output?.value ?? ''));
    }
  }
  return out.join('\n').toLowerCase();
}

/** True when the user named this artist (most of its words), not just the model. */
/** The last user message alone, so an earlier request does not decide this one. */
/** Whether a tab came from the user: most of its fret lines appear, spaces aside, in what they wrote. */
export function tabFromUser(pasted: string, userText: string): boolean {
  const squash = (t: string) => t.replace(/\s+/g, '');
  const said = squash(userText);
  if (!said) return false;
  // A line's frets and dashes, without the string name, which the model may have retyped.
  const lines = pasted.split('\n').map((l) => squash(l).replace(/^[A-Ga-g][#b♯♭]?\|?/, '')).filter((l) => l.length >= 4 && /\d/.test(l));
  if (!lines.length) return said.includes(squash(pasted));
  return lines.filter((l) => said.includes(l)).length >= Math.ceil(lines.length * 0.8);
}

function lastUserTurn(messages: unknown): unknown[] {
  if (!Array.isArray(messages)) return [];
  for (let i = messages.length - 1; i >= 0; i--) if ((messages[i] as { role?: string })?.role === 'user') return [messages[i]];
  return [];
}

/**
 * Checks a chord sheet's key against the key a note-for-note tab of the same song really plays. Only a
 * confirmation is reported: a key read from a tab's notes is noisy (riffs, solos and arrangements lean away
 * from the song's key), so a difference is not evidence the sheet is wrong. Tabs are often written without
 * the capo the chords use, so a match as written counts too.
 */
export function crossCheckKey(sheet: { chords: string[]; sections: Array<{ chords: string[] }>; capo?: number }, page: TabPage | null): { verdict: 'matches'; line: string } | null {
  if (!page?.ok || !page.tab) return null;
  const seq = sheet.sections.flatMap((x) => x.chords);
  const fromChords = keyOfChords(seq.length >= 2 ? seq : sheet.chords);
  const fromTab = keyOfNotes(page.tab.events.flatMap((e) => e.notes.map((n) => ({ midi: n.midi + (page.capo ?? 0), beats: e.dur }))));
  if (!fromChords || !fromTab || fromChords.fit < 0.75 || fromTab.strength < 0.75) return null;
  const sounds = { tonic: (fromChords.tonic + (sheet.capo ?? 0)) % 12, mode: fromChords.mode };
  if (keysMatch(sounds, fromTab)) return { verdict: 'matches', line: `key agrees with the Songsterr tab (${fromTab.label})` };
  // The tab written in the shapes without the capo (a sheet "G, capo 1" and a tab in G).
  const written = fromTab && keyOfNotes(page.tab.events.flatMap((e) => e.notes.map((n) => ({ midi: n.midi, beats: e.dur }))));
  if (sheet.capo && written && keysMatch(fromChords, written)) return { verdict: 'matches', line: `shapes agree with the Songsterr tab (${written.label}, written without the capo)` };
  return null;
}

const FINGERPICK = /finger ?(style|pick|picked|picking)|note[- ]for[- ]note|note by note|the melody|chord[- ]melody|classical guitar|solo guitar/;

function userNamed(artist: string | undefined, messages: unknown): boolean {
  if (!artist) return false;
  const said = userSaid(messages);
  const ws = artist.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && w !== 'the' && w !== 'and');
  return ws.length > 0 && ws.filter((w) => said.includes(w)).length / ws.length >= 0.5;
}

/**
 * The artists players mean by a title, most played first. Songsterr's tab views lead, but a famous
 * original can sit under a cover there (Cohen's "Hallelujah" has 7% of Buckley's views on Songsterr
 * and 16% of the votes on Ultimate Guitar), so an artist with a real share on either site counts.
 * The web results decide only when neither site has two artists.
 */
export function songVersions(
  title: string,
  tabVersions: Array<{ title: string; artist: string; views: number }>,
  ugList: Array<{ artist: string; votes: number }>,
  fromWeb: Map<string, number> = new Map(),
): Array<{ title: string; artist: string; popularity: number }> {
  const key = (a: string) => a.toLowerCase().replace(/^the\s+/, '').trim();
  const ugVotes = new Map<string, { artist: string; votes: number }>();
  for (const u of ugList) {
    const k = key(u.artist);
    const e = ugVotes.get(k) ?? { artist: u.artist, votes: 0 };
    e.votes += u.votes;
    ugVotes.set(k, e);
  }
  const ugTop = Math.max(0, ...[...ugVotes.values()].map((e) => e.votes));
  const ugReal = new Set([...ugVotes].filter(([, e]) => ugTop > 0 && e.votes >= ugTop * 0.1).map(([k]) => k));
  const out: Array<{ title: string; artist: string; popularity: number }> = [];
  const seen = new Set<string>();
  const top = tabVersions[0]?.views ?? 0;
  for (const v of tabVersions) {
    if (v.views >= top * 0.08 || ugReal.has(key(v.artist))) {
      out.push({ title: v.title, artist: v.artist, popularity: v.views });
      seen.add(key(v.artist));
    }
  }
  // UG artists Songsterr does not list come after, ordered by votes.
  for (const [k, e] of [...ugVotes].sort((a, b) => b[1].votes - a[1].votes)) {
    if (ugReal.has(k) && !seen.has(k)) {
      out.push({ title, artist: e.artist, popularity: e.votes });
      seen.add(k);
    }
  }
  if (out.length >= 2) return out;
  return [...fromWeb.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([a, n]) => ({ title, artist: a, popularity: n }));
}

/**
 * When find_song offered versions and the model's question leaves every option
 * untagged, the most played version gets the Recommended tag.
 */
function markRecommended(v: unknown, versions: Array<{ artist: string }>): unknown {
  if (!versions.length || !v || typeof v !== 'object') return v;
  let qs = (v as { questions?: unknown }).questions;
  if (typeof qs === 'string') {
    try {
      qs = JSON.parse(qs);
    } catch {
      return v;
    }
  }
  if (!Array.isArray(qs)) return v;
  const top = versions[0].artist.toLowerCase();
  return {
    ...(v as object),
    questions: qs.map((q: { options?: unknown }) => {
      const opts = Array.isArray(q?.options) ? (q.options as Array<{ label?: string; recommended?: boolean }>) : null;
      if (!opts || opts.some((o) => o?.recommended)) return q;
      return { ...q, options: opts.map((o) => ({ ...o, recommended: typeof o?.label === 'string' && o.label.toLowerCase().includes(top) })) };
    }),
  };
}

export function buildTools(initial: Workspace) {
  // One run's view of the workspace. set_instrument updates it, so later tool
  // calls in the same answer use the new instrument.
  const ws = { ...initial };
  const currentTuning = () => getTuning(ws.instrument, ws.tuning);
  const instName = () => INSTRUMENTS.find((i) => i.id === ws.instrument)?.name ?? 'Guitar';
  // The word to use for where a shown chord or scale appears: the tool is named for the app, not the instrument.
  const shownOn = () => `the ${instName().toLowerCase()}'s ${surfaceName(ws.instrument)}; call it that`;
  // Bowed hands space their fingers differently (a cellist one semitone per finger, a violinist a tone),
  // so the finger for each note in first position is worked out here, not left to the model's memory.
  const OPEN_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  /** Each wanted note a bowed string gives in first position, with the finger that stops it. */
  const bowedStops = (pcs: { pc: number; label: string }[]) => {
    const inst = INSTRUMENT_BY_ID.get(ws.instrument);
    if (inst?.family !== 'bowed' || !inst.tapes) return undefined;
    const extra: Record<number, string> = ws.instrument === 'cello' ? { 1: '1 stretched back' } : { 1: 'low 1', 3: 'low 2', 6: 'high 3' };
    const top = Math.max(...inst.tapes.map((t) => t.fret));
    return currentTuning().strings.map((open) => {
      const stops: { label: string; finger: string; pc: number; midi: number }[] = [];
      for (let fret = 0; fret <= top; fret++) {
        const d = pcs.find((x) => x.pc === (open + fret) % 12);
        if (!d) continue;
        const finger = fret === 0 ? 'open' : inst.tapes!.find((t) => t.fret === fret)?.finger.toString() ?? extra[fret];
        if (finger) stops.push({ label: d.label, finger, pc: d.pc, midi: open + fret });
      }
      return { string: `${OPEN_NAMES[open % 12]} string`, stops };
    });
  };
  /** On a fretted instrument, each wanted note on each string within the frets shown (first position when no range is given). */
  /** How the fretting hand moves between two chords' common shapes: which finger goes where, which stays. */
  const changeFacts = (c0: NonNullable<ReturnType<typeof parseChordSymbol>>, c1: NonNullable<ReturnType<typeof parseChordSymbol>>) => {
    const parsed = [c0, c1];
        const tuning = currentTuning();
        const voicings = parsed.map((c) => commonVoicing(c!, tuning));
        const shapes = parsed.map((c, n) => {
          const v = voicings[n];
          return { chord: c!.symbol, frets: v ? v.frets.map((f) => (f === null ? 'x' : String(f))).join('-') : null };
        });
        // Where each fretting finger is in each shape, as players say it (string 1 = highest).
        const where = (v: (typeof voicings)[number], finger: number) => {
          if (!v) return null;
          const at = v.frets.map((f, i) => (v.fingers[i] === finger && f ? `string ${tuning.strings.length - i} fret ${f}` : null)).filter(Boolean);
          return at.length ? at.join(' and ') : null;
        };
        const moves = [1, 2, 3, 4]
          .map((f) => {
            const from = where(voicings[0], f);
            const to = where(voicings[1], f);
            if (!from && !to) return null;
            const name = ['', 'index', 'middle', 'ring', 'little'][f];
            return from === to ? `${name} finger stays on ${from}` : `${name} finger: ${from ?? 'not used'} → ${to ?? 'lifted'}`;
          })
          .filter(Boolean);
        // Fingers that stay on the same string and fret in both shapes: the anchor to keep down.
        const [a, b] = shapes.map((s) => s.frets?.split('-'));
        const common = a && b ? a.map((f, i) => (f !== 'x' && f !== '0' && f === b[i] ? `string ${tuning.strings.length - i} fret ${f}` : null)).filter(Boolean) : [];
    return { pair: `${c0.symbol}–${c1.symbol}`, shapes, moves, sharedFretted: common.length ? common : 'none: no finger stays on the same string and fret, so the whole hand moves as one shape' };
  };
  const frettedByString = (pcs: { pc: number; label: string }[], from = 0, to = 4) => {
    const inst = INSTRUMENT_BY_ID.get(ws.instrument);
    if (!inst || inst.family === 'bowed' || ws.instrument === 'piano') return undefined;
    const t = currentTuning();
    // One finger per fret over four frets. The hand starts at the lowest fret shown (fret 1 in open position);
    // a window wider than the hand moves it up so the little finger takes the top fret, and a fret below the
    // hand is marked as needing a shift rather than given a fifth finger.
    const base = from === 0 ? 1 : from;
    const hand = to - base > 3 ? to - 3 : base;
    // Strings in playing order, numbered as players number them (string 1 is the one nearest the floor).
    return t.strings.map((open, i) => {
      const stops: string[] = [];
      for (let fret = from; fret <= to; fret++) {
        const d = pcs.find((x) => x.pc === (open + fret) % 12);
        if (!d) continue;
        const finger = fret - hand + 1;
        stops.push(`${d.label} ${fret === 0 ? 'open' : `fret ${fret}${finger >= 1 && finger <= 4 ? ` finger ${finger}` : ', a shift below the hand'}`}`);
      }
      return `${OPEN_NAMES[open % 12]} string (string ${t.strings.length - i}): ${stops.join(', ') || 'none'}`;
    });
  };
  /**
   * A scale in open position, lowest tonic first, every note once in pitch order with its string, fret and finger
   * (one finger per fret over frets 1 to 4). It stops where the notes leave first position.
   */
  const frettedInOrder = (pcs: { pc: number; label: string }[], tonicPc: number) => {
    const inst = INSTRUMENT_BY_ID.get(ws.instrument);
    if (!inst || inst.family === 'bowed' || ws.instrument === 'piano') return undefined;
    const best = new Map<number, { label: string; midi: number; pc: number; fret: number; string: string; i: number }>();
    currentTuning().strings.forEach((open, i) => {
      for (let fret = 0; fret <= 4; fret++) {
        const d = pcs.find((x) => x.pc === (open + fret) % 12);
        if (!d) continue;
        const cur = best.get(open + fret);
        // The same pitch on two strings: the open string, else the lower fret, else the lower string.
        if (!cur || fret < cur.fret || (fret === cur.fret && open < currentTuning().strings[cur.i])) best.set(open + fret, { label: d.label, midi: open + fret, pc: d.pc, fret, string: `${OPEN_NAMES[open % 12]} string`, i });
      }
    });
    const all = [...best.values()].sort((a, b) => a.midi - b.midi);
    const tonic = all.find((x) => x.pc === tonicPc);
    if (!tonic) return undefined;
    return all
      .filter((x) => x.midi >= tonic.midi && x.midi <= tonic.midi + 12)
      .map((x) => `${octaveOf(x.label, x.midi)} (${x.string}, ${x.fret === 0 ? 'open' : `fret ${x.fret}, finger ${x.fret}`})`);
  };
  /** Says whether an ordered scale list reaches the octave, so a short list is never padded from memory. */
  const spanOf = (list: string[] | undefined, degrees: number) =>
    !list ? undefined : list.length >= degrees + 1 ? `one octave, tonic to tonic, ${list.length} notes: a two-octave scale is a different, longer fingering, so do not make one up` : `stops at ${list.at(-1)!.split(' ')[0]} (${list.length} of ${degrees + 1} notes): the rest of the octave needs a higher position, so do not invent fingers for it`;
  /** A re-entrant tuning (a ukulele's high G) is listed in playing order but is not lowest-to-highest in pitch. */
  const reentrantNote = () => {
    const t = currentTuning().strings;
    if (t.length < 2 || t[0] <= t[1]) return undefined;
    const low = t.indexOf(Math.min(...t));
    return `Re-entrant tuning: the ${OPEN_NAMES[t[0] % 12]} string is tuned high, so the ${OPEN_NAMES[t[low] % 12]} string is the lowest-pitched. Do not call the first string listed the lowest.`;
  };
  // Each stop with its octave (C4 is middle C), so "middle C" or "the low G" is found here, not counted from memory.
  const octaveOf = (label: string, midi: number) => `${label}${Math.floor((midi - (/^B♯/.test(label) ? 12 : 0) + (/^C♭/.test(label) ? 12 : 0)) / 12) - 1}`;
  const firstPosition = (pcs: { pc: number; label: string }[]) =>
    bowedStops(pcs)?.map((s) => `${s.string}: ${s.stops.map((x) => `${octaveOf(x.label, x.midi)} ${x.finger}${x.midi === 60 ? ' (middle C)' : ''}`).join(', ')}`);
  /** Open first, then the lower finger numbers, then the shifted fingers (low 1, high 3). */
  const fingerRank = (f: string) => (f === 'open' ? 0 : /^\d$/.test(f) ? Number(f) : 9);
  /** The lowest place a scale's tonic sits in first position. */
  const lowestTonic = (tonicPc: number, pcs: { pc: number; label: string }[]) =>
    bowedStops(pcs)?.flatMap((s) => s.stops.map((x) => ({ ...x, string: s.string }))).filter((x) => x.pc === tonicPc).sort((a, b) => a.midi - b.midi || fingerRank(a.finger) - fingerRank(b.finger))[0];
  /** Where a scale starts in first position: its lowest tonic, string and finger. */
  const startOn = (tonicPc: number, pcs: { pc: number; label: string }[]) => {
    const t = lowestTonic(tonicPc, pcs);
    return t ? `start the scale on ${octaveOf(t.label, t.midi)}: ${t.string}, ${t.finger === 'open' ? 'open' : `finger ${t.finger}`}; notes below it in the list are lower notes of the key, not the start` : undefined;
  };
  /** A finger as a teacher says it: "finger 2", "high finger 3" (a note a half step above its usual place), or open. */
  const fingerText = (f: string) => (f === 'open' ? 'open' : /^(low|high) (\d)$/.test(f) ? f.replace(/^(low|high) (\d)$/, '$1 finger $2') : `finger ${f}`);
  /** The wanted notes in pitch order, each with octave, string and finger: a scale or arpeggio taught note by note, nothing skipped or reordered. */
  const inOrder = (pcs: { pc: number; label: string }[], from?: number, upTo?: number) => {
    const per = bowedStops(pcs);
    if (!per) return undefined;
    const rank = fingerRank;
    const best = new Map<number, { label: string; finger: string; midi: number; string: string }>();
    for (const st of per) for (const x of st.stops) {
      const cur = best.get(x.midi);
      // The same pitch on two strings: the open string, else the lower finger number.
      if (!cur || rank(x.finger) < rank(cur.finger)) best.set(x.midi, { ...x, string: st.string });
    }
    return [...best.values()]
      .filter((x) => (from === undefined || x.midi >= from) && (upTo === undefined || x.midi <= upTo))
      .sort((a, b) => a.midi - b.midi)
      .map((x) => `${octaveOf(x.label, x.midi)} (${x.string}, ${fingerText(x.finger)}${x.midi === 60 ? ', middle C' : ''})`);
  };
  /** What "low 1", "low 2", "high 3" and "stretched back" mean, said once wherever an ordered bowed list uses them. */
  const fingerKey = (list: string[] | undefined) => {
    const t = list?.join(' ') ?? '';
    const parts = [/low finger 1/.test(t) && 'low finger 1 = the first finger a semitone lower than usual, close to the nut', /low finger 2/.test(t) && 'low finger 2 = the second finger a semitone lower than usual, close to the first', /high finger 3/.test(t) && 'high finger 3 = the third finger a semitone higher than usual, close to the fourth', /1 stretched back/.test(t) && 'finger 1 stretched back = the first finger reaching a semitone back toward the nut'].filter(Boolean);
    return parts.length ? parts.join('; ') : undefined;
  };
  /** A scale from its start to the octave in pitch order, on any string instrument: bowed from first position, fretted in open position. */
  const scaleList = (degrees: { pc: number; label: string }[]) => {
    const t = lowestTonic(degrees[0].pc, degrees);
    return t ? inOrder(degrees, t.midi, t.midi + 12) : frettedInOrder(degrees, degrees[0].pc);
  };
  /** Two different chord notes on neighbouring strings, each from the first-position list, so a bowed chord is taught as real double stops. */
  const doubleStops = (pcs: { pc: number; label: string }[]) => {
    const per = bowedStops(pcs);
    if (!per) return undefined;
    const out: string[] = [];
    for (let i = 0; i + 1 < per.length; i++)
      for (const a of per[i].stops)
        for (const b of per[i + 1].stops)
          if (a.pc !== b.pc) out.push(`${a.label} (${per[i].string}, ${a.finger === 'open' ? 'open' : `finger ${a.finger}`}) with ${b.label} (${per[i + 1].string}, ${b.finger === 'open' ? 'open' : `finger ${b.finger}`})`);
    return out.slice(0, 8);
  };
  /** How to teach a part on this instrument, for the card's note to the coach. */
  const partTeaching = () => {
    const id = ws.instrument;
    if (id === 'piano')
      return 'Teach it as a piano teacher: what the right hand plays (which chords or melody, which inversion, where the thumb sits) and what the left hand plays (roots, root and fifth, broken octaves), hands separately first, then together slowly; name keys with octaves (C4 is middle C) and fingers by number (1 thumb, 2 index, 3 middle, 4 ring, 5 little); the fingers for each hand of a scale come only from the pianoFingering that lookup_scale returns, word for word; name the keys, inversion or fingers of a chord only from the opening facts for their level, copied word for word, and never call the chords root position unless those facts say so. There is no strumming, groove, picking or capo on piano: never mention them. The card shows falling notes onto a keyboard, plays at any speed, and opens in the Playground, where "Wait for me" stops at each note until they play it.';
    if (id === 'bass4' || id === 'bass5')
      return `Teach it as a bass teacher: the root of each chord on the downbeat, locking in with the drums, where the fifth and octave sit under the hand, and the approach notes that lead into the next chord at the higher levels; name strings and frets only from the result's bassPositions or the level's opening facts, copied word for word ("root A on the A string, open": the note comes first, then its string; never swap them) (a bass has ${ws.instrument === 'bass5' ? 'five strings, B E A D G' : 'four strings, E A D G'}; never count strings like a guitar's), and fingers 1 to 4 for the fretting hand, alternating the index and middle fingers of the plucking hand (write the words, never single letters). Call it the bass part on the card, not a tab. Never talk about strumming, a capo or chord shapes.`;
    return `Teach it as a ${instName().toLowerCase()} teacher: which string and finger each note uses (finger 1 to 4, 0 for an open string; from the card's facts), long full bows with a down-bow on the downbeat, keeping the bow straight and the sound even, and for double stops two neighbouring strings at the same pressure. The app plays the chords on piano so they hear the harmony. Never talk about strumming, picking patterns, frets or a capo.`;
  };
  /** Every level's part of a run of chords, simplified the way each level plays it. */
  const partsFromChords = (chords: Array<{ chord: string; beats?: number }>, title: string, bpm: number, meter: [number, number]) =>
    Object.fromEntries(
      PART_LEVELS.map((lv) => [
        lv,
        chordPart(
          chords.map((c) => { const p = parseChordSymbol(c.chord); return { chord: p ? (lv === 'beginner' || lv === 'intermediate' ? simplifyChord(p, lv) : p.symbol) : c.chord, beats: c.beats }; }),
          ws.instrument,
          lv,
          { title, bpm, meter, tuning: openTuning(ws.instrument, ws.tuning).id }, // pieces are written without the capo
        ),
      ]),
    ) as Record<PartLevel, Score>;
  // Whether this answer found the song online; show_song marks memory charts from it, not from the model.
  let songSource: string | null = null;
  // How far the last lookup's chords can be trusted, shown on the song card.
  let songCheck: { reliability: string; confidence: 'high' | 'medium' | 'low'; agree: number; of: number; tab?: { verdict: 'matches'; line: string } } | null = null;
  // The sections find_song read, so a whole-song card does not need the model to copy them.
  let foundSections: Array<{ name: string; chords: string[]; repeats: number }> | null = null;
  // The capo those sections are written for: their chords are shapes, so the song sounds that many semitones higher.
  /** Library searches already run in this answer, so a repeated one is not paid for again. */
  const askedPieces = new Set<string>();
  // One library card is enough for an answer: once a search has found pieces, more searches only stack identical cards.
  let piecesFound = false;
  // The pieces find_piece listed, by composer surname: their notes come from the card, not from a melody written here.
  const listedPieces: Array<{ title: string; surname: string }> = [];
  const surnameOf = (c: string) => (c.replace(/\(.*?\)/g, '').trim().split(/\s+/).pop() ?? '').toLowerCase();
  let foundCapo = 0;
  // Guitar tabs the app's own Songsterr search found for the song in this answer: show_tab may load these,
  // because the address came from the app, not from the model.
  let foundTabs: FoundTab[] = [];
  // Tabs loaded while find_song checked them, so show_tab plays the same notes without loading them again.
  let checkedPages = new Map<string, TabPage>();
  // Change drills already put in this answer: a second card for the same pair would only repeat the first.
  const drills = new Set<string>();
  // The names the song was searched under, so show_tab can check the tab it loads is that song.
  let soughtTitles: string[] = [];
  let soughtArtist: string | undefined;
  // Strumming written down on the sheet the coach teaches from, so show_song can play it rather than a guess.
  let sheetStrums: { url: string; strums: UgStrum[] } | null = null;
  // The versions find_song last offered, most played first: the card marks that one when the model forgets to.
  let offeredVersions: Array<{ artist: string }> = [];

  return {
    lookup_chord: tool({
      description:
        "Exact notes and intervals of one or more chords, plus a few playable fingerings for each on the user's current instrument. Look up several chords in one call.",
      inputSchema: z.object({ symbols: z.array(z.string().min(1).max(24)).min(1).max(8).describe(chordSymbolDoc) }),
      execute: async ({ symbols }) =>
        symbols.map((symbol) => {
          const c = chordOrError(symbol);
          if ('error' in c) return { symbol, ...c };
          // On a bowed string the notes in order with octave, string and finger come with the chord, whichever tool the coach reaches for first.
          if (bowedStops(c.tones)) return { ...chordFacts(c), firstPosition: firstPosition(c.tones), inOrder: inOrder(c.tones), fingerKey: fingerKey(inOrder(c.tones)), doubleStops: doubleStops(c.tones) };
          return hasStrings(ws.instrument) ? { ...chordFacts(c), voicings: findVoicings(c, currentTuning(), { limit: 3 }).map((v) => voicingSummary(v, currentTuning())) } : { ...chordFacts(c), pianoKeys: pianoVoicings(c) };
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
        // On piano the standard fingers for each hand come from here, never from memory.
        const piano = ws.instrument !== 'piano' ? null : scale === 'major' ? pianoMajorFingering(pc(r), s.degrees.map((d) => d.label)) : scale === 'minor' ? pianoMinorFingering(pc(r), s.degrees.map((d) => d.label)) : null;
        return {
          name: s.label,
          notes: s.degrees.map((d) => ({ note: d.id, degree: d.interval })),
          relatedKeys: relatedKeys(s),
          // On strings the scale in order with octave, string and fret or finger comes with it, whichever tool the coach reaches for
          // first: a scale worked out string by string from memory is where wrong frets come from.
          ...(hasStrings(ws.instrument) ? { startOn: startOn(s.degrees[0].pc, s.degrees), inOrder: scaleList(s.degrees), inOrderSpan: spanOf(scaleList(s.degrees), s.degrees.length), fingerKey: fingerKey(scaleList(s.degrees)) } : {}),
          ...(piano ? { pianoFingering: piano } : ws.instrument === 'piano' ? { pianoFingering: 'none stored for this scale: give no finger numbers for it; say fingering depends on the scale and suggest a teacher or a method book' } : {}),
        };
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
        instrument: z.enum(['guitar', 'bass4', 'bass5', 'ukulele', 'violin', 'viola', 'cello']).optional(),
        tuning: z.string().max(24).optional(),
      }),
      execute: async ({ frets, instrument, tuning }) => {
        const t = instrument ? getTuning(instrument, tuning ?? 'standard') : getTuning(ws.instrument, tuning ?? ws.tuning);
        if (frets.length !== t.strings.length)
          return { error: `${t.name} has ${t.strings.length} strings but ${frets.length} frets were given. List one per string from the lowest. Do not guess the missing one or call this again with an x or 0 added: ask the user which string was left out or muted.` };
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
        // The user's own tuning unless another instrument is named: drop D voicings for a drop D player.
        if (!hasStrings(instrument ?? ws.instrument)) return { chord: c.symbol, instrument: 'piano', pianoKeys: pianoVoicings(c), note: 'Piano keys, lowest first, with octave numbers (C4 is middle C).' };
        const tuning = instrument && instrument !== ws.instrument ? getTuning(instrument, 'standard') : currentTuning();
        const window: [number, number] | undefined =
          fromFret !== undefined || toFret !== undefined ? [fromFret ?? 0, toFret ?? (fromFret ?? 0) + 4] : undefined;
        const v = findVoicings(c, tuning, { limit: 6, window });
        if (!v.length) return { chord: c.symbol, tuning: tuning.name, voicings: [], note: 'No playable voicing in that range.' };
        return { chord: c.symbol, tuning: tuning.name, voicings: v.map((x) => voicingSummary(x, tuning)) };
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
        if (!n) return { error: 'The piano has no strings or frets: name the keys instead (C4 is middle C).' };
        if (string && string > n) return { error: `${t.name} has ${n} strings.` };
        if (INSTRUMENT_BY_ID.get(ws.instrument)?.family === 'bowed') {
          // No frets here: the fingers and octaves come from first position, and every string is shown because one pitch can sit on two.
          const all = Array.from({ length: 12 }, (_, p) => ({ pc: p, label: noteLabel(noteFromPc(p, ws.accidentals)) }));
          const [lo, hi] = fromFret <= toFret ? [fromFret, toFret] : [toFret, fromFret];
          return {
            tuning: t.name,
            note: 'Bowed strings have no frets. firstPosition lists every note a finger can stop in first position, with its octave (C4 is middle C) and the finger that plays it: use those finger numbers. bySemitone counts semitones above the open string and is NOT a finger number; use it only for higher positions or for naming notes.',
            firstPosition: firstPosition(all),
            bySemitone: t.strings.map((open, i) => ({ string: `${OPEN_NAMES[mod12(open)]} string`, notes: Array.from({ length: hi - lo + 1 }, (_, k) => { const m = open + lo + k; return `${lo + k}:${octaveOf(noteLabel(noteFromPc(mod12(m), ws.accidentals)), m)}`; }).join(' ') })).reverse(),
          };
        }
        const [a, b] = fromFret <= toFret ? [fromFret, toFret] : [toFret, fromFret];
        const indices = string ? [n - string] : t.strings.map((_, i) => n - 1 - i);
        return {
          tuning: t.name,
          strings: indices.map((i) => ({
            string: n - i,
            open: noteId(noteFromPc(mod12(t.strings[i]), ws.accidentals)),
            // The open string's octave (C4 is middle C; a bass sounds an octave below where it is written), so the coach never guesses it.
            pitch: octaveOf(noteId(noteFromPc(mod12(t.strings[i]), ws.accidentals)), t.strings[i]),
            frets: Array.from({ length: b - a + 1 }, (_, k) => `${a + k}:${noteId(noteFromPc(mod12(t.strings[i] + a + k), ws.accidentals))}`).join(' '),
          })),
        };
      },
    }),

    read_staff: tool({
      description:
        "Where notes are written on a staff, from the app's own staff arithmetic: the names of the lines and spaces of a clef (treble, bass, alto or tenor), where middle C is written, which clefs the user's instrument reads, and, for one note given with its octave (C4 is middle C), where it is written on the staff and where to play it on the user's instrument (string and finger, string and fret, or the key). Use it for any question about reading notes, a clef, ledger lines or where a note is written or played; never recall staff positions from memory.",
      inputSchema: z.object({
        clef: z.enum(['treble', 'bass', 'alto', 'tenor']).optional().describe("Omit for the clef the user's instrument usually reads"),
        note: z.string().min(2).max(5).optional().describe('One note with its octave, e.g. "C4" (middle C), "A♯3" or "Bb2"'),
      }),
      execute: async ({ clef, note }) => {
        const reads = READS[ws.instrument] ?? READS.guitar;
        const pitch = note ? parsePitch(note) : null;
        if (note && !pitch) return { error: `Could not read "${note}": give the letter, any sharp or flat, and the octave, like C4 or B♭3.` };
        const facts = staffFacts(clef ?? reads.main, pitch ?? undefined);
        let onYourInstrument: string[] | undefined;
        if (pitch) {
          const midi = (pitch.octave + 1) * 12 + ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>)[pitch.letter] + (pitch.accidental === '♯' ? 1 : pitch.accidental === '♭' ? -1 : 0);
          const label = `${pitch.letter}${pitch.accidental}`;
          if (ws.instrument === 'piano') onYourInstrument = [`the ${label}${pitch.octave} key${midi === 60 ? ' (middle C)' : ''}`];
          else if (INSTRUMENT_BY_ID.get(ws.instrument)?.family === 'bowed') {
            const stops = (bowedStops([{ pc: mod12(midi), label }]) ?? []).flatMap((st) => st.stops.filter((x) => x.midi === midi).map((x) => `${st.string}, ${fingerText(x.finger)}`));
            onYourInstrument = stops.length ? stops : [`not in first position on the ${instName().toLowerCase()}: it needs a higher position, so give no finger for it`];
          } else {
            const spots = currentTuning().strings.map((open) => ({ open, fret: midi - open })).filter((x) => x.fret >= 0 && x.fret <= 12).sort((a, b) => a.fret - b.fret).map((x) => `${OPEN_NAMES[mod12(x.open)]} string, ${x.fret === 0 ? 'open' : `fret ${x.fret}`}`);
            onYourInstrument = spots.length ? spots : [`not within the first 12 frets of the ${instName().toLowerCase()}`];
          }
        }
        return { ...facts, yourInstrumentReads: reads.text, ...(onYourInstrument ? { onYourInstrument } : {}) };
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
            'neck_notes = name the note at a fret; find_on_string = find a note on a string; intervals = name the interval between two notes; chord_spelling = pick the notes of a chord; scale_degrees = the nth note of a scale; key_chords = the chord for a Roman numeral in a key; ear_intervals = hear two notes and name the interval (ear training); ear_chords = hear a chord and name its quality, major, minor, seventh and so on (ear training); mixed = a bit of everything except ear training',
          ),
        count: z.number().int().min(3).max(8).default(5),
        level: z.enum(['easy', 'medium', 'hard']).default('medium'),
        root: z.string().max(4).optional().describe('Optional root note to anchor chord, scale and key questions, e.g. "Bb"'),
        focus: z
          .array(z.string().max(24))
          .max(6)
          .optional()
          .describe('For ear_intervals or ear_chords when the user wants to tell particular sounds apart: only these, e.g. ["major 3rd", "minor 3rd"] or ["maj", "m"]. Every question then plays one of them and offers only them.'),
      }),
      execute: async ({ topic, count, level, root, focus }) => {
        const r = root ? parseNote(root) : null;
        if (root && !r) return { error: `"${root}" is not a note name.` };
        const quiz = generateQuiz({
          topic,
          count,
          level,
          instrument: ws.instrument,
          tuning: ws.tuning,
          // A root the coach wrote with a sharp or a flat ("F#", "Bb") sets how its questions spell notes; otherwise the learner's own setting does.
          accidentals: r && r.acc > 0 ? 'sharps' : r && r.acc < 0 ? 'flats' : ws.accidentals,
          rootPc: r ? pc(r) : undefined,
          focus,
        });
        return { applied: true, quiz };
      },
    }),

    // The browser renders the options as chips. The coach's stop rule ends the answer here once words have
    // been written; when the chips came with no answer yet, one more round writes it.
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
      execute: async () => ({ shown: true }),
    }),

    // No execute: the browser shows the questions as a card and,
    // once the user answers, sends their choices back as this call's result.
    ask_user: tool({
      description:
        "Ask the user to decide something before you go on, as a card of 1 to 4 multiple-choice questions (each with 2 to 4 options, a short description of each, and a free-text \"Something else\" the app adds). Use it only for a decision that is the user's to make and changes what you do next: which song they mean when a title belongs to more than one artist (find_song's versions), which version or arrangement to learn, which of two real directions to take, or a level or goal you cannot infer. Do not use it for anything with a sensible default, for a quiz (create_quiz), or to ask permission to answer. Mark the option you would pick as recommended when one is likelier, and say why in its description. Write at most one short line before calling it and never list the options in your text (the card shows them), then stop: their answers come back as this tool's result, and you continue from them.",
      inputSchema: z.preprocess((v) => markRecommended(v, offeredVersions), z.object({
        questions: listOf(
          z
            .array(
              z.object({
                question: z.string().min(4).max(240).describe('The full question, ending with a question mark'),
                header: z.string().min(1).max(16).describe('A two-word label for the question, e.g. "Song" or "Version"'),
                multiSelect: z.boolean().optional().describe('True when several options can be chosen together'),
                options: listOf(
                  z
                    .array(
                      z.object({
                        label: z.string().min(1).max(64).describe('What the user picks, e.g. "Hallelujah by Leonard Cohen"'),
                        description: z.string().max(200).optional().describe('One line that tells the options apart, e.g. "The 1984 original, slower, in C"'),
                        recommended: z.boolean().optional().describe('True on the one option you would pick for them'),
                      }),
                    )
                    .min(2)
                    .max(4),
                ),
              }),
            )
            .min(1)
            .max(4),
        ),
      })),
      // What the card sends back; anything else in the history is dropped as forged.
      outputSchema: z.object({
        answers: z
          .array(
            z.object({
              header: z.string().max(16),
              question: z.string().max(240),
              picked: z.array(z.string().max(64)).max(4),
              other: z.string().max(300).optional(),
            }),
          )
          .max(4),
        skipped: z.boolean().optional(),
        note: z.string().max(200).optional(),
      }),
    }),

    barre_shape: tool({
      description:
        'Movable guitar shapes up the neck, exactly: the E-shape (root on the 6th string) and A-shape (root on the 5th string) barre chords in major, minor, 7 and m7, and two-string power chords. Give roots to find where each chord sits, or frets to name what the shape makes there. Use it whenever you teach barre chords, moving a shape, or "what chord is this shape at fret N"; never work these out yourself. Standard tuning (or half step down) only.',
      inputSchema: z.object({
        shape: z.enum(['E', 'Em', 'E7', 'Em7', 'A', 'Am', 'A7', 'Am7', 'power6', 'power5']),
        roots: z.array(z.string().max(4)).max(6).optional().describe('Chord roots to place the shape on, e.g. ["F", "G", "A"]'),
        frets: z.array(z.number().int().min(0).max(15)).max(6).optional().describe('Or: barre frets to put the shape at'),
      }),
      execute: async ({ shape, roots, frets }) => {
        if (ws.instrument !== 'guitar' || !['standard', 'halfDown'].includes(ws.tuning)) {
          return { error: 'barre_shape works in standard guitar tuning only. For other tunings use chord_voicings.' };
        }
        const GRIPS: Record<string, { grip: (number | null)[]; suffix: string; rootString: 0 | 1; name: string }> = {
          E: { grip: [0, 2, 2, 1, 0, 0], suffix: '', rootString: 0, name: 'E-shape major' },
          Em: { grip: [0, 2, 2, 0, 0, 0], suffix: 'm', rootString: 0, name: 'E-shape minor' },
          E7: { grip: [0, 2, 0, 1, 0, 0], suffix: '7', rootString: 0, name: 'E-shape dominant 7' },
          Em7: { grip: [0, 2, 0, 0, 0, 0], suffix: 'm7', rootString: 0, name: 'E-shape minor 7' },
          A: { grip: [null, 0, 2, 2, 2, 0], suffix: '', rootString: 1, name: 'A-shape major' },
          Am: { grip: [null, 0, 2, 2, 1, 0], suffix: 'm', rootString: 1, name: 'A-shape minor' },
          A7: { grip: [null, 0, 2, 0, 2, 0], suffix: '7', rootString: 1, name: 'A-shape dominant 7' },
          Am7: { grip: [null, 0, 2, 0, 1, 0], suffix: 'm7', rootString: 1, name: 'A-shape minor 7' },
          power6: { grip: [0, 2, 2, null, null, null], suffix: '5', rootString: 0, name: 'power chord, root on the 6th string' },
          power5: { grip: [null, 0, 2, 2, null, null], suffix: '5', rootString: 1, name: 'power chord, root on the 5th string' },
        };
        const g = GRIPS[shape];
        const open = currentTuning().strings[g.rootString];
        const at: number[] = [];
        for (const f of frets ?? []) at.push(f);
        for (const r of roots ?? []) {
          const n = parseNote(r);
          if (!n) return { error: `"${r}" is not a note name.` };
          at.push(mod12(pc(n) - open));
        }
        if (!at.length) return { error: 'Give roots or frets.' };
        const openRoot = bestRootSpelling(mod12(open), parseChordSymbol('C' + g.suffix)!.quality.formula.map(parseInterval), ws.accidentals);
        return {
          shape: g.name,
          rootString: g.rootString === 0 ? '6th (low E) string' : '5th (A) string',
          template: { chord: parseChordSymbol(noteId(openRoot) + g.suffix)!.symbol, frets: g.grip.map((x) => (x === null ? 'x' : String(x))).join('-'), note: 'the open chord the shape comes from; the barre replaces the nut' },
          positions: at.map((b) => {
            const q = parseChordSymbol('C' + g.suffix)!.quality;
            const root = bestRootSpelling(mod12(open + b), q.formula.map(parseInterval), ws.accidentals);
            const c = parseChordSymbol(noteId(root) + g.suffix)!;
            const fr = g.grip.map((x) => (x === null ? null : x + b));
            return { barreFret: b, chord: c.symbol, written: c.label, frets: fr.map((x) => (x === null ? 'x' : String(x))).join('-'), note: b === 0 ? 'open position, no barre' : `first finger barres fret ${b}` };
          }),
        };
      },
    }),

    chord_changes: tool({
      description:
        'Start the one-minute changes drill: the user switches between two chords for a minute while the app counts clean changes through the microphone (or by tapping) and keeps their best score per pair. It appears as a card here in the chat. Use it when the user struggles to change between two chords quickly, asks for a chord-change exercise, or a lesson or plan needs change practice. The workspace practice.changes field lists past scores; use them to encourage and to pick the pair to drill (the slowest one).',
      inputSchema: z.object({
        chords: z.array(z.string().max(12)).length(2).describe('The two chords, e.g. ["G", "C"]'),
        tip: z.string().max(200).optional().describe('One short tip for this particular change, such as a shared or pivot finger'),
      }),
      execute: async ({ chords }) => {
        const parsed = chords.map((c) => parseChordSymbol(c));
        const bad = chords.filter((_, n) => !parsed[n]);
        if (bad.length) return { error: `Not a chord name: ${bad.join(', ')}` };
        if (parsed[0]!.symbol === parsed[1]!.symbol) return { error: 'Give two different chords.' };
        const key = [parsed[0]!.symbol, parsed[1]!.symbol].sort().join('|');
        if (drills.has(key)) return { error: `The ${parsed[0]!.symbol}–${parsed[1]!.symbol} drill is already in this answer. Refer to the card above; do not start it again.` };
        drills.add(key);
        const { shapes, moves, sharedFretted } = changeFacts(parsed[0]!, parsed[1]!);
        const pair = `${parsed[0]!.symbol}–${parsed[1]!.symbol}`;
        const past = ws.practice?.changes?.find((x) => x.startsWith(`${pair}:`));
        return {
          applied: true,
          pair,
          shapes,
          moves,
          sharedFretted,
          past: past ?? null,
          note: 'Describe the change only from moves and sharedFretted; do not claim any other shared fingers. The card counts and keeps the best score; the minute starts when the first chord rings.',
        };
      },
    }),
    style_guide: tool({
      description:
        'How a genre or style is played: its typical progressions realised in a key, scales for soloing, chord colours, grooves (strumming/picking patterns), techniques and a practice step for each level. Call it for any question about playing in a style or genre (blues, rock, jazz, funk, reggae, country, folk, pop, metal, bossa nova, soul, punk) before explaining, then show a progression or groove from it.',
      inputSchema: z.object({
        style: z.enum(styleIds),
        key: z.string().max(4).optional().describe('Tonic to realise progressions in, e.g. "A". Defaults to a key that suits the style.'),
      }),
      execute: async ({ style, key }) => {
        const st = STYLE_BY_ID.get(style)!;
        const fallback = ['blues', 'rock', 'metal', 'punk'].includes(style) ? 'E' : style === 'jazz' || style === 'bossa' || style === 'soul' ? 'C' : 'G';
        const tonic = rootOrError(key ?? fallback);
        if ('error' in tonic) return tonic;
        return {
          style: st.name,
          key: noteLabel(tonic),
          summary: st.summary,
          tempo: `${st.bpm[0]}–${st.bpm[1]} bpm`,
          progressions: st.progressions.map((p) => ({
            name: p.name,
            numerals: p.numerals.join(' '),
            chords: p.numerals.map((n) => realiseNumeral(n, tonic)?.symbol ?? n),
            note: p.note,
          })),
          scales: st.scales.map((s) => {
            const on = s.on ? realiseNumeral(s.on, tonic) : null;
            const root = on ? on.root : tonic;
            return { root: noteId(root), scale: s.scale, name: `${noteLabel(root)} ${SCALE_BY_ID.get(s.scale)?.name ?? s.scale}`, why: s.why };
          }),
          colours: st.colours,
          grooves: st.grooves.map((id) => {
            const g = GROOVE_BY_ID.get(id)!;
            return { id, name: g.name, meter: g.meter, pattern: g.pattern, level: g.level };
          }),
          techniques: st.techniques,
          practiceByLevel: st.practice,
          ...(ws.practice?.level ? { forThisUser: st.practice[ws.practice.level as keyof typeof st.practice] } : {}),
        };
      },
    }),

    show_rhythm: tool({
      description:
        `Put a strumming or picking pattern in the chat as a playable rhythm card (it appears in the chat, not on the fretboard): the user sees the bar step by step with counts, and can play it on a chord or progression with a metronome and change the tempo. Prefer a library groove; write a custom pattern only when none fits. Library: ${grooveDoc}. When you describe the pattern in words, use the result's "counted" field exactly; do not re-derive it. Custom pattern alphabet, one character per step: D down, U up, d/u light ghost strums, S short choked chord, X muted chuck, B bass note, b alternate bass, P pluck top strings, - no stroke.`,
      inputSchema: z.object({
        groove: z.enum(grooveIds).optional(),
        pattern: z.string().min(4).max(16).optional().describe('Custom pattern, only if no groove fits. Its length must be beats × perBeat.'),
        meter: z.enum(['4/4', '3/4', '6/8', '12/8']).optional().describe('For a custom pattern'),
        perBeat: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional().describe('For a custom pattern: 2 eighths, 4 sixteenths, 3 triplets'),
        name: z.string().max(60).optional(),
        bpm: z.number().int().min(40).max(220).optional(),
        chords: z.array(z.string().min(1).max(24)).max(8).optional().describe('Chords to play it on, one bar each. Leave out to use the chord on the fretboard.'),
        tip: z.string().max(200).optional().describe('One practical line, e.g. how to count it'),
      }),
      execute: async (input) => {
        const bad = (input.chords ?? []).filter((s) => !parseChordSymbol(s));
        if (bad.length) return { error: `Unreadable chord symbols: ${bad.join(', ')}. ${chordSymbolDoc}` };
        const chords = (input.chords ?? []).map((s) => parseChordSymbol(s)!.symbol);
        if (input.groove) {
          const g = GROOVE_BY_ID.get(input.groove)!;
          const played = groovePlayed(g, ws.instrument);
          return { applied: true, rhythm: { id: g.id, name: input.name ?? played.name, meter: g.meter, perBeat: g.perBeat, pattern: g.pattern, swing: g.swing ?? 0, bpm: input.bpm ?? Math.round((g.bpm[0] + g.bpm[1]) / 2), chords, how: played.how, tip: input.tip }, counted: describePattern(g.pattern, g.meter, g.perBeat, !STRUMMED_INSTRUMENTS.has(ws.instrument)), ...(played.note ? { instrumentNote: played.note } : {}) };
        }
        if (!input.pattern) return { error: 'Give a groove id from the library, or a custom pattern with meter and perBeat.' };
        const meter = (input.meter ?? '4/4') as Meter;
        const perBeat = input.perBeat ?? METERS[meter].perBeat;
        const problem = checkPattern(input.pattern, meter, perBeat);
        if (problem) return { error: problem };
        return { applied: true, rhythm: { id: 'custom', name: input.name ?? 'Custom pattern', meter, perBeat, pattern: input.pattern, swing: 0, bpm: input.bpm ?? 80, chords, tip: input.tip }, counted: describePattern(input.pattern, meter, perBeat, !STRUMMED_INSTRUMENTS.has(ws.instrument)) };
      },
    }),

    lesson_path: tool({
      description:
        "The learning path for a level on the user's instrument: ordered units with concrete goals, plus a preview of the next level. Use it when the user asks what to learn, for a course or curriculum, what comes next, or before teaching a lesson when you need to choose the topic.",
      inputSchema: z.object({ level: z.enum(levelIds) }),
      execute: async ({ level }) => {
        const lv = level as (typeof LEVELS)[number];
        const nx = nextLevel(lv);
        const finished = new Set(ws.practice?.lessons ?? []);
        const units = unitsFor(lv, ws.instrument);
        return {
          level: lv,
          instrument: ws.instrument,
          units: units.map((u) => ({ id: u.id, title: u.title, goals: u.goals, groove: u.groove, quiz: u.quiz, finished: finished.has(u.id) || undefined })),
          nextUnit: units.find((u) => !finished.has(u.id))?.id ?? null,
          next: nx ? { level: nx, firstUnits: unitsFor(nx, ws.instrument).slice(0, 2).map((u) => u.title) } : null,
        };
      },
    }),

    start_lesson: tool({
      description:
        'Teach a short interactive lesson as a lesson card the user steps through at their own pace. Each step teaches one idea and can put something on the fretboard, load a groove or chords to play along with, and end with an app-graded check. A step that shows a chord (show.chord) or lists chords also lets the user play them into the microphone and have the app check them, so put the chord to play in the step itself. Use it when the user asks to be taught something, for a lesson, or to be walked through a topic, including "teach me my first chords": call it directly, without show_on_fretboard or chord lookups first, because the card shows each chord with its exact standard fingering. Three to five steps: explain, show, play, check. The lesson appears as a card right here in the chat, with Back and Next buttons (it is not in the Practice tab). After calling it, write one or two lines introducing the lesson and stop; do not repeat or summarise the steps.',
      inputSchema: z.object({
        title: z.string().max(80),
        level: z.enum(levelIds),
        objective: z.string().max(160).describe('What the user will be able to do at the end'),
        minutes: z.number().int().min(5).max(60),
        unit: z.string().max(40).optional().describe('lesson_path unit id (e.g. "i1-barre") when the lesson teaches a unit, so the app can tick it off'),
        steps: z
          .array(
            z.object({
              title: z.string().max(60),
              text: z.string().max(500).describe('What to do or understand in this step, in plain words for the level. Fingerings only as a tool returned them. Fretting fingers are 1 (index) to 4 (little); a fret number is not a finger.'),
              show: z
                .object({
                  chord: z.string().max(24).optional(),
                  root: z.string().max(4).optional(),
                  scale: z.enum(scaleIds).optional(),
                  notes: z.array(z.string().max(4)).max(12).optional(),
                })
                .optional()
                .describe('What to put on the fretboard for this step: a chord, a scale (root + scale) or notes'),
              groove: z.enum(grooveIds).optional().describe('A groove to play in this step'),
              chords: z.array(z.string().min(1).max(24)).max(8).optional().describe('Chords to play the groove on, or a progression to load'),
              bpm: z.number().int().min(40).max(220).optional(),
              check: z.enum(quizTopicIds).optional().describe('An app-graded quiz topic to check this step'),
              check_scope: z
                .object({
                  strings: z.array(z.number().int().min(1).max(7)).max(7).optional().describe('String numbers as players count them, 1 = the highest-sounding string'),
                  up_to_fret: z.number().int().min(1).max(12).optional().describe('The highest fret the step covers'),
                })
                .optional()
                .describe('For a neck check (neck_notes, find_on_string), the part of the neck the step teaches, so the check asks only about it (for example the low E and A strings up to fret 5: strings [6, 5], up_to_fret 5). Leave it out when the step covers the whole neck.'),
            }),
          )
          .min(2)
          .max(6),
      }),
      execute: async (lesson) => {
        const problems: string[] = [];
        for (const [i, st] of lesson.steps.entries()) {
          if (st.show?.chord && !parseChordSymbol(st.show.chord)) problems.push(`step ${i + 1}: chord "${st.show.chord}" is unreadable`);
          if (st.show?.scale && !st.show.root) problems.push(`step ${i + 1}: a scale needs a root`);
          if (st.show?.root && !parseNote(st.show.root)) problems.push(`step ${i + 1}: "${st.show.root}" is not a note`);
          for (const n of st.show?.notes ?? []) if (!parseNote(n)) problems.push(`step ${i + 1}: "${n}" is not a note`);
          for (const c of st.chords ?? []) if (!parseChordSymbol(c)) problems.push(`step ${i + 1}: chord "${c}" is unreadable`);
          // Only a pianist has a fifth finger to play with; on strings, finger 5 is a fret number misread as a finger.
          const wrong = ws.instrument === 'piano' ? null : badFinger(st.text);
          if (wrong) problems.push(`step ${i + 1}: "${wrong}" is not a finger. Fretting fingers are 1 (index) to 4 (little); write "fret 5" for the place on the string, or the finger that plays it`);
        }
        if (problems.length) return { error: `Fix and call again: ${problems.join('; ')}. ${chordSymbolDoc}` };
        // The card reads the lesson from the call's input; echoing it back would double it in the history.
        // The shapes the card shows, so any fingering the coach writes matches them.
        const syms = [...new Set(lesson.steps.flatMap((st) => [st.show?.chord, ...(st.chords ?? [])]).filter((x): x is string => !!x))].slice(0, 8);
        const keyboard = !hasStrings(ws.instrument);
        const bowedLesson = INSTRUMENT_BY_ID.get(ws.instrument)?.family === 'bowed';
        const shapes = Object.fromEntries(
          syms.flatMap((sym): Array<[string, Record<string, string>]> => {
            const c = parseChordSymbol(sym);
            if (!c) return [];
            // A pianist gets the root-position keys with the usual fingers; a bowed player plays a chord's notes one after another, so there is no shape.
            if (keyboard) {
              const v = pianoVoicings(c)[0];
              return v ? [[c.symbol, { keys: v.keys, ...(v.fingers ? { fingers: v.fingers } : {}) }]] : [];
            }
            if (bowedLesson) return [];
            const v = commonVoicing(c, currentTuning());
            return v ? [[c.symbol, { frets: v.frets.map((f) => (f === null ? 'x' : f)).join('-'), fingers: v.fingers.map((f) => (f === null ? 'x' : f)).join('-') }]] : [];
          }),
        );
        const fingeringNote = keyboard
          ? 'If you mention a fingering, use these keys and fingers exactly, never others; the lesson shows root-position chords.'
          : bowedLesson
            ? 'Do not give a chord fingering: a bowed instrument plays the notes of a chord one after another, and this result holds no shapes.'
            : 'If you mention a fingering, use these shapes exactly (lowest string first; fingers 1 index to 4 little).';
        return { applied: true, title: lesson.title, steps: lesson.steps.length, shapes, note: `The lesson card is on screen with every step. Reply in one or two lines that introduce it; do not list, number or summarise the steps (no "Step 1"). ${fingeringNote}` };
      },
    }),

    find_song: tool({
      description:
        "Look a song up on the web and read its chord sheets: key, capo, tempo, tuning, and each section's chord sequence, compared across sources. Lyrics are removed by the app before you see anything, so never write lyrics. Use it whenever the user wants to learn, play or break down a specific song. Then call show_song with the chords it found.",
      inputSchema: z.object({
        // Weaker models sometimes send a one-item list; take its first entry rather than refuse the call.
        title: z.preprocess((v) => (Array.isArray(v) ? v[0] : v), z.string().min(1).max(120)).describe('The song\'s name only, as it is published (e.g. "Endless Love", "Always With Me"), without the artist, film, album or "fingerstyle"'),
        artist: z.preprocess((v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') || undefined : v), z.string().max(80).optional()).describe('Only an artist, or the film, game, show or album, that the user named, now or earlier in this conversation ("from Spirited Away" counts). Leave it out otherwise, even if you think you know it: the app then checks whether the title belongs to more than one song.'),
        aka: z.array(z.string().min(1).max(120)).max(3).optional().describe('Other titles the song is known by, when you know them: its English title, its romanised title, its title in its own script (e.g. for "Itsumo Nando Demo": ["Always With Me", "いつも何度でも"]). Tab sites file songs under any of these.'),
        suggested: z.boolean().optional().describe('True only when you chose this song yourself, because the user asked for songs in general and did not name this one: the artist you give is then used as given, so a title with several recordings is not put to the user. Never true for a song the user named.'),
        standard: z.boolean().optional().describe('True when the title is a jazz standard, a classical piece or a traditional tune (Autumn Leaves, Fly Me to the Moon, Canon in D, Greensleeves): its many recordings are one composition, so the app does not ask which one. False or left out for pop, rock and other songs.'),
      }),
      execute: async ({ title, artist: given, standard, aka, suggested }, opts) => {
        // An artist the model supplied from its own memory does not settle which song the user means; one it gave for a song it chose itself does.
        const artist = suggested || userNamed(given, opts?.messages) ? given : undefined;
        const query = `${title}${artist ? ` ${artist}` : ''} chords`;
        // A note-for-note guitar tab, looked for at the same time as the chord sheets.
        // Asked to fingerpick it: search deeper (other titles, Songsterr's pages on the web), and load the best
        // few to check each is this song and a real arrangement with bass and melody before offering one.
        const fingerAsk = FINGERPICK.test(userSaid(lastUserTurn(opts?.messages)));
        const tabSearch = findTabs(title, artist, { aka, level: ws.practice?.level, fingerstyle: fingerAsk, deep: fingerAsk, verify: fingerAsk, timeoutMs: fingerAsk ? 26_000 : 8_000 });
        // Two searches at once: the open web, and the sites where players rate and correct transcriptions.
        // Ultimate Guitar's own search too: players rate every version there, so the best-rated sheet is found
        // even when the general search misses it, and its rating says how far to trust it.
        const ugType = ws.instrument === 'ukulele' ? 'Ukulele Chords' : 'Chords';
        // Every public version UG lists, kept to count which artists players mean by this title.
        let ugList: Array<{ artist: string; votes: number }> = [];
        const ugRead: Promise<UgSheet[]> = ugSearch(title, artist, { titles: [title, ...(aka ?? [])], timeoutMs: 6_000 })
          .then((vs) => ((ugList = vs), vs))
          .then((vs) => Promise.all(vs.filter((v) => v.type === ugType).slice(0, 3).map((v) => ugSheet(v.url, { timeoutMs: 8_000 }))))
          .then((xs) => xs.filter((x): x is UgSheet => !!x))
          .catch(() => []);
        const [open, trusted, ugSheets] = await Promise.all([
          webSearch(query, { numResults: 8, timeoutMs: 15_000 }),
          webSearch(query, { numResults: 6, includeDomains: TRUSTED_SITES, timeoutMs: 15_000 }),
          ugRead,
        ]);
        const ugByUrl = new Map(ugSheets.map((u) => [u.url, u]));
        const { tabs, versions: tabVersions, steps: tabSteps, aliases, loaded } = await tabSearch;
        foundTabs = tabs;
        checkedPages = loaded;
        soughtTitles = [title, ...(aka ?? []), ...aliases];
        soughtArtist = artist;
        // The best note-for-note tab, read at the same time as the chord sheets, so the sheet's key can be checked
        // against what the tab really plays.
        // Only the artist's own part counts: an arrangement (Laurence Juber's "Let It Be") may be in another key.
        const keyTab = tabs.find((t) => !t.arranger && !/finger ?style|acoustic|cover|arrange|solo|classical|live/i.test(`${t.title} ${t.url}`) && (!artist || namesSong({ title: t.artist }, [artist]) || namesSong({ title: artist }, [t.artist])));
        const tabProbe: Promise<TabPage | null> = keyTab ? (loaded.get(keyTab.url) ? Promise.resolve(loaded.get(keyTab.url)!) : loadTabPage(keyTab.url, { timeoutMs: 8_000 }).catch(() => null)) : Promise.resolve(null);
        const seen = new Set<string>();
        const ugHits = ugSheets.map((u) => ({ url: u.url, title: `${u.song} Chords by ${u.artist}`, page: u.text, text: undefined as string | undefined, highlights: undefined as string[] | undefined }));
        const hits = [...ugHits, ...(trusted.ok ? trusted.hits : []), ...(open.ok ? open.hits : [])].filter((h) => {
          if (!h.url || seen.has(h.url) || siteTrust(h.url).trust === 0) return false;
          seen.add(h.url);
          return true;
        });
        const first = tabs[0]?.check;
        const tabNote = tabs.length && fingerAsk && first?.texture === 'fingerstyle'
          ? ` The user asked to fingerpick this song, and guitarTabs holds the best fingerstyle arrangement the app found and checked (bass and melody together, the right song). Call show_tab now with kind pasted and url set to that guitarTabs url, then teach it; do not ask the user anything first.`
          : tabs.length
          ? ` guitarTabs lists note-for-note guitar tabs of this song on Songsterr, best first${first ? ' (the app loaded and checked the first ones: "checked" says what each really is)' : ''}. When the user wants to fingerpick it, play its melody or play it note for note, call show_tab with kind pasted and url set to the first guitarTabs url (the card then plays the real tab, credited), instead of an accompaniment from chords; do not ask which tab, the first is the best checked one. For strumming and singing, use the chords as usual.` +
            (fingerAsk && first && first.texture !== 'fingerstyle'
              ? ` No fingerstyle arrangement of this song was found: the best tab is ${TEXTURE_LABEL[first.texture]}. Do not ask: build a fingerstyle accompaniment from the song's chords now (show_tab kind fingerstyle), say plainly in one sentence that no fingerstyle tab exists and the card picks its chords, and offer the ${first.texture} tab as a follow-up.`
              : '')
          : fingerAsk
            ? ` No guitar tab of this song was found (searched: ${tabSteps.join('; ')}). Say so in one plain sentence. If the results below give the song's chords, build a fingerstyle accompaniment from them (show_tab kind fingerstyle); if they do not, do not guess chords: offer to read a tab or chord sheet the user has. Songs with a similar name in the web results (another title, another artist) are other songs: do not load or offer one in its place.`
            : '';

        // Songsterr credits each tab to its arranger, so a piece asked for fingerstyle comes back as several
        // "artists" that are one composition: the most played arrangement is the answer, with nothing to ask.
        // Naming one version's artist settles it too.
        const wantsTab = tabs.length > 0 && fingerAsk;
        const namedVersion = tabVersions.some((v) => userNamed(v.artist, opts?.messages));
const guitarTabs = tabs.length
          ? {
              // Asked to fingerpick it, the model sees the one best checked tab: nothing to ask the user about.
              // The others stay with the app, and show_tab names the next if this one fails to load.
              guitarTabs: (fingerAsk && tabs[0]?.check ? tabs.slice(0, 1) : tabs).map((t) => ({
                title: t.title,
                artist: t.artist,
                ...(t.arranger ? { arrangedBy: t.arranger } : {}),
                url: t.url,
                difficulty: t.difficulty ?? null,
                // What the app found when it loaded the tab: the kind of part, how long, how far up the neck.
                ...(t.check ? { checked: `${TEXTURE_LABEL[t.check.texture]}; ${t.check.bars} bars${t.check.excerpt ? ' (an excerpt, not the whole piece)' : ''}; up to fret ${t.check.maxFret}` } : {}),
              })),
              tabSearch: tabSteps,
            }
          : fingerAsk
            ? { tabSearch: tabSteps }
            : {};
        const pickedNote = wantsTab && !artist && tabVersions.length >= 2
          ? ` Several arrangements of "${title}" exist; the first guitarTabs entry is the one most players use. Name it in one clause (title and who it is by), so the user can say if they meant another.`
          : '';
        // No artist named and the title belongs to more than one: the user decides which, before any teaching.
        // A song the coach chose itself is never put to the user: the most played version stands.
        if (!artist && !standard && !wantsTab && !namedVersion && !suggested) {
          const fromWeb = new Map<string, number>();
          for (const h of hits) {
            const a = aboutSong(h, title).song ? artistInTitle(h.title) : null;
            if (a) fromWeb.set(a, (fromWeb.get(a) ?? 0) + 1);
          }
          const versions = songVersions(title, tabVersions, ugList, fromWeb);
          if (versions.length >= 2) {
            offeredVersions = versions;
            return {
              needsChoice: true,
              versions: versions.slice(0, 4).map((v, i) => ({ ...v, recommended: i === 0 })),
              note: `More than one song or recording is called "${title}", and the user did not say whose. Do not teach yet. If the title is in fact a jazz standard, a classical piece or a traditional tune, call find_song again with standard true instead of asking. Otherwise call ask_user with one question (header "Song") whose options are these versions, labelled "<title> by <artist>", each with a one-line description that tells them apart (the year, the style, whether it is the original or a famous cover, as far as you know it; never lyrics). versions is ordered by how many players open its tabs, and the one marked recommended is the one most people mean: set recommended true on that option (or on another only if the conversation points to it), and say in its description why. Before the card write one short sentence at most, with no list of the versions (the card shows them). Then stop; when they answer, call find_song again with that artist.`,
            };
          }
        }

        if (!open.ok && !trusted.ok && !ugSheets.length) {
          return {
            ...guitarTabs,
            searched: false,
            reason: open.reason,
            note: open.reason === 'not_allowed' || open.reason === 'not_configured'
              ? 'Web search is not available to the app right now. You may still teach the song from what you know, but only if you are confident of its chords: call show_song with fromMemory true (or show_tab kind fingerstyle for an instrumental piece or a fingerpicking request), and tell the user the chords are from memory and not checked against a source.'
              : 'The web search failed this time. Say so; offer to try again, or teach it from memory with show_song fromMemory true if you are confident.',
          };
        }
        // Read the pages about this song, rated sites first; a slow one is skipped so the lesson does not run out of time.
        const relevant = hits.filter((h) => aboutSong(h, title, artist).song);
        const pool = (relevant.length ? relevant : hits).sort((a, b) => siteTrust(b.url).trust - siteTrust(a.url).trust);
        // Ultimate Guitar pages the general search found are read directly (the page reader cannot see their chords).
        const toRead = pool.filter((h) => !h.page && !ugByUrl.has(h.url)).slice(0, 6).map((h) => h.url);
        const isUg = (u: string) => /^https:\/\/tabs\.ultimate-guitar\.com\/tab\//.test(u);
        const [pages] = await Promise.all([
          readPages(toRead.filter((u) => !isUg(u)), { timeoutMs: 12_000 }),
          Promise.all(toRead.filter(isUg).slice(0, 2).map((u) => ugSheet(u, { timeoutMs: 8_000 }).then((x) => x && ugByUrl.set(u, x)))),
        ]);
        const sources = pool
          .map((h) => ({ site: siteOf(h.url), url: h.url, title: h.title, rating: ugByUrl.get(h.url) ? { stars: ugByUrl.get(h.url)!.rating, votes: ugByUrl.get(h.url)!.votes } : undefined, sheet: readChordSheet(ugByUrl.get(h.url)?.text ?? h.page ?? pages.get(h.url) ?? h.text ?? (h.highlights ?? []).join('\n')) }))
          .filter((x) => x.sheet.chords.length >= 2);
        if (!sources.length) {
          return { ...guitarTabs, searched: true, found: false, results: pool.slice(0, 5).map((h) => ({ site: siteOf(h.url), title: h.title, url: h.url })), note: (tabNote ? (tabNote + pickedNote).trim() + ' ' : '') + 'No readable chord sheet came back. Say so, and do not invent the chords; offer to try with the artist name, or teach it from memory only if you are confident (show_song fromMemory true, or show_tab fingerstyle for an instrumental piece).' };
        }
        // Instrumental when the sheets have no sung lines under their chords, or when most results are
        // piano, sheet-music or soundtrack pages (the search results' own evidence, not the user's words).
        const sheets = sources.filter((x) => x.sheet.chordLines >= 4);
        const pianoish = pool.filter((h) => /piano|sheet music|instrumental|soundtrack|\bost\b|nocturne|sonata|etude|waltz/i.test(`${h.title} ${h.url}`)).length;
        const instrumental = (sheets.length > 0 && sheets.every((x) => x.sheet.lyricLines <= 1)) || pianoish >= Math.ceil(pool.length / 2);
        // The sheet to teach from: a rated site, agreed with by the others, then the fullest.
        const ranked = rankSheets(sources.map((x) => ({ ...x, chords: x.sheet.chords, sections: x.sheet.sections.length })), title, artist);
        const top = ranked[0];
        const best = top.item;
        songSource = best.url;
        const confidence = confidenceOf(top);
        const rated = best.rating && best.rating.votes >= 20 ? `rated ${best.rating.stars.toFixed(1)} by ${best.rating.votes.toLocaleString('en-AU')} players` : null;
        songCheck = { reliability: rated ?? siteTrust(best.url).why, confidence, agree: top.agree, of: sources.length - 1 };
        // A capo is borrowed only from a sheet with the same chords as written: a capo on a sheet in other shapes is not this sheet's.
        const capoStated = best.sheet.capo ?? sources.find((x) => x.sheet.capo !== undefined && sameHarmony(x.sheet.chords, best.sheet.chords).shift === 0 && sameHarmony(x.sheet.chords, best.sheet.chords).agree)?.sheet.capo;
        // A capo the other sheets contradict (they sound these chords with no capo) is not credited.
        const capoOf = creditableCapo({ chords: best.sheet.chords, capo: capoStated }, ranked.slice(1).map((x) => ({ chords: x.item.chords, capo: x.item.sheet.capo })));
        const capoDropped = capoStated && !capoOf ? capoStated : undefined;
        const tabKey = crossCheckKey({ ...best.sheet, capo: capoOf }, await tabProbe);
        foundCapo = capoOf ?? 0;
        const strums = ugByUrl.get(best.url)?.strums ?? [];
        sheetStrums = strums.length ? { url: best.url, strums } : null;
        // The chords as Roman numerals, in the key the sheet's own shapes sit in (so a capo changes nothing).
        // The key is the one the shapes themselves sit in, found from the chords alone: a stated key may be the sounding one.
        const shapesKey = best.sheet.chords.length >= 2 ? keyOfChords(best.sheet.chords) : null;
        const numerals = shapesKey && shapesKey.fit >= 0.75 ? numeralsOf(best.sheet.chords.slice(0, 12), { tonic: shapesKey.tonic, minor: shapesKey.mode === 'minor' }) : null;
        if (tabKey) songCheck.tab = { verdict: tabKey.verdict, line: tabKey.line };
        return {
          ...guitarTabs,
          searched: true,
          found: true,
          source: { site: best.site, url: best.url, title: best.title, reliability: rated ?? siteTrust(best.url).why },
          confidence,
          // The key the song sounds in (with a capo, the chords are shapes in another key).
          key: soundingKey(best.sheet.sections.flatMap((x) => x.chords).length >= 2 ? best.sheet.sections.flatMap((x) => x.chords) : best.sheet.chords, capoOf, best.sheet.key) ?? null,
          // A capo is borrowed only from a sheet with the same chords as written: a capo on a sheet in other shapes is not this sheet's.
          capo: capoOf ?? null,
          ...(capoDropped ? { capoNote: `This sheet states a capo on fret ${capoDropped}, but the other sheets play these same chords with no capo, so the chords are the sounding ones and no capo is applied: do not mention a capo for this song unless the user asks.` } : {}),
          bpm: best.sheet.bpm ?? sources.find((x) => x.sheet.bpm)?.sheet.bpm ?? null,
          tuning: best.sheet.tuning ?? null,
          // A stray one-chord "Song" block (a tuning or capo line read as chords) is dropped when real sections exist.
          sections: (foundSections = best.sheet.sections.filter((x, _, all) => !(x.name === 'Song' && all.length > 1 && (new Set(x.chords).size < 2 || isChordLegend(x, all)))).slice(0, 12).map((x) => { const l = loopOf(x.chords.slice(0, 64)); return { name: x.name, chords: l.loop, repeats: l.times }; })),
          chords: best.sheet.chords,
          ...(numerals ? { numerals } : {}),
          agreement: `${top.agree} of ${sources.length - 1} other sources agree on these chords`,
          ...(tabKey ? { checkedAgainstTab: tabKey.line } : {}),
          ...(strums.length ? { strumming: strums.map((x) => ({ part: x.part, pattern: x.pattern, bpm: x.bpm ?? null })) } : {}),
          // Chord sheets with no sung lines under the chords are instrumentals: piano pieces, film themes.
          instrumental,
          others: ranked.slice(1, 4).map((x) => ({ site: x.item.site, reliability: siteTrust(x.item.url).why, chords: x.item.chords.slice(0, 12), capo: x.item.sheet.capo ?? null })),
          note:
            'Chords are as written on the source, relative to its capo if it names one. Pass them exactly to show_song for a song to strum and sing, or to show_tab kind fingerstyle when instrumental is true or the user asked to fingerpick or play the notes; never write lyrics. Name the source site when you teach it.' +
            (confidence === 'high' ? '' : confidence === 'medium' ? ' Only one source backs these chords: say they are from that site and may differ from the recording.' : ' The source is unrated and no other agrees: say the chords are a best guess, and suggest checking against the recording.') +
            ' If sources disagree, say so. Name a progression only with the numerals given (they are worked out in the song\'s key); never recall or work out numerals yourself. The others are other sheets\' versions, each with its own capo: do not mix them into one set or call one simpler unless it has fewer different chords.' +
            (strums.length ? ' The sheet\'s transcriber wrote down the strumming (strumming): call show_song with sourceStrum true so the card plays it, and say it is the strumming from the sheet.' : '') +

            tabNote +
            pickedNote,
        };
      },
    }),

    web_lookup: tool({
      description:
        'Search the web for a fact you are not sure of: a song\'s tuning or tempo, who played on a record, a technique or style an artist is known for, gear, a music-history question. Returns titles, links and short snippets. Cite the site when you use it. Not for chord sheets (use find_song) and never to reproduce lyrics or full tabs.',
      inputSchema: z.object({ query: z.string().min(3).max(200) }),
      execute: async ({ query }) => {
        const found = await webSearch(query, { numResults: 5, timeoutMs: 20_000 });
        if (!found.ok) return { searched: false, reason: found.reason, note: 'Web search is not available right now. Answer from what you know, and say you could not check it.' };
        return { searched: true, results: found.hits.slice(0, 5).map((h) => ({ site: siteOf(h.url), title: h.title, url: h.url, snippet: (h.highlights?.join(' … ') ?? h.text ?? '').replace(/\s+/g, ' ').slice(0, 300) })) };
      },
    }),

    find_piece: tool({
      description:
        "Search the app's public-domain library (the Mutopia Project: over 2,000 complete classical, baroque, romantic and traditional pieces, each typeset by volunteers with a MIDI file) for whole pieces the user can learn note by note. The card lists what it finds with a Learn button that opens the piece in the Playground, arranged for the user's instrument. Only public-domain music is in it.",
      inputSchema: z.object({
        searches: z
          .array(z.string().min(2).max(60))
          .min(1)
          .max(3)
          .describe('One to three searches in plain words, each a composer surname and/or title words the way an English catalogue writes them ("Bach cello suite", "Beethoven Elise", "Carcassi"). Whole words match, so put spelling variants in separate searches ("Bach minuet", "Bach menuet").'),
        anyInstrument: z.boolean().optional().describe('Include pieces written for other instruments. Leave it out: when nothing is written for their instrument the app widens the search itself.'),
      }),
      execute: async ({ searches, anyInstrument }) => {
        const asked = JSON.stringify([searches.map((q) => q.trim().toLowerCase()).sort(), !!anyInstrument]);
        if (piecesFound) return { searched: true, repeated: true, note: 'The library search already found pieces and its card is in the chat. Do not search again: write your answer now from that result.' };
        if (askedPieces.has(asked)) return { searched: true, repeated: true, note: 'You already ran exactly this search and its card is in the chat. Do not search again: write your answer now from that result.' };
        askedPieces.add(asked);
        const own = LIBRARY_INSTRUMENT[ws.instrument] ?? '';
        const run = async (instrument: string) => {
          const pages = await Promise.all(searches.map((q) => searchLibrary(q, instrument).catch(() => null)));
          const seen = new Set<number>();
          const pieces: LibraryPiece[] = [];
          // One from each search in turn, so every search is represented near the top.
          for (let i = 0; pieces.length < 8 && pages.some((p) => p && i < p.pieces.length); i++)
            for (const p of pages) {
              const x = p?.pieces[i];
              if (x && !seen.has(x.id) && pieces.length < 8) {
                seen.add(x.id);
                pieces.push(x);
              }
            }
          return { pieces, reached: pages.some(Boolean), loose: pages.some((p) => !!p?.loose) };
        };
        let filter = anyInstrument ? '' : own;
        let got = await run(filter);
        let widened = false;
        if (!got.pieces.length && filter) {
          const wide = await run('');
          if (wide.pieces.length || wide.reached) {
            got = wide;
            widened = true;
            filter = '';
          }
        }
        if (!got.reached) return { searched: false, pieces: [], note: 'The library could not be reached just now. Say so plainly, and teach the piece another way (show_tab for a public-domain melody) or suggest trying again later.' };
        const name = instName();
        if (!got.pieces.length)
          return {
            searched: true,
            pieces: [],
            note: 'Nothing in the library matched those words. You may search once more with other words (the composer surname alone, the catalogue or opus number, another spelling or language of the title). If it is still missing, say only that the app’s library does not have it. Do not say why, and do not call the piece copyrighted or public domain: the app has not checked that.',
          };
        piecesFound = true;
        for (const p of got.pieces) listedPieces.push({ title: p.title, surname: surnameOf(p.composer) });
        return {
          searched: true,
          instrument: ws.instrument,
          writtenFor: filter || 'any instrument',
          widened,
          looser: got.loose,
          pieces: got.pieces.map((p) => ({ id: p.id, title: p.title, composer: p.composer, opus: p.opus, writtenFor: p.instrument, style: p.style, licence: p.licence, movements: p.movements })),
          note: `The card lists these with a Learn button that opens the whole piece in the Playground's "Learn a piece", arranged for ${name.toLowerCase()}: Watch, Play along, or Wait for me, which waits at each note until they play it, at any speed. Recommend one or two by title for their level and say why; describe a piece in words and never write out its notes or tab. Each piece listed is in the library even when its title words differ from the user's: match by composer and number (a set titled "24 Caprices for Solo Violin: 24" is Caprice No. 24), and never say a listed piece is missing. Nothing is open yet: the learner taps Learn on the card, so never say you opened it or that it is in the Playground now. This result gives no key, notes, strings or fingers, so say none of them about a piece (once it is open the card shows them); say only what this result lists (title, composer, what it was written for). ${ws.instrument === 'piano' ? 'On piano it lets them practise the right hand, the left hand or both: suggest each hand alone first, slowly, then hands together.' : `On the ${name.toLowerCase()} it shows which string each note is on, with the ${ws.instrument === 'violin' || ws.instrument === 'viola' || ws.instrument === 'cello' ? 'finger' : 'fret'}.`}${got.loose ? ' Some words of the search matched no title, so these came from a looser search: check each title and composer against what the user asked for before you recommend one.' : ''}${widened ? ` None is written for ${name.toLowerCase()}: these are for other instruments, and the app plays their tune on the ${name.toLowerCase()}. Say so.` : ''}`,
        };
      },
    }),

    show_song: tool({
      description:
        "For a specific song to strum or sing along with (not show_progression; for an instrumental piece such as a piano, classical, film or game theme, or when the user wants to fingerpick it or play its notes, use show_tab instead): put it in the chat as a song card: its sections and chords, arranged by the app for each level (Beginner: open triads with a capo that makes them easy; Intermediate: sevenths; Advanced and Expert: as written), with playable chord chips, a strumming groove to play along, and a link to drill the hardest change. Use the chords from find_song exactly. If you had no source, set fromMemory true. After calling it, teach: say which level's version suits the user, the one or two hard spots (call chord_changes for the hardest change), and the strumming feel; never write lyrics. On piano, bass, violin, viola or cello the card instead writes out that instrument's part for each level (piano hands, a bass line, a bowed line or double stops with string and finger), with no capo or strumming: teach that part from the facts it returns.",
      inputSchema: z.object({
        title: z.string().min(1).max(120),
        artist: z.string().max(80).optional(),
        key: z.string().max(8).optional(),
        capo: z.number().int().min(0).max(11).optional().describe('The capo the chords are written for, from the source'),
        bpm: z.number().int().min(40).max(240).optional(),
        groove: z.enum(grooveIds).optional().describe('A strumming groove that fits the song'),
        sourceStrum: z.boolean().optional().describe('True to use the strumming written on the source sheet (when find_song returned strumming) instead of a groove'),
        sections: z.array(z.object({ name: z.string().max(30), chords: z.array(z.string().min(1).max(24)).min(1).max(32), repeats: z.number().int().min(1).max(16).optional() })).min(1).max(12),
        sourceUrl: z.string().max(300).optional(),
        fromMemory: z.boolean().optional(),
      }),
      execute: async (song) => {
        const bad = [...new Set(song.sections.flatMap((x) => x.chords))].filter((c) => !parseChordSymbol(c));
        if (bad.length) return { error: `Unreadable chords: ${bad.join(', ')}. ${chordSymbolDoc}` };
        const arrangements = LEVELS.map((lv) => arrange(song.sections, lv as never, song.capo ?? 0, ws.instrument));
        // Piano, bass and the bowed strings get their own part for each level instead of strummed shapes.
        const asPart = needsPart(ws.instrument);
        const fromMemory = !songSource || song.fromMemory === true;
        const lv = (ws.practice?.level ?? 'beginner') as (typeof LEVELS)[number];
        // The key the song sounds in, worked out from the chords and the capo they are written for: the card
        // header says "sounds in", so a key the model gives for the shapes would be a semitone or more out.
        const key = soundingKey(song.sections.flatMap((x) => x.chords), song.capo, song.key) ?? null;
        const g = song.groove ? GROOVE_BY_ID.get(song.groove) : undefined;
        // The sheet's own strumming, only from the sheet the coach found (never a pattern the model wrote).
        const st = song.sourceStrum && sheetStrums && song.sourceUrl === sheetStrums.url ? sheetStrums.strums[0] : undefined;
        const fromSheet = st
          ? {
              id: 'from-sheet',
              name: `Strumming from the sheet${st.part ? ` (${st.part})` : ''}`,
              meter: st.pattern.length === st.perBeat * 3 ? '3/4' : '4/4',
              perBeat: st.perBeat,
              pattern: st.pattern,
              swing: 0,
              bpm: st.bpm ?? song.bpm ?? 90,
              how: `As the sheet's transcriber wrote it down: D is a down strum, U an up strum, - the hand keeps moving without hitting the strings.`,
            }
          : null;
        if (asPart) {
          const meterS = (g?.meter ?? '4/4').split('/').map(Number) as [number, number];
          // The chords as they sound (no capo), one bar each, the whole song in playing order (up to 96 bars).
          const played = arrangements[LEVELS.indexOf('expert')].sections.flatMap((x) => x.chords).slice(0, 96).map((chord) => ({ chord }));
          const parts = partsFromChords(played, song.title, song.bpm ?? 90, meterS);
          return {
            applied: true,
            arrangements,
            groove: null,
            parts,
            instrument: ws.instrument,
            key,
            facts: Object.fromEntries(PART_LEVELS.map((lv) => [lv, partFacts(parts[lv], ws.instrument, key && SHARP_KEY.test(key) ? 'sharps' : 'flats')])),
            // The chords the part plays, as they sound (no capo): the only chord names to use for this part.
            soundingChords: [...new Set(played.map((x) => x.chord))].slice(0, 16),
            // On bass, where each chord's root and fifth sit: the only strings and frets the coach may name.
            ...(ws.instrument.startsWith('bass') ? { bassPositions: [...new Set(played.map((x) => x.chord))].slice(0, 12).map((c) => { const ch = parseChordSymbol(c); return ch ? describeRootFifth(ch, currentTuning().strings) : null; }).filter(Boolean) } : {}),
            fromMemory,
            check: !fromMemory && songCheck && song.sourceUrl === songSource ? songCheck : null,
            yourLevel: lv,
            note: `The card shows the song as a ${instName().toLowerCase()} part for every level (worked out by the app from the chords, sounding pitch, no capo; ${ws.instrument === 'piano' ? 'the right hand plays the chords, not the sung melody' : 'it is an accompaniment of chord tones, not the sung melody'}), plays it, and opens it in the Playground${fromMemory ? '; it is marked as from memory and unchecked: say so' : ''}. Open by naming the song and its artist in plain words. Point the user to their level's version and say what it asks of them, using only the facts for that level. ${partTeaching()} Name chords only as soundingChords gives them (the part has no capo, so the chords on the source's capo are not what it plays). Do not list the sections or chords again, never write lyrics, and never give guitar chord shapes or a capo.`,
          };
        }
        // Every change between neighbouring chords at the user's level, with how the fingers move, so the
        // coach describes a change from the shapes the card shows rather than from another instrument's.
        const played = arrangements[LEVELS.indexOf(lv)]?.sections.flatMap((x) => x.chords) ?? [];
        const pairs = [...new Set(played.map((c, n) => (n && c !== played[n - 1] ? `${played[n - 1]}|${c}` : '')).filter(Boolean))].slice(0, 8);
        const changes = pairs
          .map((p) => p.split('|').map((c) => parseChordSymbol(c)))
          .filter((p): p is [NonNullable<ReturnType<typeof parseChordSymbol>>, NonNullable<ReturnType<typeof parseChordSymbol>>] => !!p[0] && !!p[1] && p[0].symbol !== p[1].symbol)
          .map(([a, b]) => { const f = changeFacts(a, b); return { pair: f.pair, moves: f.moves, sharedFretted: f.sharedFretted }; });
        return {
          applied: true,
          key,
          changes,
          arrangements,
          groove: fromSheet ?? (g ? { id: g.id, name: groovePlayed(g, ws.instrument).name, meter: g.meter, perBeat: g.perBeat, pattern: g.pattern, swing: g.swing ?? 0, bpm: song.bpm ?? Math.round((g.bpm[0] + g.bpm[1]) / 2), how: groovePlayed(g, ws.instrument).how } : null),
          fromMemory,
          // From the lookup itself (not the model): which kind of site, and how many others agree.
          check: !fromMemory && songCheck && song.sourceUrl === songSource ? songCheck : null,
          yourLevel: lv,
          note: `The card shows every level${fromMemory ? ', marked as from memory and unchecked: say so' : ''}, and every chord chip shows and plays its shape. Write NO fret numbers in this answer: name chords only, and say "tap a chord on the card to see its shape". Open by naming the song and its artist in plain words (for example "Here is ${song.title}${song.artist ? ` by ${song.artist}` : ''}"). Point the user to their level, name the hardest change, and do not list the sections or chords again. To say how a change feels, use only that pair's moves and sharedFretted in changes (fingers, not frets); never describe a shape or a finger from memory or from another instrument.`,
        };
      },
      // The card needs every level's notes; the model needs only the facts.
      toModelOutput: ({ output }) => {
        if (output && typeof output === 'object' && 'parts' in output) {
          const { parts: _p, arrangements: _a, ...facts } = output as Record<string, unknown>;
          return { type: 'json', value: facts as never };
        }
        return { type: 'json', value: output as never };
      },
    }),

    show_tab: tool({
      description:
        "Put playable tab in the chat as a tab card: every note on the strings, picking-hand fingers (p i m a), chord names over the bars, playback at any speed with a loop. The app works out every fret; never write tab or frets yourself. Kinds: " +
        "fingerstyle: an accompaniment the app builds from chords and a picking pattern, arranged for the level (beginners get simpler chords and a capo). Works for ANY song or piece, because chords are not protected and the pattern is the app's own. " +
        "melody or chord-melody: notes you give as scientific pitch (C4 is middle C; guitar sounds an octave below written music, so its range is E2 to about E5 and a melody usually sits between E3 and E5), placed on the strings by the app; chord-melody adds each chord's bass under the melody. Only for music in the public domain (Chopin, Bach, Beethoven, Tárrega, traditional and folk tunes), an exercise you compose, or notes the user gave you. Never write the melody of a copyrighted work (modern pop, film and game music, most 20th-century songs and standards): give the fingerstyle accompaniment and say the melody is in the licensed sheet music, or that the user can paste a tab they have. " +
        "pasted: tab the user pasted into the chat, or the tab on a page the user linked (the app loads the link from their message), read as written. " +
        "Teach a long piece in phrases: one card per section of 4 to 8 bars, starting with the part that is most recognisable or easiest. " +
        "On piano, violin, viola or cello every kind becomes that instrument's part (two hands with falling notes on piano; the line with string and finger on bowed strings, with the app playing the chords on piano), and on bass a fingerstyle request becomes a bass line: write melodies at concert pitch (C4 is middle C) and the app moves them into the instrument's range.",
      inputSchema: z.object({
        title: z.string().min(1).max(120),
        composer: z.string().max(80).optional(),
        section: z.string().max(40).optional().describe('Which part this card covers, e.g. "Theme, bars 1-8"'),
        kind: z.enum(['fingerstyle', 'melody', 'chord-melody', 'pasted']),
        source: z.enum(['public-domain', 'traditional', 'composed-exercise', 'user-supplied', 'chords-only']).optional().describe('Where the notes come from: chords-only for fingerstyle, user-supplied for pasted or linked tab. Required for melody and chord-melody.'),
        composerDied: z.number().int().min(1000).max(2100).optional().describe('For source public-domain: the year the composer died, not the year of the song. Required; works stay protected for 70 years after it. Give it only from a known fact about the composer or from find_piece; a song from the twentieth century is protected, so give its chords, not a written melody.'),
        level: z.enum(levelIds).describe('The user\'s level (practice.level in the workspace) unless they asked for another: a hard tab stays at their level, and the card then offers its easier version.'),
        bpm: z.number().int().min(30).max(220),
        meter: z.enum(['4/4', '3/4', '6/8', '12/8']).optional(),
        key: z.string().max(8).optional(),
        chords: listOf(z.array(chordBeats).max(160)).optional().describe('One per bar unless beats says otherwise'),
        pattern: z.enum(patternIds).optional().describe('Picking pattern for fingerstyle'),
        wholeSong: z.boolean().optional().describe('Fingerstyle: arrange the whole song from the sections find_song just found (no need to repeat them); the card splits it into chapters the user plays one at a time'),
        sections: listOf(z.array(z.object({ name: z.string().min(1).max(40), chords: listOf(z.array(chordName).min(1).max(64)).describe('One per bar'), repeats: z.number().int().min(1).max(16).optional() })).max(16)).optional().describe('Fingerstyle: the whole song as sections in playing order, when find_song found none (otherwise use wholeSong)'),
        notes: z.string().max(1200).optional().describe('The melody for kind melody or chord-melody, as pitch:beats tokens separated by spaces, e.g. "Bb4:1 G5:3 F5:0.5 G5:0.5 r:1" (r is a rest; beats default to 1)'),
        pasted: z.string().max(16000).optional().describe('The tab exactly as the user pasted it. For kind pasted you may leave it out: the app then reads the tab from the user\'s latest message, which is faster for long tabs.'),
        fromMemory: z.boolean().optional().describe('True when the chords or notes come from your memory, not a source'),
        url: z.string().max(500).optional().describe('Kind pasted: the tab page the user linked in their message. You may leave it out: the app finds the link in their latest message.'),
      }),
      execute: async (x, opts) => {
        // Piano and the bowed strings get their own part at the end; tab is read and arranged on guitar first.
        const asPart = needsPart(ws.instrument);
        const nativeTab = hasStrings(ws.instrument) && (!asPart || ws.instrument === 'bass4' || ws.instrument === 'bass5');
        let t = nativeTab ? openTuning(ws.instrument, ws.tuning) : getTuning('guitar', 'standard');
        // Missing source: what the kind implies. A melody without one is treated as not free to write.
        if (!x.source) x = { ...x, source: x.kind === 'pasted' ? 'user-supplied' : 'chords-only' };
        // A long tab is read from the user's own message rather than copied through the model.
        // A tab in the user's latest message is what they want to learn: the card plays it as written,
        // never notes the model made up instead.
        if (x.kind !== 'pasted' && !x.pasted?.trim() && looksLikeTab(lastUserText(opts?.messages))) x = { ...x, kind: 'pasted', source: 'user-supplied', notes: undefined };
        // A tab page the user linked is read and played as written. Only a link in the user's own message is
        // loaded, so the model cannot send the server to an address of its choosing.
        const said = lastUserText(opts?.messages);
        // A tab the app's own search found this answer counts like a link the user gave.
        // Matched by the song id, so a link the model retyped with the slug's words in another order still counts.
        const offered = x.url ? foundTabs.find((t) => t.url === x.url || (songsterrIdOf(t.url) !== null && songsterrIdOf(t.url) === songsterrIdOf(x.url!)))?.url ?? null : null;
        const link = offered ?? tabLinkIn(said);
        let from: { site: string; url: string; title?: string; artist?: string; arranger?: string } | null = null;
        let tabCheck: { right: boolean; texture: string; label: string; bars: number; maxFret: number; excerpt: boolean } | null = null;
        // A page that gives notes already placed (Songsterr) needs no reading of text.
        let ready: { tab: Tab; capo: number; bpm?: number; tuning?: number[] } | null = null;
        // Set when the tab text was read from a page the user (or the app's own search) gave.
        let fromPage = false;
        if (x.url && !offered && !said.includes(x.url))
          return { error: foundTabs.length ? `That link is not one find_song returned. Use a guitarTabs url exactly as given: ${foundTabs.map((t) => t.url).join(', ')}.` : 'Only a link the user gave in their message can be read. Ask them for the tab page, or for the tab itself.' };
        if (link && !x.pasted?.trim() && !looksLikeTab(said)) {
          const fingerAsk = FINGERPICK.test(userSaid(lastUserTurn(opts?.messages)));
          const page = (offered && checkedPages.get(offered)) || (await loadTabPage(link, { timeoutMs: 12_000, preferAcoustic: fingerAsk || x.kind !== 'pasted', ...(ws.instrument === 'bass4' || ws.instrument === 'bass5' ? { strings: currentTuning().strings.length } : {}) }));
          if (!page.ok) return { error: `Could not read the tab at ${siteOf(link)}: ${page.reason} Tell the user plainly; offer to read a tab they paste, or to build an accompaniment from the chords.` };
          const known = [x.title, ...soughtTitles];
          // A tab the search found must be the song asked for; a link the user gave is theirs to choose.
          if (offered && page.title && !namesSong({ title: page.title, artist: page.artist }, known)) {
            const next = foundTabs.find((t) => t.url !== offered);
            return { error: `That tab turned out to be another song ("${page.title}" by ${page.artist ?? 'unknown'}).${next ? ` Load the next guitarTabs entry (${next.url}) instead.` : ' Say no tab of this song was found and build a fingerstyle accompaniment from the chords.'}` };
          }
          // A tab the search found keeps the credit it was offered under (worked out from Songsterr's listing);
          // a link the user gave is credited from its page.
          const found = offered ? foundTabs.find((t) => t.url === offered) : undefined;
          const credit = found ? { title: found.title, artist: found.artist, arranger: found.arranger } : page.title ? creditOf({ title: page.title, artist: page.artist }, known, soughtArtist) : null;
          from = { site: page.site, url: page.url, title: credit?.title ?? page.title, artist: credit?.artist || page.artist, ...(credit?.arranger ? { arranger: credit.arranger } : {}) };
          if (page.tab) {
            const c = analyseTab(page.tab);
            tabCheck = { right: !page.title || namesSong({ title: page.title, artist: page.artist }, known), texture: c.texture, label: TEXTURE_LABEL[c.texture], bars: c.bars, maxFret: c.maxFret, excerpt: c.excerpt };
          }
          if (page.tab) ready = { tab: page.tab, capo: page.capo ?? 0, bpm: page.bpm, tuning: page.tuning };
          fromPage = true;
          x = { ...x, kind: 'pasted', source: 'user-supplied', notes: undefined, pasted: page.text ?? '(notes from the page)', ...(page.bpm ? { bpm: Math.max(30, Math.min(220, page.bpm)) } : {}) };
        }
        if (x.kind === 'pasted' && !x.pasted?.trim()) x = { ...x, pasted: said };
        // A pasted tab must really be the user's: its fret lines appear in what they wrote. Otherwise the
        // model could write a song's tab from memory (copyrighted music, unchecked) and pass it off as theirs.
        if (!ready && !fromPage && x.pasted?.trim() && !tabFromUser(x.pasted, userSaid(opts?.messages)))
          return { error: `That tab is not one the user gave. A tab can only come from a tab the user pasted, a link they gave, or a guitarTabs url find_song returned${foundTabs.length ? ` (${foundTabs.map((f) => f.url).join(', ')}): call show_tab with kind pasted and that url` : ''}. Never write a tab, riff or melody of a song yourself; otherwise build a fingerstyle accompaniment from the chords.` };
        const meter = (x.meter ?? '4/4').split('/').map(Number) as [number, number];
        const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
        // Tab convention: the top string is lower case when it shares the low string's name (E ... e).
        const names = t.strings.map((m, i, all) => { const l = noteLabel(noteFromPc(mod12(m), 'sharps')); return i === all.length - 1 && mod12(m) === mod12(all[0]) ? l.toLowerCase() : l; });
        let tab: Tab | { error: string };
        let capo = 0;
        let chordsShown: string[] = [];
        const notes: string[] = [];
        let shapes: Array<{ chord: string; frets: string; position: string }> = [];
        let spelled: string[] = [];
        // A whole song (or a long pasted piece) may carry more notes than one short phrase.
        let long = false;
        // A piece find_piece listed is taught from its card: no melody is written here for its composer, with or without notes.
        if ((x.kind === 'melody' || x.kind === 'chord-melody') && x.composer && piecesFound) {
          const listed = listedPieces.find((p) => p.surname && p.surname === surnameOf(x.composer!));
          if (listed) return { error: `find_piece already lists "${listed.title}" in the library: its card shows its notes, strings and fingers once it is open. Do not write its notes or call show_tab for it; teach the passage's general technique in words, marked as general, and say the card shows the notes.` };
        }
        // A melody is written only for music the user may have: public domain, traditional, an exercise, or their own.
        // Otherwise, given chords, the card becomes an accompaniment rather than a dead end.
        // The source has to be believable: an exercise or a traditional tune has no named composer, and
        // "user-supplied" means the notes are in the user's own message.
        const userText = lastUserText(opts?.messages);
        const claimsOwn = x.source === 'user-supplied' && (userText.match(/\b[A-G][#b]?\d\b/g) ?? []).length < 4 && !/\|[-\d]{4}/.test(userText);
        const claimsFree = (x.source === 'composed-exercise' || x.source === 'traditional') && !!x.composer?.trim() && !/^(trad|traditional|anon|anonymous|folk)/i.test(x.composer.trim());
        if ((x.kind === 'melody' || x.kind === 'chord-melody') && (claimsOwn || claimsFree)) x = { ...x, source: 'chords-only' };
        if ((x.kind === 'melody' || x.kind === 'chord-melody') && (x.source === 'chords-only' || (!x.notes?.trim() && x.source !== 'public-domain'))) {
          if (!x.chords?.length) return { error: 'No melody can be written for this piece (it is not in the public domain). Give its chords with kind fingerstyle, and say the melody is in the licensed sheet music.' };
          x = { ...x, kind: 'fingerstyle', source: 'chords-only', notes: undefined };
          notes.push('An accompaniment from the chords; the melody of this piece is in its licensed sheet music.');
        }
        // Tab the user pasted is read as written, whatever kind was asked for.
        if (x.kind === 'pasted' || (x.pasted && !x.notes?.trim())) {
          if (!x.pasted) return { error: 'Put the tab the user pasted in pasted.' };
          tab = ready ? ready.tab : readAsciiTab(x.pasted.slice(0, 60_000), t, beatsPerBar);
          // A guitar tab pasted on another instrument: read it as guitar, then arrange it for theirs.
          if ('error' in tab && !ready && hasStrings(ws.instrument) && t.strings.length !== 6) {
            const g6 = readAsciiTab(x.pasted.slice(0, 60_000), getTuning('guitar', 'standard'), beatsPerBar);
            if (!('error' in g6)) {
              tab = g6;
              t = getTuning('guitar', 'standard');
            }
          }
          // A guitar tab for someone on ukulele or bass: the melody (ukulele) or the bass notes (bass), placed on
          // their own strings, so the card never shows six guitar strings to a four-string player.
          const fromGuitar = nativeTab && !('error' in tab) && (t.strings.length !== currentTuning().strings.length || (!!ready?.tuning && ready.tuning.length !== currentTuning().strings.length));
          if (fromGuitar && !('error' in tab)) {
            const own = currentTuning();
            const low = ws.instrument === 'bass4' || ws.instrument === 'bass5';
            const lift = ready?.capo ?? 0;
            // A bass sounds an octave below the guitar it plays with: a guitar tab's bass notes go down an octave when the lowest of them still fits the bass, so the line sits near the nut instead of up at fret 7 to 12.
            const lowest = Math.min(...tab.events.flatMap((e) => e.notes.map((n) => n.midi + lift)));
            const drop = low && lowest - 12 >= Math.min(...own.strings) ? 12 : 0;
            const line: MelodyNote[] = [];
            let at = 0;
            for (const e of [...tab.events].sort((a, b) => a.at - b.at)) {
              if (e.at < at - 1e-6 || !e.notes.length) continue;
              if (e.at > at + 1e-6) line.push({ pitch: 'rest', beats: e.at - at });
              const m = (low ? Math.min(...e.notes.map((n) => n.midi)) : Math.max(...e.notes.map((n) => n.midi))) + lift - drop;
              line.push({ pitch: `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][mod12(m)]}${Math.floor(m / 12) - 1}`, beats: e.dur });
              at = e.at + e.dur;
            }
            const placed = melodyTab(line, own, { meter, maxFret: 12 });
            if (!('error' in placed)) {
              tab = placed;
              t = own;
              ready = ready ? { ...ready, capo: 0, tuning: undefined } : null;
              notes.push(low ? `The bass notes of a guitar tab, placed on the bass${drop ? ', an octave lower than the guitar plays them, which is where a bass sits' : ''}.` : `The melody (top line) of a guitar tab, placed on the ${INSTRUMENTS.find((i) => i.id === ws.instrument)?.name.toLowerCase() ?? 'instrument'}.`);
            }
          }
          if (ready?.capo) {
            capo = ready.capo;
            notes.push(`Capo on fret ${capo}, as the tab is written: the frets are counted from the capo.`);
          }
          if (ready?.tuning && ready.tuning.slice().reverse().some((m, i) => m !== t.strings[i])) notes.push('This tab is written for a different tuning from the one selected here, so some notes may sound different: check the tuning on the page.');
          if (!('error' in tab)) {
            spelled = barChords(tab);
            tab = teachable(tab, t.strings.length);
          }
        } else if (x.kind === 'fingerstyle') {
          // The song's parts: the sections find_song read, the sections given, or one phrase of chords.
          const parts: Array<{ name: string; chords: Array<{ chord: string; beats?: number }>; repeats?: number }> =
            x.sections?.length ? x.sections.map((p) => ({ name: p.name, chords: p.chords.map((chord) => ({ chord })), repeats: p.repeats }))
            // The whole song is the default once find_song has read its sections: never one short phrase of it.
            // The sheet's chords are shapes under its capo: the part is built from the chords as they sound.
            : (x.wholeSong || (foundSections?.length ?? 0) > 1) && foundSections?.length ? foundSections.map((p) => ({ name: p.name, chords: soundingChordsOf(p.chords, foundCapo).map((chord) => ({ chord })), repeats: p.repeats }))
            : x.chords?.length ? [{ name: x.section ?? 'Phrase', chords: x.chords }]
            : [];
          if (!parts.length) return { error: x.wholeSong ? 'No sections to arrange: call find_song first, or give sections (name and chords, one per bar).' : 'Fingerstyle needs chords (one per bar unless beats says otherwise), or wholeSong after find_song.' };
          x = { ...x, chords: parts.flatMap((p) => p.chords) };
          const bad = x.chords!.map((c) => c.chord).filter((c) => !parseChordSymbol(c));
          if (bad.length) return { error: `Unreadable chords: ${[...new Set(bad)].join(', ')}. ${chordSymbolDoc}` };
          const lv = x.level as 'beginner' | 'intermediate' | 'advanced' | 'expert';
          let symbols = x.chords!.map((c) => (lv === 'beginner' || lv === 'intermediate' ? simplifyChord(parseChordSymbol(c.chord)!, lv) : parseChordSymbol(c.chord)!.symbol));
          if (symbols.some((s, i) => s !== parseChordSymbol(x.chords![i].chord)!.symbol)) notes.push('Some chords are simplified for this level; they still fit.');
          if ((lv === 'beginner' || lv === 'intermediate') && usesCapo(nativeTab ? ws.instrument : 'none')) {
            const best = bestCapo([...new Set(symbols)], lv === 'beginner' ? 7 : 5, ws.instrument);
            if (best.capo > 0) {
              capo = best.capo;
              const sounding = symbols;
              symbols = symbols.map((s) => shapeUnderCapo(s, capo));
              // Say what each shape sounds as, so nobody has to work out the capo maths (and get it wrong).
              const pairs = [...new Map(symbols.map((s, i) => [s, sounding[i]])).entries()].slice(0, 4).map(([shape, real]) => `the ${shape} shape sounds as ${real}`);
              notes.push(`Capo on fret ${capo}, so the song stays in its original key: ${pairs.join(', ')}.`);
            }
          }
          const pattern = x.pattern && FINGER_PATTERNS[x.pattern].meters.includes(x.meter ?? '4/4') ? x.pattern : meter[0] === 3 ? 'waltz-arpeggio' : meter[0] === 12 || meter[0] === 6 ? 'nocturne-broad' : lv === 'beginner' ? 'pima-arpeggio' : lv === 'intermediate' ? 'travis' : 'flowing-sixteenths';
          chordsShown = [...new Set(symbols)];
          let k = 0;
          const arranged = parts.map((p) => ({ ...p, chords: p.chords.map((c) => ({ chord: symbols[k++], beats: c.beats })) }));
          let fs = fingerstyleSong(arranged, pattern, t, meter, lv === 'advanced' || lv === 'expert' ? 'neck' : 'open', { simplify: lv === 'beginner' });
          long = parts.length > 1 || !!x.wholeSong || !!x.sections?.length;
          // A very long song at a busy pattern would overflow one card: keep whole chapters (or whole bars) from the start.
          if (!fs.sections && fs.events.length > MAX_SONG_EVENTS) {
            const lastBar = fs.events[MAX_SONG_EVENTS].bar - 1;
            notes.push(`This card holds the first ${lastBar + 1} of ${fs.bars} bars; ask for the rest when these feel easy.`);
            fs = { ...fs, events: fs.events.filter((e) => e.bar <= lastBar), bars: lastBar + 1 };
          }
          if (fs.sections && fs.events.length > MAX_SONG_EVENTS) {
            const secs = fs.sections;
            let keep = secs.length;
            while (keep > 1 && fs.events.filter((e) => e.bar <= secs[keep - 1].to).length > MAX_SONG_EVENTS) keep--;
            const last = secs[keep - 1].to;
            fs = { ...fs, events: fs.events.filter((e) => e.bar <= last), bars: last + 1, sections: secs.slice(0, keep) };
            notes.push(`This card holds the first ${keep} of ${secs.length} chapters (${secs.slice(keep).map((c) => c.name).join(', ')} next); ask for the rest when these feel easy.`);
          }
          if (fs.sections) notes.push(`The whole song in ${fs.sections.length} chapters; pick one to play it on its own.`);
          shapes = fs.shapes;
          notes.push(...fs.changes);
          const { shapes: _s, changes: _c, ...plain } = fs;
          tab = plain;
          (tab as Tab & { pattern?: string }).pattern = pattern;
        } else {
          if (!x.notes?.trim()) return { error: `kind ${x.kind} needs the melody in notes, e.g. notes: "Bb4:1 G5:3 F5:0.5 G5:0.5". Write one phrase (4 to 8 bars) you know, with fromMemory true. If find_piece listed this piece, do not write its notes: its card shows them once it is open.` };
          const melody = readNotes(x.notes);
          if ('error' in melody) return { error: melody.error };
          if (melody.length > 96) return { error: 'Too many notes for one card: give one phrase of 4 to 8 bars.' };
          if (x.source === 'chords-only') return { error: 'A melody needs its source: public-domain, traditional, composed-exercise or user-supplied. For a copyrighted work, use kind fingerstyle instead.' };
          // The strictest common term is the composer's life plus 70 years.
          const lastProtected = new Date().getFullYear() - 71;
          if (x.source === 'public-domain' && !x.composerDied) return { error: 'For a public-domain melody, give composerDied (the year the composer died). If the composer is alive or died after ' + lastProtected + ', the melody is protected: use kind fingerstyle from the chords.' };
          if (x.source === 'public-domain' && x.composerDied! > lastProtected) return { error: `Not in the public domain: the composer died in ${x.composerDied}, and the melody stays protected until 70 years after that. Use kind fingerstyle from the chords, and tell the user the melody is in the licensed sheet music.` };
          if (x.kind === 'chord-melody') {
            const bad = (x.chords ?? []).map((c) => c.chord).filter((c) => !parseChordSymbol(c));
            if (bad.length) return { error: `Unreadable chords: ${[...new Set(bad)].join(', ')}. ${chordSymbolDoc}` };
          }
          tab = melodyTab(melody, t, { meter, chords: x.kind === 'chord-melody' ? x.chords : undefined, maxFret: x.level === 'beginner' ? 7 : x.level === 'intermediate' ? 12 : 15 });
          chordsShown = (x.chords ?? []).map((c) => parseChordSymbol(c.chord)?.symbol ?? c.chord);
        }
        if ('error' in tab) return { error: tab.error };
        if (tab.moved) notes.push(tab.moved);
        if (tab.events.length > (x.kind === 'pasted' || long || tab.sections ? MAX_SONG_EVENTS : 400)) return { error: 'Too long for one card: split the piece into phrases of 4 to 8 bars.' };
        // Played pitches include the capo; frets on the card stay relative to it.
        if (capo) for (const e of tab.events) for (const nn of e.notes) nn.midi += capo;
        const pattern = (tab as Tab & { pattern?: string }).pattern;
        const pat = pattern ? FINGER_PATTERNS[pattern] : undefined;
        const fromMemory = x.kind !== 'pasted' && (x.fromMemory === true || (x.kind === 'fingerstyle' && !songSource));
        // Piano and bowed strings (and a bass line from chords) get the part for their instrument, not guitar tab.
        // Bass players keep tab for melodies and pasted bass tab, which is how bass is written.
        if (asPart && (!nativeTab || x.kind === 'fingerstyle')) {
          const bpm = x.bpm;
          let parts: Record<PartLevel, Score>;
          if (x.kind === 'fingerstyle') parts = partsFromChords(x.chords ?? [], x.title, bpm, meter);
          else {
            // The line to play: every note for piano (split into hands at middle C), the top line for strings.
            const events = [...tab.events].sort((a, b) => a.at - b.at);
            if (ws.instrument === 'piano' && x.kind === 'pasted') {
              const score: Score = {
                title: x.title,
                bpm,
                meter,
                tracks: [
                  { id: 0, name: 'Right hand', voice: 'piano', instrument: 'piano', tuning: 'standard' },
                  { id: 1, name: 'Left hand', voice: 'piano', instrument: 'piano', tuning: 'standard' },
                ],
                notes: events.flatMap((e) => e.notes.map((n) => ({ midi: n.midi + 12, start: e.at, dur: e.dur, track: n.midi + 12 >= 60 ? 0 : 1 }))),
              };
              parts = Object.fromEntries(PART_LEVELS.map((lv) => [lv, score])) as Record<PartLevel, Score>;
              notes.push('Read from a guitar tab and moved up an octave to where it sounds on piano; notes from middle C up are the right hand, below it the left.');
            } else {
              const line: Array<{ midi: number | null; beats: number }> = [];
              let at = 0;
              for (const e of events) {
                if (e.at < at - 1e-6) continue;
                if (e.at > at + 1e-6) line.push({ midi: null, beats: e.at - at });
                line.push({ midi: Math.max(...e.notes.map((n) => n.midi)), beats: e.dur });
                at = e.at + e.dur;
              }
              const made = PART_LEVELS.map((lv) => [lv, melodyPart(line, x.kind === 'chord-melody' || x.kind === 'melody' ? x.chords : undefined, ws.instrument, lv, { title: x.title, bpm, meter, tuning: ws.tuning })] as const);
              const bad = made.find(([, p]) => 'error' in p);
              if (bad) return { error: (bad[1] as { error: string }).error };
              parts = Object.fromEntries(made) as Record<PartLevel, Score>;
              if (x.kind === 'pasted') notes.push(`The top line of the tab (the melody), moved by octaves into the ${instName().toLowerCase()}'s range.`);
            }
          }
          const lvl = x.level as PartLevel;
          return {
            applied: true,
            kind: x.kind,
            bpm,
            source: x.source,
            parts,
            instrument: ws.instrument,
            level: lvl,
            chords: chordsShown,
            // On the instruments without a capo, the chords as they sound: the only chord names to use for the part.
            ...(needsPart(ws.instrument) && chordsShown ? { soundingChords: chordsShown } : {}),
            notes: notes.filter((n) => !/capo|thumb|p i m a|picking/i.test(n)),
            facts: partFacts(parts[lvl], ws.instrument, [...(chordsShown ?? []), ...spelled].some((c) => /[#♯]/.test(c)) ? 'sharps' : 'flats'),
            fromMemory,
            ...(from ? { from } : {}),
            note: `The card shows this as a ${instName().toLowerCase()} part (worked out by the app; every level is on the card), with ${ws.instrument === 'piano' ? 'falling notes onto a keyboard' : 'each note\'s string and finger on the fingerboard'}, playback at any speed, and a button to open it in the Playground. Your first sentence names the piece and its composer or artist in plain words. Use only the facts given for what each hand or string plays. ${partTeaching()} Do NOT write tab, fret numbers or note lists in your answer: the card shows every note.${x.kind === 'fingerstyle' && x.source === 'chords-only' ? ' This part is built from the chords: say the melody itself is in the licensed sheet music.' : ''}${fromMemory ? ' Say the chords or notes are from memory and unchecked.' : ''}${from ? ` It was read from the guitar tab on ${from.site}${from.arranger ? `, which ${from.arranger} arranged for guitar` : ''}: the card plays its notes on the ${instName().toLowerCase()} by moving them into range, so call it a guitar tab played on the ${instName().toLowerCase()}, never an arrangement made for the ${instName().toLowerCase()}.` : ''}`,
          };
        }
        // The fret ceiling is the card's own: a tab placed on another instrument can reach other frets than the guitar page it came from.
        if (tabCheck) tabCheck = { ...tabCheck, maxFret: tab.maxFret };
        return {
          applied: true,
          kind: x.kind,
          bpm: x.bpm,
          source: x.source,
          tab,
          capo,
          chords: chordsShown,
          strings: names,
          text: tabText(tab, t, names),
          pattern: pat ? { id: pattern, name: pat.name, how: pat.how } : null,
          notes,
          fromMemory,
          ...(shapes.length ? { positions: shapes.map((p) => `${p.chord}: ${p.position === 'open position' ? 'open position' : `up the neck, index near ${p.position}`} (the card draws the shape)`) } : {}),
          ...(from ? { from } : {}),
          ...(tabCheck ? { tabCheck } : {}),
          // A chords-only card can still offer the real tab the search found, one tap away.
          ...(x.kind === 'fingerstyle' && x.source === 'chords-only' && foundTabs[0] ? { tabOffer: { title: foundTabs[0].title, artist: foundTabs[0].artist, url: foundTabs[0].url } } : {}),
          ...(spelled.some(Boolean) && !tab.sections ? { barChords: spelled.map((c, i) => `bar ${i + 1}: ${c || 'single notes'}`) } : {}),
          lesson: lessonFacts(tab, names, { picking: ws.instrument === 'guitar', spelling: [...(chordsShown ?? []), ...spelled].some((c) => /[#♯]/.test(c)) ? 'sharps' : 'flats' }),
          note: (tabCheck ? `The app checked this tab: ${tabCheck.label}, ${tabCheck.bars} bars, up to fret ${tabCheck.maxFret}${tabCheck.excerpt ? ', an excerpt rather than the whole piece' : ''}. Say who it is by${from?.arranger ? ' and who arranged it' : ''} in one clause${tabCheck.texture !== 'fingerstyle' && FINGERPICK.test(userSaid(lastUserTurn(opts?.messages))) ? `, and say plainly it is ${tabCheck.label}, not a fingerstyle arrangement` : ''}. ` : '') + `The tab card is in the chat and plays at any speed. It has ${tab.bars} bars${tab.sections ? ` in ${tab.sections.length} chapters (${tab.sections.map((c) => c.name).join(', ')}); the user picks a chapter on the card and plays it on its own. Teach it chapter by chapter from lesson.chapters (the easiest or most recognisable first): for the chapter you start with, ${ws.instrument === 'guitar' ? 'say what the thumb plays and what i, m and a play in its opening bars (from its opening facts), the chord shapes the left hand holds, and its hardest bar; use only those facts for what the thumb and fingers play' : 'say how its opening bars go (from its opening facts, which list each note with its string and fret in the order played) and its hardest bar; use only those facts for any note, string or fret'}` : `; teach them in the lesson's sections, using only the facts in lesson (perBar, hardestBar) for ${ws.instrument === 'guitar' ? 'what the thumb and fingers play' : 'any note, string or fret (perBar lists each bar\'s notes in the order played)'}`}. Do NOT write the tab, frets, note lists or chord shapes (nothing like x-0-2-2-1-0 or "fret 5 position (0-2-0-...)") in your answer: the card draws every shape, so name the chord and where the hand sits. Teach it: ${x.kind === 'fingerstyle' ? 'how the picking pattern feels (thumb on the bass, which fingers on which strings), ' : ''}the hardest spot and how to practise it slowly, and what to do next (the next phrase, or the next level's version). Describe only what this result shows (positions, barChords, the pattern); never guess which strings or frets a note is on. Name only the card's own controls: its numbered practice steps (call them "the steps on the card" and never list or rename them; they differ by instrument), Play, the Tempo slider, Count-in, Click, Speed trainer, Show on neck, tapping a bar number to loop it, and the Easier or As written version; it has no Wait for me or Play along mode (those are in the Playground's Learn a piece).${x.kind === 'fingerstyle' && x.source === 'chords-only' ? ' This is an accompaniment from the chords: say the melody itself is in the licensed sheet music, or the user can paste a tab they have and you will make it playable.' : ''}${fromMemory ? ' Say the chords or notes are from memory and unchecked.' : ''}${from ? ` The tab is the one on ${from.site}${from.title ? ` ("${from.title}"${from.artist ? ` by ${from.artist}` : ''})` : ''}, ${offered ? 'a tab the app found for this song (one player\'s arrangement, not the only one)' : 'the page the user linked'}, played as written with its own rhythm. Your first sentence names the song and its artist in plain words, as the user would say them (for example "Here is ${x.title}${x.composer ? ` by ${x.composer}` : ''}"), before any arrangement or site; then say the tab is from that site.${x.level === 'advanced' || x.level === 'expert' ? ' For this player also teach what makes it sound right in the piece\'s own style, from the bar chords and the lesson facts: for a ballad, pop or classical piece, voicing the melody over the bass, rest strokes, dynamics and letting notes ring. Use jazz terms (ii–V, guide tones, shell voicings) only for a jazz standard or when the user asked for jazz, and never call a progression a ii–V unless its bar chords are one.' : ''} If that is a different song or arrangement from the one they asked about earlier, say so.` : ''}${tab.maxFret > 7 && x.level === 'beginner' ? ' It goes past fret 7: say where the hand moves.' : ''}${x.kind === 'pasted' ? (x.level === 'beginner' ? ' The card starts on an Easier version of this tab (the melody, with the bass only on the main beats; the inner notes of each chord left out) and has an As written button: say so, and suggest moving to As written once the easier one feels steady.' : ' The card also has an Easier version (melody and bass only) for a hard passage: mention it once.') : ''}${from && ws.instrument !== 'guitar' ? ` These are the notes of a guitar tab${from.arranger ? ` (${from.arranger} arranged it for guitar)` : ''}, moved into the ${instName().toLowerCase()}'s range by the app: call it a guitar tab played on the ${instName().toLowerCase()}, never an arrangement or a bass line made for the ${instName().toLowerCase()}.` : ''}`,
        };
      },
      // The card needs every note; the model needs only the facts, which keeps a long tab cheap.
      toModelOutput: ({ output }) => {
        if (output && typeof output === 'object' && 'parts' in output) {
          const { parts: _p, ...facts } = output as Record<string, unknown>;
          return { type: 'json', value: facts as never };
        }
        if (!output || typeof output !== 'object' || !('tab' in output)) return { type: 'json', value: output as never };
        const { tab: _t, text: _x, ...facts } = output as Record<string, unknown>;
        return { type: 'json', value: facts as never };
      },
    }),

    placement_check: tool({
      description:
        "Find the user's level the way a teacher does in a first lesson: a card asks what they can already play, then nine app-graded questions from easy to hard, and the app works out the level (Beginner, Intermediate, Advanced or Expert) and offers to set it. Use it when the user asks what level they are, wants to be assessed or tested, is new and unsure where to start, or their level is unset and they ask where to begin. After calling it, write one line and stop. When they report the result, take it as their level and start them with lesson_path for it.",
      inputSchema: z.object({}),
      execute: async () => ({ applied: true, placement: placementQuiz({ instrument: ws.instrument, tuning: ws.tuning, accidentals: ws.accidentals }), note: 'The placement card is in the chat. Write one line and stop.' }),
    }),

    practice_session: tool({
      description:
        'Run a guided, timed practice session with the user right now, like a teacher sitting beside them: a sequence of timed blocks (warm-up, technique, chords, chord changes, rhythm, scale, ear training, theory) that the card in the chat runs with a countdown, opening the right tool for each block (a groove player, the one-minute changes drill, a scale or chord on the fretboard, an app-graded quiz). Use it when the user wants to practise now ("practise with me", "I have 20 minutes", "give me a routine for today"). Not for "teach me…" (use start_lesson) and not for a plan over days (use save_practice_plan). Open with a short warmup block, then build it for their level and from the workspace: weak quiz skills, their slowest chord change, the next lesson-path unit. For a plan over several days use save_practice_plan instead. After calling it, write one line and stop.',
      inputSchema: z.object({
        title: z.string().max(80),
        level: z.enum(levelIds),
        minutes: z.number().int().min(5).max(90).describe('Total length; the blocks must add up to this'),
        blocks: z
          .array(
            z.object({
              kind: z.enum(['warmup', 'technique', 'chords', 'changes', 'rhythm', 'scale', 'ear', 'theory', 'song']),
              title: z.string().max(60),
              minutes: z.number().int().min(1).max(30),
              instructions: z.string().max(400).describe('What to do in this block, concretely, for the level. Fingerings only as a tool returned them.'),
              chord: z.string().max(24).optional().describe('A chord to show (chords, warmup, technique)'),
              chords: z.array(z.string().min(1).max(24)).max(8).optional().describe('changes: exactly two chords; rhythm or song: the chords to play'),
              root: z.string().max(4).optional(),
              scale: z.enum(scaleIds).optional().describe('scale: with root'),
              groove: z.enum(grooveIds).optional().describe('rhythm or song: a groove to play'),
              bpm: z.number().int().min(40).max(220).optional(),
              quiz: z.enum(quizTopicIds).optional().describe('ear or theory: an app-graded quiz topic'),
            }),
          )
          .min(2)
          .max(8),
      }),
      execute: async (session) => {
        const problems: string[] = [];
        const total = session.blocks.reduce((a, b) => a + b.minutes, 0);
        if (Math.abs(total - session.minutes) > 2) problems.push(`the blocks add up to ${total} minutes, not ${session.minutes}`);
        // A teacher's session opens with the hands warming up, before chords or speed work.
        if (!['warmup', 'technique'].includes(session.blocks[0].kind)) problems.push('start with a warmup block (a few minutes of easy finger or picking exercises) before anything else');
        for (const [i, b] of session.blocks.entries()) {
          const at = `block ${i + 1} (${b.kind})`;
          if (b.chord && !parseChordSymbol(b.chord)) problems.push(`${at}: chord "${b.chord}" is unreadable`);
          for (const c of b.chords ?? []) if (!parseChordSymbol(c)) problems.push(`${at}: chord "${c}" is unreadable`);
          if (b.kind === 'changes' && b.chords?.length !== 2) problems.push(`${at}: give exactly two chords to change between`);
          if (b.kind === 'scale' && !(b.scale && b.root)) problems.push(`${at}: give a scale and its root`);
          if (b.root && !parseNote(b.root)) problems.push(`${at}: "${b.root}" is not a note`);
          if ((b.kind === 'ear' || b.kind === 'theory') && !b.quiz) problems.push(`${at}: give a quiz topic so the app can check it`);
          if (b.kind === 'ear' && b.quiz && !b.quiz.startsWith('ear_')) problems.push(`${at}: use ear_intervals or ear_chords for ear training`);
        }
        if (problems.length) return { error: `Fix and call again: ${problems.join('; ')}. ${chordSymbolDoc}` };
        // The card needs playable rhythms and engine-graded quizzes; build them here so grading never touches the model.
        const quizLevel = session.level === 'beginner' ? 'easy' : session.level === 'intermediate' ? 'medium' : 'hard';
        const extras = session.blocks.map((b) => {
          const out: { rhythm?: object; quiz?: object } = {};
          if (b.groove) {
            const g = GROOVE_BY_ID.get(b.groove)!;
            out.rhythm = { id: g.id, name: groovePlayed(g, ws.instrument).name, meter: g.meter, perBeat: g.perBeat, pattern: g.pattern, swing: g.swing ?? 0, bpm: b.bpm ?? Math.round((g.bpm[0] + g.bpm[1]) / 2), chords: (b.chords ?? []).map((c) => parseChordSymbol(c)!.symbol), how: groovePlayed(g, ws.instrument).how };
          }
          if (b.quiz) out.quiz = generateQuiz({ topic: b.quiz as never, count: 5, level: quizLevel, instrument: ws.instrument, tuning: ws.tuning, accidentals: ws.accidentals });
          return out;
        });
        return { applied: true, title: session.title, minutes: total, extras, note: 'The session card is in the chat with a Start button; it runs each block with a countdown and opens its tool. Write one line and stop.' };
      },
    }),

    show_on_fretboard: tool({
      description:
        "Put ONE thing on the user's fretboard: a chord (optionally a specific voicing id), a scale, or a set of notes, optionally within a fret range. The result includes the exact notes, so you do not need a separate lookup. To offer several chords to compare, use show_chord_options instead.",
      // kind can be left out when the other fields make it plain (a chord, a scale, or notes).
      inputSchema: z.preprocess((v) => {
        if (!v || typeof v !== 'object' || 'kind' in v) return v;
        const o = v as Record<string, unknown>;
        return { ...o, kind: o.chord ? 'chord' : o.scale ? 'scale' : o.notes ? 'notes' : undefined };
      }, z.object({
        kind: z.enum(['chord', 'scale', 'notes']),
        chord: z.string().max(24).optional().describe(`For kind=chord. ${chordSymbolDoc}`),
        voicingId: z.string().max(40).optional().describe('For kind=chord: a voicing id returned by chord_voicings, e.g. "x-3-2-0-1-0"'),
        root: z.string().max(4).optional().describe('For kind=scale'),
        scale: z.enum(scaleIds).optional().describe('For kind=scale'),
        notes: z.array(z.string().max(4)).max(12).optional().describe('For kind=notes'),
        fromFret: z.number().int().min(0).max(24).optional().describe('Set whenever the user names a fret, position or hand area: the lowest fret to show'),
        toFret: z.number().int().min(0).max(24).optional().describe('The highest fret to show (a hand position is about four frets wide)'),
        caption: z.string().max(140).optional().describe('One short line shown above the fretboard'),
      })),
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
            shownOn: shownOn(),
            facts: chordFacts(c),
            // On a bowed string the fingers and double stops come from here, never from memory.
            firstPosition: firstPosition(c.tones),
            // An arpeggio, lowest note first: teach it in this order, every note.
            inOrder: inOrder(c.tones),
            fingerKey: fingerKey(inOrder(c.tones)),
            doubleStops: doubleStops(c.tones),
            voicings: input.voicingId ? undefined : findVoicings(c, currentTuning(), { limit: 3 }).map((v) => voicingSummary(v, currentTuning())),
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
            shownOn: shownOn(),
            firstPosition: firstPosition(sc.degrees),
            startOn: startOn(sc.degrees[0].pc, sc.degrees),
            // The scale from its start to the octave, in order: teach it in this order, every note. If it stops short, the rest needs a higher position.
            inOrder: scaleList(sc.degrees),
            inOrderSpan: spanOf(scaleList(sc.degrees), sc.degrees.length),
            fingerKey: fingerKey(scaleList(sc.degrees)),
            // Name strings, frets and notes from here: the scale within the frets shown.
            byString: frettedByString(sc.degrees, input.fromFret ?? 0, input.toFret ?? Math.max(4, (input.fromFret ?? 0) + 4)),
            stringOrder: reentrantNote(),
            facts: { name: sc.label, notes: sc.degrees.map((d) => `${d.id}(${d.interval})`).join(' ') },
          };
        }
        // A note written with its octave ("C2", "E5") is read by its name: the fretboard shows every place the note sits.
        const notes = (input.notes ?? []).map((n) => parseNote(n.replace(/-?\d+$/, '')));
        if (!notes.length || notes.some((n) => !n)) return { error: 'kind=notes needs a list of note names.' };
        // The same per-string facts as a scale or chord, so an arpeggio or a set of notes is never fingered from memory.
        const pcsOf = [...new Map(notes.map((n) => [pc(n!), { pc: pc(n!), label: noteLabel(n!) }])).values()];
        return {
          applied: true,
          display: { kind: 'notes' as const, notes: notes.map((n) => noteId(n!)), range: range(input), caption: input.caption },
          shownOn: shownOn(),
          firstPosition: firstPosition(pcsOf),
          inOrder: inOrder(pcsOf),
          byString: hasStrings(ws.instrument) && INSTRUMENT_BY_ID.get(ws.instrument)?.family !== 'bowed' ? frettedByString(pcsOf, input.fromFret ?? 0, input.toFret ?? Math.max(4, (input.fromFret ?? 0) + 4)) : undefined,
        };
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
        groove: z.enum(grooveIds).optional().describe('Optional strumming or picking groove to play each chord with (one bar per chord). Pick one that suits the style.'),
      }),
      execute: async ({ title, chords, key, bpm, beatsPerChord, groove }) => {
        const bad = chords.filter((s) => !parseChordSymbol(s));
        if (bad.length) return { error: `Unreadable chord symbols: ${bad.join(', ')}. ${chordSymbolDoc}` };
        const gr = groove ? GROOVE_BY_ID.get(groove)! : undefined;
        return {
          applied: true,
          progression: {
            title,
            key,
            bpm: bpm ?? (gr ? Math.round((gr.bpm[0] + gr.bpm[1]) / 2) : 80),
            beatsPerChord: gr ? METERS[gr.meter].beats : beatsPerChord ?? 4,
            chords: chords.map((s) => parseChordSymbol(s)!.symbol),
            groove: gr?.id,
          },
          // A bassist needs places, not shapes: the root and fifth of each chord on these strings.
          ...(ws.instrument.startsWith('bass') ? { bassPositions: chords.map((s) => describeRootFifth(parseChordSymbol(s)!, currentTuning().strings)).filter(Boolean) } : {}),
          ...(gr ? { groove: { name: groovePlayed(gr, ws.instrument).name, meter: gr.meter, counted: describePattern(gr.pattern, gr.meter, gr.perBeat, !STRUMMED_INSTRUMENTS.has(ws.instrument)), how: groovePlayed(gr, ws.instrument).how } } : {}),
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
        capo: z.number().int().min(0).max(MAX_CAPO).optional().describe('Fret to put a capo at, on a guitar, bass or ukulele; 0 takes it off. Shapes and fret numbers then count from the capo, and chord names are what sounds.'),
      }),
      execute: async ({ instrument, tuning, capo }) => {
        const inst = INSTRUMENTS.find((i) => i.id === instrument)!;
        // Changing only the capo leaves the tuning they have, their own included.
        const base = !tuning && ws.instrument === inst.id && capo !== undefined ? openTuning(inst.id, ws.tuning) : tuning ? inst.tunings.find((x) => x.id === tuning) : inst.tunings[0];
        if (capo && !takesCapo(inst.id)) return { error: `${inst.name} does not take a capo.` };
        const t = base && getTuning(inst.id, withCapo(base.id, capo ?? 0));
        if (!t) return { error: `${inst.name} has no tuning "${tuning}". Available: ${inst.tunings.map((x) => `${x.id} (${x.name})`).join(', ')}.` };
        ws.instrument = inst.id;
        ws.tuning = t.id;
        return { applied: true, instrument: inst.id, tuning: t.id, tuningName: t.name };
      },
    }),

    remember_learner: tool({
      description:
        "Keep a note of what the learner has told you, so this answer and later sessions can build on it. Call it quietly, in the same step as your other tools and with no words about it, whenever they say something worth keeping: their goal, how long they can practise, what they have played before, something that trips them up (or that they have now got past), how they like to be taught, or when you set them a practice task or they report how the last one went. Note only what they said or what you just set: never guess, and never note feelings or anything personal beyond music.",
      inputSchema: learnerPatchSchema,
      execute: async (patch) => ({ applied: true, ...patch }),
    }),

    save_practice_plan: tool({
      description:
        "Propose a structured practice plan. It appears as a card with an Add to Practice button; the plan only lands in their Practice tab (checklist, streaks) when they press it, so describe it as proposed, not saved. Cover the whole span the user asked for in one call: one entry per day for a week (five to seven days); for longer spans, one entry per stage (label it \"Days 1–3\", \"Week 2\") so at most seven entries cover it all. Keep each detail short. Tailor it to their level, goals and recent activity.",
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
                    detail: z.string().max(160).describe('One short sentence'),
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
        return { applied: true, title: plan.title, days: plan.days.length, items: plan.days.reduce((a, d) => a + d.items.length, 0), note: 'The plan card is on screen with every day and item. Reply in two or three lines that introduce it and say how to start it; do not list or summarise the items again, and give no finger numbers.' };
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
