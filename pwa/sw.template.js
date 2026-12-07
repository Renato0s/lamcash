/* LamCash: офлайн-режим. Страница — сначала сеть, при обрыве из кэша;
   файлы сборки с хешем в имени и шрифты — из кэша, они не меняются. */
// список подставляет сборка (vite.config.ts): все файлы dist с хешами
const CACHE = 'lamcash-__VERSION__';
const SHELL = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    );
    return;
  }
  const immutable = url.pathname.includes('/assets/') || url.host === 'fonts.gstatic.com' || url.host === 'fonts.googleapis.com' || url.pathname.includes('/icons/') || url.pathname.includes('/shop/');
  if (!immutable) return;
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
