import { INSTRUMENT_BY_ID, getTuning } from '../theory/instruments';
import { identifyChord } from '../theory/chords';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from '../theory/notes';

export interface Heard {
  /** The note or chord, large: "B", "C", "Am7". */
  name: string;
  /** Where it was played, or what the chord is: "A string, fret 2", "C major: C E G". */
  where: string;
}

/**
 * Names what the learner is playing: one note with its string and fret (or its octave on a
 * keyboard), or, when two or more sound together, the chord they make.
 */
export function describePlayed(
  sounding: number[],
  last: { midi: number; pos?: { string: number; fret: number } },
  { instrument, tuning, accidentals }: { instrument: string; tuning: string; accidentals: AccidentalPreference },
): Heard {
  const name = (m: number) => noteLabel(noteFromPc(mod12(m), accidentals));
  const midis = [...new Set(sounding)].sort((a, b) => a - b);
  if (midis.length >= 2) {
    const best = identifyChord(midis.map(mod12), { bassPc: mod12(midis[0]), pref: accidentals })[0];
    const notes = [...new Set(midis.map(name))].join(' ');
    if (best && best.missing.length === 0 && best.extra.length === 0) return { name: best.chord.label, where: `${best.chord.name}: ${best.chord.tones.filter((t) => midis.some((m) => mod12(m) === t.pc)).map((t) => t.label).join(' ')}` };
    return { name: notes, where: best ? `Close to ${best.chord.label} (${best.chord.name})` : 'No chord name for these notes' };
  }
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const octave = Math.floor(last.midi / 12) - 1;
  if (!last.pos || inst?.family === 'keyboard') return { name: `${name(last.midi)}${octave}`, where: `Octave ${octave}` };
  const strings = getTuning(instrument, tuning).strings;
  const open = name(strings[last.pos.string]);
  // Two strings with one name (a guitar's two Es) are told apart as low and high.
  const same = strings.filter((m) => name(m) === open).length > 1;
  const side = same ? (last.pos.string === 0 ? 'low ' : last.pos.string === strings.length - 1 ? 'high ' : '') : '';
  const place = last.pos.fret === 0 ? 'open' : `${inst?.family === 'bowed' ? 'position' : 'fret'} ${last.pos.fret}`;
  return { name: name(last.midi), where: `${side}${open} string, ${place}` };
}
