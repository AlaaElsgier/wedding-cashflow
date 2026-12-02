/* Service worker: keeps the app shell on the device so it opens offline.
   It never touches /api/ (plan data is handled by the app itself, see lib/offline.ts) and never caches anything cross-origin. */
const BUILD = '__BUILD__';
const CACHE = 'wct-shell-' + BUILD;
const SCOPE = new URL(self.registration.scope).pathname; // e.g. /weddingCashflow/
const INDEX = SCOPE;

async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch(INDEX, { cache: 'reload' });
  if (!res.ok) throw new Error('index ' + res.status);
  await cache.put(INDEX, res.clone());
  const html = await res.text();
  const urls = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"#?]+\.(?:js|css|png|webmanifest))"/g)) urls.add(new URL(m[1], self.location.origin + INDEX).pathname);
  for (const u of ['manifest.webmanifest', 'icon-192.png', 'apple-touch-icon.png']) urls.add(SCOPE + u);
  for (const u of urls) {
    try {
      const r = await fetch(u); if (!r.ok) continue;
      await cache.put(u, r.clone());
      if (u.endsWith('.css')) { // fonts referenced from the stylesheet
        const css = await r.text();
        for (const f of css.matchAll(/url\(([^)]+\.(?:woff2|woff))\)/g)) { const fu = new URL(f[1].replace(/["']/g, ''), self.location.origin + u).pathname; try { const fr = await fetch(fu); if (fr.ok) await cache.put(fu, fr); } catch { /* font will be cached on first use */ } }
      }
    } catch { /* optional file */ }
  }
}

self.addEventListener('install', (e) => { e.waitUntil(precache().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('wct-shell-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (url.pathname.startsWith(SCOPE + 'api/') || url.pathname === SCOPE + 'sw.js') return;
  if (req.mode === 'navigate') {
    // newest page when online, the saved one when not
    e.respondWith((async () => {
      try { const r = await fetch(req); if (r.ok) { const c = await caches.open(CACHE); c.put(INDEX, r.clone()); } return r; }
      catch { return (await caches.match(INDEX)) || Response.error(); }
    })());
    return;
  }
  // hashed build files, fonts and icons: saved copy first, refreshed in the background
  e.respondWith((async () => {
    const c = await caches.open(CACHE), hit = await c.match(req);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || Response.error();
  })());
});
