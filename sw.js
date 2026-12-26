/* ==========================================================================
   Focus Flight PWA v3 — Servis Çalışanı (sw.js)
   - Eski focus-flight-*-v1/v2 önbelleklerini otomatik temizler
   - Çevrimdışı uygulama kabuğu (Network-First + cache: 'reload' kurulum)
   - Tüm harita katmanları (Esri, OSM, CARTO, OpenTopoMap) sınırlı önbellek
   - OurAirports CSV indirmeleri IndexedDB v2'ye yazıldığı için SW'den muaf
   - Bildirim tıklama & anında v3 sürüm geçişi
   ========================================================================== */

'use strict';

const SHELL_CACHE = 'focus-flight-shell-v3';
const RUNTIME_CACHE = 'focus-flight-runtime-v3';
const TILE_CACHE = 'focus-flight-tiles-v3';
const ACTIVE_CACHES = [SHELL_CACHE, RUNTIME_CACHE, TILE_CACHE];

const MAX_TILE_ENTRIES = 260;
const MAX_RUNTIME_ENTRIES = 60;

// GitHub Pages alt yolları için göreli (./) çekirdek dosyalar
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './app.js',
  './manifest.webmanifest',
  './icon.svg'
];

// app.js içindeki LAYER_DEFS ile birebir uyumlu harita karo sunucuları
const TILE_HOSTS = [
  'server.arcgisonline.com',
  'tile.openstreetmap.org',
  'basemaps.cartocdn.com',
  'tile.opentopomap.org'
];

const CDN_HOSTS = [
  'unpkg.com',
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

// Küresel açık havalimanı CSV verisi doğrudan ağdan çekilir
const BYPASS_HOSTS = [
  'davidmegginson.github.io',
  'raw.githubusercontent.com'
];

function isHostMatch(hostname, list) {
  return list.some((h) => hostname === h || hostname.endsWith('.' + h));
}

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      const removeCount = keys.length - maxItems;
      for (let i = 0; i < removeCount; i += 1) {
        await cache.delete(keys[i]);
      }
    }
  } catch (err) {
    // Depolama kotası veya geçici hata sessizce yoksayılır
  }
}

async function cacheCoreAssets() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.allSettled(
    CORE_ASSETS.map(async (assetUrl) => {
      try {
        const res = await fetch(assetUrl, { cache: 'reload' });
        if (res && res.ok) {
          await cache.put(assetUrl, res);
        }
      } catch (err) {
        // Eksik veya geçici erişilemeyen dosya kurulumu durdurmasın
      }
    })
  );
}

/* ------------------------------------------------------------------------
   Kurulum & Etkinleştirme
   ------------------------------------------------------------------------ */

self.addEventListener('install', (event) => {
  event.waitUntil(
    cacheCoreAssets().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith('focus-flight-') && !ACTIVE_CACHES.includes(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ------------------------------------------------------------------------
   İstek Yönlendirme (Fetch Stratejileri)
   ------------------------------------------------------------------------ */

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put('./index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    return (
      (await cache.match('./index.html')) ||
      (await cache.match('./')) ||
      (await caches.match(request, { ignoreSearch: true })) ||
      new Response('Çevrimdışı: Uygulama dosyaları henüz önbelleğe alınamadı.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      })
    );
  }
}

async function networkFirstShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    return Response.error();
  }
}

function staleWhileRevalidate(event, request, cacheName, maxEntries, allowOpaque) {
  const networkPromise = fetch(request)
    .then(async (response) => {
      const canCache = response && (response.ok || (allowOpaque && response.type === 'opaque'));
      if (canCache) {
        const cache = await caches.open(cacheName);
        await cache.put(request, response.clone());
        await trimCache(cacheName, maxEntries);
      }
      return response;
    })
    .catch(() => null);

  event.waitUntil(networkPromise);

  return caches.open(cacheName)
    .then((cache) => cache.match(request))
    .then(async (cached) => {
      if (cached) return cached;
      const fresh = await networkPromise;
      return fresh || Response.error();
    });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isHostMatch(url.hostname, BYPASS_HOSTS)) return;

  // Sayfa gezintileri (kısayol parametreleri dahil)
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // Aynı kaynak (uygulama kabuğu dosyaları)
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirstShell(request));
    return;
  }

  // Harita karoları (sınırlı önbellek, opak yanıt destekli)
  if (isHostMatch(url.hostname, TILE_HOSTS)) {
    event.respondWith(staleWhileRevalidate(event, request, TILE_CACHE, MAX_TILE_ENTRIES, true));
    return;
  }

  // Leaflet / yazı tipi gibi CDN varlıkları
  if (isHostMatch(url.hostname, CDN_HOSTS)) {
    event.respondWith(staleWhileRevalidate(event, request, RUNTIME_CACHE, MAX_RUNTIME_ENTRIES, true));
  }
});

/* ------------------------------------------------------------------------
   Bildirim Tıklama Yönetimi
   ------------------------------------------------------------------------ */

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scopeUrl = self.registration.scope || './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(scopeUrl) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(scopeUrl);
      }
      return undefined;
    })
  );
});
