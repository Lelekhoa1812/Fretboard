/**
 * Pieces to learn from one tap. Each is pinned to a real guitar tab on
 * Songsterr, checked by hand to be the right piece, so the card plays the
 * actual notes and rhythm rather than a picking pattern over the chords. A
 * piece can name an easier arrangement for beginner and intermediate players.
 * The tab is read when the button is pressed (the link goes in the message
 * the button sends) and is not stored.
 */
export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface Piece {
  id: string;
  title: string;
  by: string;
  /** What the arrangement is, shown on the button. */
  style: string;
  /** The tab played at advanced and expert. */
  tab: string;
  /** A simpler arrangement for beginner and intermediate, when there is one. */
  easyTab?: string;
  /** What the learner is asking for, without the link. */
  ask: string;
  copyright: 'public-domain' | 'copyrighted';
  jazz?: boolean;
}

const ss = (slug: string, id: number) => `https://www.songsterr.com/a/wsa/${slug}-tab-s${id}`;

export const PIECES: Piece[] = [
  {
    id: 'endless-love',
    title: 'Endless Love',
    by: 'Jackie Chan & Kim Hee-seon (The Myth)',
    style: 'Fingerstyle, thumb bass and melody',
    tab: ss('jackie-chan-kim-hee-sun-endless-love', 439271),
    ask: 'Teach me Endless Love by Jackie Chan and Kim Hee-seon (the theme from The Myth) fingerstyle at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'chopin-nocturne',
    title: 'Nocturne Op. 9 No. 2',
    by: 'Chopin',
    style: 'Classical guitar, 12/8',
    tab: ss('frederic-chopin-nocturne-op-9-no-2-francisco-tarrega-arrangement', 92910),
    easyTab: ss('frederic-chopin-nocturne-op-9-no-2-fingerstyle-capo-easier', 6122918),
    ask: 'Teach me Chopin’s Nocturne in E-flat, Op. 9 No. 2, on guitar at my level, melody and bass',
    copyright: 'public-domain',
  },
  {
    id: 'always-with-me',
    title: 'Always With Me',
    by: 'Spirited Away',
    style: 'Fingerstyle waltz, 3/4',
    tab: ss('joe-hisaishi-always-with-me', 413800),
    easyTab: ss('kenneth-acoustic-always-with-me-spirited-away-ost-fingerstyle', 2666897),
    ask: 'Teach me Always With Me (Itsumo Nando Demo) from Spirited Away fingerstyle at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'river-flow',
    title: 'River Flow in You',
    by: 'Yiruma',
    style: 'Piano piece for fingerstyle guitar',
    tab: ss('sungha-jung-river-flows-in-you-cover-yiruma', 65013),
    ask: 'Teach me River Flow in You by Yiruma fingerpicked like the piano version, at my level',
    copyright: 'copyrighted',
  },
  {
    id: 'autumn-leaves',
    title: 'Autumn Leaves',
    by: 'Jazz standard',
    style: 'Chord melody, fingerstyle',
    tab: ss('chet-atkins-autumn-leaves-les-feuilles-mortes', 28148),
    easyTab: ss('frank-sinatra-autumn-leaves-fingerstyle-guitar', 399876),
    ask: 'Teach me Autumn Leaves as fingerstyle jazz chord melody at my level',
    copyright: 'copyrighted',
    jazz: true,
  },
];

/** The message a piece's button sends: the request, then the tab for the learner's level. */
export function pieceMessage(p: Piece, level: Level | null | undefined, instrument = 'guitar', instrumentName = 'guitar'): string {
  // The pinned tabs are guitar arrangements: other instruments ask for the piece on their own instrument,
  // and the coach arranges it for them (a ukulele fingerstyle, a bass line, a bowed part, piano hands).
  if (instrument !== 'guitar') return `Teach me ${p.title} (${p.by}) on ${instrumentName.toLowerCase()} at my level`;
  const easy = p.easyTab && (level === 'beginner' || level === 'intermediate' || !level);
  return `${p.ask}, from this tab: ${easy ? p.easyTab : p.tab}`;
}
