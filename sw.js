// Plattenregal 1.3.1
const CACHE = 'plattenregal-1.3.1-1796382118706';
const SHELL = ["./","album-info.js","api-web.js","app.js","apple-touch-icon.png","covers.js","detail.js","extras.js","fonts/fraunces-latin-400-italic.woff2","fonts/fraunces-latin-400-normal.woff2","fonts/fraunces-latin-600-normal.woff2","fonts/source-sans-3-latin-400-normal.woff2","fonts/source-sans-3-latin-600-normal.woff2","fonts/source-sans-3-latin-700-normal.woff2","form.js","icon-192.png","icon-512.png","icon.png","index.html","manifest.webmanifest","settings.js","shared/logic.js","shared/online-core.js","shared/sync-core.js","styles.css","sync-ui.js","ui.js","vendor/qrcode.js","vendor/zxing.min.js","version.js"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('config.enc')) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
