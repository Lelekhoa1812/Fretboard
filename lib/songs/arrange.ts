import { chordOnPc, parseChordSymbol, QUALITY_BY_ID, type Chord } from '../theory/chords';
import { mod12, noteId, pc, type AccidentalPreference } from '../theory/notes';
import { findVoicings, hasOpenShape } from '../theory/voicings';
import { getTuning } from '../theory/instruments';
import { sameHarmony } from './harmony';

/**
 * One song, four arrangements: what a teacher would hand a beginner, an
 * intermediate, an advanced and an expert player. All of it is computed here
 * from the chords, so the model cannot invent a capo or a substitution.
 */

export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface Arrangement {
  level: Level;
  capo: number;
  /** Sections with the chords to play (shapes, relative to the capo). */
  sections: Array<{ name: string; chords: string[] }>;
  /** Distinct chords to play, in order of first use. */
  chords: string[];
  /** How many of those have an open shape. */
  open: number;
  notes: string[];
}

/** Reduce a chord to what a level plays. Beginners: triads; intermediate: sevenths; above: as written. */
export function simplifyChord(c: Chord, level: Level): string {
  const q = c.quality;
  const minor = q.formula.includes('b3');
  if (level === 'beginner') {
    // A dominant 7th with an open shape (E7, A7, D7, G7, C7, B7) is easy and keeps the sound.
    if (q.id === '7' && hasOpenShape(pc(c.root), '7')) return rootText(c) + '7';
    if (q.id === '5') return rootText(c) + '5';
    if ((q.id === 'sus2' || q.id === 'sus4') && hasOpenShape(pc(c.root), q.id)) return rootText(c) + q.id;
    if (q.id === 'dim' || q.id === 'dim7' || q.id === 'm7b5') return rootText(c) + 'm';
    return rootText(c) + (minor ? 'm' : '');
  }
  if (level === 'intermediate') {
    if (['maj', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', '5', '6', 'm6', 'add9', 'dim', 'aug', 'm7b5', 'dim7', '7sus4'].includes(q.id)) return rootText(c) + suffixOf(q.id) + bassText(c);
    // Extensions back to the seventh they extend.
    const seventh = q.formula.includes('b7') ? (minor ? 'm7' : '7') : q.formula.includes('7') ? (minor ? 'm7' : 'maj7') : minor ? 'm' : '';
    return rootText(c) + seventh;
  }
  return c.symbol;
}

const rootText = (c: Chord) => noteId(c.root);
const bassText = (c: Chord) => (c.bass ? '/' + noteId(c.bass) : '');
const suffixOf = (id: string) => (id === 'maj' ? '' : id);

/** A chord moved down by n semitones (the shape played with a capo at fret n). */
export function shapeUnderCapo(symbol: string, capo: number, pref: AccidentalPreference = 'sharps'): string {
  const c = parseChordSymbol(symbol);
  if (!c || !capo) return symbol;
  const moved = chordOnPc(mod12(pc(c.root) - capo), c.quality, pref);
  const bass = c.bass ? chordOnPc(mod12(pc(c.bass) - capo), QUALITY_BY_ID.get('maj')!, pref).root : undefined;
  return moved.symbol + (bass ? '/' + noteId(bass) : '');
}

/** A sheet's chords are shapes under its capo, so as they sound each is that many semitones higher. */
export function soundingChordsOf(chords: string[], capo: number): string[] {
  return capo > 0 ? chords.map((c) => shapeUnderCapo(c, -capo)) : chords;
}

/**
 * A headerless block whose chords the rest of the song mostly never plays is the page's chord legend (or a
 * tuning line read as chords), not music: starting a learner's part on it would open on notes the song lacks.
 */
export function isChordLegend(block: { chords: string[] }, all: Array<{ name: string; chords: string[] }>): boolean {
  const others = new Set(all.filter((o) => o !== block && o.name !== 'Song').flatMap((o) => o.chords));
  const mine = [...new Set(block.chords)];
  return others.size > 0 && mine.filter((c) => others.has(c)).length < mine.length / 2;
}

/** The capo (0–7) that turns the most chords into open shapes; the lowest wins a tie. */
/**
 * Whether a chord has an easy open-position shape on the instrument: the method-book shapes on
 * guitar; on ukulele any shape within the first three frets that uses an open string.
 */
export function isOpenOn(symbol: string, instrument = 'guitar'): boolean {
  const c = parseChordSymbol(symbol);
  if (!c) return false;
  if (instrument === 'guitar') return hasOpenShape(pc(c.root), c.quality.id);
  if (instrument !== 'ukulele') return false;
  return findVoicings(c, getTuning('ukulele', 'standard'), { maxFret: 3, limit: 6 }).some((v) => v.frets.every((f) => f === null || f <= 3) && v.frets.some((f) => f === 0));
}

/** A capo only helps fretted strummed instruments: guitar and ukulele. */
export const usesCapo = (instrument: string) => instrument === 'guitar' || instrument === 'ukulele';

export function bestCapo(symbols: string[], maxCapo = 7, instrument = 'guitar'): { capo: number; open: number } {
  let best = { capo: 0, open: -1 };
  for (let capo = 0; capo <= (usesCapo(instrument) ? maxCapo : 0); capo++) {
    const open = symbols.filter((s) => isOpenOn(shapeUnderCapo(s, capo, 'sharps'), instrument)).length;
    if (open > best.open) best = { capo, open };
  }
  return best;
}

export function arrange(sections: Array<{ name: string; chords: string[] }>, level: Level, originalCapo = 0, instrument = 'guitar'): Arrangement {
  const notes: string[] = [];
  const simplified = sections.map((s) => ({ name: s.name, chords: s.chords.map((x) => { const c = parseChordSymbol(x); return c ? simplifyChord(c, level) : x; }) }));
  // Sounding chords: what the record plays. A sheet written for capo n lists shapes; move them up.
  const sounding = simplified.map((s) => ({ name: s.name, chords: s.chords.map((x) => (originalCapo ? shapeUnderCapo(x, -originalCapo) : x)) }));
  const distinct = [...new Set(sounding.flatMap((s) => s.chords))];
  let capo = 0;
  if (!usesCapo(instrument)) capo = 0;
  else if (level === 'beginner' || level === 'intermediate') {
    const b = bestCapo(distinct, level === 'beginner' ? 7 : 5, instrument);
    const none = bestCapo(distinct, 0, instrument).open;
    // Only use a capo when it really helps: more open shapes than without one.
    if (b.open > none) capo = b.capo;
  } else capo = originalCapo;
  const played = sounding.map((s) => ({ name: s.name, chords: s.chords.map((x) => shapeUnderCapo(x, capo)) }));
  const chords = [...new Set(played.flatMap((s) => s.chords))];
  const open = chords.filter((x) => isOpenOn(x, instrument)).length;
  if (capo) notes.push(`Capo on fret ${capo}; play the shapes shown and it sounds in the original key.`);
  const changed = sections.some((s, i) => s.chords.some((x, j) => parseChordSymbol(x)?.symbol !== parseChordSymbol(simplified[i].chords[j])?.symbol));
  if (changed) notes.push(level === 'beginner' ? 'Some chords are simplified to the basic major or minor chord; it still fits the song.' : 'Extended chords are played as the seventh chords they extend.');
  return { level, capo, sections: played, chords, open, notes };
}

/**
 * A sheet's stated capo is dropped when the other sheets show its chords already sound as written: their
 * sounding chords (their shapes moved up by their own capo) match this sheet's shapes unmoved, and do not match
 * them moved by its capo. Such a sheet writes the chords the record plays and keeps a capo line from another
 * version, which would put a bass or piano part a tone or more out of key.
 */
export function creditableCapo(own: { chords: string[]; capo: number | undefined }, others: Array<{ chords: string[]; capo: number | undefined }>): number | undefined {
  if (!own.capo) return own.capo;
  const sounding = others.filter((o) => o.chords.length >= 3).map((o) => soundingChordsOf(o.chords, o.capo ?? 0));
  if (sounding.length < 2) return own.capo;
  const same = (a: string[], b: string[]) => {
    const h = sameHarmony(a, b);
    return h.agree && h.shift === 0;
  };
  const asWritten = sounding.filter((s) => same(own.chords, s)).length;
  const withCapo = sounding.filter((s) => same(soundingChordsOf(own.chords, own.capo!), s)).length;
  return asWritten >= 2 && asWritten > withCapo ? undefined : own.capo;
}
