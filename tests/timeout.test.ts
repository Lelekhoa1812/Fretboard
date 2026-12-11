import { describe, expect, it } from 'vitest';
import { failureMessage, timeoutAsError } from '@/lib/agent/timeout';

async function run(chunks: Array<{ type: string }>, userStopped: boolean) {
  const src = new ReadableStream({ start: (c) => (chunks.forEach((x) => c.enqueue(x)), c.close()) });
  const out: Array<{ type: string }> = [];
  const r = timeoutAsError(src, () => userStopped).getReader();
  for (let n = await r.read(); !n.done; n = await r.read()) out.push(n.value);
  return out.map((x) => x.type);
}

describe('a run the server stopped', () => {
  it('shows as an error the chat can retry, unless the user stopped it', async () => {
    expect(await run([{ type: 'start' }, { type: 'abort' }], false)).toEqual(['start', 'error']);
    expect(await run([{ type: 'start' }, { type: 'abort' }], true)).toEqual(['start', 'abort']);
  });
});

describe('failure message', () => {
  it('says the service is down for everyone when every model is cooling, and keeps the message', () => {
    expect(failureMessage(true)).toMatch(/not answering right now, for everyone/);
    expect(failureMessage(true)).toMatch(/message is kept/);
    expect(failureMessage(false)).toMatch(/could not reach a model just now/);
  });
});
