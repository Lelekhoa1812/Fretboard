import { parseChordSymbol, type Chord } from './chords';
import { noteId, parseInterval, spell, type Note } from './notes';
import type { Level } from './rhythm';

/**
 * Genre and style knowledge as data: the progressions, scales, chord colours
 * and grooves a teacher reaches for first in each style. Progressions are
 * Roman numerals relative to the major scale on the tonic (bVII, bIII and so
 * on for borrowed chords), so they realise exactly in any key.
 */

export interface Style {
  id: string;
  name: string;
  summary: string;
  bpm: [number, number];
  progressions: { name: string; numerals: string[]; note?: string }[];
  /** Scales to solo or write melodies with. `on` is the numeral the scale starts on (default the tonic). */
  scales: { scale: string; on?: string; why: string }[];
  /** Chord colours typical of the style, as chord-quality ids. */
  colours: string[];
  grooves: string[];
  techniques: string[];
  practice: Record<Level, string>;
}

export const STYLES: Style[] = [
  {
    id: 'blues', name: 'Blues', bpm: [50, 140],
    summary: 'Dominant seventh chords on I, IV and V, a 12-bar form, a shuffle or slow 12/8 feel, and the minor pentatonic or blues scale played over major chords.',
    progressions: [
      { name: '12-bar blues', numerals: ['I7', 'I7', 'I7', 'I7', 'IV7', 'IV7', 'I7', 'I7', 'V7', 'IV7', 'I7', 'V7'] },
      { name: 'Quick-change 12-bar', numerals: ['I7', 'IV7', 'I7', 'I7', 'IV7', 'IV7', 'I7', 'I7', 'V7', 'IV7', 'I7', 'V7'], note: 'Goes to IV in bar 2.' },
      { name: 'Minor blues', numerals: ['i7', 'i7', 'i7', 'i7', 'iv7', 'iv7', 'i7', 'i7', 'bVI7', 'V7', 'i7', 'V7'] },
    ],
    scales: [
      { scale: 'pentatonicMinor', why: 'The core blues sound, even over major chords.' },
      { scale: 'blues', why: 'Minor pentatonic plus the ♭5 "blue note" as a passing tone.' },
      { scale: 'majorBlues', why: 'Brighter, country-blues colour; mix with the minor pentatonic.' },
      { scale: 'mixolydian', why: 'Matches each dominant seventh; target its 3rd when the chord changes.' },
    ],
    colours: ['7', '9', '13', '7#9'],
    grooves: ['blues-shuffle', 'twelve-eight'],
    techniques: ['string bends to pitch', 'vibrato', 'call-and-response phrasing', 'shuffle rhythm with the 5–6 boogie riff'],
    practice: {
      beginner: 'Learn the 12-bar form with E7, A7 and B7 open chords and count the bars aloud.',
      intermediate: 'Play the shuffle riff on the low strings, then the minor pentatonic box 1 over a backing.',
      advanced: 'Target the 3rd of each chord as it changes and mix major and minor pentatonic.',
      expert: 'Jazz-blues: add ii–V turnarounds, diminished passing chords and altered dominants on V.',
    },
  },
  {
    id: 'rock', name: 'Rock', bpm: [90, 180],
    summary: 'Power chords and open chords driven by eighth-note downstrokes, I–IV–V and borrowed ♭VII and ♭VI chords, minor pentatonic riffs and solos.',
    progressions: [
      { name: 'I–IV–V', numerals: ['I', 'IV', 'V', 'IV'] },
      { name: 'Mixolydian rock (I–♭VII–IV)', numerals: ['I', 'bVII', 'IV', 'I'] },
      { name: 'Aeolian rock (i–♭VI–♭VII)', numerals: ['i', 'bVI', 'bVII', 'i'] },
    ],
    scales: [
      { scale: 'pentatonicMinor', why: 'Riffs and solos.' },
      { scale: 'mixolydian', why: 'Fits progressions with ♭VII.' },
      { scale: 'minor', why: 'Minor-key rock and ballads.' },
    ],
    colours: ['5', 'maj', 'sus4', 'add9'],
    grooves: ['rock-downs', 'eighths'],
    techniques: ['palm muting', 'power chords on the low strings', 'riffs from the pentatonic', 'accenting 2 and 4'],
    practice: {
      beginner: 'Power chords on the 6th and 5th strings with steady downstrokes.',
      intermediate: 'Palm-muted eighths switching to open strums in a chorus; pentatonic riffs.',
      advanced: 'Double stops, bends and lead lines that target chord tones.',
      expert: 'Odd-meter riffs, modal mixture and arranging two guitar parts.',
    },
  },
  {
    id: 'pop', name: 'Pop', bpm: [70, 130],
    summary: 'Diatonic progressions that loop (I–V–vi–IV and its rotations), open or capo chords, steady strumming and add9 or sus colours.',
    progressions: [
      { name: 'I–V–vi–IV', numerals: ['I', 'V', 'vi', 'IV'] },
      { name: 'vi–IV–I–V', numerals: ['vi', 'IV', 'I', 'V'] },
      { name: '50s (I–vi–IV–V)', numerals: ['I', 'vi', 'IV', 'V'] },
      { name: 'IV–I–V–vi', numerals: ['IV', 'I', 'V', 'vi'] },
    ],
    scales: [
      { scale: 'pentatonicMajor', why: 'Hooks and melodies.' },
      { scale: 'major', why: 'The full key for melodies and fills.' },
    ],
    colours: ['maj', 'm', 'add9', 'sus2', 'sus4'],
    grooves: ['folk-strum', 'eighths', 'ballad-arpeggio'],
    techniques: ['capo to change key', 'dynamics between verse and chorus', 'sus and add9 embellishments'],
    practice: {
      beginner: 'Loop I–V–vi–IV with G, D, Em and C using the folk strum.',
      intermediate: 'Same loop with a capo and add9/sus voicings; vary the strum per section.',
      advanced: 'Re-voice the loop higher up the neck and write a melody over it.',
      expert: 'Reharmonise the loop with secondary dominants and borrowed chords.',
    },
  },
  {
    id: 'folk', name: 'Folk and singer-songwriter', bpm: [60, 130],
    summary: 'Open chords that ring, I–IV–V with ii and vi, waltz and folk strums, fingerpicking and alternate tunings.',
    progressions: [
      { name: 'I–IV–I–V', numerals: ['I', 'IV', 'I', 'V'] },
      { name: 'I–vi–ii–V', numerals: ['I', 'vi', 'ii', 'V'] },
      { name: 'Waltz I–IV–V–I', numerals: ['I', 'IV', 'V', 'I'] },
    ],
    scales: [{ scale: 'major', why: 'Melodies and bass runs.' }, { scale: 'pentatonicMajor', why: 'Simple fills.' }],
    colours: ['maj', 'm', 'sus2', 'sus4', 'add9'],
    grooves: ['folk-strum', 'waltz', 'travis', 'ballad-arpeggio'],
    techniques: ['bass runs between chords', 'hammer-ons inside open chords', 'Travis picking', 'DADGAD and open tunings'],
    practice: {
      beginner: 'Change between G, C and D cleanly with the folk strum.',
      intermediate: 'Add bass walk-ups between chords and a waltz strum.',
      advanced: 'Travis picking with a steady thumb under a melody.',
      expert: 'Arrange a song solo in DADGAD with melody, bass and harmony.',
    },
  },
  {
    id: 'country', name: 'Country and bluegrass', bpm: [90, 180],
    summary: 'Major keys, I–IV–V with V of V, boom-chick bass-strum patterns, major pentatonic licks and hybrid picking.',
    progressions: [
      { name: 'I–IV–I–V', numerals: ['I', 'IV', 'I', 'V'] },
      { name: 'I–II7–V7–I (V of V)', numerals: ['I', 'II7', 'V7', 'I'] },
    ],
    scales: [
      { scale: 'pentatonicMajor', why: 'Classic country licks.' },
      { scale: 'majorBlues', why: 'Adds the ♭3 slide into the 3rd.' },
      { scale: 'mixolydian', why: 'Over dominant chords.' },
    ],
    colours: ['maj', '7', '6'],
    grooves: ['boom-chick', 'folk-strum', 'travis'],
    techniques: ['alternating bass', 'hybrid picking', 'double-stop bends', 'bass runs'],
    practice: {
      beginner: 'Boom-chick on G, C and D: root on 1, strum on 2.',
      intermediate: 'Alternate bass to the fifth and add walk-ups.',
      advanced: 'Hybrid-picked major pentatonic licks with double stops.',
      expert: 'Bluegrass crosspicking at tempo and chromatic passing tones.',
    },
  },
  {
    id: 'jazz', name: 'Jazz', bpm: [60, 260],
    summary: 'Seventh chords and extensions, ii–V–I and turnarounds, swing comping with shell voicings, and soloing by chord tones and modes.',
    progressions: [
      { name: 'Major ii–V–I', numerals: ['ii7', 'V7', 'Imaj7', 'Imaj7'] },
      { name: 'Minor ii–V–i', numerals: ['iiø7', 'V7', 'i7', 'i7'] },
      { name: 'Turnaround (I–vi–ii–V)', numerals: ['Imaj7', 'vi7', 'ii7', 'V7'] },
      { name: 'Rhythm-changes A (simplified)', numerals: ['Imaj7', 'vi7', 'ii7', 'V7', 'iii7', 'vi7', 'ii7', 'V7'] },
    ],
    scales: [
      { scale: 'dorian', on: 'ii', why: 'Over the ii chord.' },
      { scale: 'mixolydian', on: 'V', why: 'Over an unaltered V7.' },
      { scale: 'major', why: 'Over Imaj7 (avoid leaning on the 4th).' },
      { scale: 'melodicMinor', why: 'Its modes give the altered and Lydian dominant sounds.' },
    ],
    colours: ['maj7', 'm7', '7', 'm7b5', '9', '13', '6add9', '7alt'],
    grooves: ['freddie-green', 'charleston', 'bossa'],
    techniques: ['shell voicings (root, 3rd, 7th)', 'guide-tone lines', 'swing eighths', 'tritone substitution'],
    practice: {
      beginner: 'Learn maj7, m7 and 7 shapes with roots on the 6th and 5th strings.',
      intermediate: 'Comp a ii–V–I in all keys with shell voicings, four to the bar.',
      advanced: 'Solo over ii–V–I by targeting 3rds and 7ths (guide tones).',
      expert: 'Tritone subs, altered dominants and melodic-minor modes over a standard.',
    },
  },
  {
    id: 'funk', name: 'Funk', bpm: [85, 120],
    summary: 'One- or two-chord vamps on dominant 9ths and minor 7ths, tight sixteenth-note strumming with muted chucks, small voicings on the top strings.',
    progressions: [
      { name: 'One-chord vamp', numerals: ['I9', 'I9'] },
      { name: 'Minor vamp (i–IV)', numerals: ['i7', 'IV9'] },
      { name: 'Dorian vamp', numerals: ['i7', 'i7', 'IV7', 'IV7'] },
    ],
    scales: [
      { scale: 'dorian', why: 'Minor funk vamps (i–IV).' },
      { scale: 'mixolydian', why: 'Dominant vamps.' },
      { scale: 'pentatonicMinor', why: 'Single-note riffs.' },
    ],
    colours: ['9', '7#9', 'm7', '13', '7sus4'],
    grooves: ['funk-sixteenths'],
    techniques: ['sixteenth-note hand motion', 'fretting-hand muting', 'three-note voicings on the top strings', 'single-note lines locked to the bass'],
    practice: {
      beginner: 'Mute all strings and strum continuous sixteenths at 70 bpm, accenting beats.',
      intermediate: 'Add a 9th chord on the beats and chucks on 2 and 4.',
      advanced: 'Move small voicings by a fret for chromatic approach chords.',
      expert: 'Interlock a guitar part with a bass line and vary the syncopation.',
    },
  },
  {
    id: 'reggae', name: 'Reggae and ska', bpm: [65, 200],
    summary: 'Off-beat guitar chops (beats 2 and 4 in reggae, every "&" in ska), simple diatonic progressions, small voicings on the top strings.',
    progressions: [
      { name: 'I–IV', numerals: ['I', 'IV'] },
      { name: 'I–V–vi–IV', numerals: ['I', 'V', 'vi', 'IV'] },
      { name: 'Minor i–iv', numerals: ['i', 'iv'] },
    ],
    scales: [{ scale: 'major', why: 'Melodies.' }, { scale: 'minor', why: 'Minor-key roots reggae.' }],
    colours: ['maj', 'm', 'm7'],
    grooves: ['reggae-skank', 'ska-upbeats'],
    techniques: ['choking chords short', 'three-string voicings', 'leaving space for the bass'],
    practice: {
      beginner: 'Choke a three-string chord on beats 2 and 4 and stay silent elsewhere.',
      intermediate: 'Keep the skank in time at 70 bpm while changing chords.',
      advanced: 'Add the "bubble" organ-style double chop and muted scratches.',
      expert: 'Arrange guitar, bass and keys parts so they never collide.',
    },
  },
  {
    id: 'metal', name: 'Metal', bpm: [90, 220],
    summary: 'Low power chords and riffs, often in drop D, minor and Phrygian keys, palm-muted gallops and downpicking.',
    progressions: [
      { name: 'i–♭VI–♭VII', numerals: ['i5', 'bVI5', 'bVII5', 'i5'] },
      { name: 'Phrygian i–♭II', numerals: ['i5', 'bII5', 'i5', 'bII5'] },
    ],
    scales: [
      { scale: 'minor', why: 'Natural minor riffs.' },
      { scale: 'phrygian', why: 'The dark ♭2.' },
      { scale: 'harmonicMinor', why: 'Neoclassical leads.' },
      { scale: 'phrygianDominant', why: 'Exotic, Middle-Eastern colour.' },
    ],
    colours: ['5', 'm', 'dim'],
    grooves: ['gallop', 'rock-downs'],
    techniques: ['palm muting', 'downpicking endurance', 'drop D power chords with one finger', 'alternate picking'],
    practice: {
      beginner: 'Palm-muted eighths on the open low string, then one-finger power chords in drop D.',
      intermediate: 'Gallop rhythm at 100 bpm, raising 5 bpm a day when clean.',
      advanced: 'Tremolo picking and fast alternate picking with a metronome.',
      expert: 'Polyrhythmic riffs and odd-meter phrasing.',
    },
  },
  {
    id: 'bossa', name: 'Bossa nova', bpm: [110, 150],
    summary: 'Jazz harmony with a gentle Brazilian rhythm: thumb on the bass, fingers syncopated, major sevenths, minor sevenths and ii–V movement.',
    progressions: [
      { name: 'ii–V–I', numerals: ['ii7', 'V7', 'Imaj7', 'Imaj7'] },
      { name: 'I–II7–ii–V', numerals: ['Imaj7', 'II7', 'ii7', 'V7'] },
    ],
    scales: [{ scale: 'major', why: 'Melodies.' }, { scale: 'dorian', on: 'ii', why: 'Over ii chords.' }],
    colours: ['maj7', 'm7', '7', '6add9', 'm7b5', '7b9'],
    grooves: ['bossa'],
    techniques: ['thumb independence', 'fingerstyle without a pick', 'four-note voicings with the root on the bass strings'],
    practice: {
      beginner: 'Learn Cmaj7 and Dm7 shapes with the root on the 5th string.',
      intermediate: 'Thumb steady on root–fifth while the fingers play on 1.',
      advanced: 'Add the syncopated finger pattern at a slow tempo.',
      expert: 'Chord-melody arrangement with passing diminished chords.',
    },
  },
  {
    id: 'soul', name: 'Soul and R&B', bpm: [60, 110],
    summary: 'Rich seventh and ninth chords, gospel-tinged I–IV movement, 6/8 and 12/8 ballads, double stops and sliding thirds and sixths.',
    progressions: [
      { name: 'I–iii–IV–V', numerals: ['Imaj7', 'iii7', 'IVmaj7', 'V7'] },
      { name: 'Neo-soul (IV–iii–ii–I)', numerals: ['IVmaj7', 'iii7', 'ii7', 'Imaj7'] },
      { name: 'Minor soul (i–iv)', numerals: ['i9', 'iv9'] },
    ],
    scales: [{ scale: 'pentatonicMajor', why: 'Fills between vocal lines.' }, { scale: 'dorian', why: 'Minor grooves.' }],
    colours: ['maj7', 'm7', 'm9', '9', '13', 'add9'],
    grooves: ['six-eight-arpeggio', 'twelve-eight', 'ballad-arpeggio'],
    techniques: ['double stops in 3rds and 6ths', 'hammer-ons inside chords', 'sliding into chords'],
    practice: {
      beginner: 'Strum Cmaj7, Am7, Fmaj7 and G7 slowly in 6/8.',
      intermediate: 'Sixths double stops over I–IV.',
      advanced: 'Embellish chords with hammer-ons and slides in time.',
      expert: 'Neo-soul voicings with extensions and chromatic approach chords.',
    },
  },
  {
    id: 'punk', name: 'Punk', bpm: [150, 220],
    summary: 'Fast downstroked power chords, three or four chords, raw energy.',
    progressions: [{ name: 'I–IV–V', numerals: ['I5', 'IV5', 'V5', 'IV5'] }, { name: 'I–V–vi–IV', numerals: ['I5', 'V5', 'vi5', 'IV5'] }],
    scales: [{ scale: 'pentatonicMinor', why: 'Short leads.' }],
    colours: ['5', 'maj'],
    grooves: ['rock-downs', 'ska-upbeats'],
    techniques: ['downpicking stamina', 'power-chord shifts along one string', 'palm-muted verses, open choruses'],
    practice: {
      beginner: 'Power chords on the 6th string moving to the 5th string, all downstrokes.',
      intermediate: 'Downstrokes at 160 bpm for a full minute without tensing.',
      advanced: 'Tight starts and stops with a drummer or metronome.',
      expert: 'Write a song with dynamic contrast and a key change.',
    },
  },
];

export const STYLE_BY_ID = new Map(STYLES.map((s) => [s.id, s]));

const NUMERAL = /^([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/;
const DEGREE: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7' };

/**
 * Turn a Roman numeral into a chord in a key: upper case is major, lower case
 * minor, a suffix adds the colour (V7, ii7, Imaj7, iiø7, vii°, bVII, I9, i5).
 * Degrees are measured from the major scale on the tonic.
 */
export function realiseNumeral(numeral: string, tonic: Note): Chord | null {
  const m = NUMERAL.exec(numeral.trim());
  if (!m) return null;
  const [, acc, num, rawSuffix] = m;
  const shift = acc === 'b' || acc === '♭' ? 'b' : acc === '#' || acc === '♯' ? '#' : '';
  const root = spell(tonic, parseInterval(shift + DEGREE[num.toLowerCase()]));
  const lower = num === num.toLowerCase();
  let s = rawSuffix.trim();
  let suffix: string;
  if (/^(°|o|dim)$/.test(s)) suffix = 'dim';
  else if (/^(°7|o7|dim7)$/.test(s)) suffix = 'dim7';
  else if (/^(ø|ø7|m7b5)$/.test(s)) suffix = 'm7b5';
  else if (s === '+') suffix = 'aug';
  else if (s === '5') suffix = '5';
  else if (lower) {
    if (s === 'maj7') s = '(maj7)';
    suffix = 'm' + s;
  } else suffix = s;
  return parseChordSymbol(noteId(root) + suffix);
}

export function realiseProgression(numerals: string[], tonic: Note): (Chord | null)[] {
  return numerals.map((n) => realiseNumeral(n, tonic));
}
