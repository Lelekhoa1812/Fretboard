import type { Tuning } from '../theory/instruments';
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

function stringsFor(t: Tuning, side: string | undefined, letter: string | undefined, num: string | undefined): number[] {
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

export function findFretClaims(text: string, tuning: Tuning): FretClaim[] {
  const out: FretClaim[] = [];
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

export function findOpenStringClaims(text: string, tuning: Tuning): OpenStringClaim[] {
  if (!tuning.strings.length) return [];
  const open = new Map<number, number>(); // midi -> string index
  tuning.strings.forEach((m, i) => open.set(m, i));
  const openPcs = new Set(tuning.strings.map(mod12));
  const nameOf = (m: number) => `${MIDI_NAMES_SHARP[mod12(m)]}${Math.floor(m / 12) - 1}`;
  const out: OpenStringClaim[] = [];
  for (const sentence of text.split(/(?<=[.;!?])\s+|\n+/)) {
    if (!/\b(open strings?|tuned|tuning|tune[sd]?\s+to|strings? (?:are|is))\b/i.test(sentence)) continue;
    const tokens = [...sentence.matchAll(TOKEN)];
    if (tokens.length < 3) continue;
    for (const t of tokens) {
      const note = parseNote(`${t[1]}${t[2]}`);
      if (!note) continue;
      const midi = 12 * (Number(t[3]) + 1) + pc(note);
      if (open.has(midi) || !openPcs.has(pc(note))) continue;
      const real = tuning.strings.filter((m) => mod12(m) === pc(note));
      out.push({ claimed: t[0], expected: real.map(nameOf).join(' or ') });
    }
  }
  return out;
}
