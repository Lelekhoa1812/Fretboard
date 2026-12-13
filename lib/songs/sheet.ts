import { parseChordSymbol } from '../theory/chords';

/**
 * Reads a chord sheet found on the web and keeps only what a teacher needs:
 * sections, their chord sequences, and key, capo, tempo and tuning. Lyric lines
 * are dropped here, in code, so lyrics never reach the model or the user.
 */

export interface SheetSection {
  name: string;
  chords: string[];
}
export interface ChordSheet {
  key?: string;
  capo?: number;
  bpm?: number;
  tuning?: string;
  sections: SheetSection[];
  /** Distinct chords in order of first use. */
  chords: string[];
  /** Lines of chords read, and lines of words sung under them (counted, never kept). */
  chordLines: number;
  lyricLines: number;
}

const SECTION = /^\s*[[(]?\s*(intro|verse|pre-?chorus|chorus|bridge|outro|solo|guitar solo|interlude|instrumental|hook|refrain|break|coda|riff|middle 8|post-?chorus|tag)(\s*\d+)?\s*[\])]?\s*:?\s*(.*)$/i;
// A chord token: capital root, so lyric words like "a" or "Em-" fragments are not chords.
const CHORD_TOKEN = /^[A-G](?:#|b|♯|♭)?[^\s/|]*(?:\/[A-G](?:#|b|♯|♭)?)?$/;

function chordOf(token: string): string | null {
  const t = token.replace(/^[(|[]+|[)|\]]+$/g, '').replace(/[*,.]+$/, '');
  if (!t || !CHORD_TOKEN.test(t)) return null;
  const c = parseChordSymbol(t);
  return c ? c.symbol : null;
}

/** The chords on a line if it is a chord line (nearly every token a chord), else null. */
function chordLine(line: string): string[] | null {
  const tokens = line
    .replace(/\[([A-G][^\]]{0,10})\]/g, ' $1 ')
    .split(/[\s|]+/)
    .map((x) => x.trim())
    .filter((x) => x && !/^(x\d+|\d+x|[-–—.:%]+|n\.?c\.?|\/+)$/i.test(x));
  if (!tokens.length || tokens.length > 24) return null;
  const chords = tokens.map(chordOf);
  const found = chords.filter((c): c is string => !!c);
  if (!found.length) return null;
  // One stray word in a chord line ("(x2)", "riff") is fine; a lyric line is not.
  return found.length / tokens.length >= 0.75 ? found : null;
}

/** ChordPro-style "[G]Words [C]more" lines: the chords in brackets, words discarded. */
function inlineChords(line: string): string[] | null {
  const m = [...line.matchAll(/\[([A-G][^\]\s]{0,10})\]/g)].map((x) => chordOf(x[1])).filter((c): c is string => !!c);
  return m.length && /[a-z]{3,}/i.test(line.replace(/\[[^\]]*\]/g, '')) ? m : null;
}

export function readChordSheet(input: unknown): ChordSheet {
  const sheet: ChordSheet = { sections: [], chords: [], chordLines: 0, lyricLines: 0 };
  // Pages can arrive in other shapes from a provider; only text is read.
  if (typeof input !== 'string') return sheet;
  const text = input;
  const key = /\bkey(?:\s+of)?\s*[:=-]?\s*([A-G](?:#|b|♯|♭)?m?)\b(?!\w)/i.exec(text);
  if (key) sheet.key = parseChordSymbol(key[1])?.symbol;
  const capo = /\bcapo\s*[:=-]?\s*(?:on\s*)?(?:fret\s*)?(\d{1,2}|no capo|none)/i.exec(text) ?? /(\d{1,2})(?:st|nd|rd|th)\s+fret\s+capo/i.exec(text);
  if (capo) sheet.capo = /\d/.test(capo[1]) ? Math.min(11, Number(capo[1])) : 0;
  const bpm = /(\d{2,3})\s*bpm\b/i.exec(text) ?? /\btempo\s*[:=-]?\s*(\d{2,3})\b/i.exec(text);
  if (bpm && Number(bpm[1]) >= 40 && Number(bpm[1]) <= 240) sheet.bpm = Number(bpm[1]);
  const tuning = /\btuning\s*[:=-]?\s*([A-Ga-g#b♯♭ ]{6,20}|standard|drop d|half step down|eb|open [a-g])/i.exec(text);
  if (tuning) sheet.tuning = tuning[1].trim();

  let current: SheetSection | null = null;
  const push = (chords: string[]) => {
    if (!current) {
      current = { name: 'Song', chords: [] };
      sheet.sections.push(current);
    }
    current.chords.push(...chords);
  };
  let afterChords = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/ /g, ' ').trimEnd();
    if (!line.trim()) continue;
    // "Tuning: G C E A" is a label and four letters, which look like chords: it names the strings, not the song.
    if (/^\s*(?:tuning|tuned|capo|key|tempo|bpm)\b\s*[:=-]/i.test(line)) continue;
    const sec = SECTION.exec(line);
    if (sec && line.trim().length < 60) {
      const name = (sec[1][0].toUpperCase() + sec[1].slice(1).toLowerCase() + (sec[2] ?? '')).replace(/\s+/g, ' ').trim();
      current = { name, chords: [] };
      sheet.sections.push(current);
      const rest = sec[3] ? chordLine(sec[3]) : null;
      if (rest) current.chords.push(...rest);
      afterChords = !!rest;
      continue;
    }
    const block = chordLine(line);
    const inline = block ? null : inlineChords(line);
    const chords = block ?? inline;
    if (chords) {
      push(chords);
      sheet.chordLines++;
      // Words around inline [G] chords are sung words.
      if (inline && /[a-z]{2,}\s+[a-z]{2,}/i.test(line.replace(/\[[^\]]*\]/g, ''))) sheet.lyricLines++;
    } else if (afterChords && line.trim().length < 90 && line.trim().split(/\s+/).length >= 3) {
      // A short line of words straight under a chord line is a sung line.
      sheet.lyricLines++;
    }
    afterChords = !!block;
  }
  sheet.sections = sheet.sections.filter((s) => s.chords.length > 0);
  // A sheet that never named its sections is one long "Song": still useful, but say so by the name.
  sheet.chords = [...new Set(sheet.sections.flatMap((s) => s.chords))];
  return sheet;
}

/** Repeats collapse to a loop: "G C G C G C" -> "G C" (x3), so a section reads like a chart. */
export function loopOf(chords: string[]): { loop: string[]; times: number } {
  for (let n = 1; n <= Math.floor(chords.length / 2); n++) {
    if (chords.length % n) continue;
    const head = chords.slice(0, n);
    if (chords.every((c, i) => c === head[i % n])) return { loop: head, times: chords.length / n };
  }
  return { loop: chords, times: 1 };
}
