import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chainDown, recordChainFailure, recordChainSuccess, resetHealth } from '@/lib/agent/health';

const store = new Map<string, { failures: number; downUntil: number }>();
const calls: string[] = [];
let hang = false;
let configured = true;
const fake = {
  createIndex: async () => 'ok',
  findOne: async ({ _id }: { _id: string }) => {
    calls.push('find');
    if (hang) await new Promise(() => {});
    return store.get(_id) ?? null;
  },
  updateOne: async ({ _id }: { _id: string }, u: { $set: { failures: number; downUntil: number } }) => {
    calls.push('update');
    store.set(_id, { failures: u.$set.failures, downUntil: u.$set.downUntil });
  },
  deleteOne: async ({ _id }: { _id: string }) => {
    calls.push('delete');
    store.delete(_id);
  },
};
vi.mock('@/lib/server/history-store', () => ({
  historyConfigured: () => configured,
  fretboardDb: () => ({ collection: () => fake }),
}));
const { loadOutage, outageSnapshot, saveOutage } = await import('@/lib/server/outage-store');

const ids = ['a', 'b'];
describe('shared outage state', () => {
  beforeEach(() => {
    resetHealth();
    store.clear();
    calls.length = 0;
    hang = false;
    configured = true;
  });

  it('adopts an outage another instance recorded, and ignores one that has ended', async () => {
    store.set('chain:a|b', { failures: 2, downUntil: Date.now() + 60_000 });
    await loadOutage(ids);
    expect(chainDown(ids)).toBe(true);
    resetHealth();
    store.set('chain:a|b', { failures: 2, downUntil: Date.now() - 1 });
    await loadOutage(ids);
    expect(chainDown(ids)).toBe(false);
  });

  it('waits at most half a second once warm when the database hangs', async () => {
    await loadOutage(ids); // first read warms the connection
    hang = true;
    const t0 = Date.now();
    await loadOutage(ids);
    expect(Date.now() - t0).toBeLessThan(900);
    expect(chainDown(ids)).toBe(false);
  });

  it('writes only when the state changed: the outage, then its end', async () => {
    let before = outageSnapshot(ids);
    await saveOutage(ids, before);
    expect(calls).toEqual([]);
    recordChainFailure(ids);
    await saveOutage(ids, before);
    expect(calls).toEqual(['update']);
    expect(store.get('chain:a|b')?.failures).toBe(1);
    before = outageSnapshot(ids);
    recordChainSuccess(ids);
    await saveOutage(ids, before);
    expect(calls).toEqual(['update', 'delete']);
    expect(store.size).toBe(0);
  });

  it('does nothing without a database', async () => {
    configured = false;
    store.set('chain:a|b', { failures: 1, downUntil: Date.now() + 60_000 });
    await loadOutage(ids);
    recordChainFailure(ids);
    await saveOutage(ids, 'null');
    expect(calls).toEqual([]);
  });
});
