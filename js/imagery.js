// Tek Leaflet kamerası ve tek EPSG:3857 koordinat sistemi.
// Natural Earth (210) sürekli altta kalır. Rotalar (400) ve yer adları üsttedir.
const service = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer';
const creditsUrl = 'https://static.arcgis.com/attribution/World_Imagery?f=json';
const timeLimit = 9000;
const localSources = 'Made with Natural Earth · OurAirports · Leaflet 1.9.4';

export function normalizeMapMode(value) {
  return ['vector','satellite'].includes(value) ? value : 'auto';
}

function keyFromConfig() {
  const value = window.FOCUS_PLANE_CONFIG?.ARCGIS_API_KEY;
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key || /^(?:buraya|your[_ -]|replace[_ -]|<|api[_ -]?key$)/i.test(key)) return '';
  return key;
}

export function tileUrl({z,y,x}, key) {
  return service + '/tile/' + z + '/' + y + '/' + x +
    '?token=' + encodeURIComponent(key) + '&blankTile=false';
}

// Servis, HTTP 200 içinde de ArcGIS hata kodu döndürebilir.
// Yanıtı veya erişim belirteci içeren URL'yi kullanıcıya ya da konsola yazma.
class MapError extends Error {
  constructor(reason, permanent = false) {
    super(reason);
    this.permanent = permanent;
  }
}

function serviceError(code) {
  if (code === 403) return new MapError('403 / Yetki veya Referrer engeli', true);
  if ([401,498,499].includes(code)) return new MapError(code + ' / API anahtarı geçersiz', true);
  if (code === 429) return new MapError('429 / İstek sınırı', true);
  if (code === 404) return new MapError('404 / Görüntü bulunamadı', true);
  return new MapError('Servis hatası ' + code, code === 400);
}

function checkError(data) {
  if (data?.error) throw serviceError(Number(data.error.code) || 500);
}

async function readImage(response, signal) {
  const type = response.headers.get('content-type') || '';
  if (/json|text/i.test(type)) {
    checkError(await response.json().catch(() => null));
    throw new MapError('Karo yanıtı geçersiz');
  }
  if (response.headers.get('blank-tile') === 'true') throw serviceError(404);
  const blob = await response.blob();
  if (!blob.size) throw new MapError('Boş karo');
  const image = new Image();
  image.alt = '';
  image.decoding = 'async';
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    // fetch tamamlandıktan sonraki çözme süresi de aynı zaman sınırına dahildir.
    const cancelled = new Promise((_,reject) => {
      if (signal.aborted) reject();
      else signal.addEventListener('abort', () => reject(), {once:true});
    });
    await Promise.race([image.decode(),cancelled]);
    if (signal.aborted || image.naturalWidth !== 256 || image.naturalHeight !== 256) {
      throw new MapError('Karo boyutu geçersiz');
    }
    return image;
  } catch {
    throw new MapError('Karo okunamadı');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function request(url, controller, tile = false) {
  const {signal} = controller;
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, timeLimit);
  try {
    const response = await fetch(url, {
      signal, mode:'cors', credentials:'omit', cache:'no-store',
      referrerPolicy:'strict-origin-when-cross-origin'
    });
    if (!response.ok) throw serviceError(response.status);
    if (tile) return await readImage(response, signal);
    const data = await response.json();
    checkError(data);
    return data;
  } catch (error) {
    if (expired) throw new MapError(tile ? 'Karo zaman aşımı' : 'Servis zaman aşımı', true);
    if (error instanceof MapError) throw error;
    throw new MapError('Ağ veya CORS hatası');
  } finally {
    clearTimeout(timer);
  }
}

function checkProjection(info) {
  const sr = info?.spatialReference;
  const origin = info?.origin;
  if (info?.cols !== 256 || info?.rows !== 256 ||
      ![3857,102100,102113].includes(sr?.latestWkid || sr?.wkid) ||
      !Number.isFinite(origin?.x) || !Number.isFinite(origin?.y) ||
      Math.abs(origin.x + 20037508.342789) > .01 ||
      Math.abs(origin.y - 20037508.342789) > .01) {
    throw new MapError('Uyumsuz harita projeksiyonu', true);
  }
}

export function providerNames(contributors, bounds, zoom) {
  const names = new Set();
  const west = bounds.getWest(), east = bounds.getEast();
  const north = bounds.getNorth(), south = bounds.getSouth();
  for (const {attribution,coverageAreas} of contributors) {
    if (!attribution || !Array.isArray(coverageAreas)) continue;
    const visible = coverageAreas.some(({zoomMin,zoomMax,bbox}) => {
      if (!Array.isArray(bbox) || bbox.length !== 4) return false;
      const [s,w,n,e] = bbox;
      if (zoom < zoomMin || zoom > zoomMax || s > north || n < south) return false;
      // Rota 180 dereceyi geçtiğinde görünür dünya kopyasını da hesaba kat.
      return w + 360 * Math.ceil((west-e)/360) <= east;
    });
    if (visible) names.add(attribution);
  }
  return [...names].join(', ');
}

function createTiles(L, run, fail, show) {
  const jobs = new Map();
  let failures = 0;
  const Grid = L.GridLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement('div');
      tile.className = 'imagery-tile';
      if (run.closed) return tile;

      async function load(retried) {
        const controller = new AbortController();
        jobs.set(tile,controller);
        let image;
        try {
          image = await request(tileUrl(coords,run.key),controller,true);
        } catch (error) {
          if (run.closed || jobs.get(tile) !== controller) return;
          if (error.permanent || ++failures >= 3 || retried) {
            fail(error);
          } else {
            // Geçici bir kopmada yalnızca hâlâ görünür karoyu bir kez daha iste.
            setTimeout(() => {
              if (!run.closed && jobs.get(tile) === controller) load(true);
            }, 400);
          }
          return;
        }
        if (run.closed || jobs.get(tile) !== controller) return;
        jobs.delete(tile);
        tile.appendChild(image);
        failures = 0;
        done(null,tile);
      }
      load(false);
      return tile;
    }
  });
  const layer = new Grid({
    pane:'satellite', className:'imagery-layer', tileSize:256,
    minZoom:2, maxZoom:18, maxNativeZoom:18, keepBuffer:2,
    updateWhenZooming:true, updateWhenIdle:false, updateInterval:120
  });
  layer.on('tileunload', ({tile}) => {
    jobs.get(tile)?.abort();
    jobs.delete(tile);
  });
  run.cancelTiles = () => {
    for (const controller of jobs.values()) controller.abort();
    jobs.clear();
  };
  // İlk görünüm tamamlanana kadar alttaki yerel harita ekranda kalır.
  layer.once('load',show);
  return layer;
}

export function createImagery(map) {
  const pane = map.createPane('satellite');
  pane.style.zIndex = '220';
  pane.style.pointerEvents = 'none';
  const stage = document.getElementById('map-stage');
  const status = document.getElementById('map-status');
  const summary = document.getElementById('source-summary');
  const detail = document.getElementById('source-detail');
  const powered = document.getElementById('esri-credit');
  let mode, current, retiring, creditTimer;

  function updateCredits() {
    const run = current;
    if (!run?.visible) return;
    const extra = providerNames(run.contributors,map.getBounds(),Math.round(map.getZoom()));
    const sources = [run.copyright,extra].filter(Boolean).join(' · ');
    const label = 'World Imagery · ' + sources;
    if (summary.textContent === label) return;
    summary.textContent = label;
    detail.textContent = 'Esri World Imagery · ' + sources + ' · ' + localSources;
  }
  map.on('moveend zoomend resize', () => {
    if (!current?.visible || creditTimer) return;
    creditTimer = setTimeout(() => {
      creditTimer = null;
      updateCredits();
    }, 180);
  });

  function finishFade() {
    if (retiring) {
      clearTimeout(retiring.timer);
      retiring.layer.remove();
      retiring = null;
    }
    powered.hidden = true;
    summary.textContent = 'Natural Earth';
    detail.textContent = localSources;
  }

  function useVector(reason) {
    const run = current;
    current = null;
    clearTimeout(creditTimer);
    creditTimer = null;
    if (run) {
      run.closed = true;
      run.controller.abort();
      run.cancelTiles?.();
      if (run.visible) {
        stage.classList.remove('has-imagery');
        retiring = {layer:run.layer, timer:setTimeout(finishFade,200)};
      } else run.layer?.remove();
    }
    status.textContent = 'Aktif: Vektör (' + reason + ')';
  }

  async function connect(force = false) {
    if (mode === 'vector') return useVector('Manuel seçim');
    const key = keyFromConfig();
    if (!key) return useVector('API anahtarı girilmemiş');
    if (!force && mode === 'auto' && navigator.onLine === false) return useVector('İnternet yok');
    useVector('Uydu yükleniyor');
    const run = {key,controller:new AbortController(),closed:false,visible:false};
    current = run;
    function fail(error) {
      if (current === run) useVector(error instanceof MapError ? error.message : 'Uydu servisi kullanılamıyor');
    }
    function show() {
      if (current !== run) return;
      finishFade();
      run.visible = true;
      updateCredits();
      powered.hidden = false;
      stage.classList.add('has-imagery');
      status.textContent = 'Aktif: Esri Uydu';
    }
    try {
      const info = await request(service+'?f=json&token='+encodeURIComponent(key),run.controller);
      if (run.closed) return;
      checkProjection(info.tileInfo);
      run.copyright = info.copyrightText?.trim();
      const coverage = await request(creditsUrl,run.controller);
      if (run.closed) return;
      if (!run.copyright || !Array.isArray(coverage.contributors) || !coverage.contributors.length) {
        throw new MapError('Atıf bilgisi eksik');
      }
      run.contributors = coverage.contributors;
      run.layer = createTiles(window.L,run,fail,show);
      run.layer.addTo(map);
    } catch (error) { fail(error); }
  }

  window.addEventListener('offline', () => {
    if (mode === 'auto') useVector('İnternet yok');
  });
  window.addEventListener('online', () => {
    if (mode !== 'vector' && !current) connect();
  });
  return {
    setMode(value) {
      const next = normalizeMapMode(value);
      if (mode === next) return;
      mode = next;
      return connect();
    },
    retry() {
      if (mode !== 'vector') return connect(true);
    }
  };
}
