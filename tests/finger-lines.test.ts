import { describe, expect, it } from 'vitest';
import { findIssue } from '@/lib/agent/guards';
import { workspaceSchema } from '@/lib/agent/context';

const step = (text: string) => ({ text, called: ['lookup_scale'], fromMemory: false, noFingering: false, gaveFingers: true, numerals: [], urls: [], sourcedRights: false });
const guitar = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });

describe('a finger word at the end of a numbered line', () => {
  const list = '1. **G** - 6th string, fret 3, ring finger\n2. **A** - 5th string, open\n3. **B** - 5th string, fret 2, middle finger\n4. **C** - 5th string, fret 3, ring finger\n5. **D** - 4th string, open\n';
  // "ring finger", a new line and "5." was read as "finger 5", and the answer was corrected until it was cut short.
  it('is not read as a finger number from the next item', () => {
    expect(findIssue(step(list), guitar, false)).toBeNull();
    expect(findIssue(step(list), guitar, true)).toBeNull();
  });
  it('still catches a finger 5 written on one line', () => {
    const found = findIssue(step('Press it with finger 5.'), guitar, false);
    expect(found && found !== 'defer' && found.problem).toMatch(/finger 5/);
  });
  it('nor a line ending in a fret as the fret of the next item', () => {
    const list = '1. **E** - 4th string, 2nd fret\n2. **A** - 3rd string, 2nd fret\n3. **G** - 3rd string, open\n17. Then rest, with no fret\n19. And stop.\n';
    expect(findIssue(step(list), guitar, true)).toBeNull();
  });
});

describe('a scale written with octaves', () => {
  // It was taken for a list of string tunings, and the answer was corrected.
  it('is not read as the strings of a tuning', () => {
    expect(findIssue(step('**G2 - A2 - B2 - C3 - D3 - E3 - F♯3 - G3**'), guitar, true)).toBeNull();
    expect(findIssue(step('A2 - C3 - D3 - E3 - G3 - A3'), guitar, true)).toBeNull();
  });
  it('still catches a tuning the app does not have', () => {
    const found = findIssue(step('Tune the strings C2-G2-C3-F3-A3-D4.'), guitar, true);
    expect(found && found !== 'defer' && found.problem).toMatch(/as strings/);
  });
});
