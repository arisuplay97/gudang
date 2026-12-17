// Service Worker untuk PWA PDAM Cabang — Monitoring Aksesoris
// Hanya menyimpan berkas statis milik aplikasi ini. Respons API dan data sesi tidak pernah di-cache.
const CACHE_PREFIX = 'pdam-cabang-pwa-';
const CACHE_NAME = CACHE_PREFIX + 'v6';
const SHELL = './index.html';

const PRECACHE_ASSETS = [
  './manifest.webmanifest',
  './vendor/inter-latin.woff2',
  './vendor/html5-qrcode.min.js',
  './vendor/leaflet.css',
  './vendor/leaflet.js',
  '/logo-perumdam.png',
  '/logo-qr-icon.png',
  '/apple-touch-icon.png',
  '/icon-192x192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.add(new Request(new URL(SHELL, self.location.href), { cache: 'reload' }));
      await Promise.allSettled(PRECACHE_ASSETS.map(url => cache.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      // Hanya hapus cache lama milik PWA ini; aplikasi utama di origin yang sama punya cache sendiri.
      Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

const STATIC_EXT = /\.(?:png|svg|css|js|woff2|webmanifest)$/;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Origin lain (ubin peta, dll.) dan API selalu langsung ke jaringan.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // 1. Navigasi: network-first, simpan satu salinan shell, fallback ke shell saat offline.
  if (req.mode === 'navigate' && (url.pathname === new URL(SHELL, self.location.href).pathname ||
      url.pathname === new URL('./', self.location.href).pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const type = res.headers.get('content-type') || '';
          if (res.status === 200 && !res.redirected && type.includes('text/html')) {
            const clone = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((c) => c.put(SHELL, clone)));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(SHELL)) ||
            new Response('Tidak ada koneksi internet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
          );
        })
    );
    return;
  }

  // 2. Berkas statis: stale-while-revalidate.
  if (STATIC_EXT.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const fresh = fetch(req).then((res) => {
          if (res.status === 200) {
            const clone = res.clone();
            event.waitUntil(cache.put(req, clone));
          }
          return res;
        });
        if (cached) {
          event.waitUntil(fresh.catch(() => undefined));
          return cached;
        }
        return fresh.catch(() => Response.error());
      })
    );
  }
});
