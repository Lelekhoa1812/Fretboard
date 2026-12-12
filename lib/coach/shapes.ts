import { identifyChord, parseChordSymbol } from '../theory/chords';
import type { Tuning } from '../theory/instruments';
import { mod12, noteFromPc, noteLabel, pc, type AccidentalPreference } from '../theory/notes';

/**
 * Chord shapes written in the coach's text ("x-x-0-2-3-2", "x32010",
 * "3 2 0 0 0 3"), found and checked against the chord named just before
 * them. The coach is a language model and can misremember a shape; the
 * theory engine cannot, so every shape shown in chat is checked by it.
 */

export interface ShapeFinding {
  /** Where the shape sits in the text, including any backticks around it. */
  start: number;
  end: number;
  frets: (number | null)[];
  /** The chord the text names for this shape, if any. */
  claimed?: string;
  /** What the shape actually is, by the engine. */
  actual?: string;
  verdict: 'ok' | 'mismatch' | 'unnamed';
}

const TOKEN = '(?:x|X|\\d{1,2})';

function patterns(n: number): RegExp[] {
  const sep = `(?:${TOKEN}[-–\\s]){${n - 1}}${TOKEN}`;
  const out = [new RegExp(`\`?(?<![\\w./:-])(${sep})(?![\\w/:]|-\\d)\`?`, 'g')];
  // Compact "x32010" only for six strings or when an x shows it is a shape, not a number.
  out.push(new RegExp(`\`?(?<![\\w./:-])((?:x|X|\\d){${n}})(?![\\w./:-])\`?`, 'g'));
  return out;
}

function parseFrets(raw: string, n: number): (number | null)[] | null {
  const parts = /[-–\s]/.test(raw) ? raw.split(/[-–\s]+/) : [...raw];
  if (parts.length !== n) return null;
  const frets = parts.map((p) => (/^x$/i.test(p) ? null : Number(p)));
  if (frets.some((f) => f !== null && (Number.isNaN(f) || f > 24))) return null;
  if (frets.filter((f) => f !== null).length < 2) return null;
  return frets;
}

/** A chord name: a root, then "major"/"minor" or a symbol suffix (trimmed back until the engine can read it). */
const CHORD_WORD = /(\*\*)?\b([A-G](?:#|b|♯|♭)?)(?:\s*(major|minor)\b|([^\s,;:()*\[\]–—.\-!?'"]*))/g;

function readSymbol(root: string, rest: string): string | undefined {
  const r = root.replace('♯', '#').replace('♭', 'b');
  let suffix = rest.replace(/♯/g, '#').replace(/♭/g, 'b').replace(/^min7/, 'm7').replace(/^min(?!or)/, 'm');
  // The whole word must be a chord: "Fret" is not F, "Am9" is Am9.
  if (!suffix) return parseChordSymbol(r) ? r : undefined;
  return parseChordSymbol(r + suffix) ? r + suffix : undefined;
}

function claimedBefore(text: string, at: number): string | undefined {
  // This line, or when the shape opens its line, up to two non-empty lines above ("**Open D major**", blank, shape).
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  let from = lineStart;
  if (text.slice(lineStart, at).replace(/[*`\s-]/g, '').length < 3) {
    let lines = 0;
    let i = lineStart - 1;
    while (i > 0 && lines < 2) {
      const prev = text.lastIndexOf('\n', i - 1);
      if (text.slice(prev + 1, i).trim()) lines++;
      from = prev + 1;
      i = prev;
    }
  }
  const window = text.slice(Math.max(from, at - 160), at);
  let last: string | undefined;
  let lastBold: string | undefined;
  // A run of four or more lone letters is a list of notes or a tuning ("D A D G B E"), not chords.
  const runs = [...window.matchAll(/(?<![\w#♯♭])(?:[A-G][#♯♭b]?\s+){3,}[A-G][#♯♭b]?(?![\w#♯♭])/g)].map((r) => [r.index ?? 0, (r.index ?? 0) + r[0].length]);
  for (const m of window.matchAll(CHORD_WORD)) {
    const idx = m.index ?? 0;
    const before = window.slice(Math.max(0, idx - 2), idx);
    if (/[A-Za-z0-9]$/.test(before)) continue; // inside a word
    if (runs.some(([a, b]) => idx >= a && idx < b)) continue;
    let sym = m[3] ? readSymbol(m[2], m[3] === 'minor' ? 'm' : '') : readSymbol(m[2], m[4] ?? '');
    if (!sym) continue;
    // A bare letter (with its accidental): "G5" or "C7" names a chord even when a bracket or "shape" follows.
    const plain = !m[3] && !m[4];
    const after = window.slice(idx + m[0].length);
    // "the D power chord" names D5; "the D chord" names D.
    const named = /^\s+(power\s+)?chord\b/i.exec(after);
    if (named && plain && !m[3] && !m[4]) {
      if (named[1]) sym = readSymbol(m[2], '5') ?? sym;
      last = sym;
      if (m[1]) lastBold = sym;
      continue;
    }
    // A lone letter is often a string or note name ("the A string", "A–C–E–G"), not a chord.
    if (plain && !m[3] && (/\b(low|high|open|bottom|top|the)\s+$/i.test(window.slice(0, idx)) || /^\s*-?\s*(string|note|shape|form|\()/i.test(after) || /^\s*[–,/]\s*[A-G]/.test(after) || /[A-G][♯♭#b]?\s*[–,/]\s*$/.test(window.slice(0, idx)))) continue;
    // "A common fingering…": the article opening a sentence, not the chord.
    if (sym === 'A' && !m[3] && !m[4] && /^\s+[a-z]/.test(after) && !/^\s+(chord|major|minor|then|and|or|to)\b/.test(after) && /(^|[.!?:]\s+|\n\s*(?:[-*]\s+)?)$/.test(window.slice(0, idx))) continue;
    last = sym;
    if (m[1]) lastBold = sym;
  }
  return lastBold ?? last;
}

export function findShapes(text: string, tuning: Tuning, pref: AccidentalPreference = 'sharps'): ShapeFinding[] {
  const n = tuning.strings.length;
  const found: ShapeFinding[] = [];
  const taken = (s: number, e: number) => found.some((f) => s < f.end && e > f.start);
  for (const [k, re] of patterns(n).entries()) {
    for (const m of text.matchAll(re)) {
      const raw = m[1];
      if (k === 1 && n !== 6 && !/x/i.test(raw)) continue;
      if (k === 1 && /^\d+$/.test(raw) && /^(19|20)\d\d$/.test(raw)) continue;
      const frets = parseFrets(raw, n);
      if (!frets) continue;
      const start = m.index!;
      const end = start + m[0].length;
      if (taken(start, end)) continue;
      found.push({ start, end, frets, ...check(frets, claimedBefore(text, start), tuning, pref) });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Does the shape spell the claimed chord? Inversions and omitted 5ths count; extra or missing chord notes do not. */
export function check(frets: (number | null)[], claimed: string | undefined, tuning: Tuning, pref: AccidentalPreference = 'sharps') {
  const midis = frets.flatMap((f, i) => (f === null ? [] : [tuning.strings[i] + f]));
  const pcs = [...new Set(midis.map(mod12))];
  const bassPc = mod12(Math.min(...midis));
  const best = identifyChord(pcs, { bassPc, pref })[0];
  const actual = best?.chord.label ?? pcs.map((p) => noteLabel(noteFromPc(p, pref))).join(' ');
  if (!claimed) return { verdict: 'unnamed' as const, actual };
  const c = parseChordSymbol(claimed);
  if (!c) return { verdict: 'unnamed' as const, actual };
  const tones = new Set(c.tones.map((t) => t.pc));
  if (c.bass) tones.add(pc(c.bass));
  const required = c.tones.filter((t) => !t.optional).map((t) => t.pc);
  const ok = pcs.every((p) => tones.has(p)) && required.every((p) => pcs.includes(p));
  return { verdict: ok ? ('ok' as const) : ('mismatch' as const), claimed: c.label, actual };
}
