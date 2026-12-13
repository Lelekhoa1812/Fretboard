/**
 * Strumming and picking patterns as data. A pattern is one bar written as one
 * character per step, so the coach can name a groove and the app can draw,
 * count and play it exactly. The model never invents timing; it picks a
 * groove from this library or writes a pattern that is checked here.
 *
 *   D  down strum            U  up strum (higher strings)
 *   d  light down (ghost)    u  light up (ghost)
 *   S  short, choked strum (reggae skank, jazz stab)
 *   X  muted chuck (fretting hand relaxed, percussive)
 *   B  bass note (root, thumb)   b  alternate bass (next string)
 *   P  fingers pluck the top strings together
 *   -  no stroke (hand keeps moving, or let it ring)
 */

export const STROKES = 'DUduSXBbP-';
export type Stroke = 'D' | 'U' | 'd' | 'u' | 'S' | 'X' | 'B' | 'b' | 'P' | '-';

export type Meter = '4/4' | '3/4' | '6/8' | '12/8';
export const METERS: Record<Meter, { beats: number; perBeat: 2 | 3 | 4 }> = {
  '4/4': { beats: 4, perBeat: 2 },
  '3/4': { beats: 3, perBeat: 2 },
  '6/8': { beats: 2, perBeat: 3 },
  '12/8': { beats: 4, perBeat: 3 },
};

export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface Groove {
  id: string;
  name: string;
  genres: string[];
  meter: Meter;
  /** Steps per beat: 2 = eighths, 4 = sixteenths, 3 = triplets (or the three eighths of a 6/8 beat). */
  perBeat: 2 | 3 | 4;
  pattern: string;
  /** 0 = straight; 0.67 = full triplet swing on the off-beat eighths. Only for perBeat 2. */
  swing?: number;
  bpm: [number, number];
  level: Level;
  how: string;
}

const g = (x: Groove) => x;

export const GROOVES: Groove[] = [
  g({ id: 'quarters', name: 'Quarter-note downstrums', genres: ['pop', 'rock', 'folk'], meter: '4/4', perBeat: 2, pattern: 'D-D-D-D-', bpm: [60, 110], level: 'beginner', how: 'One down strum on every beat. Count "1 2 3 4" aloud and keep the strumming hand loose from the wrist.' }),
  g({ id: 'eighths', name: 'Straight eighths', genres: ['pop', 'rock', 'folk'], meter: '4/4', perBeat: 2, pattern: 'DUDUDUDU', bpm: [60, 120], level: 'beginner', how: 'Down on the numbers, up on the "&". The hand never stops: down-up like a pendulum.' }),
  g({ id: 'folk-strum', name: 'Folk strum (D-DU-UDU)', genres: ['folk', 'pop', 'country', 'singer-songwriter'], meter: '4/4', perBeat: 2, pattern: 'D-DU-UDU', bpm: [70, 120], level: 'beginner', how: 'The hand keeps going down-up on every eighth; it just misses the strings on the "&" of 1 and on beat 3. Say "down, down-up, up-down-up".' }),
  g({ id: 'rock-downs', name: 'Driving downstrokes', genres: ['rock', 'punk', 'metal'], meter: '4/4', perBeat: 2, pattern: 'DDDDDDDD', bpm: [100, 180], level: 'beginner', how: 'Every eighth note is a downstroke, usually palm-muted on power chords. Small movements, accent beats 2 and 4 to lock with the snare.' }),
  g({ id: 'waltz', name: 'Waltz (bass-strum-strum)', genres: ['folk', 'country', 'singer-songwriter'], meter: '3/4', perBeat: 2, pattern: 'B-D-D-', bpm: [80, 150], level: 'beginner', how: 'Three beats in a bar: pick the root on 1, strum on 2 and 3. Count "1 2 3".' }),
  g({ id: 'ballad-arpeggio', name: 'Ballad arpeggio', genres: ['pop', 'soul', 'singer-songwriter'], meter: '4/4', perBeat: 2, pattern: 'BPPPbPPP', bpm: [60, 90], level: 'beginner', how: 'Thumb on the root, fingers on the top strings, then the thumb moves to the next string on beat 3. Let every note ring.' }),
  g({ id: 'boom-chick', name: 'Boom-chick', genres: ['country', 'bluegrass', 'folk'], meter: '4/4', perBeat: 2, pattern: 'B-D-b-D-', bpm: [90, 160], level: 'intermediate', how: 'Root on 1, strum on 2, alternate bass (usually the fifth) on 3, strum on 4. The bass walks; the strums stay short and bright.' }),
  g({ id: 'reggae-skank', name: 'Reggae skank', genres: ['reggae', 'ska'], meter: '4/4', perBeat: 2, pattern: '--S---S-', bpm: [65, 90], level: 'intermediate', how: 'Short, choked chords on beats 2 and 4 only, usually on the top three strings. Lift the fretting fingers straight after the chord so it stops dead.' }),
  g({ id: 'ska-upbeats', name: 'Ska upstrokes', genres: ['ska', 'punk'], meter: '4/4', perBeat: 2, pattern: '-U-U-U-U', bpm: [140, 200], level: 'intermediate', how: 'Every "&" is a short upstroke and every number is silent. Keep the down motion going without touching the strings.' }),
  g({ id: 'blues-shuffle', name: 'Blues shuffle', genres: ['blues', 'rock and roll'], meter: '4/4', perBeat: 3, pattern: 'D-UD-UD-UD-U', bpm: [70, 130], level: 'intermediate', how: 'Long-short, long-short: each beat is split into three and you play the first and last. Say "dah-da, dah-da".' }),
  g({ id: 'six-eight-strum', name: '6/8 strum', genres: ['pop', 'folk', 'soul'], meter: '6/8', perBeat: 3, pattern: 'D-UD-U', bpm: [50, 80], level: 'intermediate', how: 'Two big beats in a bar, each split into three. Count "1 2 3 4 5 6" with weight on 1 and 4.' }),
  g({ id: 'six-eight-arpeggio', name: '6/8 arpeggio', genres: ['pop', 'soul', 'singer-songwriter'], meter: '6/8', perBeat: 3, pattern: 'BPPbPP', bpm: [50, 80], level: 'intermediate', how: 'Bass on 1 and 4, fingers on the rest, for a rocking ballad feel.' }),
  g({ id: 'twelve-eight', name: '12/8 slow blues triplets', genres: ['blues', 'soul', 'doo-wop'], meter: '12/8', perBeat: 3, pattern: 'DuuDuuDuuDuu', bpm: [45, 70], level: 'intermediate', how: 'Four slow beats, each a triplet. Accent the first of each three and keep the other two light.' }),
  g({ id: 'gallop', name: 'Metal gallop', genres: ['metal'], meter: '4/4', perBeat: 4, pattern: 'D-DDD-DDD-DDD-DD', bpm: [100, 180], level: 'intermediate', how: 'An eighth then two sixteenths: "da-da-da". Palm-mute and use downstrokes; build speed slowly.' }),
  g({ id: 'funk-sixteenths', name: 'Funk sixteenths', genres: ['funk', 'r&b'], meter: '4/4', perBeat: 4, pattern: 'Du-uXu-uD-DuXudu', bpm: [85, 115], level: 'advanced', how: 'The hand moves on every sixteenth without stopping. Chords on the beat, ghost strums in between and a muted chuck on 2 and 4 with the snare. Keep chords short and small (top three or four strings).' }),
  g({ id: 'travis', name: 'Travis picking', genres: ['folk', 'country', 'fingerstyle'], meter: '4/4', perBeat: 2, pattern: 'BPbPBPbP', bpm: [70, 130], level: 'advanced', how: 'The thumb alternates root and the next string on every beat; the fingers pluck between. Get the thumb steady on its own first.' }),
  g({ id: 'freddie-green', name: 'Swing four-to-the-bar', genres: ['jazz', 'swing'], meter: '4/4', perBeat: 2, pattern: 'S-S-S-S-', swing: 0.67, bpm: [110, 200], level: 'intermediate', how: 'Short, even chords on every beat, often three-note shells on the middle strings. Light on 1 and 3, a touch heavier on 2 and 4.' }),
  g({ id: 'charleston', name: 'Charleston comp', genres: ['jazz', 'swing'], meter: '4/4', perBeat: 2, pattern: 'S--S----', swing: 0.67, bpm: [100, 220], level: 'advanced', how: 'Two stabs: on beat 1 and on the "&" of 2, then space. Shell voicings, short and crisp.' }),
  g({ id: 'bossa', name: 'Bossa nova (simplified)', genres: ['bossa nova', 'latin', 'jazz'], meter: '4/4', perBeat: 4, pattern: 'B--P-bP-B-P--bP-', bpm: [110, 145], level: 'advanced', how: 'The thumb plays a steady root–fifth on 1 and 3 while the fingers pluck a syncopated chord rhythm. Learn the thumb alone, then add the fingers slowly.' }),
];

export const GROOVE_BY_ID = new Map(GROOVES.map((x) => [x.id, x]));

/** A problem with a pattern, or null if it fits the meter. */
export function checkPattern(pattern: string, meter: Meter, perBeat?: number): string | null {
  const m = METERS[meter];
  const per = perBeat ?? m.perBeat;
  if (meter === '6/8' || meter === '12/8') {
    if (per !== 3) return `${meter} is counted in threes, so use 3 steps per beat.`;
  }
  const want = m.beats * per;
  if (pattern.length !== want) return `A bar of ${meter} at ${per} steps per beat has ${want} steps; the pattern has ${pattern.length}.`;
  const bad = [...pattern].filter((c) => !STROKES.includes(c));
  if (bad.length) return `Unknown strokes ${[...new Set(bad)].join(' ')}. Use ${STROKES.split('').join(' ')}.`;
  if (!/[^-]/.test(pattern)) return 'The pattern has no strokes.';
  return null;
}

/** Count syllables for each step, e.g. 1 & 2 & or 1 e & a. */
export function countLabels(meter: Meter, perBeat: number): string[] {
  const { beats } = METERS[meter];
  if (meter === '6/8' || meter === '12/8') return Array.from({ length: beats * 3 }, (_, i) => String(i + 1));
  const sub = perBeat === 4 ? ['', 'e', '&', 'a'] : perBeat === 3 ? ['', 'trip', 'let'] : ['', '&'];
  return Array.from({ length: beats * perBeat }, (_, i) => (i % perBeat === 0 ? String(i / perBeat + 1) : sub[i % perBeat]));
}

/** Start of each step within one bar, in seconds, with swing applied to off-beat eighths. */
export function stepTimes(meter: Meter, perBeat: number, bpm: number, swing = 0): number[] {
  const { beats } = METERS[meter];
  // In 6/8 and 12/8 the beat is a dotted quarter: three eighths per beat at the given tempo.
  const beat = 60 / bpm;
  const step = beat / perBeat;
  return Array.from({ length: beats * perBeat }, (_, i) => {
    const t = i * step;
    if (perBeat === 2 && swing > 0 && i % 2 === 1) return t - step + beat * Math.min(0.75, Math.max(0.5, swing));
    return t;
  });
}

export interface StrokeSound {
  midis: number[];
  dir: 'down' | 'up';
  gain: number;
  /** Seconds before the notes are damped; undefined lets them ring. */
  duration?: number;
  gapMs: number;
}

/** Which strings a stroke sounds, for a voicing listed low to high. */
export function voiceStroke(stroke: string, midis: number[]): StrokeSound | null {
  const notes = [...midis].sort((a, b) => a - b);
  if (!notes.length || stroke === '-') return null;
  const top = notes.slice(Math.max(0, notes.length - Math.max(3, notes.length - 2)));
  switch (stroke) {
    case 'D': return { midis: notes, dir: 'down', gain: 0.9, gapMs: 14 };
    case 'd': return { midis: notes, dir: 'down', gain: 0.4, gapMs: 10 };
    case 'U': return { midis: top, dir: 'up', gain: 0.7, gapMs: 12 };
    case 'u': return { midis: top, dir: 'up', gain: 0.32, gapMs: 10 };
    case 'S': return { midis: notes.slice(-4), dir: 'down', gain: 0.85, duration: 0.14, gapMs: 6 };
    case 'X': return { midis: notes.slice(-4), dir: 'down', gain: 0.5, duration: 0.03, gapMs: 4 };
    case 'B': return { midis: [notes[0]], dir: 'down', gain: 0.95, gapMs: 0 };
    case 'b': return { midis: [notes[Math.min(1, notes.length - 1)]], dir: 'down', gain: 0.85, gapMs: 0 };
    case 'P': return { midis: notes.slice(-3), dir: 'down', gain: 0.55, gapMs: 0 };
    default: return null;
  }
}

/** Arrow-style glyph for drawing a stroke. */
export const STROKE_GLYPH: Record<string, string> = { D: '↓', U: '↑', d: '↓', u: '↑', S: '•', X: '×', B: 'T', b: 't', P: 'p', '-': '' };
export const STROKE_NAME: Record<string, string> = {
  D: 'down', U: 'up', d: 'light down', u: 'light up', S: 'short chop', X: 'muted chuck', B: 'bass', b: 'alternate bass', P: 'pluck', '-': 'rest',
};

/** What each symbol that is not a strum arrow means, so a learner can read the grid without a screen reader. */
const STROKE_KEY: Record<string, string> = { B: 'T thumb on the root', b: 't thumb on the next string', P: 'p fingers pluck', X: '× muted chuck', S: '• short chop' };
export function patternKey(pattern: string): string {
  return [...new Set(pattern)].map((c) => STROKE_KEY[c]).filter(Boolean).join(' · ');
}

/** The pattern as a teacher would say it: each stroke with its count, e.g. "1 down, 2 down, & up". */
export function describePattern(pattern: string, meter: Meter, perBeat: number, asNotes = false): string {
  const labels = countLabels(meter, perBeat);
  return [...pattern]
    .map((c, i) => (c === '-' ? null : `${labels[i]} ${asNotes ? 'note' : STROKE_NAME[c] ?? c}`))
    .filter(Boolean)
    .join(', ');
}

/** Only guitars and ukuleles strum. On a bass, a bowed string or a piano the same rhythm is a note on each hit. */
export const STRUMMED_INSTRUMENTS = new Set(['guitar', 'ukulele']);

const AS_NOTES: Record<string, { name: string; how: string }> = {
  quarters: { name: 'Quarter notes', how: 'One note on every beat. Count "1 2 3 4" aloud and keep the playing hand loose.' },
  eighths: { name: 'Straight eighths', how: 'A note on each number and on each "&": count "1 & 2 & 3 & 4 &" and keep them even.' },
  'rock-downs': { name: 'Driving eighths', how: 'An even note on every eighth. Keep the notes short and punchy, and lean on beats 2 and 4 to lock with the snare.' },
  waltz: { name: 'Waltz', how: 'Three beats in a bar: the root on 1, then a note on 2 and on 3. Count "1 2 3".' },
  'folk-strum': { name: 'Folk rhythm (D-DU-UDU)', how: 'Eight even slots a bar, counted "1 & 2 & 3 & 4 &": a note on 1, 2, the "&" of 2, the "&" of 3, 4 and the "&" of 4, and a rest on the "&" of 1 and on beat 3. Keep the gaps even.' },
  'ballad-arpeggio': { name: 'Ballad arpeggio', how: 'Eight even notes a bar: the root on 1, the chord\'s other notes one at a time on the next three eighths, then a lower bass note on 3 (often the fifth) and the same run of notes again. Let every note ring.' },
  'boom-chick': { name: 'Boom-chick', how: 'Root on 1, a short chord note on 2, the fifth (or another bass note) on 3, a short chord note on 4. The low notes walk; the others stay short and bright.' },
  'reggae-skank': { name: 'Reggae offbeats', how: 'Short, dry notes on beats 2 and 4 only; stop each one dead straight after it sounds.' },
  'ska-upbeats': { name: 'Ska offbeats', how: 'Every "&" gets a short note and every number is silent. Count "1 & 2 & 3 & 4 &" and play only on the "&"s.' },
  'six-eight-strum': { name: '6/8 pulse', how: 'Two big beats in a bar, each split into three. Count "1 2 3 4 5 6" with weight on 1 and 4, and play on 1, 3, 4 and 6.' },
  'six-eight-arpeggio': { name: '6/8 arpeggio', how: 'A low note on 1 and 4, the chord\'s other notes on the rest, for a rocking ballad feel.' },
  gallop: { name: 'Gallop', how: 'An eighth note then two sixteenths: "da-da-da", repeating through the bar. Keep every note short and even, and build speed slowly.' },
  'funk-sixteenths': { name: 'Funk sixteenths', how: 'The line moves on every sixteenth without stopping. Play the root on the beat, light ghost notes in between and a short, muted note on 2 and 4 with the snare. Keep every note short.' },
  travis: { name: 'Alternating-bass pattern', how: 'The low note alternates between the root and a nearby chord note on every beat, with a higher note between each. Get the low notes steady on their own first.' },
  'freddie-green': { name: 'Swing four-to-the-bar', how: 'Short, even notes on every beat, light on 1 and 3 and a touch heavier on 2 and 4.' },
  charleston: { name: 'Charleston rhythm', how: 'Two short notes: one on beat 1 and one on the "&" of 2, then space. Keep them short and crisp.' },
  bossa: { name: 'Bossa nova (simplified)', how: 'A steady root on 1 and the fifth on 3, with a syncopated rhythm of shorter notes around them. Learn the steady notes alone first, then add the rest slowly.' },
};

/** The groove's name and how-to in words that fit the instrument: no strums for a bass, a bow or a keyboard. */
export function groovePlayed(g: Groove, instrument: string): { name: string; how: string; note?: string } {
  if (STRUMMED_INSTRUMENTS.has(instrument)) return { name: g.name, how: g.how };
  const own = AS_NOTES[g.id];
  if (own) return own;
  return { name: g.name, how: g.how, note: `This groove is written for a strummed guitar. On this instrument take its rhythm only: each hit is a single note (on the chord's root first), so never say strum, down strum or upstroke.` };
}
