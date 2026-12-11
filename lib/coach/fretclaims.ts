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
