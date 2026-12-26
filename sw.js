/* ==========================================================================
   Odak Uçuşu PWA v4 — Service Worker (sw.js)
   - Uygulama dosyaları (same-origin): Network-first (güncellemeler anında
     gelir, çevrimdışı durumda önbellekten açılır)
   - Harita karoları (Esri/OSM/CARTO/OpenTopoMap): Cache-first + boyut sınırı
   - Eski focus-flight-* önbellekleri aktivasyonda otomatik temizlenir
   ========================================================================== */

'use strict';

const CACHE_NAME = 'focus-flight-v4';
const TILE_CACHE_NAME = 'focus-flight-tiles-v4';
const MAX_TILE_ENTRIES = 450;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './app.js',
  './icon.svg',
  './manifest.webmanifest'
];

const CDN_ASSETS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

function isTileHost(hostname) {
  return (
    hostname === 'server.arcgisonline.com' ||
    hostname.endsWith('tile.openstreetmap.org') ||
    hostname.endsWith('basemaps.cartocdn.com') ||
    hostname.endsWith('tile.opentopomap.org')
  );
}

function isLeafletCdn(urlObj) {
  return urlObj.hostname === 'unpkg.com' && urlObj.pathname.startsWith('/leaflet@');
}

function trimTileCache(cacheName, maxItems) {
  caches.open(cacheName).then((cache) => {
    cache.keys().then((keys) => {
      if (keys.length <= maxItems) return;
      const deleteCount = keys.length - maxItems;
      for (let i = 0; i < deleteCount; i += 1) {
        cache.delete(keys[i]);
      }
    });
  }).catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const localTasks = APP_SHELL.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
      );
      const cdnTasks = CDN_ASSETS.map((url) =>
        cache.add(url).catch(() => {})
      );
      return Promise.all(localTasks.concat(cdnTasks));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (
            key.startsWith('focus-flight-') &&
            key !== CACHE_NAME &&
            key !== TILE_CACHE_NAME
          ) {
            return caches.delete(key);
          }
          return null;
        })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (err) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Harita karoları — Cache-first + boyut sınırı
  if (isTileHost(url.hostname)) {
    event.respondWith(
      caches.open(TILE_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((networkResp) => {
            if (networkResp && (networkResp.ok || networkResp.type === 'opaque')) {
              cache.put(req, networkResp.clone()).then(() => {
                trimTileCache(TILE_CACHE_NAME, MAX_TILE_ENTRIES);
              }).catch(() => {});
            }
            return networkResp;
          });
        })
      )
    );
    return;
  }

  // 2. Leaflet CDN — Cache-first (sürümlü dosyalar)
  if (isLeafletCdn(url)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((networkResp) => {
          if (networkResp && (networkResp.ok || networkResp.type === 'opaque')) {
            const copy = networkResp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return networkResp;
        });
      })
    );
    return;
  }

  // 3. Uygulamanın kendi dosyaları — Network-first (çevrimdışı yedekli)
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((networkResp) => {
          if (networkResp && networkResp.status === 200) {
            const copy = networkResp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return networkResp;
        })
        .catch(() =>
          caches.match(req).then((cached) => {
            if (cached) return cached;
            if (req.mode === 'navigate') {
              return caches.match('./index.html');
            }
            return Response.error();
          })
        )
    );
  }
});
