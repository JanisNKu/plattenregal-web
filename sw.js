// Plattenregal 1.11.0
const CACHE = 'plattenregal-1.11.0-1798121296836';
const SHELL = ["./","album-info.js","api-web.js","app.js","apple-touch-icon.png","camera.js","covers.js","detail.js","editions.js","extras.js","fonts/fraunces-latin-400-italic.woff2","fonts/fraunces-latin-400-normal.woff2","fonts/fraunces-latin-600-normal.woff2","fonts/source-sans-3-latin-400-normal.woff2","fonts/source-sans-3-latin-600-normal.woff2","fonts/source-sans-3-latin-700-normal.woff2","form.js","icon-192.png","icon-512.png","icon.png","index.html","manifest.webmanifest","profiles.js","settings.js","shared/barcode.js","shared/logic.js","shared/online-core.js","shared/sync-core.js","styles.css","sync-ui.js","theme.js","tour.js","trash.js","ui.js","vendor/qrcode.js","vendor/zxing.min.js","version.js"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// Immer sofort aus dem Speicher. Neue Versionen bringt der Service Worker selbst mit: Seine Datei ändert sich bei jeder
// Veröffentlichung, dann lädt er alle Dateien auf einmal neu (nie gemischt aus alt und neu).
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('config.enc')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
