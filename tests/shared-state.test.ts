import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Just enough of a collection for the stores under test. */
const docs = new Map<string, any>();
let hang = false;
let configured = true;
const matches = (d: any, q: any) => Object.entries(q).every(([k, v]: any) => (v && typeof v === 'object' && '$lte' in v ? d[k] <= v.$lte : v && typeof v === 'object' && '$ne' in v ? d[k] !== v.$ne : d[k] === v));
const col = {
  createIndex: async () => 'ok',
  findOne: async (q: any) => docs.get(q._id) ?? null,
  findOneAndUpdate: async (q: any, u: any) => {
    if (hang) await new Promise(() => {});
    const d = docs.get(q._id) ?? { _id: q._id, n: 0, ...u.$setOnInsert };
    d.n += u.$inc.n;
    docs.set(q._id, d);
    return d;
  },
  updateOne: async (q: any, u: any, o?: any) => {
    const d = docs.get(q._id);
    if (d && matches(d, q)) Object.assign(d, u.$set ?? {});
    else if (o?.upsert) {
      if (d) throw Object.assign(new Error('duplicate'), { code: 11000 });
      docs.set(q._id, { _id: q._id, ...(u.$set ?? {}) });
    }
    const t = docs.get(q._id);
    if (t && u.$push) t.chunks = [...(t.chunks ?? []), ...u.$push.chunks.$each];
  },
  deleteMany: async () => {},
  find: () => { const c: any = { sort: () => c, skip: () => c, limit: () => c, project: () => c, toArray: async () => [] }; return c; },
};
vi.mock('mongodb', () => ({ MongoClient: class { db() { return { collection: () => col }; } on() {} connect() { return Promise.resolve(this); } } }));
vi.mock('@/lib/server/history-store', async (orig) => ({ ...(await orig<object>()), historyConfigured: () => configured, fretboardDb: () => ({ collection: () => col }) }));
process.env.MONGODB_URI = 'mongodb://test';
const { allowShared } = await import('@/lib/server/rate-limit');
const { appendChunks, cancelStream, startStream, streamCancelled } = await import('@/lib/server/stream-store');
const { cancelRun, trackRun } = await import('@/lib/server/runs');
const { saveConversation } = await import('@/lib/server/history-store');

beforeEach(() => { docs.clear(); hang = false; configured = true; });

describe('rate limit shared by every instance', () => {
  it('refuses once other instances have used the minute, and stores no address', async () => {
    const now = 1_700_000_000_000;
    expect(await allowShared('203.0.113.9', now)).toBe(true);
    const [key, doc] = [...docs][0];
    expect(key).not.toContain('203.0.113.9');
    expect(doc.expiresAt.getTime()).toBeLessThanOrEqual(now + 120_000);
    doc.n = 500; // the other instances
    expect(await allowShared('203.0.113.9', now + 1)).toBe(false);
    expect(await allowShared('203.0.113.9', now + 60_000)).toBe(true);
  });

  it('falls back to its own count when the database hangs or is not set up', async () => {
    hang = true;
    const t = Date.now();
    expect(await allowShared('hang')).toBe(true);
    expect(Date.now() - t).toBeLessThan(1_000);
    configured = false;
    expect(await allowShared('none')).toBe(true);
    expect(docs.size).toBe(0);
  });
});

describe('Stop pressed on another instance', () => {
  it('reaches the run on its next write', async () => {
    await startStream('s1');
    expect(await appendChunks('s1', ['a'])).toBe(false);
    await cancelStream('s1');
    expect(await streamCancelled('s1')).toBe(true);
    expect(await appendChunks('s1', ['b'])).toBe(true);
  });

  it('is only sent when the run is not here', () => {
    const run = new AbortController();
    trackRun('r1', run);
    expect(cancelRun('r1')).toBe(true);
    expect(run.signal.aborted).toBe(true);
    expect(cancelRun('r1')).toBe(false);
  });
});

describe('saved conversations', () => {
  const conv = (updated: number, title: string) => ({ id: 'c1', title, updated, messages: [] }) as any;
  it('keeps one copy, and a late save never replaces a newer one', async () => {
    const key = 'k'.repeat(43);
    await Promise.all([saveConversation(key, conv(10, 'a')), saveConversation(key, conv(10, 'a'))]);
    expect(docs.size).toBe(1);
    await saveConversation(key, conv(30, 'new'));
    await saveConversation(key, conv(20, 'late'));
    expect([...docs.values()][0].title).toBe('new');
  });
});
