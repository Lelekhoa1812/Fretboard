/** Pieces to learn from one tap: each asks for a playable card at the learner's level. */
export const PIECES: Array<{ id: string; title: string; by: string; style: string; ask: string; copyright: 'public-domain' | 'copyrighted'; jazz?: boolean }> = [
  { id: 'endless-love', title: 'Endless Love', by: 'Jackie Chan & Kim Hee-seon (The Myth)', style: 'Ballad fingerpicking', ask: 'Teach me Endless Love by Jackie Chan and Kim Hee-seon (the theme from The Myth) fingerstyle at my level: the chords, the picking pattern, and how to practise it.', copyright: 'copyrighted' },
  { id: 'chopin-nocturne', title: 'Nocturne Op. 9 No. 2', by: 'Chopin', style: 'Melody with bass, 12/8', ask: 'Teach me the opening of Chopin’s Nocturne in E-flat, Op. 9 No. 2, arranged for guitar at my level, melody and bass.', copyright: 'public-domain' },
  { id: 'always-with-me', title: 'Always With Me', by: 'Spirited Away', style: 'Waltz arpeggios, 3/4', ask: 'Teach me Always With Me (Itsumo Nando Demo) from Spirited Away fingerstyle at my level.', copyright: 'copyrighted' },
  { id: 'river-flow', title: 'River Flow in You', by: 'Yiruma', style: 'Flowing piano-style picking', ask: 'Teach me River Flow in You by Yiruma fingerpicked like the piano version, at my level.', copyright: 'copyrighted' },
  { id: 'autumn-leaves', title: 'Autumn Leaves', by: 'Jazz standard', style: 'Fingerstyle jazz comping', ask: 'Teach me Autumn Leaves as fingerstyle jazz at my level: the chord shapes, the comping rhythm with thumb and fingers, and how to practise it.', copyright: 'copyrighted', jazz: true },
];
