import { createHash } from 'node:crypto';
import { MongoClient, type Collection, type Db } from 'mongodb';

/**
 * Opt-in synced conversation history. The database is Fretboard's own
 * (FRETBOARD_MONGODB_DB), never the default database of the shared cluster.
 * A device is identified only by a random key it generates; the server stores
 * its SHA-256, so the key itself is never kept.
 */
export interface StoredConversation {
  id: string;
  title: string;
  updated: number;
  messages: unknown[];
}
interface Doc extends StoredConversation {
  _id: string;
  device: string;
  expiresAt: Date;
}

export const MAX_CONVERSATIONS = 30;
const KEEP_DAYS = 90;
const g = globalThis as unknown as { fretboardMongo?: MongoClient; fretboardIndexed?: boolean };

export const historyConfigured = () => Boolean(process.env.MONGODB_URI);
export const deviceHash = (key: string) => createHash('sha256').update(key).digest('hex');

export function fretboardDb(): Db {
  if (!g.fretboardMongo) {
    g.fretboardMongo = new MongoClient(process.env.MONGODB_URI!, {
      maxPoolSize: 3,
      serverSelectionTimeoutMS: 3000,
      connectTimeoutMS: 3000,
      socketTimeoutMS: 10_000,
    });
  }
  return g.fretboardMongo.db(process.env.FRETBOARD_MONGODB_DB || 'fretboard');
}

async function col(): Promise<Collection<Doc>> {
  const c = fretboardDb().collection<Doc>('conversations');
  if (!g.fretboardIndexed) {
    await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await c.createIndex({ device: 1, updated: -1 });
    g.fretboardIndexed = true;
  }
  return c;
}

export async function listConversations(key: string): Promise<StoredConversation[]> {
  const c = await col();
  const docs = await c.find({ device: deviceHash(key) }, { projection: { _id: 0, device: 0, expiresAt: 0 } }).sort({ updated: -1 }).limit(MAX_CONVERSATIONS).toArray();
  return docs as StoredConversation[];
}

export async function saveConversation(key: string, conv: StoredConversation): Promise<void> {
  const c = await col();
  const device = deviceHash(key);
  // One document per conversation (its _id), so two saves at once cannot make two of it; and a save
  // that arrives late never replaces a newer one: the upsert then collides with it and is dropped.
  const _id = `${device}:${conv.id}`;
  try {
    await c.updateOne(
      { _id, updated: { $lte: conv.updated } },
      { $set: { ...conv, device, expiresAt: new Date(Date.now() + KEEP_DAYS * 86_400_000) } },
      { upsert: true },
    );
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    return;
  }
  // A copy saved before conversations had a fixed _id.
  await c.deleteMany({ device, id: conv.id, _id: { $ne: _id } });
  const extra = await c.find({ device }, { projection: { id: 1 } }).sort({ updated: -1 }).skip(MAX_CONVERSATIONS).toArray();
  if (extra.length) await c.deleteMany({ device, id: { $in: extra.map((d) => d.id) } });
}

export async function deleteConversations(key: string, id?: string): Promise<number> {
  const c = await col();
  const r = await c.deleteMany(id ? { device: deviceHash(key), id } : { device: deviceHash(key) });
  return r.deletedCount;
}
