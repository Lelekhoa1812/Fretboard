import { z } from 'zod';
import { learnerContextSchema } from '../coach/learner';

/**
 * Context fields only inform the model, so over-long values are trimmed rather
 * than rejected: a long plan title must never make every request fail.
 */
const clip = (n: number) => z.string().transform((s) => s.slice(0, n));

/**
 * What the user currently has on screen, sent with every coach request so the
 * model can answer "this chord" or "what I'm playing" without guessing.
 * It is data about the workspace, never instructions.
 */
export const workspaceSchema = z.object({
  instrument: z.enum(['guitar', 'bass4', 'bass5', 'ukulele', 'violin', 'viola', 'cello', 'piano']).default('guitar'),
  tuning: clip(48).default('standard'),
  tuningName: clip(80).optional().describe('The tuning in words. With a capo, fret numbers and shapes count from the capo, and chord names are what sounds.'),
  accidentals: z.enum(['flats', 'sharps']).default('flats'),
  view: z.enum(['notes', 'chords', 'scales', 'keys']).default('chords'),
  focus: clip(160).optional().describe('What the fretboard shows, e.g. "Cmaj7, voicing x-3-2-0-0-0"'),
  progression: z.array(clip(24)).transform((a) => a.slice(0, 16)).optional(),
  heard: clip(80).optional().describe('Latest chord or note detected from the microphone'),
  lesson: clip(160).optional().describe('The lesson step the user has open, e.g. "Barre chords" (intermediate), step 2 of 4: The E shape'),
  voice: z.boolean().optional().describe('True when the user is talking hands-free and hears the answer read aloud'),
  /** What the coach has learned about this learner so far (goal, time, struggles, the open assignment). */
  learner: learnerContextSchema.optional(),
  practice: z
    .object({
      level: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).optional(),
      streakDays: z.number().int().min(0).max(10_000).optional(),
      minutesThisWeek: z.number().min(0).max(100_000).optional(),
      recent: z.array(clip(100)).transform((a) => a.slice(0, 10)).optional(),
      activePlan: clip(120).optional(),
      /** Weakest and due practice skills from quizzes, e.g. "Interval: minor third, 40% of 5". */
      skills: z.array(clip(80)).transform((a) => a.slice(0, 6)).optional(),
      /** Lessons the learner marked learned whose spaced review is due now, e.g. "First open chords: review due, marked learned by the learner". */
      reviews: z.array(clip(100)).transform((a) => a.slice(0, 5)).optional(),
      /** Learning-path unit ids the user has finished as lessons. */
      lessons: z.array(clip(40)).transform((a) => a.slice(0, 40)).optional(),
      /** One-minute-changes scores per chord pair, e.g. "G–Em: best 32, last 28 a minute". */
      changes: z.array(clip(60)).transform((a) => a.slice(0, 8)).optional(),
    })
    .optional(),
});

export type Workspace = z.infer<typeof workspaceSchema>;
