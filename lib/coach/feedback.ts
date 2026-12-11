/** Why an answer was not right: what the user picks after "Not right". */
export const REASONS = ['wrong-notes', 'wrong-instrument', 'too-hard', 'too-long', 'not-what-i-asked', 'other'] as const;
export type Reason = (typeof REASONS)[number];

export const REASON_LABEL: Record<Reason, string> = {
  'wrong-notes': 'Wrong notes or chords',
  'wrong-instrument': 'Not for my instrument or tuning',
  'too-hard': 'Too hard for me',
  'too-long': 'Too long',
  'not-what-i-asked': 'Not what I asked',
  other: 'Something else',
};

/** What the coach is asked when the user wants a wrong answer fixed. */
export const FIX_MESSAGE: Record<Reason, string> = {
  'wrong-notes': 'Your last answer had wrong notes or chords. Check them with your tools and correct it.',
  'wrong-instrument': 'Your last answer did not fit my instrument or tuning. Redo it for what I have set.',
  'too-hard': 'That was too hard for me. Give me an easier version.',
  'too-long': 'That was too long. Give me the short version.',
  'not-what-i-asked': 'That was not what I asked. Read my question again and answer that.',
  other: 'Your last answer was not right. Try again.',
};
