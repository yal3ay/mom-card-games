const CACHE_NAME = 'mom-cards-v8';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=8',
  './manifest.json',
  './js/audio.js?v=6',
  './js/cards.js?v=2',
  './js/stats.js?v=8',
  './js/spider.js?v=8',
  './js/tractor.js?v=8',
  './js/app.js?v=8',
  './assets/card-back.jpg',
  './assets/app-icon.png',
  './assets/app-icon-192.png',
  './assets/home-bg.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// 网络优先，有网始终拿最新改版，没网自动走本地缓存
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((c) => c || caches.match('./index.html')))
  );
});
