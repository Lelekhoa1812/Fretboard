import { beforeEach, describe, expect, it } from 'vitest';
import { APICallError } from 'ai';
import { dropPromise } from '@/lib/agent/guards';
import { adoptCooldown, cooldowns, isCooling, MAX_QUOTA_COOLDOWN_MS, orderByHealth, QUOTA_COOLDOWN_MS, recordFailure, recordSuccess, resetHealth } from '@/lib/agent/health';
import { fallbackModel } from '@/lib/agent/models';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spent = () => new APICallError({ message: 'Upstream quota is temporarily exhausted', url: 'x', requestBodyValues: {}, statusCode: 503, isRetryable: true });

/** A model that says its name, or fails, after `ms`. */
function model(id: string, asked: string[], ms: number, fails = false): any {
  return {
    specificationVersion: 'v4', provider: 't', modelId: id, supportedUrls: {},
    doStream: async ({ abortSignal }: { abortSignal?: AbortSignal }) => {
      asked.push(id);
      await wait(ms);
      if (abortSignal?.aborted) throw abortSignal.reason;
      if (fails) throw spent();
      return { stream: new ReadableStream({ start(c) { for (const p of [{ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: id }, { type: 'text-end', id: '1' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: {} }]) c.enqueue(p); c.close(); } }) };
    },
  };
}
const answer = async (m: any, abortSignal?: AbortSignal) => {
  const { stream } = await m.doStream({ prompt: [], abortSignal });
  let out = '';
  for await (const p of stream as any) if (p.type === 'text-delta') out += p.delta;
  return out;
};
const chain = (specs: Record<string, { ms: number; fails?: boolean }>, asked: string[], hedgeMs = 30, direct: any[] = [], directHedgeMs = 5_000) =>
  fallbackModel(Object.keys(specs), { hedgeMs, directHedgeMs, direct, resolve: (id) => model(id, asked, specs[id]!.ms, specs[id]!.fails) });

beforeEach(() => resetHealth());

describe('a model that is slow to start is not waited for alone', () => {
  it('asks only the first model when it starts in time', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 1 }, b: { ms: 1 } }, asked, 500))).toBe('a');
    expect(asked).toEqual(['a']);
  });
  it('uses the next model when it answers first, and learns why the slow one failed', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 200, fails: true }, b: { ms: 1 } }, asked))).toBe('b');
    expect(asked).toEqual(['a', 'b']);
    expect(isCooling('a')).toBe(true);
    expect(cooldowns(['a'])[0]!.quota).toBe(false);
    await wait(260);
    expect(cooldowns(['a'])[0]).toMatchObject({ quota: true, failures: 1 });
  });
  it('still uses the first model when it is the first to answer after all', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 80 }, b: { ms: 600 } }, asked))).toBe('a');
    expect(asked).toEqual(['a', 'b']);
    expect(isCooling('a')).toBe(false);
  });
  it('asks at most two at once, never a model that is sitting out, and goes on when both fail', async () => {
    const asked: string[] = [];
    recordFailure('c');
    expect(await answer(chain({ a: { ms: 150, fails: true }, b: { ms: 150, fails: true }, c: { ms: 1 } }, asked))).toBe('c');
    expect(asked).toEqual(['a', 'b', 'c']);
  });
  it('does not ask a direct provider while FreeRouter may still answer', async () => {
    const asked: string[] = [];
    const direct = [{ id: 'direct:x#1', resolve: () => model('direct', asked, 1) }];
    expect(await answer(chain({ a: { ms: 120 } }, asked, 20, direct))).toBe('a');
    expect(asked).toEqual(['a']);
  });
  it('stops every model when the learner presses Stop', async () => {
    const asked: string[] = [];
    const stop = new AbortController();
    setTimeout(() => stop.abort(new Error('stopped')), 60);
    await expect(answer(chain({ a: { ms: 150 }, b: { ms: 150 } }, asked), stop.signal)).rejects.toThrow('stopped');
    expect(isCooling('a') || isCooling('b')).toBe(false);
  });
});

describe('a slow FreeRouter is raced by NVIDIA', () => {
  const nvidia = (asked: string[], ms: number) => [
    { id: 'direct:google/g#1', resolve: () => model('google', asked, 1) },
    { id: 'direct:nvidia/n#1', resolve: () => model('nvidia', asked, ms) },
  ];
  it('asks NVIDIA, not the other direct providers, and uses it when it answers first', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 200 } }, asked, 30, nvidia(asked, 1), 40))).toBe('nvidia');
    expect(asked).toEqual(['a', 'nvidia']);
    // FreeRouter is asked first again on the next step.
    expect(isCooling('a')).toBe(false);
  });
  it('leaves NVIDIA alone when FreeRouter starts in time', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 1 } }, asked, 30, nvidia(asked, 1), 200))).toBe('a');
    expect(asked).toEqual(['a']);
  });
  it('uses FreeRouter when it still wins, without sitting NVIDIA out', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 80 } }, asked, 30, nvidia(asked, 600), 30))).toBe('a');
    expect(asked).toEqual(['a', 'nvidia']);
    expect(isCooling('direct:nvidia/n#1')).toBe(false);
  });
  it('joins two slow FreeRouter models; once both fail the direct providers carry on, NVIDIA asked only once', async () => {
    const asked: string[] = [];
    expect(await answer(chain({ a: { ms: 150, fails: true }, b: { ms: 150, fails: true } }, asked, 20, nvidia(asked, 200), 50))).toBe('google');
    expect(asked).toEqual(['a', 'b', 'nvidia', 'google']);
  });
});

describe('a spent quota', () => {
  it('sits out longer each time it is still spent, and starts again after an answer', () => {
    let now = 1_000_000;
    const lengths: number[] = [];
    for (let i = 0; i < 5; i++) {
      recordFailure('q', { quota: true }, now);
      const until = cooldowns(['q'], now)[0]!.until;
      lengths.push(until - now);
      now = until + 1;
    }
    expect(lengths).toEqual([QUOTA_COOLDOWN_MS, 2 * QUOTA_COOLDOWN_MS, 4 * QUOTA_COOLDOWN_MS, MAX_QUOTA_COOLDOWN_MS, MAX_QUOTA_COOLDOWN_MS]);
    recordSuccess('q', 1);
    recordFailure('q', { quota: true }, now);
    expect(cooldowns(['q'], now)[0]!.until - now).toBe(QUOTA_COOLDOWN_MS);
  });
  it('is known to another server that is told of it', () => {
    recordFailure('a', { quota: true });
    const told = cooldowns(['a', 'b']);
    resetHealth();
    told.forEach(adoptCooldown);
    expect(orderByHealth(['a', 'b'])).toEqual(['b', 'a']);
  });
});

describe('a line that only announces a lookup', () => {
  it('goes, and the words before it stay', () => {
    expect(dropPromise("I'll look up the D major scale for violin.").trim()).toBe('');
    expect(dropPromise("The app has the piece. Let me open it to get the exact pattern").trim()).toBe('The app has the piece.');
    expect(dropPromise('Start on the open string. Play slowly. ')).toBe('Start on the open string. Play slowly. ');
  });
});
