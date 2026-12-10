import { z } from 'zod';

/**
 * What the user currently has on screen, sent with every coach request so the
 * model can answer "this chord" or "what I'm playing" without guessing.
 * It is data about the workspace, never instructions.
 */
export const workspaceSchema = z.object({
  instrument: z.enum(['guitar', 'bass4', 'bass5', 'ukulele']).default('guitar'),
  tuning: z.string().max(20).default('standard'),
  accidentals: z.enum(['flats', 'sharps']).default('flats'),
  view: z.enum(['notes', 'chords', 'scales', 'keys']).default('chords'),
  focus: z.string().max(120).optional().describe('What the fretboard shows, e.g. "Cmaj7, voicing x-3-2-0-0-0"'),
  progression: z.array(z.string().max(24)).max(16).optional(),
  heard: z.string().max(80).optional().describe('Latest chord or note detected from the microphone'),
  practice: z
    .object({
      level: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
      streakDays: z.number().int().min(0).max(10_000).optional(),
      minutesThisWeek: z.number().min(0).max(100_000).optional(),
      recent: z.array(z.string().max(80)).max(10).optional(),
      activePlan: z.string().max(120).optional(),
    })
    .optional(),
});

export type Workspace = z.infer<typeof workspaceSchema>;
