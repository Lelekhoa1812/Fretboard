import type { AccidentalPreference } from './notes';
import { mod12 } from './notes';

/** The circle of fifths: twelve major keys a fifth apart, each with the minor key that shares its notes. */
export interface CirclePlace {
  major: number;
  minor: number;
}
export const CIRCLE: CirclePlace[] = Array.from({ length: 12 }, (_, i) => ({ major: (i * 7) % 12, minor: mod12(i * 7 - 3) }));

/** How far each mode's tonic sits from the major key with the same notes, in steps round the circle. */
const MODE_STEPS: Record<string, number> = { major: 0, lydian: -1, mixolydian: 1, dorian: 2, minor: 3, phrygian: 4, locrian: 5 };
const MINORISH = new Set(['minor', 'dorian', 'phrygian', 'locrian', 'harmonicMinor', 'melodicMinor', 'phrygianDominant']);

export type Ring = 'major' | 'minor';
/** Where a key sits: its place round the circle and the ring its tonic is on. */
export function placeOf(rootPc: number, scale: string): { index: number; ring: Ring } {
  const ring: Ring = MINORISH.has(scale) ? 'minor' : 'major';
  return { index: CIRCLE.findIndex((p) => p[ring] === mod12(rootPc)), ring };
}

/** The major key with the same notes as this key, as a place on the circle; null for a scale outside that family. */
export function parentPlace(rootPc: number, scale: string): number | null {
  const steps = MODE_STEPS[scale] ?? (scale === 'harmonicMinor' || scale === 'melodicMinor' ? 3 : undefined);
  if (steps === undefined) return null;
  return mod12(CIRCLE.findIndex((p) => p.major === mod12(rootPc)) - steps);
}

/** The key signature at a place: six o'clock can be written with six sharps or six flats. */
export function signature(index: number, pref: AccidentalPreference): { count: number; kind: 'sharp' | 'flat' | null } {
  const i = mod12(index);
  if (i === 0) return { count: 0, kind: null };
  if (i < 6 || (i === 6 && pref === 'sharps')) return { count: i, kind: 'sharp' };
  return { count: 12 - i, kind: 'flat' };
}
export function signatureText(index: number, pref: AccidentalPreference): string {
  const { count, kind } = signature(index, pref);
  return kind ? `${count} ${kind}${count === 1 ? '' : 's'}` : 'no sharps or flats';
}
