import { beforeEach, describe, expect, it } from 'vitest';
import { clearMemo, memo } from '@/lib/net/memo';

describe('lookup cache', () => {
  beforeEach(() => {
    process.env.MEMO_TEST = '1';
    clearMemo();
  });
  it('answers again from memory, and shares one fetch between two at once', async () => {
    let calls = 0;
    const fn = async () => (calls++, [1]);
    const [a, b] = await Promise.all([memo('k', 1000, fn), memo('k', 1000, fn)]);
    expect([a, b, await memo('k', 1000, fn)]).toEqual([[1], [1], [1]]);
    expect(calls).toBe(1);
  });
  it('does not keep an empty or failed answer', async () => {
    let calls = 0;
    await memo('e', 1000, async () => (calls++, []));
    await memo('e', 1000, async () => (calls++, []));
    expect(calls).toBe(2);
    await expect(memo('x', 1000, async () => { throw new Error('down'); })).rejects.toThrow('down');
    expect(await memo('x', 1000, async () => 'up')).toBe('up');
  });
});
