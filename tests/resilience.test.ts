import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chainDown, orderByHealth, recordChainFailure, recordChainSuccess, recordFailure, recordSuccess, resetHealth, retryAfterMs } from '@/lib/agent/health';
import { Gate, GateFullError } from '@/lib/server/gate';

describe('model circuit breaker', () => {
  beforeEach(() => resetHealth());

  it('keeps the configured order while all models are healthy', () => {
    expect(orderByHealth(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('moves a failed model behind healthy ones, then restores it after the cooldown', () => {
    const t = 1_000_000;
    recordFailure('a', {}, t);
    expect(orderByHealth(['a', 'b', 'c'], t + 1)).toEqual(['b', 'c', 'a']);
    expect(orderByHealth(['a', 'b', 'c'], t + 20_001)).toEqual(['a', 'b', 'c']);
  });

  it('counts concurrent failures in one outage once', () => {
    const t = 1_000_000;
    for (let i = 0; i < 6; i++) recordFailure('a', {}, t + i);
    expect(orderByHealth(['a', 'b'], t + 20_010)).toEqual(['a', 'b']);
  });

  it('backs off exponentially across separate outages and resets on success', () => {
    const t = 1_000_000;
    recordFailure('a', {}, t);
    recordFailure('a', {}, t + 21_000); // after the first cooldown: 40 s
    expect(orderByHealth(['a', 'b'], t + 51_000)).toEqual(['b', 'a']);
    recordSuccess('a', 900);
    expect(orderByHealth(['a', 'b'], t + 51_000)).toEqual(['a', 'b']);
  });

  it('honours Retry-After when longer than the backoff', () => {
    const t = 1_000_000;
    recordFailure('a', { retryAfterMs: 90_000 }, t);
    expect(orderByHealth(['a', 'b'], t + 60_000)).toEqual(['b', 'a']);
    expect(retryAfterMs({ responseHeaders: { 'retry-after': '12' } })).toBe(12_000);
    expect(retryAfterMs(new Error('x'))).toBeUndefined();
  });

  it('still offers cooling models last, soonest-available first', () => {
    const t = 1_000_000;
    recordFailure('a', { retryAfterMs: 100_000 }, t);
    recordFailure('b', {}, t);
    expect(orderByHealth(['a', 'b'], t + 1)).toEqual(['b', 'a']);
  });
});

describe('chain outage window', () => {
  beforeEach(() => resetHealth());

  it('is down for a minute, doubling while failures repeat, capped at five, and clears on success', () => {
    const ids = ['a', 'b'];
    recordChainFailure(ids, 0);
    expect(chainDown(ids, 59_000)).toBe(true);
    expect(chainDown(ids, 61_000)).toBe(false);
    recordChainFailure(ids, 61_000);
    expect(chainDown(ids, 61_000 + 119_000)).toBe(true);
    for (let i = 0; i < 6; i++) recordChainFailure(ids, 200_000);
    expect(chainDown(ids, 200_000 + 299_000)).toBe(true);
    expect(chainDown(ids, 200_000 + 301_000)).toBe(false);
    recordChainSuccess(ids);
    expect(chainDown(ids, 200_000)).toBe(false);
    expect(chainDown(['a'], 0)).toBe(false);
  });
});

describe('concurrency gate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('admits up to max at once and queues the rest in order', async () => {
    const g = new Gate(2, 2, 10_000);
    const r1 = await g.acquire();
    await g.acquire();
    const order: number[] = [];
    const p3 = g.acquire().then((r) => (order.push(3), r));
    const p4 = g.acquire().then((r) => (order.push(4), r));
    expect(g.stats).toEqual({ running: 2, waiting: 2 });
    r1();
    const r3 = await p3;
    r3();
    await p4;
    expect(order).toEqual([3, 4]);
    expect(g.stats).toEqual({ running: 2, waiting: 0 });
  });

  it('rejects when the queue is full, and when a waiter times out', async () => {
    const g = new Gate(1, 1, 5_000);
    await g.acquire();
    const waiting = g.acquire();
    await expect(g.acquire()).rejects.toBeInstanceOf(GateFullError);
    vi.advanceTimersByTime(5_001);
    await expect(waiting).rejects.toBeInstanceOf(GateFullError);
  });

  it('release is idempotent and frees the slot', async () => {
    const g = new Gate(1, 0, 1_000);
    const r = await g.acquire();
    r();
    r();
    expect(g.stats.running).toBe(0);
    const r2 = await g.acquire();
    expect(g.stats.running).toBe(1);
    r2();
  });

  it('drops a waiter whose client went away', async () => {
    const g = new Gate(1, 2, 10_000);
    await g.acquire();
    const ac = new AbortController();
    const p = g.acquire(ac.signal);
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(GateFullError);
    expect(g.stats.waiting).toBe(0);
  });
});
