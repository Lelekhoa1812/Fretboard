/**
 * Keeps the app usable without a connection: the page, its code, fonts and the recorded notes that
 * have been used. The API is never kept, so the coach, song search and library always go to the network.
 */
const PAGE = 'fretboard-page-v1';
const FILES = 'fretboard-files-v1';
const MAX_FILES = 400;
/** Files whose name changes when they do, so a kept copy is always right. */
const fixed = (u) => u.pathname.startsWith('/_next/static/') || u.pathname.startsWith('/samples/') || /^\/(icon|apple-icon|logo)[\w-]*\.(png|svg)$/.test(u.pathname);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PAGE).then((c) => c.add(new Request('/', { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('fretboard-') && n !== PAGE && n !== FILES).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  // Oldest first; the recorded notes stay, since old releases only leave old code behind.
  const code = keys.filter((r) => new URL(r.url).pathname.startsWith('/_next/'));
  await Promise.all(code.slice(0, Math.max(0, keys.length - MAX_FILES)).map((r) => cache.delete(r)));
}

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'keep' || !Array.isArray(e.data.urls)) return;
  e.waitUntil(
    (async () => {
      const cache = await caches.open(FILES);
      for (const raw of e.data.urls.slice(0, 300)) {
        const u = new URL(raw, self.location.origin);
        if (u.origin !== self.location.origin || !fixed(u) || (await cache.match(u.href))) continue;
        await cache.add(u.href).catch(() => {});
      }
      await trim(cache);
    })(),
  );
});

async function page(request) {
  const cache = await caches.open(PAGE);
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(5000) });
    if (res.ok) await cache.put('/', res.clone());
    return res;
  } catch {
    return (await cache.match('/')) ?? Response.error();
  }
}

async function file(request) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(request, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(request);
  if (res.status === 200) await cache.put(request, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const u = new URL(request.url);
  if (u.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && u.pathname === '/') e.respondWith(page(request));
  else if (fixed(u)) e.respondWith(file(request));
});
