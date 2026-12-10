import { afterEach, describe, expect, it } from 'vitest';
import { deviceHash } from '@/lib/server/history-store';
import { GET, PUT } from '@/app/api/history/route';

const KEY = 'k'.repeat(40);
const req = (method: string, headers: Record<string, string> = {}, body?: string) =>
  new Request('http://x/api/history', { method, headers, body });

describe('synced history API', () => {
  const saved = process.env.MONGODB_URI;
  afterEach(() => {
    if (saved) process.env.MONGODB_URI = saved;
    else delete process.env.MONGODB_URI;
  });
  it('stores only a hash of the device key', () => {
    expect(deviceHash(KEY)).toMatch(/^[0-9a-f]{64}$/);
    expect(deviceHash(KEY)).not.toContain(KEY);
    expect(deviceHash(KEY)).not.toBe(deviceHash(KEY + 'x'));
  });
  it('is off when no database is configured', async () => {
    delete process.env.MONGODB_URI;
    expect((await GET(req('GET', { authorization: `Bearer ${KEY}` }))).status).toBe(503);
  });
  it('rejects a missing or short key, photos and malformed bodies before touching the database', async () => {
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/unused';
    expect((await GET(req('GET'))).status).toBe(401);
    expect((await GET(req('GET', { authorization: 'Bearer short' }))).status).toBe(401);
    const auth = { authorization: `Bearer ${KEY}` };
    expect((await PUT(req('PUT', auth, '{"a":"data:image/png;base64,AA"}'))).status).toBe(413);
    expect((await PUT(req('PUT', auth, '{"id":"x"}'))).status).toBe(400);
    expect((await PUT(req('PUT', auth, 'not json'))).status).toBe(400);
  });
});
