/**
 * Pieces to learn from one tap. Each button asks the coach for the piece: it builds a card from the
 * chords (or finds a public-domain score) and links to the note-for-note tab where one is listed.
 */
export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface Piece {
  id: string;
  title: string;
  by: string;
  /** What the arrangement is, shown on the button. */
  style: string;
  /** What the learner is asking for. */
  ask: string;
  copyright: 'public-domain' | 'copyrighted';
  jazz?: boolean;
}

export const PIECES: Piece[] = [
  {
    id: 'endless-love',
    title: 'Endless Love',
    by: 'Jackie Chan & Kim Hee-seon (The Myth)',
    style: 'Fingerstyle over its chords',
    ask: 'Teach me Endless Love by Jackie Chan and Kim Hee-seon (the theme from The Myth) fingerstyle at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'chopin-nocturne',
    title: 'Nocturne Op. 9 No. 2',
    by: 'Chopin',
    style: 'Classical guitar, 12/8',
    ask: 'Teach me Chopin’s Nocturne in E-flat, Op. 9 No. 2, on guitar at my level, melody and bass',
    copyright: 'public-domain',
  },
  {
    id: 'always-with-me',
    title: 'Always With Me',
    by: 'Spirited Away',
    style: 'Fingerstyle waltz over its chords, 3/4',
    ask: 'Teach me Always With Me (Itsumo Nando Demo) from Spirited Away fingerstyle at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'river-flow',
    title: 'River Flow in You',
    by: 'Yiruma',
    style: 'Piano piece, its chords fingerpicked',
    ask: 'Teach me River Flow in You by Yiruma fingerpicked like the piano version, at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'autumn-leaves',
    title: 'Autumn Leaves',
    by: 'Jazz standard',
    style: 'Jazz chords, fingerpicked',
    ask: 'Teach me Autumn Leaves as fingerstyle with jazz chords at my level',
    copyright: 'copyrighted',
    jazz: true,
  },
];

/** The message a piece's button sends: the request, on the learner's instrument. */
export function pieceMessage(p: Piece, instrument = 'guitar', instrumentName = 'guitar'): string {
  return instrument === 'guitar' ? p.ask : `Teach me ${p.title} (${p.by}) on ${instrumentName.toLowerCase()} at my level`;
}
