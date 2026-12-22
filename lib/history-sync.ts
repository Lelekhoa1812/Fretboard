/** Client side of opt-in synced history. Off unless the user turns it on. */
const KEY = 'fretboard.coach.sync.v1';

export interface SyncedConversation {
  id: string;
  title: string;
  updated: number;
  messages: any[];
}

const randomKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const syncKey = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export const enableSync = (): string => {
  const k = syncKey() ?? randomKey();
  localStorage.setItem(KEY, k);
  return k;
};
export const disableSync = () => localStorage.removeItem(KEY);

const call = async (method: string, query = '', body?: unknown) => {
  const key = syncKey();
  if (!key) throw new Error('off');
  const r = await fetch(`/api/history${query}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};

export const pullHistory = async (): Promise<SyncedConversation[]> => (await call('GET')).conversations ?? [];
export const pushConversation = (c: SyncedConversation) => call('PUT', '', c);
export const removeRemote = (id?: string) => call('DELETE', id ? `?id=${encodeURIComponent(id)}` : '');
