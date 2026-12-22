import type { Collection } from 'mongodb';
import { adoptChainState, adoptCooldown, chainState, cooldowns, type Cooldown } from '@/lib/agent/health';
import { fretboardDb, historyConfigured } from './history-store';

/**
 * Shares the model chain's outage state between server instances. Each Vercel
 * instance keeps its own memory, so without this a request that reaches a
 * fresh instance during a gateway outage waits for the whole chain (~70 s)
 * before that instance learns the service is down. One tiny document per
 * chain, read with a short cap before each run and written only when the
 * state changed; it expires an hour after the outage window. Without a
 * database configured, every call is a no-op.
 */
interface OutageDoc {
  _id: string;
  failures: number;
  downUntil: number;
  /** Models sitting out, so one instance's failed call is not repeated by every other. */
  cooling?: Cooldown[];
  expiresAt: Date;
}

// A warm read takes ~150 ms; an instance's first opens the connection (TLS to the cluster, ~1.4 s),
// so it gets longer. Either way this is small against the ~70 s an unknown outage costs.
const READ_CAP_MS = 500;
const COLD_READ_CAP_MS = 2500;
const g = globalThis as unknown as { fretboardOutageIndexed?: boolean; fretboardOutageWarm?: boolean };
const docId = (ids: string[]) => `chain:${ids.join('|')}`;

const col = (): Collection<OutageDoc> => fretboardDb().collection<OutageDoc>('outages');

/** The collection for a write, with its expiry index made once per instance (kept off the read path). */
async function writable(): Promise<Collection<OutageDoc>> {
  const c = col();
  if (!g.fretboardOutageIndexed) {
    await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    g.fretboardOutageIndexed = true;
  }
  return c;
}

function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let t: Parameters<typeof clearTimeout>[0];
  return Promise.race([p, new Promise<undefined>((r) => (t = setTimeout(r, ms)))]).finally(() => clearTimeout(t));
}

/** Adopts an outage another instance recorded. Never throws; waits at most 0.5 s (2.5 s for an instance's first read). */
export async function loadOutage(ids: string[]): Promise<void> {
  if (!historyConfigured()) return;
  try {
    const read = col()
      .findOne({ _id: docId(ids) }, { projection: { failures: 1, downUntil: 1, cooling: 1 } })
      .then((d) => ((g.fretboardOutageWarm = true), d));
    const d = await within(read, g.fretboardOutageWarm ? READ_CAP_MS : COLD_READ_CAP_MS);
    if (d && d.downUntil > Date.now()) adoptChainState(ids, d);
    for (const c of d?.cooling ?? []) if (ids.includes(c.id)) adoptCooldown(c);
  } catch {
    // The outage store is an optimisation: without it the chain is tried in full.
  }
}

/** Snapshot to compare after the run, so only a change is written. */
export const outageSnapshot = (ids: string[]) => JSON.stringify([chainState(ids) ?? null, cooldowns(ids)]);

/** Writes this instance's state if it changed since `before`: the outage, or its end. */
export async function saveOutage(ids: string[], before: string): Promise<void> {
  if (!historyConfigured() || outageSnapshot(ids) === before) return;
  try {
    const c = await writable();
    const s = chainState(ids);
    const cooling = cooldowns(ids);
    const down = !!s && s.downUntil > Date.now();
    if (down || cooling.length) {
      const last = Math.max(down ? s.downUntil : 0, ...cooling.map((x) => x.until));
      await c.updateOne({ _id: docId(ids) }, { $set: { failures: down ? s.failures : 0, downUntil: down ? s.downUntil : 0, cooling, expiresAt: new Date(last + 3_600_000) } }, { upsert: true });
    } else {
      await c.deleteOne({ _id: docId(ids) });
    }
  } catch {
    // Best effort, as above.
  }
}
