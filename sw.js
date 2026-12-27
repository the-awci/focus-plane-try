// Sadece bu Pages alt dizininin yerel uygulama paketi.
const base = self.registration.scope;
const prefix = 'odak-ucusu:' + base + ':';
const version = '7.0.0';
const name = prefix + version;
const assets = [
  './', './index.html', './manifest.json', './styles.css', './icon.svg',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
  './js/config.js', './js/imagery.js',
  './js/app.js', './js/airports.js', './js/backup.js', './js/basemap.js',
  './js/camera.js', './js/fog.js', './js/reference.js',
  './data/airports.json', './data/geography.json', './data/labels.json',
  './vendor/leaflet.js', './vendor/leaflet.css', './vendor/leaflet-LICENSE.txt',
  './LICENSE.txt', './THIRD_PARTY_NOTICES.md'
].map(path => new URL(path,base).href);

async function refresh() {
  const cache = await caches.open(name);
  // addAll atomiktir. Eksik paket eski kurulumun yerini alamaz.
  await cache.addAll(assets.map(url => new Request(url,{cache:'reload'})));
}
self.addEventListener('install', event => {
  event.waitUntil(refresh().then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter(key => (key.startsWith(prefix) && key !== name) ||
      /^focus-flight-(tiles-)?v[1-4]$/.test(key));
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting());
  if (event.data === 'refresh') {
    const port = event.ports[0];
    event.waitUntil(refresh().then(() => port?.postMessage(true), () => port?.postMessage(false)));
  }
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Dış istekleri yakalama. ArcGIS istekleri ayrıca fetch'te no-store kullanır.
  if (url.origin !== self.location.origin || !url.href.startsWith(base)) return;
  url.search = '';
  if (!assets.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(name);
    return (await cache.match(url.href)) || fetch(req);
  })());
});
