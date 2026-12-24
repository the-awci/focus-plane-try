/* ==========================================================================
   Focus Flight PWA — Service Worker (sw.js)
   Çevrimdışı çalışma, harita döşeme önbelleği ve iniş bildirimi yönetimi
   ========================================================================== */

'use strict';

const CACHE_VERSION = 'v1.0.0';
const SHELL_CACHE = 'focus-flight-shell-' + CACHE_VERSION;
const RUNTIME_CACHE = 'focus-flight-runtime-' + CACHE_VERSION;
const TILE_CACHE = 'focus-flight-tiles-' + CACHE_VERSION;
const ACTIVE_CACHES = [SHELL_CACHE, RUNTIME_CACHE, TILE_CACHE];

const MAX_TILE_ENTRIES = 220;
const MAX_RUNTIME_ENTRIES = 40;
let tileWriteCounter = 0;

// Uygulama kabuğunun yerel dosyaları (GitHub Pages alt dizini uyumlu)
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './app.js',
  './manifest.json',
  './icon.svg'
];

// Harici harita kütüphanesi (yüklenemese bile çekirdek kurulumu engellemez)
const CDN_ASSETS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

function isTileHost(hostname) {
  return (
    hostname === 'basemaps.cartocdn.com' ||
    hostname.endsWith('.basemaps.cartocdn.com') ||
    hostname === 'server.arcgisonline.com' ||
    hostname.endsWith('.tile.openstreetmap.org')
  );
}

function isCdnHost(hostname) {
  return hostname === 'unpkg.com';
}

function isSameAppScope(url) {
  return url.origin === self.location.origin && url.href.startsWith(self.registration.scope);
}

function isCacheableResponse(response) {
  return Boolean(response && (response.ok || response.type === 'opaque'));
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i += 1) {
      await cache.delete(keys[i]);
    }
  } catch (err) {
    // Eşzamanlı temizleme veya kota hataları sessizce geçilir
  }
}

/* --------------------------------------------------------------------------
   Kurulum (Install)
   -------------------------------------------------------------------------- */

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      const shellCache = await caches.open(SHELL_CACHE);
      const coreRequests = CORE_ASSETS.map(function (asset) {
        return new Request(asset, { cache: 'reload' });
      });
      await shellCache.addAll(coreRequests);

      const runtimeCache = await caches.open(RUNTIME_CACHE);
      await Promise.allSettled(
        CDN_ASSETS.map(async function (url) {
          const req = new Request(url, { mode: 'cors', credentials: 'omit' });
          const res = await fetch(req);
          if (isCacheableResponse(res)) {
            await runtimeCache.put(req, res);
          }
        })
      );

      await self.skipWaiting();
    })()
  );
});

/* --------------------------------------------------------------------------
   Etkinleştirme (Activate) — Eski Sürümleri Temizle
   -------------------------------------------------------------------------- */

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      const keys = await caches.keys();
      await Promise.all(
        keys.map(function (key) {
          // Yalnızca bu uygulamaya ait eski önbellekleri sil
          if (key.startsWith('focus-flight-') && ACTIVE_CACHES.indexOf(key) === -1) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
      await self.clients.claim();
    })()
  );
});

/* --------------------------------------------------------------------------
   İstek Stratejileri (Fetch)
   -------------------------------------------------------------------------- */

async function handleNavigationRequest(request) {
  const shellCache = await caches.open(SHELL_CACHE);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await shellCache.put('./index.html', networkResponse.clone());
    }
    return networkResponse;
  } catch (err) {
    // Kısayol sorgu parametreleri (?tab=log, ?action=new) çevrimdışı olsa da açılsın
    const cachedIndex = await shellCache.match('./index.html', { ignoreSearch: true });
    if (cachedIndex) return cachedIndex;
    const cachedRoot = await shellCache.match('./', { ignoreSearch: true });
    if (cachedRoot) return cachedRoot;
    return new Response('Çevrimdışı: Uygulama dosyaları henüz önbelleğe alınmadı.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function handleSameOriginAsset(request, event) {
  const shellCache = await caches.open(SHELL_CACHE);
  const cached = (await shellCache.match(request)) || (await shellCache.match(request, { ignoreSearch: true }));

  const networkPromise = fetch(request)
    .then(async function (response) {
      if (response && response.ok && response.type === 'basic') {
        await shellCache.put(request, response.clone());
      }
      return response;
    })
    .catch(function () {
      return null;
    });

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const networkResponse = await networkPromise;
  if (networkResponse) return networkResponse;
  return new Response('', { status: 504, statusText: 'Offline' });
}

async function handleTileRequest(request, event) {
  const tileCache = await caches.open(TILE_CACHE);
  const cached = await tileCache.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await tileCache.put(request, networkResponse.clone());
      tileWriteCounter = (tileWriteCounter + 1) % 12;
      if (tileWriteCounter === 0) {
        event.waitUntil(trimCache(TILE_CACHE, MAX_TILE_ENTRIES));
      }
    }
    return networkResponse;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Tile Offline' });
  }
}

async function handleCdnRequest(request, event) {
  const runtimeCache = await caches.open(RUNTIME_CACHE);
  const cached = await runtimeCache.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await runtimeCache.put(request, networkResponse.clone());
      event.waitUntil(trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES));
    }
    return networkResponse;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'CDN Offline' });
  }
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate' && isSameAppScope(url)) {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (isSameAppScope(url)) {
    event.respondWith(handleSameOriginAsset(request, event));
    return;
  }

  if (isTileHost(url.hostname)) {
    event.respondWith(handleTileRequest(request, event));
    return;
  }

  if (isCdnHost(url.hostname)) {
    event.respondWith(handleCdnRequest(request, event));
  }
});

/* --------------------------------------------------------------------------
   Bildirime Dokunma & Güncelleme Mesajları
   -------------------------------------------------------------------------- */

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    (async function () {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });

      for (let i = 0; i < windowClients.length; i += 1) {
        const client = windowClients[i];
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          return client.focus();
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(self.registration.scope);
      }
      return undefined;
    })()
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});