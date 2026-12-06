// Plattenregal 1.6.2
const CACHE = 'plattenregal-1.6.2-1796564085614';
const SHELL = ["./","album-info.js","api-web.js","app.js","apple-touch-icon.png","covers.js","detail.js","extras.js","fonts/fraunces-latin-400-italic.woff2","fonts/fraunces-latin-400-normal.woff2","fonts/fraunces-latin-600-normal.woff2","fonts/source-sans-3-latin-400-normal.woff2","fonts/source-sans-3-latin-600-normal.woff2","fonts/source-sans-3-latin-700-normal.woff2","form.js","icon-192.png","icon-512.png","icon.png","index.html","manifest.webmanifest","settings.js","shared/logic.js","shared/online-core.js","shared/sync-core.js","styles.css","sync-ui.js","ui.js","vendor/qrcode.js","vendor/zxing.min.js","version.js"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// Zuerst aus dem Netz (damit Neuerungen sofort da sind), ohne Netz aus dem Speicher
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('config.enc')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request.url, { cache: 'no-cache' })),
        new Promise((_, rej) => setTimeout(() => rej(new Error('langsam')), 4000))
      ]);
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      return hit || fetch(e.request);
    }
  })());
});
