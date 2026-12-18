// Minimal passthrough Service Worker for KuroEngine PWA installability.
// Never caches API calls or SSE streams so live turns and state stay fresh.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
