import { expect, it } from 'vitest';
import { setting } from '@/lib/server/gate';
it('falls back when a setting is missing, misspelt or out of range', () => {
  expect([setting(undefined, 6), setting('', 6), setting('six', 6), setting('-1', 6), setting('0', 6, 1), setting('0', 6), setting('12', 6)]).toEqual([6, 6, 6, 6, 6, 0, 12]);
});
