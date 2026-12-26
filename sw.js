const CACHE_NAME = 'mom-tractor-v27';
const ASSETS = [
  './',
  './index.html',
  './spider.html',
  './spider-manifest.json',
  './styles.css?v=16',
  './manifest.json',
  './js/icons.js?v=12',
  './js/fx.js?v=19',
  './js/audio.js?v=26',
  './js/cards.js?v=27',
  './js/stats.js?v=15',
  './js/tractor.js?v=26',
  './js/spider.js?v=27',
  './js/spider-page.js?v=27',
  './js/app.js?v=26',
  './assets/voices/sp_start_4.mp3',
  './assets/voices/sp_start_2.mp3',
  './assets/voices/sp_start_1.mp3',
  './assets/voices/sp_deal.mp3',
  './assets/voices/sp_hint_move.mp3',
  './assets/voices/sp_hint_deal.mp3',
  './assets/voices/sp_deadend.mp3',
  './assets/voices/sp_win.mp3',
  './assets/card-back.jpg',
  './assets/app-icon.png',
  './assets/app-icon-192.png',
  './assets/home-bg.jpg',
  './assets/table-felt.jpg'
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
