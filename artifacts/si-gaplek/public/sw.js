// Service Worker for SIMONA PWA (Perumdam Tirta Ardhia Rinjani)
// - Offline Navigation Fallback Shell (/offline.html)
// - Static Assets Caching & Stale-While-Revalidate
// - Web Push Notifications for Stock & Shipment Alerts

const CACHE_PREFIX = "simona-pwa-";
const CACHE_NAME = CACHE_PREFIX + "v2";

const PRECACHE_ASSETS = [
  "/offline.html",
  "/favicon.svg",
  "/icon-192x192.png",
  "/icon-512x512.png",
  "/icon-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/manifest.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        PRECACHE_ASSETS.map((url) => cache.add(url))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch handler with full offline navigation fallback & asset caching
self.addEventListener("fetch", (event) => {
  // Only handle GET requests
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // Jangan sentuh origin lain, API, atau PWA cabang (punya service worker sendiri).
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/app-cabang/")) return;

  // 1. Navigasi: selalu dari jaringan. Halaman aplikasi butuh sesi dan data server,
  //    jadi saat offline tampilkan /offline.html (bukan salinan halaman yang tersimpan).
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (
          (await cache.match("/offline.html")) ||
          new Response("Mode Offline Aplikasi Aksesoris - Koneksi terputus.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        );
      })
    );
    return;
  }

  // 2. Vite Static Assets (/assets/*): Stale-While-Revalidate
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        });

        if (cachedResponse) {
          // Revalidasi di latar; kegagalan jaringan tidak boleh menggagalkan respons dari cache.
          event.waitUntil(fetchPromise.catch(() => undefined));
          return cachedResponse;
        }
        return fetchPromise.catch(() => Response.error());
      })
    );
    return;
  }

  // 3. Static shell icon assets cache
  if (
    url.pathname === "/offline.html" ||
    url.pathname === "/favicon.svg" ||
    url.pathname === "/icon-192x192.png" ||
    url.pathname === "/icon-512x512.png" ||
    url.pathname === "/icon-maskable-512x512.png" ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/manifest.json"
  ) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        });
      })
    );
    return;
  }
});

// Push notifications
self.addEventListener("push", (event) => {
  let data = {
    title: "Aplikasi Aksesoris",
    body: "Pemberitahuan operasional stok cabang",
    url: "/cabang/stok-material"
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }

  const options = {
    body: String(data.body ?? "").slice(0, 300),
    icon: "/icon-192x192.png",
    badge: "/favicon.svg",
    vibrate: [100, 50, 100],
    data: { url: data.url }
  };

  event.waitUntil(self.registration.showNotification(String(data.title ?? "Aplikasi Aksesoris").slice(0, 80), options));
});

// Tujuan notifikasi dibatasi ke path dalam aplikasi ini (cegah pengalihan ke situs luar).
function safeTargetUrl(raw) {
  const fallback = "/cabang/stok-material";
  try {
    const target = new URL(String(raw || fallback), self.location.origin);
    if (target.origin !== self.location.origin) return fallback;
    return target.pathname + target.search + target.hash;
  } catch {
    return fallback;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeTargetUrl(event.notification.data?.url);

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client) {
          if ("navigate" in client) await client.navigate(targetUrl).catch(() => undefined);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
