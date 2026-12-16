// Lets the site be kept on a phone like an app. Pages always come fresh from the network;
// a saved copy is used only when the phone is offline. The /api/ answers are never saved.
const CACHE = 'su-v3';
const OFFLINE = '/offline.html';

self.addEventListener('install', (e) => {
  // The offline page and the icon must be saved. The two home pages and the page code are saved too, so the app
  // opens offline even before someone has browsed; each of these is tried on its own and may be skipped.
  const EXTRA = ['/', '/index-en.html', '/assets/preact.min.js', '/assets/su-runtime.js', '/assets/su-app.js'];
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, '/assets/icon-192.png']).then(() => Promise.all(EXTRA.map((u) => c.add(u).catch(() => {})))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || req.headers.has('range')) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.status === 200 && res.type === 'basic' && !/^(audio|video)\//.test(res.headers.get('content-type') || '')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => hit || (req.mode === 'navigate' ? caches.match(OFFLINE) : Response.error())))
  );
});
