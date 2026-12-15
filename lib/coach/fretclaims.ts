import { INSTRUMENT_BY_ID, type Tuning } from '../theory/instruments';
import { mod12, noteFromPc, noteLabel, parseNote, pc } from '../theory/notes';

/**
 * Sentences that say which note a fret gives ("the 2nd fret on the B string is G♯", "the G string at the
 * 1st fret gives G♯"), checked against the tuning. A model can miscount frets; the engine cannot.
 */
export interface FretClaim {
  start: number;
  string: string;
  fret: number;
  claimed: string;
  actual: string;
  verdict: 'ok' | 'mismatch';
}

const STR = String.raw`(low|high)\s+([A-G][#♯b♭]?)|([A-G][#♯b♭]?)|([1-6])(?:st|nd|rd|th)`;
const NOTE = String.raw`([A-G](?:#|♯|b|♭|\s+sharp|\s+flat)?)(?![\w#♯♭])`;
const VERB = String.raw`(?:which\s+|that\s+)?(?:is|=|gives(?:\s+you)?|plays|sounds|makes)\s+(?:an?\s+|the\s+note\s+)?`;
const ORD = String.raw`(\d{1,2})(?:st|nd|rd|th)`;
const PATTERNS = [
  // the 2nd fret on the B string is C♯
  new RegExp(String.raw`${ORD}\s+fret\s+(?:on|of)\s+the\s+(?:${STR})\s+string\s*(?:\([^)]{0,30}\)\s*)?,?\s*${VERB}${NOTE}`, 'gi'),
  // fret 2 on the B string is C♯
  new RegExp(String.raw`fret\s+(\d{1,2})\s+(?:on|of)\s+the\s+(?:${STR})\s+string\s*,?\s*${VERB}${NOTE}`, 'gi'),
  // the B string at the 2nd fret is C♯
  new RegExp(String.raw`the\s+(?:${STR})\s+string(?:'s)?\s*,?\s*(?:at\s+|on\s+)?(?:the\s+)?${ORD}\s+fret\s*,?\s*${VERB}${NOTE}`, 'gi'),
];

export function stringsFor(t: Tuning, side: string | undefined, letter: string | undefined, num: string | undefined): number[] {
  const n = t.strings.length;
  if (num) {
    const k = Number(num);
    return k >= 1 && k <= n ? [n - k] : [];
  }
  const note = letter ? parseNote(letter) : null;
  if (!note) return [];
  const want = pc(note);
  const idx = t.strings.map((m, i) => (mod12(m) === want ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return [];
  if (side?.toLowerCase() === 'low') return [idx[0]];
  if (side?.toLowerCase() === 'high') return [idx[idx.length - 1]];
  return idx;
}

/** "G on 3rd fret, A string", "C at the 3rd fret of the A string": a note, then the fret and the string it sits on. */
const NOTE_AT_FRET_ON_STRING = new RegExp(String.raw`(?<![\w#♯♭])([A-G](?:#|♯|b|♭)?)(?![\w#♯♭])\s+(?:is\s+)?(?:on|at)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\s+fret\s*,?\s*(?:of\s+|on\s+)?(?:the\s+)?(?:(low|high)\s+)?([A-G][#♯b♭]?|[1-6](?:st|nd|rd|th))\s+string`, 'gi');

/** "G on the E string, 3rd fret", "F♯ on the D string at the 4th fret": a note, then the string and the fret. */
const NOTE_ON_STRING_AT_FRET = new RegExp(String.raw`(?<![\w#♯♭])([A-G](?:#|♯|b|♭)?)(?![\w#♯♭])\s+(?:is\s+)?(?:on|at)\s+(?:the\s+)?(?:(low|high)\s+)?([A-G][#♯b♭]?|[1-6](?:st|nd|rd|th))\s+string\s*,?\s*(?:(?:at|on)\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\s+fret\b`, 'gi');

/** "C♯ (G string, fret 1)", "B (A string, 2nd fret)": a note, then its string and fret in brackets. */
const NOTE_IN_BRACKETS = new RegExp(String.raw`(?<![\w#♯♭])([A-G](?:#|♯|b|♭)?)(?![\w#♯♭])\s*\(\s*(?:(low|high)\s+)?([A-G][#♯b♭]?|[1-6](?:st|nd|rd|th))\s+string\s*,?\s*(?:(?:at\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\s+fret|fret\s+(\d{1,2}))\s*\)`, 'gi');

/** A list under a string's name: "**G string**: 3(G) - 5(A) - 7(B)", one line per string. Case matters for the note letters. */
const STRING_FRET_LIST = new RegExp(String.raw`(?:^|\n)[ \t]*(?:[-*•][ \t]*)?\**[ \t]*(?:([Ll]ow|[Hh]igh)[ \t]+)?([A-G][#♯b♭]?|[1-6](?:st|nd|rd|th))[ \t]+string\**[ \t]*:\**[ \t]*([^\n]+)`, 'g');
const FRET_NOTE_PAIR = /(\d{1,2})[ \t]*\([ \t]*([A-G](?:#|♯|b|♭)?)[ \t]*\)/g;

export function findFretClaims(text: string, tuning: Tuning): FretClaim[] {
  const out: FretClaim[] = [];
  for (const line of text.matchAll(STRING_FRET_LIST)) {
    const side = line[1]?.toLowerCase();
    const label = line[2]!;
    const num = /^[1-6]/.test(label) ? label[0] : undefined;
    const strs = stringsFor(tuning, side, num ? undefined : label, num);
    if (!strs.length) continue;
    const base = (line.index ?? 0) + line[0].indexOf(line[3]!);
    for (const p of line[3]!.matchAll(FRET_NOTE_PAIR)) {
      const fret = Number(p[1]);
      const claimedNote = parseNote(p[2]!);
      if (!claimedNote || !(fret >= 0 && fret <= 24)) continue;
      const pcs = strs.map((s) => mod12(tuning.strings[s] + fret));
      out.push({
        start: base + (p.index ?? 0),
        string: `${side ? `${side} ` : ''}${label}`,
        fret,
        claimed: noteLabel(claimedNote),
        actual: noteLabel(noteFromPc(pcs[0], claimedNote.acc < 0 ? 'flats' : 'sharps')),
        verdict: pcs.includes(pc(claimedNote)) ? 'ok' : 'mismatch',
      });
    }
  }
  for (const m of text.matchAll(NOTE_IN_BRACKETS)) {
    const fret = Number(m[4] ?? m[5]);
    const sideLetter = /^[1-6]/.test(m[3]!) ? undefined : m[3];
    const num = /^[1-6]/.test(m[3]!) ? m[3]![0] : undefined;
    const strs = stringsFor(tuning, m[2], sideLetter, num);
    const claimedNote = parseNote(m[1]!);
    if (!strs.length || !claimedNote || !(fret >= 0 && fret <= 24)) continue;
    const pcs = strs.map((s) => mod12(tuning.strings[s] + fret));
    out.push({
      start: m.index ?? 0,
      string: `${m[2] ? `${m[2]} ` : ''}${m[3]}`,
      fret,
      claimed: noteLabel(claimedNote),
      actual: noteLabel(noteFromPc(pcs[0], claimedNote.acc < 0 ? 'flats' : 'sharps')),
      verdict: pcs.includes(pc(claimedNote)) ? 'ok' : 'mismatch',
    });
  }  for (const m of text.matchAll(NOTE_ON_STRING_AT_FRET)) {
    const fret = Number(m[4]);
    const sideLetter = /^[1-6]/.test(m[3]!) ? undefined : m[3];
    const num = /^[1-6]/.test(m[3]!) ? m[3]![0] : undefined;
    const strs = stringsFor(tuning, m[2], sideLetter, num);
    const claimedNote = parseNote(m[1]!);
    if (!strs.length || !claimedNote || !(fret >= 0 && fret <= 24)) continue;
    const pcs = strs.map((s) => mod12(tuning.strings[s] + fret));
    out.push({
      start: m.index ?? 0,
      string: `${m[2] ? `${m[2]} ` : ''}${m[3]}`,
      fret,
      claimed: noteLabel(claimedNote),
      actual: noteLabel(noteFromPc(pcs[0], claimedNote.acc < 0 ? 'flats' : 'sharps')),
      verdict: pcs.includes(pc(claimedNote)) ? 'ok' : 'mismatch',
    });
  }
  for (const m of text.matchAll(NOTE_AT_FRET_ON_STRING)) {
    const fret = Number(m[2]);
    const sideLetter = /^[1-6]/.test(m[4]!) ? undefined : m[4];
    const num = /^[1-6]/.test(m[4]!) ? m[4]![0] : undefined;
    const strs = stringsFor(tuning, m[3], sideLetter, num);
    const claimedNote = parseNote(m[1]!);
    if (!strs.length || !claimedNote || !(fret >= 0 && fret <= 24)) continue;
    const pcs = strs.map((s) => mod12(tuning.strings[s] + fret));
    out.push({
      start: m.index ?? 0,
      string: `${m[3] ? `${m[3]} ` : ''}${m[4]}`,
      fret,
      claimed: noteLabel(claimedNote),
      actual: noteLabel(noteFromPc(pcs[0], claimedNote.acc < 0 ? 'flats' : 'sharps')),
      verdict: pcs.includes(pc(claimedNote)) ? 'ok' : 'mismatch',
    });
  }
  for (const [k, re] of PATTERNS.entries()) {
    for (const m of text.matchAll(re)) {
      // Groups: fret first for patterns 0 and 1, last for pattern 2.
      const g = m.slice(1);
      const [fretS, side, sideLetter, letter, num] = k === 2 ? [g[4], g[0], g[1], g[2], g[3]] : g;
      const noteS = k === 2 ? g[5] : g[5];
      if (!noteS || !/^[A-G]/.test(noteS)) continue;
      const fret = Number(fretS);
      if (!(fret >= 0 && fret <= 24)) continue;
      const strs = stringsFor(tuning, side, sideLetter ?? letter, num);
      if (!strs.length) continue;
      const claimedNote = parseNote(noteS.replace(/\s+sharp/i, '#').replace(/\s+flat/i, 'b'));
      if (!claimedNote) continue;
      const pcs = strs.map((s) => mod12(tuning.strings[s] + fret));
      const ok = pcs.includes(pc(claimedNote));
      if (out.some((o) => o.start === m.index)) continue;
      out.push({
        start: m.index ?? 0,
        string: side ? `${side} ${sideLetter}` : (letter ?? `${num}th`),
        fret,
        claimed: noteLabel(claimedNote),
        actual: noteLabel(noteFromPc(pcs[0], claimedNote.acc < 0 ? 'flats' : 'sharps')),
        verdict: ok ? 'ok' : 'mismatch',
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** A sentence that calls a string open and also frets it, as if one shape did both. */
export interface OpenClash {
  start: number;
  string: string;
  fret: number;
  sentence: string;
}

const WORD_ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12 };
const ONE = String.raw`(?:(?:low|high)\s+)?[A-G][#♯b♭]?`;
const FRET_ORD = String.raw`(\d{1,2})(?:st|nd|rd|th)|(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)`;
const FRETTED = [
  // the second fret of the D string / 2nd fret on the high E string
  new RegExp(String.raw`(?:${FRET_ORD})\s+fret\s+(?:of|on)\s+the\s+(${ONE})\s+string`, 'gi'),
  // fret 2 on the D string
  new RegExp(String.raw`fret\s+(\d{1,2})()\s+(?:of|on)\s+the\s+(${ONE})\s+string`, 'gi'),
];
// leave the D and E strings open / the G, B and E strings ring open / the D string open
const OPENED = new RegExp(String.raw`\bthe\s+(${ONE}(?:\s*,\s*${ONE})*(?:\s*,?\s*and\s+${ONE})?)\s+strings?\s+(?:ring(?:ing)?\s+|played\s+|stay(?:ing)?\s+)?open\b`, 'gi');
// A sentence that compares shapes may open a string in one and fret it in another.
const COMPARES = /\b(but|instead|whereas|while|switch|change|changing|move|moving|then|next|other|another|versus|vs)\b/i;

export function findOpenClashes(text: string, tuning: Tuning): OpenClash[] {
  const out: OpenClash[] = [];
  const re = /[^.!?\n;]+[.!?;]?/g;
  for (const m of text.matchAll(re)) {
    const sentence = m[0];
    if (COMPARES.test(sentence)) continue;
    const fretted: Array<{ idx: number[]; fret: number; name: string }> = [];
    for (const [k, f] of FRETTED.entries()) {
      for (const x of sentence.matchAll(f)) {
        const fret = k === 0 ? (x[1] ? Number(x[1]) : WORD_ORD[x[2].toLowerCase()]) : Number(x[1]);
        const name = x[3];
        const [, side, letter] = /^(?:(low|high)\s+)?(.+)$/i.exec(name.trim()) ?? [];
        const idx = stringsFor(tuning, side, letter, undefined);
        if (idx.length && fret >= 1) fretted.push({ idx, fret, name });
      }
    }
    if (!fretted.length) continue;
    for (const o of sentence.matchAll(OPENED)) {
      for (const name of o[1].split(/\s*,\s*and\s+|\s*,\s*|\s+and\s+/)) {
        const [, side, letter] = /^(?:(low|high)\s+)?(.+)$/i.exec(name.trim()) ?? [];
        const idx = stringsFor(tuning, side, letter, undefined);
        // Only a clash when every string the open claim could mean is fretted in the same sentence.
        const hit = idx.length ? fretted.find((f) => idx.every((i) => f.idx.length === 1 && f.idx[0] === i) || (idx.length === f.idx.length && idx.every((i) => f.idx.includes(i)))) : undefined;
        if (hit && !out.some((c) => c.start === (m.index ?? 0) && c.string === hit.name)) {
          out.push({ start: m.index ?? 0, string: hit.name, fret: hit.fret, sentence: sentence.trim() });
        }
      }
    }
  }
  return out;
}

/**
 * A sentence that lists a tuning ("the open strings are G3, D4, A4 and E4") checked against the instrument's
 * real open strings. A note that shares its letter with an open string but not its octave is the usual slip
 * (a violin's E string is E5, not E4). Only a sentence about tuning or open strings that names three or more
 * notes with octaves counts, so "E4 with your second finger" in a scale is left alone.
 */
export interface OpenStringClaim {
  claimed: string;
  expected: string;
}

const MIDI_NAMES_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const TOKEN = /\b([A-G])([#♯b♭]?)(-?\d)(?![\w#♯♭])/g;

/** The words a sentence uses for a tuning, and the tuning id each one means. */
const OTHER_TUNINGS: Array<[RegExp, string]> = [[/\b(?:seven|7|eight|8)[- ]string\b/i, 'extended'], [/\blow[- ]g\b/i, 'lowG'], [/\bhigh[- ]g\b/i, 'standard'], [/\bbaritone\b/i, 'baritone'], [/\bdrop[- ]d\b/i, 'dropD'], [/\bdadgad\b/i, 'dadgad'], [/\bopen[- ]g\b/i, 'openG']];

export function findOpenStringClaims(text: string, tuning: Tuning): OpenStringClaim[] {
  if (!tuning.strings.length) return [];
  const open = new Map<number, number>(); // midi -> string index
  tuning.strings.forEach((m, i) => open.set(m, i));
  const openPcs = new Set(tuning.strings.map(mod12));
  const nameOf = (m: number) => `${MIDI_NAMES_SHARP[mod12(m)]}${Math.floor(m / 12) - 1}`;
  const out: OpenStringClaim[] = [];
  for (const sentence of text.split(/(?<=[.;!?])\s+|\n+/)) {
    if (!/\b(open strings?|tuned|tuning|tune[sd]?\s+to|strings? (?:are|is))\b/i.test(sentence)) continue;
    // A sentence about another tuning ("Low G: G3-C4-E4-A4" on a standard ukulele) is not a claim about this one.
    const named = OTHER_TUNINGS.filter(([re]) => re.test(sentence)).map(([, id]) => id);
    if (named.length && !named.includes(tuning.id)) continue;
    const tokens = [...sentence.matchAll(TOKEN)];
    if (tokens.length < 3) continue;
    const wrong: OpenStringClaim[] = [];
    let exact = 0;
    for (const t of tokens) {
      const note = parseNote(`${t[1]}${t[2]}`);
      if (!note) continue;
      const midi = 12 * (Number(t[3]) + 1) + pc(note);
      if (open.has(midi)) { exact++; continue; }
      if (!openPcs.has(pc(note))) continue;
      const real = tuning.strings.filter((m) => mod12(m) === pc(note));
      wrong.push({ claimed: t[0], expected: real.map(nameOf).join(' or ') });
    }
    // A list of open strings is mostly open strings. "The open string is A3, then B3, C4, D♭4, D4" lists the
    // fingered notes after it: C4 and D4 share a name with open strings but nobody called them open.
    if (exact >= 2 && exact + wrong.length >= tokens.length * 0.75) out.push(...wrong);
  }
  return out;
}

/** A bowed answer's "A2 (G string, finger 1)": the note, the finger the answer gives it, and what first position really says. */
export interface BowedFingerClaim {
  claimed: string;
  finger: number;
  /** What first position gives for that note: "finger 1 on the G string", or why there is nothing. */
  actual: string;
}

/** Which fingers stop each pitch in first position: the open strings, then each tape and the shifted fingers (low 1, low 2, high 3; a cello's stretched-back 1). */
function bowedFingerTable(instrument: string, tuning: Tuning): Map<number, Array<{ finger: number | 'open'; string: number }>> | null {
  const inst = INSTRUMENT_BY_ID.get(instrument as Parameters<typeof INSTRUMENT_BY_ID.get>[0]);
  if (inst?.family !== 'bowed' || !inst.tapes) return null;
  const extra: Record<number, number> = instrument === 'cello' ? { 1: 1 } : { 1: 1, 3: 2, 6: 3 };
  const top = Math.max(...inst.tapes.map((t) => t.fret));
  const table = new Map<number, Array<{ finger: number | 'open'; string: number }>>();
  tuning.strings.forEach((open, string) => {
    for (let fret = 0; fret <= top; fret++) {
      const finger = fret === 0 ? 'open' : (inst.tapes!.find((t) => t.fret === fret)?.finger ?? extra[fret]);
      if (finger === undefined) continue;
      table.set(open + fret, [...(table.get(open + fret) ?? []), { finger, string }]);
    }
  });
  return table;
}

const BOWED_NOTE = String.raw`([A-G])([#♯b♭]?)(-?\d)(?![\w#♯♭])`;
/** "first finger", "3rd finger", "finger 2": the number a bowed player's finger goes by. */
const FINGER_WORD = String.raw`(?:(?:low|high)\s+)?(?:(?:[Ff]ingers?)\s*([0-4])|([Ff]irst|[Ss]econd|[Tt]hird|[Ff]ourth|1st|2nd|3rd|4th)\s+[Ff]inger)`;
const FINGER_NUMBER: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4 };
/** "A2 (finger 1)", "A2 (G string, finger 1)", "A2: finger 1", "A2 on the G string, finger 1". A finger after a comma is the next note's, so a comma is not a link. */
const NOTE_THEN_FINGER = new RegExp(String.raw`\b${BOWED_NOTE}(?:[ \t]*[(:–-]|[ \t]+(?:is[ \t]+)?(?:played[ \t]+)?(?:on|using))[ \t]*(?:the[ \t]+)?(?:[A-G][#♯b♭]?[ \t]+string,?[ \t]*(?:with[ \t]+|using[ \t]+)?)?(?:the[ \t]+)?${FINGER_WORD}\b`, 'g');
/** "A2 with finger 1" (one finger only: "A2 and B2 with fingers 1 and 2" is a list, not a pair). */
const NOTE_WITH_FINGER = new RegExp(String.raw`\b${BOWED_NOTE}[ \t]+with[ \t]+(?:the[ \t]+)?(?:(?:low|high)[ \t]+)?finger[ \t]+([0-4])\b`, 'g');
/** "finger 1 on A2", "finger 3 for the note B2", "first finger: D4". */
const FINGER_THEN_NOTE = new RegExp(String.raw`\b${FINGER_WORD}[ \t]*(?::|=|(?:is[ \t]+)?(?:on|for|plays?))[ \t]*(?:the[ \t]+)?(?:note[ \t]+)?${BOWED_NOTE}`, 'g');

/**
 * Notes an answer gives a finger ("C2 (finger 1)", "A2: finger 1"), checked against first position, the only
 * place the app knows. A note the instrument cannot play there, or played with another finger, is a mismatch.
 */
export function findBowedFingerClaims(raw: string, instrument: string, tuning: Tuning): BowedFingerClaim[] {
  // Bold and code marks sit between a finger and its note ("**First finger**: D4"); they say nothing.
  const text = raw.replace(/[*_`]+/g, '');
  const table = bowedFingerTable(instrument, tuning);
  if (!table) return [];
  const name = (m: number) => `${MIDI_NAMES_SHARP[mod12(m)]}${Math.floor(m / 12) - 1}`;
  const out: BowedFingerClaim[] = [];
  const claims: Array<{ letter: string; acc: string; oct: string; finger: number; at: number }> = [
    ...[...text.matchAll(NOTE_THEN_FINGER)].map((m) => ({ letter: m[1]!, acc: m[2]!, oct: m[3]!, finger: m[4] !== undefined ? Number(m[4]) : FINGER_NUMBER[m[5]!.toLowerCase()]!, at: m.index! })),
    ...[...text.matchAll(NOTE_WITH_FINGER)].map((m) => ({ letter: m[1]!, acc: m[2]!, oct: m[3]!, finger: Number(m[4]), at: m.index! })),
    ...[...text.matchAll(FINGER_THEN_NOTE)].map((m) => ({ letter: m[3]!, acc: m[4]!, oct: m[5]!, finger: m[1] !== undefined ? Number(m[1]) : FINGER_NUMBER[m[2]!.toLowerCase()]!, at: m.index! })),
  ].sort((a, b) => a.at - b.at);
  for (const m of claims) {
    const note = parseNote(`${m.letter}${m.acc}`);
    if (!note) continue;
    const midi = 12 * (Number(m.oct) + 1) + pc(note);
    const finger = m.finger;
    const at = table.get(midi);
    // Finger 0 is the open string: the table names it "open".
    if (at?.some((x) => x.finger === finger || (finger === 0 && x.finger === 'open'))) continue;
    const strings = (list: typeof at) => (list ?? []).map((x) => `${x.finger === 'open' ? 'open' : `finger ${x.finger}`} on the ${name(tuning.strings[x.string]!).replace(/\d+$/, '')} string`).join(' or ');
    out.push({ claimed: `${m.letter}${m.acc}${m.oct} with finger ${finger}`, finger, actual: at?.length ? strings(at) : `${name(midi)} is not played in first position on this ${instrument}` });
  }
  return out;
}
