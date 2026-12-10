import { afterEach, describe, expect, it } from 'vitest';
import { validStreamKey } from '@/lib/server/stream-store';
import { trackRun, cancelRun } from '@/lib/server/runs';
import { GET, DELETE } from '@/app/api/coach/stream/route';

describe('resumable stream', () => {
  const saved = process.env.MONGODB_URI;
  afterEach(() => {
    if (saved) process.env.MONGODB_URI = saved;
    else delete process.env.MONGODB_URI;
  });
  it('accepts only random-looking keys', () => {
    expect(validStreamKey('a'.repeat(43))).toBe(true);
    expect(validStreamKey('short')).toBe(false);
    expect(validStreamKey('bad key with spaces and symbols !!!!!!!!!!!!!!!!')).toBe(false);
    expect(validStreamKey(null)).toBe(false);
  });
  it('returns 204 (nothing to resume) with no store or no key', async () => {
    delete process.env.MONGODB_URI;
    expect((await GET(new Request('http://x/s', { headers: { 'x-stream-key': 'a'.repeat(43) } }))).status).toBe(204);
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/unused';
    expect((await GET(new Request('http://x/s'))).status).toBe(204);
  });
  it('Stop aborts a tracked run once and DELETE is always 204', async () => {
    const c = new AbortController();
    const untrack = trackRun('id1', c);
    cancelRun('id1');
    expect(c.signal.aborted).toBe(true);
    untrack();
    expect((await DELETE(new Request('http://x/s', { method: 'DELETE', headers: { 'x-stream-key': 'a'.repeat(43) } }))).status).toBe(204);
  });
});
