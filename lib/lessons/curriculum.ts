import type { QuizTopic } from '../quiz/generate';
import type { Level } from '../theory/rhythm';

/**
 * A learning path from first chords to expert harmony. Each unit is a lesson
 * the coach can teach with start_lesson: goals to aim at, a groove to play,
 * and a quiz topic the app can grade. The coach chooses and adapts units;
 * this list keeps the order sensible and the goals concrete.
 */

export interface Unit {
  id: string;
  level: Level;
  title: string;
  goals: string[];
  groove?: string;
  quiz?: QuizTopic;
  /** Instruments the unit suits; absent means all. */
  for?: Array<'guitar' | 'bass' | 'ukulele'>;
}

export const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced', 'expert'];

export const UNITS: Unit[] = [
  // Beginner: hold the instrument, first chords, keep time.
  { id: 'b1-neck', level: 'beginner', title: 'Know your neck', goals: ['Name the open strings', 'Find natural notes on the lowest two strings', 'Use frets 5 and 7 to tune by ear'], quiz: 'neck_notes' },
  { id: 'b2-first-chords', level: 'beginner', title: 'First open chords', goals: ['Play Em, Am, C, G and D cleanly', 'Check every string rings', 'Change chords in four beats'], groove: 'quarters', for: ['guitar', 'ukulele'] },
  { id: 'b2-roots', level: 'beginner', title: 'Roots and the root–fifth shape', goals: ['Play the root of each chord on the beat', 'Use the root–fifth shape', 'Lock in with a drum loop'], groove: 'quarters', for: ['bass'] },
  { id: 'b3-strumming', level: 'beginner', title: 'Strumming in time', goals: ['Keep the hand moving down-up', 'Play the folk strum D-DU-UDU', 'Count "1 & 2 &" aloud'], groove: 'folk-strum' },
  { id: 'b4-first-song', level: 'beginner', title: 'Your first progression', goals: ['Loop I–V–vi–IV in G', 'Change on beat 1 without stopping', 'Play it at 70 bpm'], groove: 'folk-strum' },
  { id: 'b5-intervals', level: 'beginner', title: 'Hearing and naming intervals', goals: ['Know half and whole steps on one string', 'Name major and minor thirds', 'Spot the octave shape'], quiz: 'intervals' },
  { id: 'b6-minor-pentatonic', level: 'beginner', title: 'Minor pentatonic box 1', goals: ['Play box 1 in A at fret 5', 'Find the root notes inside it', 'Improvise with four notes over Am'], quiz: 'scale_degrees' },

  // Intermediate: barre chords, keys, scales across the neck, more rhythm.
  { id: 'i1-barre', level: 'intermediate', title: 'Barre chords (E and A shapes)', goals: ['Play major and minor barre chords on the 6th and 5th strings', 'Find any chord by its root', 'Relieve tension in the barre'], quiz: 'find_on_string', for: ['guitar'] },
  { id: 'i2-keys', level: 'intermediate', title: 'Chords in a key', goals: ['Build the seven chords of a major key', 'Use Roman numerals', 'Transpose a progression with a capo or barre chords'], quiz: 'key_chords' },
  { id: 'i3-major-scale', level: 'intermediate', title: 'Major scale across the neck', goals: ['Play the major scale in two positions', 'Name the degrees', 'Connect it to the relative minor'], quiz: 'scale_degrees' },
  { id: 'i4-sevenths', level: 'intermediate', title: 'Seventh chords', goals: ['Spell maj7, m7 and 7', 'Play them with roots on the 6th and 5th strings', 'Hear the difference between maj7 and 7'], quiz: 'chord_spelling' },
  { id: 'i5-blues', level: 'intermediate', title: '12-bar blues and the shuffle', goals: ['Play the 12-bar form in A and E', 'Keep a shuffle feel', 'Solo with the minor pentatonic over it'], groove: 'blues-shuffle' },
  { id: 'i6-rhythm-styles', level: 'intermediate', title: 'Rhythm across styles', goals: ['Play boom-chick, waltz and reggae skank', 'Switch grooves without losing time', 'Use palm muting'], groove: 'boom-chick' },
  { id: 'i7-pentatonic-neck', level: 'intermediate', title: 'Pentatonic across the neck', goals: ['Link the five pentatonic boxes', 'Slide between positions', 'Phrase with bends and vibrato'], quiz: 'neck_notes' },

  // Advanced: modes, CAGED, arpeggios, jazz harmony, sixteenth feels.
  { id: 'a1-caged', level: 'advanced', title: 'CAGED and chord shapes up the neck', goals: ['See the five shapes of one chord', 'Connect each shape to its scale and arpeggio', 'Play one progression in three positions'], for: ['guitar'] },
  { id: 'a2-modes', level: 'advanced', title: 'Modes and their colour notes', goals: ['Hear Dorian\'s 6th, Mixolydian\'s ♭7 and Lydian\'s ♯4', 'Pick a mode from a progression', 'Improvise over a one-chord vamp'], quiz: 'scale_degrees' },
  { id: 'a3-arpeggios', level: 'advanced', title: 'Arpeggios and chord-tone soloing', goals: ['Play maj7, m7, 7 and m7♭5 arpeggios', 'Target 3rds on chord changes', 'Mix arpeggios with scale runs'], quiz: 'chord_spelling' },
  { id: 'a4-two-five-one', level: 'advanced', title: 'ii–V–I in major and minor', goals: ['Comp ii–V–I with shell voicings', 'Follow the guide tones (3rds and 7ths)', 'Play it in four keys'], groove: 'freddie-green', quiz: 'key_chords' },
  { id: 'a5-funk', level: 'advanced', title: 'Sixteenth-note funk rhythm', goals: ['Keep a constant sixteenth motion', 'Use ghost strums and muted chucks', 'Play small 9th chords on the top strings'], groove: 'funk-sixteenths' },
  { id: 'a6-fingerstyle', level: 'advanced', title: 'Travis picking and fingerstyle', goals: ['Keep an independent alternating thumb', 'Add melody notes on top', 'Play a full progression fingerstyle'], groove: 'travis', for: ['guitar', 'ukulele'] },

  // Expert: reharmonisation, melodic minor, voice leading, odd meters.
  { id: 'e1-reharm', level: 'expert', title: 'Reharmonisation', goals: ['Use secondary dominants and tritone substitutes', 'Borrow chords from the parallel minor', 'Reharmonise a simple melody'] },
  { id: 'e2-melodic-minor', level: 'expert', title: 'Melodic minor and altered sounds', goals: ['Play the altered scale over V7alt', 'Use Lydian dominant over non-resolving 7ths', 'Resolve tensions to chord tones'] },
  { id: 'e3-voice-leading', level: 'expert', title: 'Voice leading and drop voicings', goals: ['Play drop-2 voicings on the middle strings', 'Move each voice by the smallest step', 'Comp a standard with smooth inner lines'], for: ['guitar'] },
  { id: 'e4-symmetric', level: 'expert', title: 'Diminished and whole-tone colour', goals: ['Use the half–whole diminished scale over 7♭9', 'Play whole-tone lines over augmented sounds', 'See the symmetric shapes on the neck'] },
  { id: 'e5-odd-meters', level: 'expert', title: 'Odd meters and polyrhythm', goals: ['Feel 5/4 and 7/8 as groupings of 2s and 3s', 'Play 3 against 2', 'Keep a riff steady across bar lines'] },
  { id: 'e6-arranging', level: 'expert', title: 'Chord-melody arranging', goals: ['Put a melody on top of chord voicings', 'Fill gaps with bass movement', 'Arrange a whole tune for solo instrument'] },
];

const family = (instrument: string) => (instrument.startsWith('bass') ? 'bass' : instrument === 'ukulele' ? 'ukulele' : 'guitar');

export function unitsFor(level: Level, instrument = 'guitar'): Unit[] {
  const f = family(instrument);
  return UNITS.filter((u) => u.level === level && (!u.for || u.for.includes(f)));
}

export function nextLevel(level: Level): Level | null {
  const i = LEVELS.indexOf(level);
  return i >= 0 && i < LEVELS.length - 1 ? LEVELS[i + 1] : null;
}

/** Quiz difficulty that suits a learner level. */
export function quizLevelFor(level: Level | null | undefined): 'easy' | 'medium' | 'hard' {
  return level === 'beginner' || !level ? 'easy' : level === 'intermediate' ? 'medium' : 'hard';
}
