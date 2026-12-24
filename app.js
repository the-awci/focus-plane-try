/* ==========================================================================
   Focus Flight PWA — Çekirdek Uygulama Motoru (app.js)
   Great-circle rota, canlı uçuş telemetrisi, Web Audio kabin sesi,
   pasaport günlüğü, çevrimdışı yedek harita ve yerel harita bağlantıları
   ========================================================================== */

(function () {
  'use strict';

  const AIRPORTS = window.FF_AIRPORTS || [];
  const AU = window.FF_AIRPORT_UTILS;
  if (!AU || !AIRPORTS.length) {
    console.error('Focus Flight: airports.js yüklenemedi.');
    return;
  }

  /* ------------------------------------------------------------------------
     Sabitler & Depolama Anahtarları
     ------------------------------------------------------------------------ */

  const STORAGE_KEYS = Object.freeze({
    settings: 'ff_settings_v1',
    history: 'ff_history_v1',
    activeFlight: 'ff_active_flight_v1',
    plan: 'ff_plan_v1'
  });

  const DEFAULT_SETTINGS = Object.freeze({
    unit: 'km',          // 'km' | 'mi'
    mapLayer: 'dark',    // 'dark' | 'satellite' | 'light'
    mapApp: 'ask',       // 'ask' | 'google' | 'apple' | 'geo'
    chime: true,
    wakeLock: true,
    autoFollow: true
  });

  const TILE_LAYERS = Object.freeze({
    dark: {
      name: 'Koyu Radar',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: {
        subdomains: 'abc',
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
      }
    },
    satellite: {
      name: 'Uydu',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: {
        maxZoom: 17,
        attribution: '&copy; Esri World Imagery'
      }
    },
    light: {
      name: 'Açık Sokak',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: {
        subdomains: 'abc',
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
      }
    }
  });

  const MAP_LAYER_ORDER = ['dark', 'satellite', 'light'];
  const SEAT_OPTIONS = ['12A', '14F', '1A', '7A', '18K', '22A', '4F', '9K', '2A', '16A', '27F', '3A'];
  const PLANE_SVG_MARKUP =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
    '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>' +
    '</svg>';

  // Çevrimdışı yedek harita için sadeleştirilmiş kıta poligonları [lat, lng]
  const FALLBACK_LANDMASSES = [
    [[71,-165],[70,-130],[60,-105],[63,-78],[53,-56],[44,-66],[35,-75],[25,-80],[29,-94],[21,-97],[18,-87],[9,-79],[15,-92],[23,-106],[32,-117],[48,-124],[58,-137],[61,-152],[65,-168]],
    [[78,-68],[81,-22],[70,-22],[60,-44],[68,-54]],
    [[11,-74],[10,-62],[2,-50],[-6,-35],[-16,-39],[-23,-43],[-35,-53],[-55,-67],[-46,-75],[-33,-71],[-18,-71],[-5,-81],[5,-77]],
    [[36,-9],[43,-9],[44,-1],[48,-4],[51,2],[55,8],[58,6],[63,5],[70,20],[70,30],[66,38],[60,30],[54,19],[52,14],[46,14],[41,19],[38,24],[41,28],[46,30],[44,39],[39,26],[36,27],[36,15],[44,12],[40,18],[42,9],[43,4],[36,-5]],
    [[50,-5],[54,-3],[58,-5],[57,-2],[51,1]],
    [[64,-24],[66,-16],[64,-14],[63,-20]],
    [[37,26],[41,28],[42,41],[37,43],[36,36],[37,28]],
    [[35,-6],[37,10],[32,15],[31,32],[22,37],[11,44],[12,51],[2,45],[-11,40],[-26,33],[-34,25],[-34,18],[-22,14],[-6,12],[5,8],[5,-8],[14,-17],[28,-13]],
    [[-12,49],[-15,50],[-25,47],[-25,44],[-16,45]],
    [[41,29],[45,38],[54,30],[66,38],[69,62],[72,102],[70,145],[65,175],[56,162],[52,141],[42,131],[36,129],[38,121],[31,122],[22,114],[15,109],[9,104],[1,104],[16,97],[22,88],[8,77],[22,69],[25,62],[24,54],[13,44],[28,35],[36,36]],
    [[31,130],[35,135],[39,141],[45,142],[43,145],[37,141],[34,132]],
    [[5,115],[1,118],[-4,115],[-2,109],[3,110]],
    [[-6,106],[-8,115],[-8,110],[-6,105]],
    [[-12,131],[-12,137],[-17,141],[-11,142],[-19,147],[-28,153],[-37,150],[-38,141],[-32,132],[-34,115],[-22,114],[-15,124]],
    [[-35,173],[-41,175],[-46,169],[-42,171],[-37,174]]
  ];

  const DEFAULT_TITLE = 'Focus Flight — Odak Uçuşu';

  /* ------------------------------------------------------------------------
     Uygulama Durumu (State)
     ------------------------------------------------------------------------ */

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    history: [],
    activeFlight: null,
    pendingArrival: null,

    origin: AU.getByCode('IST') || AIRPORTS[0],
    dest: AU.getByCode('HND') || AIRPORTS[1] || AIRPORTS[0],
    durationMin: 45,
    tag: 'Derin Çalışma',
    seat: '12A',

    activeTab: 'plan',
    sheetState: 'expanded',
    followPlane: true,
    wasPausedBeforeAbort: false,

    // Modal & Seçim durumları
    airportModalTarget: 'dest', // 'origin' | 'dest'
    airportRegion: 'ALL',
    pinMode: { active: false, target: 'dest' },
    mapsContext: null,          // { mode: 'route'|'point', origin, dest, point, title }

    // Ses & Platform
    soundPreset: 'off',
    lastActiveSound: 'cabin',
    volume: 45,
    wakeLockSentinel: null,
    deferredInstallPrompt: null,
    timerId: null,
    lastPanAt: 0,
    lastHudSecond: -1,

    // Harita
    usingFallback: false,
    leafletMap: null,
    tileLayer: null,
    routeLayerGroup: null,
    airportLayerGroup: null,
    gpsMarker: null,
    originMarker: null,
    destMarker: null,
    planeMarker: null,
    flownLine: null,
    remLine: null,
    cachedRoute: null,          // { raw, unwrapped, totalKm, initialHeading, shift }
    fallbackView: { scale: 1, offsetX: 0, offsetY: 0, width: 0, height: 0 },
    fallbackResizeObserver: null
  };

  /* ------------------------------------------------------------------------
     DOM Referansları
     ------------------------------------------------------------------------ */

  const dom = {};

  function cacheDom() {
    const ids = [
      'map-wrapper', 'map', 'fallback-map',
      'hud-status-pill', 'hud-status-dot', 'hud-status-text', 'hud-callsign',
      'btn-pin-mode', 'btn-gps', 'btn-map-style', 'btn-audio-quick',
      'pin-banner', 'pin-banner-title', 'pin-banner-desc', 'btn-pin-target-toggle', 'btn-pin-cancel',
      'btn-fit-route',
      'bottom-sheet', 'sheet-handle', 'sheet-scroll',
      'view-plan', 'view-inflight', 'view-log', 'view-settings',
      'btn-select-origin', 'origin-code', 'origin-city',
      'btn-select-dest', 'dest-code', 'dest-city', 'btn-swap-route',
      'meta-distance', 'meta-real-time', 'meta-heading',
      'btn-match-real-time', 'duration-display', 'duration-presets', 'duration-slider',
      'btn-cycle-seat', 'seat-display', 'tag-selector',
      'btn-start-flight', 'btn-open-maps-plan',
      'live-callsign', 'live-seat', 'live-tag', 'live-phase',
      'live-timer', 'live-eta',
      'live-origin-code', 'live-origin-city', 'live-dest-code', 'live-dest-city',
      'live-progress-fill', 'live-progress-plane', 'live-elapsed', 'live-percent',
      'tel-dist-rem', 'tel-altitude', 'tel-speed', 'tel-heading',
      'live-volume-slider', 'live-sound-presets',
      'btn-pause-flight', 'pause-btn-label', 'btn-follow-plane', 'btn-open-maps-live', 'btn-abort-flight',
      'stat-flights', 'stat-hours', 'stat-distance', 'stat-streak',
      'stamp-count', 'passport-stamps',
      'btn-export-log', 'btn-import-log', 'btn-clear-log', 'import-file-input', 'flight-history-list',
      'unit-toggle', 'setting-map-layer', 'setting-map-app',
      'setting-chime', 'setting-wakelock', 'setting-autofollow',
      'btn-enable-notif', 'row-install-pwa', 'install-hint', 'btn-install-pwa', 'btn-reset-cache',
      'tab-bar',
      'modal-airport', 'airport-modal-title', 'airport-search-input',
      'btn-modal-gps', 'btn-modal-pin', 'airport-region-filters', 'airport-list',
      'modal-boarding', 'bp-callsign', 'bp-origin-code', 'bp-origin-city', 'bp-dest-code', 'bp-dest-city',
      'bp-date', 'bp-duration', 'bp-seat', 'bp-gate', 'bp-distance', 'bp-tag', 'btn-confirm-takeoff',
      'modal-arrival', 'arrival-stamp', 'arrival-stamp-code', 'arrival-stamp-date',
      'arrival-title', 'arrival-route-text', 'arrival-duration', 'arrival-distance', 'arrival-tag',
      'arrival-note', 'btn-arrival-maps', 'btn-arrival-close',
      'modal-maps', 'maps-modal-title', 'maps-modal-subtitle',
      'link-google-maps', 'link-apple-maps', 'link-geo-maps', 'btn-copy-coords', 'copy-coords-preview',
      'modal-abort', 'btn-abort-resume', 'btn-abort-save', 'btn-abort-discard',
      'toast-container'
    ];
    for (let i = 0; i < ids.length; i += 1) {
      dom[ids[i]] = document.getElementById(ids[i]);
    }
  }

  /* ------------------------------------------------------------------------
     Güvenli Yardımcılar & Formatlama
     ------------------------------------------------------------------------ */

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeJsonStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // Depolama kotası veya gizli mod — sessizce geç
    }
  }

  function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
  }

  function pad2(num) {
    return String(Math.floor(Math.max(0, num))).padStart(2, '0');
  }

  function generateCallsign() {
    const num = 100 + Math.floor(Math.random() * 899);
    return 'FF-' + num;
  }

  function generateGate() {
    const letters = ['A', 'B', 'C', 'D', 'G'];
    const letter = letters[Math.floor(Math.random() * letters.length)];
    const num = 1 + Math.floor(Math.random() * 24);
    return letter + pad2(num);
  }

  function formatDistance(km, compact) {
    const isMi = state.settings.unit === 'mi';
    const val = isMi ? km * 0.621371 : km;
    const unit = isMi ? 'mil' : 'km';
    if (compact && val >= 10000) {
      return (val / 1000).toFixed(1).replace('.', ',') + 'B ' + unit;
    }
    return Math.round(val).toLocaleString('tr-TR') + ' ' + unit;
  }

  function formatSpeed(kmh) {
    const isMi = state.settings.unit === 'mi';
    const val = Math.round(isMi ? kmh * 0.621371 : kmh);
    return val.toLocaleString('tr-TR') + (isMi ? ' mph' : ' km/s');
  }

  function formatAltitude(feet) {
    return (Math.round(feet / 100) * 100).toLocaleString('tr-TR') + ' ft';
  }

  function formatFlightDurationText(totalMinutes) {
    const mins = Math.max(1, Math.round(totalMinutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return m + ' dk';
    if (m === 0) return h + 's';
    return h + 's ' + m + 'dk';
  }

  function estimateRealFlightMinutes(distKm) {
    if (distKm < 10) return 15;
    return Math.max(25, Math.round((distKm / 820) * 60 + 25));
  }

  function formatClock(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
    return pad2(m) + ':' + pad2(s);
  }

  function formatTimeOfDay(timestamp) {
    const d = new Date(timestamp);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatShortDate(timestamp) {
    return new Date(timestamp).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  function formatLocalDateKey(timestamp) {
    const d = new Date(timestamp);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function setSliderProgress(inputEl) {
    if (!inputEl) return;
    const min = Number(inputEl.min) || 0;
    const max = Number(inputEl.max) || 100;
    const val = Number(inputEl.value) || 0;
    const pct = max === min ? 0 : ((val - min) / (max - min)) * 100;
    inputEl.style.setProperty('--slider-pct', clamp(pct, 0, 100).toFixed(2) + '%');
  }

  function showToast(message, type) {
    const container = dom['toast-container'];
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' is-' + type : '');
    toast.textContent = message;
    container.appendChild(toast);

    // Çok fazla toast üst üste binmesin
    while (container.children.length > 3) {
      container.removeChild(container.firstElementChild);
    }

    window.setTimeout(function () {
      toast.classList.add('is-leaving');
      window.setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 240);
    }, 2800);
  }

  function isIosDevice() {
    const ua = window.navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  /* ------------------------------------------------------------------------
     Küresel Büyük Daire (Great-Circle) Geometri Motoru
     ------------------------------------------------------------------------ */

  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  function toCartesian(latDeg, lngDeg) {
    const lat = latDeg * DEG2RAD;
    const lng = lngDeg * DEG2RAD;
    const cosLat = Math.cos(lat);
    return [cosLat * Math.cos(lng), cosLat * Math.sin(lng), Math.sin(lat)];
  }

  function toLatLng(vec) {
    const x = vec[0];
    const y = vec[1];
    const z = clamp(vec[2], -1, 1);
    const lat = Math.asin(z) * RAD2DEG;
    const lng = Math.atan2(y, x) * RAD2DEG;
    return [lat, lng];
  }

  function computeBearingDeg(lat1, lng1, lat2, lng2) {
    const f1 = lat1 * DEG2RAD;
    const f2 = lat2 * DEG2RAD;
    const dl = (lng2 - lng1) * DEG2RAD;
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
    return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
  }

  // Ekrandaki Web Mercator çizgisine piksel piksel uyan teğet açısı
  function computeMercatorBearingDeg(lat1, lng1, lat2, lng2) {
    const clampLat = function (v) { return clamp(v, -85, 85); };
    const mercY = function (latDeg) {
      const r = clampLat(latDeg) * DEG2RAD;
      return Math.log(Math.tan(Math.PI / 4 + r / 2));
    };
    const dx = (lng2 - lng1) * DEG2RAD;
    const dy = mercY(lat2) - mercY(lat1);
    if (Math.abs(dx) < 1e-10 && Math.abs(dy) < 1e-10) return 0;
    // Yukarı (Kuzey) = 0°, Sağa (Doğu) = 90°
    return (Math.atan2(dx, dy) * RAD2DEG + 360) % 360;
  }

  function unwrapLngNear(lng, refLng) {
    let diff = lng - refLng;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    return refLng + diff;
  }

  function buildGreatCircleRoute(origin, dest, segments) {
    const count = segments || 80;
    const a = toCartesian(origin.lat, origin.lng);
    const b = toCartesian(dest.lat, dest.lng);
    const dot = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
    const omega = Math.acos(dot);
    const sinOmega = Math.sin(omega);
    const totalKm = AU.haversineKm(origin.lat, origin.lng, dest.lat, dest.lng);

    const rawPoints = [];
    if (omega < 1e-6) {
      rawPoints.push([origin.lat, origin.lng]);
      rawPoints.push([dest.lat, dest.lng]);
    } else if (sinOmega < 1e-6) {
      // Tam zıt noktalar (antipodal): güvenli ortogonal eksen oluştur
      const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let ox = a[1] * ref[2] - a[2] * ref[1];
      let oy = a[2] * ref[0] - a[0] * ref[2];
      let oz = a[0] * ref[1] - a[1] * ref[0];
      const olen = Math.hypot(ox, oy, oz) || 1;
      ox /= olen; oy /= olen; oz /= olen;
      for (let i = 0; i <= count; i += 1) {
        const theta = (i / count) * Math.PI;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        rawPoints.push(toLatLng([a[0] * c + ox * s, a[1] * c + oy * s, a[2] * c + oz * s]));
      }
    } else {
      for (let i = 0; i <= count; i += 1) {
        const t = i / count;
        const k1 = Math.sin((1 - t) * omega) / sinOmega;
        const k2 = Math.sin(t * omega) / sinOmega;
        rawPoints.push(toLatLng([
          a[0] * k1 + b[0] * k2,
          a[1] * k1 + b[1] * k2,
          a[2] * k1 + b[2] * k2
        ]));
      }
    }

    // Boylamları kesintisiz aç (Pasifik ±180° kopmasını önler)
    const unwrapped = [];
    for (let i = 0; i < rawPoints.length; i += 1) {
      const lat = rawPoints[i][0];
      const lng = i === 0 ? rawPoints[i][1] : unwrapLngNear(rawPoints[i][1], unwrapped[i - 1][1]);
      unwrapped.push([lat, lng]);
    }

    // Orta noktayı [-180, 180] aralığına taşı
    const midLng = unwrapped[Math.floor(unwrapped.length / 2)][1];
    const shift = Math.round(midLng / 360) * 360;
    if (shift !== 0) {
      for (let i = 0; i < unwrapped.length; i += 1) {
        unwrapped[i][1] -= shift;
      }
    }

    return {
      raw: rawPoints,
      unwrapped: unwrapped,
      totalKm: totalKm,
      initialHeading: computeBearingDeg(origin.lat, origin.lng, dest.lat, dest.lng),
      shift: shift
    };
  }

  function sampleRoute(route, progress) {
    const pts = route.unwrapped;
    const p = clamp(progress, 0, 1);
    const maxIdx = pts.length - 1;
    const fIdx = p * maxIdx;
    const i0 = Math.min(maxIdx - 1, Math.max(0, Math.floor(fIdx)));
    const i1 = i0 + 1;
    const frac = fIdx - i0;
    const lat = pts[i0][0] + (pts[i1][0] - pts[i0][0]) * frac;
    const lng = pts[i0][1] + (pts[i1][1] - pts[i0][1]) * frac;

    const screenHeading = computeMercatorBearingDeg(pts[i0][0], pts[i0][1], pts[i1][0], pts[i1][1]);
    const trueHeading = computeBearingDeg(pts[i0][0], pts[i0][1], pts[i1][0], pts[i1][1]);

    // Geride kalan ve önümüzdeki çizgi segmentleri
    const flown = pts.slice(0, i0 + 1);
    flown.push([lat, lng]);

    const remaining = [[lat, lng]];
    for (let i = i1; i < pts.length; i += 1) {
      remaining.push(pts[i]);
    }

    return {
      lat: lat,
      lng: lng,
      screenHeading: screenHeading,
      trueHeading: trueHeading,
      flown: flown,
      remaining: remaining
    };
  }

  function computeTelemetry(totalKm, progress, isPaused) {
    const cruiseAlt = totalKm < 500 ? 24000 : totalKm < 1500 ? 33000 : totalKm < 4500 ? 37000 : 40000;
    const cruiseSpeed = totalKm < 500 ? 690 : totalKm < 1500 ? 815 : totalKm < 4500 ? 875 : 915;

    let phase = 'SEYİR';
    let altFactor = 1;
    let speedFactor = 1;

    if (progress < 0.08) {
      phase = 'TIRMANIŞ';
      const r = progress / 0.08;
      altFactor = 0.14 + 0.86 * Math.sin((r * Math.PI) / 2);
      speedFactor = 0.52 + 0.48 * r;
    } else if (progress >= 0.95) {
      phase = 'YAKLAŞMA';
      const r = clamp((1 - progress) / 0.05, 0, 1);
      altFactor = 0.03 + 0.24 * r;
      speedFactor = 0.34 + 0.26 * r;
    } else if (progress >= 0.84) {
      phase = 'ALÇALMA';
      const r = (progress - 0.84) / 0.11;
      altFactor = 1 - 0.73 * r;
      speedFactor = 1 - 0.4 * r;
    }

    if (isPaused) {
      phase = 'DURAKLATILDI';
    }

    return {
      phase: phase,
      altitudeFt: cruiseAlt * altFactor,
      speedKmh: cruiseSpeed * speedFactor,
      remainingKm: Math.max(0, totalKm * (1 - progress))
    };
  }

  /* ------------------------------------------------------------------------
     Web Audio Kabin Ambiyansı & Havayolu Anons Zili
     ------------------------------------------------------------------------ */

  const audioEngine = {
    ctx: null,
    masterGain: null,
    noiseBuffer: null,
    activeNodes: [],
    currentPreset: 'off',

    ensureContext: function () {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!this.ctx) {
          this.ctx = new AudioCtx();
          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.value = clamp(state.volume / 100, 0, 1) * 0.42;
          this.masterGain.connect(this.ctx.destination);
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(function () {});
        }
        return this.ctx;
      } catch (e) {
        return null;
      }
    },

    getNoiseBuffer: function (ctx) {
      if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
        return this.noiseBuffer;
      }
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      // Yumuşak pembe-kahverengi karışımı gürültü
      let b0 = 0, b1 = 0, b2 = 0, lastOut = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        const brown = (lastOut + 0.02 * white) / 1.02;
        lastOut = brown;
        data[i] = clamp((b0 + b1 + b2 + brown * 1.4) * 0.85, -1, 1);
      }
      this.noiseBuffer = buf;
      return buf;
    },

    stopAmbient: function () {
      for (let i = 0; i < this.activeNodes.length; i += 1) {
        const node = this.activeNodes[i];
        try {
          if (typeof node.stop === 'function') node.stop();
          node.disconnect();
        } catch (e) {
          // Zaten durmuş node
        }
      }
      this.activeNodes = [];
      this.currentPreset = 'off';
    },

    setVolume: function (volPercent) {
      if (!this.masterGain || !this.ctx) return;
      const target = clamp(volPercent / 100, 0, 1) * 0.42;
      try {
        this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
      } catch (e) {
        this.masterGain.gain.value = target;
      }
    },

    playAmbient: function (preset) {
      this.stopAmbient();
      if (!preset || preset === 'off') return;
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain) return;

      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      noise.loop = true;

      if (preset === 'cabin') {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 260;
        lp.Q.value = 0.8;

        const gain = ctx.createGain();
        gain.gain.value = 0.95;

        const humA = ctx.createOscillator();
        humA.type = 'sine';
        humA.frequency.value = 64;
        const humB = ctx.createOscillator();
        humB.type = 'triangle';
        humB.frequency.value = 128.5;
        const humGain = ctx.createGain();
        humGain.gain.value = 0.045;

        noise.connect(lp);
        lp.connect(gain);
        gain.connect(this.masterGain);

        humA.connect(humGain);
        humB.connect(humGain);
        humGain.connect(this.masterGain);

        noise.start();
        humA.start();
        humB.start();
        this.activeNodes.push(noise, lp, gain, humA, humB, humGain);
      } else if (preset === 'rain') {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 420;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2500;

        const gain = ctx.createGain();
        gain.gain.value = 0.72;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.14;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.12;
        lfo.connect(lfoGain);
        lfoGain.connect(gain.gain);

        noise.connect(hp);
        hp.connect(lp);
        lp.connect(gain);
        gain.connect(this.masterGain);

        noise.start();
        lfo.start();
        this.activeNodes.push(noise, hp, lp, gain, lfo, lfoGain);
      } else if (preset === 'wind') {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 430;
        bp.Q.value = 1.6;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.08;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 190;
        lfo.connect(lfoGain);
        lfoGain.connect(bp.frequency);

        const gain = ctx.createGain();
        gain.gain.value = 0.85;

        noise.connect(bp);
        bp.connect(gain);
        gain.connect(this.masterGain);

        noise.start();
        lfo.start();
        this.activeNodes.push(noise, bp, lfo, lfoGain, gain);
      }

      this.currentPreset = preset;
      this.setVolume(state.volume);
    },

    playChime: function (kind) {
      if (!state.settings.chime) return;
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const notes =
        kind === 'takeoff' ? [523.25, 659.25] :         // C5 -> E5 (yumuşak kalkış)
        kind === 'descent' ? [587.33] :                 // D5 (tek anons zili)
        kind === 'landing' ? [783.99, 659.25, 523.25] : // G5 -> E5 -> C5 (iniş)
        [659.25, 523.25];

      for (let i = 0; i < notes.length; i += 1) {
        const start = now + i * 0.24;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const env = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(notes[i], start);
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(notes[i] * 2, start);

        const otGain = ctx.createGain();
        otGain.gain.value = 0.14;

        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.22, start + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0008, start + 0.85);

        osc.connect(env);
        overtone.connect(otGain);
        otGain.connect(env);
        env.connect(ctx.destination);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + 0.9);
        overtone.stop(start + 0.9);
      }
    }
  };

  /* ------------------------------------------------------------------------
     Wake Lock & Sistem Bildirimleri
     ------------------------------------------------------------------------ */

  async function requestWakeLock() {
    if (!state.settings.wakeLock || !state.activeFlight || state.activeFlight.isPaused) return;
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      if (state.wakeLockSentinel) return;
      state.wakeLockSentinel = await navigator.wakeLock.request('screen');
      state.wakeLockSentinel.addEventListener('release', function () {
        state.wakeLockSentinel = null;
      });
    } catch (e) {
      state.wakeLockSentinel = null;
    }
  }

  function releaseWakeLock() {
    if (state.wakeLockSentinel) {
      try {
        state.wakeLockSentinel.release();
      } catch (e) {
        // Yoksay
      }
      state.wakeLockSentinel = null;
    }
  }

  function sendLandingNotification(record) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const title = 'Focus Flight • Güvenli İniş!';
      const body = record.origin.code + ' → ' + record.dest.code + ' (' + formatFlightDurationText(record.actualMinutes) + ') odak uçuşun tamamlandı.';
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(function (reg) {
          reg.showNotification(title, {
            body: body,
            icon: './icon.svg',
            badge: './icon.svg',
            tag: 'ff-landing'
          });
        }).catch(function () {});
      } else {
        new Notification(title, { body: body, icon: './icon.svg' });
      }
    } catch (e) {
      // Bildirim izni kısıtlı olabilir
    }
  }

  function updateNotifButtonLabel() {
    const btn = dom['btn-enable-notif'];
    if (!btn) return;
    if (!('Notification' in window)) {
      btn.textContent = 'Desteklenmiyor';
      btn.disabled = true;
      return;
    }
    if (Notification.permission === 'granted') {
      btn.textContent = 'Açık';
      btn.classList.add('pill-btn-accent');
    } else if (Notification.permission === 'denied') {
      btn.textContent = 'Engelli';
      btn.classList.remove('pill-btn-accent');
    } else {
      btn.textContent = 'İzin Ver';
      btn.classList.remove('pill-btn-accent');
    }
  }

  /* ------------------------------------------------------------------------
     Harita Motoru (Leaflet + Çevrimdışı Yedek Canvas)
     ------------------------------------------------------------------------ */

  function initMap() {
    if (window.L && typeof window.L.map === 'function') {
      try {
        state.usingFallback = false;
        document.body.classList.remove('using-fallback-map');

        const map = window.L.map(dom['map'], {
          center: [37, 50],
          zoom: 3,
          minZoom: 2,
          maxZoom: 15,
          zoomControl: false,
          worldCopyJump: false,
          maxBounds: [[-85, -360], [85, 360]],
          maxBoundsViscosity: 0.7
        });

        state.leafletMap = map;
        applyMapLayer(state.settings.mapLayer);

        state.airportLayerGroup = window.L.layerGroup().addTo(map);
        state.routeLayerGroup = window.L.layerGroup().addTo(map);

        populateAirportDots();

        // Harita üzerinde manuel sürüklemede uçağı takip etmeyi durdur
        map.on('dragstart', function () {
          if (state.activeFlight && state.followPlane) {
            state.followPlane = false;
            syncFollowButton();
          }
        });

        // Haritadan nokta seçme modu tıklaması
        map.on('click', function (ev) {
          if (!state.pinMode.active || !ev.latlng) return;
          const cleanLng = AU.wrapLng(ev.latlng.lng);
          const cleanLat = clamp(ev.latlng.lat, -85, 85);
          const wp = AU.createWaypoint(cleanLat, cleanLng, { isGps: false });
          applyEndpoint(state.pinMode.target, wp);
          exitPinMode();
          showToast(
            (state.pinMode.target === 'origin' ? 'Kalkış: ' : 'Varış: ') + wp.city,
            'success'
          );
        });

        // Havalimanı popup içindeki butonlara olay bağla (inline JS yok)
        map.on('popupopen', function (ev) {
          const el = ev.popup && ev.popup.getElement ? ev.popup.getElement() : null;
          if (!el) return;
          const buttons = el.querySelectorAll('[data-popup-action]');
          for (let i = 0; i < buttons.length; i += 1) {
            buttons[i].addEventListener('click', function () {
              const code = this.getAttribute('data-airport-code');
              const action = this.getAttribute('data-popup-action');
              const ap = AU.getByCode(code);
              if (ap) {
                applyEndpoint(action, ap);
                showToast((action === 'origin' ? 'Kalkış: ' : 'Varış: ') + ap.code + ' • ' + ap.city, 'success');
              }
              map.closePopup();
            });
          }
        });

        renderRouteOnMap(0, true);
        return;
      } catch (err) {
        console.warn('Leaflet başlatılamadı, yedek canvas haritaya geçiliyor:', err);
      }
    }

    // Yedek Canvas Harita
    initFallbackMap();
  }

  function applyMapLayer(layerKey) {
    const key = TILE_LAYERS[layerKey] ? layerKey : 'dark';
    state.settings.mapLayer = key;
    if (dom['setting-map-layer']) {
      dom['setting-map-layer'].value = key;
    }

    if (state.leafletMap && window.L) {
      if (state.tileLayer) {
        state.leafletMap.removeLayer(state.tileLayer);
      }
      const cfg = TILE_LAYERS[key];
      state.tileLayer = window.L.tileLayer(cfg.url, cfg.options).addTo(state.leafletMap);
      state.tileLayer.bringToBack();
      state.leafletMap.getContainer().classList.toggle('ff-dark-tiles', key === 'dark');
      updateRouteStrokeColors();
    } else if (state.usingFallback) {
      drawFallbackMap(getCurrentProgress());
    }
  }

  function getRouteStrokeColors() {
    if (state.settings.mapLayer === 'light') {
      return {
        flown: '#0284c7',
        remaining: 'rgba(15, 23, 42, 0.55)',
        glow: 'rgba(2, 132, 199, 0.22)'
      };
    }
    return {
      flown: '#38bdf8',
      remaining: 'rgba(226, 232, 240, 0.55)',
      glow: 'rgba(56, 189, 248, 0.28)'
    };
  }

  function updateRouteStrokeColors() {
    const colors = getRouteStrokeColors();
    if (state.flownLine) {
      state.flownLine.setStyle({ color: colors.flown });
    }
    if (state.remLine) {
      state.remLine.setStyle({ color: colors.remaining });
    }
  }

  function populateAirportDots() {
    if (!state.airportLayerGroup || !window.L) return;
    state.airportLayerGroup.clearLayers();

    for (let i = 0; i < AIRPORTS.length; i += 1) {
      const ap = AIRPORTS[i];
      const icon = window.L.divIcon({
        className: 'ff-airport-icon',
        html: '<div class="ff-airport-dot" title="' + escapeHtml(ap.code + ' - ' + ap.city) + '"></div>',
        iconSize: [12, 12],
        iconAnchor: [6, 6]
      });

      const marker = window.L.marker([ap.lat, ap.lng], {
        icon: icon,
        keyboard: false
      });

      const popupHtml =
        '<div class="ff-popup-title">' +
          '<span class="ff-popup-code">' + escapeHtml(ap.code) + '</span>' +
          '<span>' + escapeHtml(ap.city) + '</span>' +
        '</div>' +
        '<div class="ff-popup-sub">' + escapeHtml(ap.name + ' • ' + ap.country) + '</div>' +
        '<div class="ff-popup-actions">' +
          '<button type="button" class="ff-popup-btn" data-popup-action="origin" data-airport-code="' + escapeHtml(ap.code) + '">Kalkış Yap</button>' +
          '<button type="button" class="ff-popup-btn is-primary" data-popup-action="dest" data-airport-code="' + escapeHtml(ap.code) + '">Varış Yap</button>' +
        '</div>';

      marker.bindPopup(popupHtml, { closeButton: false, minWidth: 175 });
      marker.on('click', function (ev) {
        if (state.pinMode.active) {
          window.L.DomEvent.stopPropagation(ev);
          applyEndpoint(state.pinMode.target, ap);
          exitPinMode();
          marker.closePopup();
          showToast((state.pinMode.target === 'origin' ? 'Kalkış: ' : 'Varış: ') + ap.code, 'success');
        }
      });

      marker.addTo(state.airportLayerGroup);
    }
  }

  function createEndpointIcon(point, isDest) {
    return window.L.divIcon({
      className: 'ff-endpoint-icon',
      html:
        '<div class="ff-endpoint-wrap' + (isDest ? ' is-dest' : '') + '">' +
          '<span class="ff-endpoint-core"></span>' +
          '<span class="ff-endpoint-label">' + escapeHtml(point.code) + '</span>' +
        '</div>',
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
  }

  function createPlaneIcon(angleDeg) {
    return window.L.divIcon({
      className: 'ff-plane-icon',
      html:
        '<div class="ff-plane-wrap" style="transform: rotate(' + angleDeg.toFixed(1) + 'deg);">' +
          PLANE_SVG_MARKUP +
        '</div>',
      iconSize: [44, 44],
      iconAnchor: [22, 22]
    });
  }

  function getActiveEndpoints() {
    if (state.activeFlight) {
      return {
        origin: state.activeFlight.origin,
        dest: state.activeFlight.dest
      };
    }
    return {
      origin: state.origin,
      dest: state.dest
    };
  }

  function renderRouteOnMap(progress, shouldFit) {
    const endpoints = getActiveEndpoints();
    const route = buildGreatCircleRoute(endpoints.origin, endpoints.dest, 84);
    state.cachedRoute = route;

    const sample = sampleRoute(route, progress);

    if (state.usingFallback) {
      drawFallbackMap(progress);
      return;
    }

    if (!state.leafletMap || !window.L || !state.routeLayerGroup) return;

    state.routeLayerGroup.clearLayers();
    const colors = getRouteStrokeColors();
    const originPos = route.unwrapped[0];
    const destPos = route.unwrapped[route.unwrapped.length - 1];

    // Plan modunda tüm rota zarif kesikli + hafif parlama olarak gösterilir
    const isFlying = Boolean(state.activeFlight);

    state.remLine = window.L.polyline(isFlying ? sample.remaining : route.unwrapped, {
      color: isFlying ? colors.remaining : colors.flown,
      weight: isFlying ? 2.5 : 3,
      opacity: isFlying ? 0.85 : 0.9,
      dashArray: isFlying ? '6 8' : '7 9',
      lineCap: 'round',
      interactive: false
    }).addTo(state.routeLayerGroup);

    state.flownLine = window.L.polyline(isFlying ? sample.flown : [], {
      color: colors.flown,
      weight: 4,
      opacity: 0.96,
      lineCap: 'round',
      interactive: false
    }).addTo(state.routeLayerGroup);

    state.originMarker = window.L.marker(originPos, {
      icon: createEndpointIcon(endpoints.origin, false),
      zIndexOffset: 300,
      interactive: false
    }).addTo(state.routeLayerGroup);

    state.destMarker = window.L.marker(destPos, {
      icon: createEndpointIcon(endpoints.dest, true),
      zIndexOffset: 320,
      interactive: false
    }).addTo(state.routeLayerGroup);

    state.planeMarker = window.L.marker([sample.lat, sample.lng], {
      icon: createPlaneIcon(sample.screenHeading),
      zIndexOffset: 500,
      interactive: false
    }).addTo(state.routeLayerGroup);

    if (shouldFit) {
      fitRouteOnMap();
    }
  }

  function updatePlaneOnMap(progress, forcePan) {
    if (!state.cachedRoute) {
      renderRouteOnMap(progress, false);
      return;
    }

    if (state.usingFallback) {
      drawFallbackMap(progress);
      return;
    }

    const sample = sampleRoute(state.cachedRoute, progress);
    if (state.flownLine) {
      state.flownLine.setLatLngs(sample.flown);
    }
    if (state.remLine) {
      state.remLine.setLatLngs(sample.remaining);
    }
    if (state.planeMarker) {
      state.planeMarker.setLatLng([sample.lat, sample.lng]);
      const el = state.planeMarker.getElement();
      const wrap = el ? el.querySelector('.ff-plane-wrap') : null;
      if (wrap) {
        wrap.style.transform = 'rotate(' + sample.screenHeading.toFixed(1) + 'deg)';
      }
    }

    if (state.activeFlight && state.followPlane && state.leafletMap) {
      const now = Date.now();
      if (forcePan || now - state.lastPanAt > 1200) {
        state.lastPanAt = now;
        const offsetPt = getMapTargetWithSheetOffset(sample.lat, sample.lng);
        state.leafletMap.panTo(offsetPt, { animate: true, duration: 0.45 });
      }
    }
  }

  // Alt panelin kapladığı yüksekliği hesaba katarak uçağı görünür alanda ortala
  function getMapTargetWithSheetOffset(lat, lng) {
    if (!state.leafletMap || window.innerWidth >= 900) return [lat, lng];
    const sheetH = dom['bottom-sheet'] ? dom['bottom-sheet'].getBoundingClientRect().height : 0;
    const tabH = dom['tab-bar'] ? dom['tab-bar'].getBoundingClientRect().height : 0;
    const pixelOffset = (sheetH + tabH) * 0.36;
    const point = state.leafletMap.project([lat, lng]);
    point.y += pixelOffset;
    const shifted = state.leafletMap.unproject(point);
    return [shifted.lat, shifted.lng];
  }

  function fitRouteOnMap() {
    if (state.usingFallback) {
      drawFallbackMap(getCurrentProgress());
      return;
    }
    if (!state.leafletMap || !window.L || !state.cachedRoute) return;

    const bounds = window.L.latLngBounds(state.cachedRoute.unwrapped);
    const isDesktop = window.innerWidth >= 900;
    const sheetH = (!isDesktop && dom['bottom-sheet']) ? dom['bottom-sheet'].getBoundingClientRect().height : 0;
    const tabH = (!isDesktop && dom['tab-bar']) ? dom['tab-bar'].getBoundingClientRect().height : 0;

    const paddingTopLeft = isDesktop ? [446, 92] : [42, 92];
    const paddingBottomRight = isDesktop ? [52, 52] : [42, Math.max(48, sheetH + tabH + 28)];

    state.leafletMap.fitBounds(bounds, {
      paddingTopLeft: paddingTopLeft,
      paddingBottomRight: paddingBottomRight,
      maxZoom: 8,
      animate: true,
      duration: 0.65
    });
  }

  function showGpsMarker(lat, lng) {
    if (!state.leafletMap || !window.L) return;
    if (state.gpsMarker) {
      state.leafletMap.removeLayer(state.gpsMarker);
    }
    const icon = window.L.divIcon({
      className: 'ff-endpoint-icon',
      html: '<div class="ff-gps-dot" title="Mevcut konumun"></div>',
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    });
    state.gpsMarker = window.L.marker([lat, lng], { icon: icon, interactive: false }).addTo(state.leafletMap);
  }

  /* ------------------------------------------------------------------------
     Çevrimdışı Yedek Canvas Dünya Haritası
     ------------------------------------------------------------------------ */

  function initFallbackMap() {
    state.usingFallback = true;
    document.body.classList.add('using-fallback-map');

    const canvas = dom['fallback-map'];
    if (!canvas) return;

    const resizeAndDraw = function () {
      drawFallbackMap(getCurrentProgress());
    };

    window.addEventListener('resize', resizeAndDraw);
    if ('ResizeObserver' in window) {
      state.fallbackResizeObserver = new ResizeObserver(resizeAndDraw);
      state.fallbackResizeObserver.observe(canvas);
    }

    canvas.addEventListener('click', function (ev) {
      const rect = canvas.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      const v = state.fallbackView;
      if (!v || !v.width) return;

      const lng = ((x - v.offsetX) / v.width) * 360 - 180;
      const lat = 85 - ((y - v.offsetY) / v.height) * 160;
      if (lng < -180 || lng > 180 || lat < -75 || lat > 85) return;

      if (state.pinMode.active) {
        const wp = AU.createWaypoint(lat, lng, { isGps: false });
        applyEndpoint(state.pinMode.target, wp);
        exitPinMode();
        showToast((state.pinMode.target === 'origin' ? 'Kalkış: ' : 'Varış: ') + wp.city, 'success');
      } else {
        // En yakın havalimanı noktasına dokunulmuş mu kontrol et
        let closest = null;
        let minPx = 18;
        for (let i = 0; i < AIRPORTS.length; i += 1) {
          const ap = AIRPORTS[i];
          const p = projectFallback(ap.lat, ap.lng, v);
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < minPx) {
            minPx = d;
            closest = ap;
          }
        }
        if (closest) {
          applyEndpoint('dest', closest);
          showToast('Varış: ' + closest.code + ' • ' + closest.city, 'success');
        }
      }
    });

    showToast('Çevrimdışı radar haritası etkin.', 'warn');
    drawFallbackMap(getCurrentProgress());
  }

  function projectFallback(lat, lng, view) {
    const x = view.offsetX + ((lng + 180) / 360) * view.width;
    const y = view.offsetY + ((85 - clamp(lat, -75, 85)) / 160) * view.height;
    return [x, y];
  }

  function drawFallbackMap(progress) {
    const canvas = dom['fallback-map'];
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || window.innerWidth;
    const cssH = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Arka plan radarı
    const bgGrad = ctx.createRadialGradient(cssW * 0.5, cssH * 0.36, 40, cssW * 0.5, cssH * 0.4, Math.max(cssW, cssH) * 0.8);
    bgGrad.addColorStop(0, '#10213a');
    bgGrad.addColorStop(0.55, '#070e1c');
    bgGrad.addColorStop(1, '#04070e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Görünür harita alanı (mobilde üstte, masaüstünde sağda)
    const isDesktop = cssW >= 900;
    const leftPad = isDesktop ? 426 : 10;
    const topPad = 68;
    const rightPad = 10;
    const bottomPad = isDesktop ? 24 : Math.max(180, cssH * 0.48);

    const availW = Math.max(180, cssW - leftPad - rightPad);
    const availH = Math.max(160, cssH - topPad - bottomPad);
    const aspect = 360 / 160;
    let mapW = availW;
    let mapH = mapW / aspect;
    if (mapH > availH) {
      mapH = availH;
      mapW = mapH * aspect;
    }
    const offsetX = leftPad + (availW - mapW) / 2;
    const offsetY = topPad + (availH - mapH) / 2;

    const view = { offsetX: offsetX, offsetY: offsetY, width: mapW, height: mapH };
    state.fallbackView = view;

    // Enlem/boylam ızgarası
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.1)';
    ctx.lineWidth = 1;
    for (let lng = -180; lng <= 180; lng += 30) {
      const p1 = projectFallback(85, lng, view);
      const p2 = projectFallback(-75, lng, view);
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const p1 = projectFallback(lat, -180, view);
      const p2 = projectFallback(lat, 180, view);
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    // Kıta silüetleri
    ctx.fillStyle = 'rgba(30, 58, 95, 0.56)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1;
    for (let i = 0; i < FALLBACK_LANDMASSES.length; i += 1) {
      const poly = FALLBACK_LANDMASSES[i];
      ctx.beginPath();
      for (let j = 0; j < poly.length; j += 1) {
        const pt = projectFallback(poly[j][0], poly[j][1], view);
        if (j === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Tüm havalimanı noktaları
    ctx.fillStyle = 'rgba(125, 211, 252, 0.55)';
    for (let i = 0; i < AIRPORTS.length; i += 1) {
      const ap = AIRPORTS[i];
      const pt = projectFallback(ap.lat, ap.lng, view);
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rota ve uçak
    const endpoints = getActiveEndpoints();
    const route = state.cachedRoute || buildGreatCircleRoute(endpoints.origin, endpoints.dest, 84);
    state.cachedRoute = route;
    const raw = route.raw;
    const splitIdx = Math.max(0, Math.min(raw.length - 1, Math.round(clamp(progress, 0, 1) * (raw.length - 1))));

    const drawPath = function (start, end, stroke, width, dashed) {
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.setLineDash(dashed ? [5, 7] : []);
      ctx.beginPath();
      for (let i = start; i <= end; i += 1) {
        const p = projectFallback(raw[i][0], raw[i][1], view);
        if (i === start || Math.abs(raw[i][1] - raw[i - 1][1]) > 180) {
          ctx.moveTo(p[0], p[1]);
        } else {
          ctx.lineTo(p[0], p[1]);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    if (state.activeFlight) {
      drawPath(splitIdx, raw.length - 1, 'rgba(226, 232, 240, 0.5)', 2, true);
      drawPath(0, splitIdx, '#38bdf8', 3.2, false);
    } else {
      drawPath(0, raw.length - 1, '#38bdf8', 2.4, true);
    }

    const op = projectFallback(endpoints.origin.lat, endpoints.origin.lng, view);
    const dp = projectFallback(endpoints.dest.lat, endpoints.dest.lng, view);

    // Kalkış & Varış noktaları
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(op[0], op[1], 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(dp[0], dp[1], 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 10px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(endpoints.origin.code, op[0], op[1] + 16);
    ctx.fillStyle = '#fde68a';
    ctx.fillText(endpoints.dest.code, dp[0], dp[1] + 16);

    // Uçak üçgeni
    const pp = projectFallback(raw[splitIdx][0], raw[splitIdx][1], view);
    const nextIdx = Math.min(raw.length - 1, splitIdx + 1);
    const prevIdx = Math.max(0, nextIdx - 1);
    const pn = projectFallback(raw[nextIdx][0], raw[nextIdx][1], view);
    const pr = projectFallback(raw[prevIdx][0], raw[prevIdx][1], view);
    const angle = Math.abs(raw[nextIdx][1] - raw[prevIdx][1]) > 180
      ? 0
      : Math.atan2(pn[1] - pr[1], pn[0] - pr[0]);

    ctx.save();
    ctx.translate(pp[0], pp[1]);
    ctx.rotate(angle);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, -5.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Rota & Plan Yönetimi
     ------------------------------------------------------------------------ */

  function persistPlan() {
    writeJsonStorage(STORAGE_KEYS.plan, {
      origin: state.origin,
      dest: state.dest,
      durationMin: state.durationMin,
      tag: state.tag,
      seat: state.seat
    });
  }

  function hydratePoint(obj, fallbackCode) {
    if (obj && typeof obj.lat === 'number' && typeof obj.lng === 'number' && obj.code) {
      if (!obj.custom) {
        const known = AU.getByCode(obj.code);
        if (known) return known;
      }
      return obj;
    }
    return AU.getByCode(fallbackCode) || AIRPORTS[0];
  }

  function applyEndpoint(target, point) {
    if (!point) return;
    const other = target === 'origin' ? state.dest : state.origin;

    // Aynı havalimanı seçilirse akıllıca yer değiştir
    if (!point.custom && !other.custom && point.code === other.code) {
      const prev = target === 'origin' ? state.origin : state.dest;
      if (target === 'origin') {
        state.origin = point;
        state.dest = prev;
      } else {
        state.dest = point;
        state.origin = prev;
      }
      showToast('Kalkış ve varış yer değiştirdi.');
    } else if (AU.haversineKm(point.lat, point.lng, other.lat, other.lng) < 1) {
      showToast('Kalkış ve varış aynı nokta olamaz.', 'warn');
      return;
    } else {
      if (target === 'origin') state.origin = point;
      else state.dest = point;
    }

    persistPlan();
    renderPlanView();
    if (!state.activeFlight) {
      renderRouteOnMap(0, true);
    }
  }

  function swapRoute() {
    const tmp = state.origin;
    state.origin = state.dest;
    state.dest = tmp;
    persistPlan();
    renderPlanView();
    if (!state.activeFlight) {
      renderRouteOnMap(0, true);
    }
  }

  function setDuration(minutes) {
    const snapped = clamp(Math.round(Number(minutes) / 5) * 5, 5, 360);
    state.durationMin = snapped;
    if (dom['duration-slider']) {
      dom['duration-slider'].value = String(snapped);
      setSliderProgress(dom['duration-slider']);
    }
    if (dom['duration-display']) {
      dom['duration-display'].textContent = formatFlightDurationText(snapped);
    }

    const chips = dom['duration-presets'] ? dom['duration-presets'].querySelectorAll('.chip') : [];
    for (let i = 0; i < chips.length; i += 1) {
      const m = Number(chips[i].getAttribute('data-minutes'));
      chips[i].classList.toggle('is-selected', m === snapped);
    }

    persistPlan();
  }

  function renderPlanView() {
    dom['origin-code'].textContent = state.origin.code;
    dom['origin-city'].textContent = state.origin.city;
    dom['dest-code'].textContent = state.dest.code;
    dom['dest-city'].textContent = state.dest.city;

    const distKm = AU.haversineKm(state.origin.lat, state.origin.lng, state.dest.lat, state.dest.lng);
    const realMins = estimateRealFlightMinutes(distKm);
    const heading = computeBearingDeg(state.origin.lat, state.origin.lng, state.dest.lat, state.dest.lng);

    dom['meta-distance'].textContent = formatDistance(distKm);
    dom['meta-real-time'].textContent = formatFlightDurationText(realMins);
    dom['meta-heading'].textContent = String(Math.round(heading)).padStart(3, '0') + '°';

    dom['seat-display'].textContent = state.seat;
    setDuration(state.durationMin);

    const tagChips = dom['tag-selector'] ? dom['tag-selector'].querySelectorAll('.chip') : [];
    for (let i = 0; i < tagChips.length; i += 1) {
      tagChips[i].classList.toggle('is-selected', tagChips[i].getAttribute('data-tag') === state.tag);
    }
  }

  /* ------------------------------------------------------------------------
     Haritadan Nokta Seçme (Pin Mode) & GPS
     ------------------------------------------------------------------------ */

  function enterPinMode(target) {
    if (state.activeFlight) {
      showToast('Aktif uçuş sırasında rota değiştirilemez.', 'warn');
      return;
    }
    state.pinMode.active = true;
    state.pinMode.target = target === 'origin' ? 'origin' : 'dest';
    syncPinBanner();
    setSheetState('collapsed');
    closeAllModals();
  }

  function exitPinMode() {
    state.pinMode.active = false;
    dom['pin-banner'].hidden = true;
    dom['btn-pin-mode'].setAttribute('aria-pressed', 'false');
    setSheetState('expanded');
  }

  function syncPinBanner() {
    const isOrigin = state.pinMode.target === 'origin';
    dom['pin-banner'].hidden = false;
    dom['btn-pin-mode'].setAttribute('aria-pressed', 'true');
    dom['pin-banner-title'].textContent = isOrigin ? 'Kalkış noktası seç' : 'Varış noktası seç';
    dom['pin-banner-desc'].textContent = 'Dünya haritasında herhangi bir yere dokun';
    dom['btn-pin-target-toggle'].textContent = isOrigin ? 'Varış' : 'Kalkış';
  }

  function useDeviceGps(target) {
    if (!navigator.geolocation) {
      showToast('Cihazında konum servisi desteklenmiyor.', 'error');
      return;
    }
    showToast('Konumun alınıyor...');
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        const lat = pos.coords.latitude;
        const lng = AU.wrapLng(pos.coords.longitude);
        showGpsMarker(lat, lng);

        const nearest = AU.findNearest(lat, lng);
        const wp = nearest.distanceKm <= 45
          ? nearest.airport
          : AU.createWaypoint(lat, lng, { isGps: true, name: 'Mevcut Konumum' });

        if (!state.activeFlight) {
          applyEndpoint(target || 'origin', wp);
          showToast(
            (target === 'dest' ? 'Varış: ' : 'Kalkış: ') + wp.code + ' • ' + wp.city,
            'success'
          );
        } else if (state.leafletMap) {
          state.followPlane = false;
          syncFollowButton();
          state.leafletMap.setView([lat, lng], 9, { animate: true });
          showToast('Mevcut konumun haritada gösteriliyor.', 'success');
        }
      },
      function (err) {
        const msg = err && err.code === 1
          ? 'Konum izni verilmedi.'
          : 'Konum şu anda alınamadı.';
        showToast(msg, 'warn');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  /* ------------------------------------------------------------------------
     Sekme & Alt Panel Yönetimi
     ------------------------------------------------------------------------ */

  function setSheetState(nextState) {
    state.sheetState = nextState === 'collapsed' ? 'collapsed' : 'expanded';
    dom['bottom-sheet'].setAttribute('data-sheet-state', state.sheetState);
    dom['sheet-handle'].setAttribute('aria-expanded', String(state.sheetState === 'expanded'));
  }

  function switchTab(tab) {
    const allowed = ['plan', 'log', 'settings'];
    const target = allowed.indexOf(tab) !== -1 ? tab : 'plan';
    state.activeTab = target;

    const btns = dom['tab-bar'].querySelectorAll('.tab-btn');
    for (let i = 0; i < btns.length; i += 1) {
      const active = btns[i].getAttribute('data-tab') === target;
      btns[i].classList.toggle('is-active', active);
      if (active) btns[i].setAttribute('aria-current', 'page');
      else btns[i].removeAttribute('aria-current');
    }

    dom['view-plan'].hidden = !(target === 'plan' && !state.activeFlight);
    dom['view-inflight'].hidden = !(target === 'plan' && Boolean(state.activeFlight));
    dom['view-log'].hidden = target !== 'log';
    dom['view-settings'].hidden = target !== 'settings';

    dom['sheet-scroll'].scrollTop = 0;
    if (target === 'log') {
      renderLogView();
    } else if (target === 'settings') {
      updateNotifButtonLabel();
    }
    setSheetState('expanded');
  }

  function syncHudStatus() {
    const pill = dom['hud-status-pill'];
    const text = dom['hud-status-text'];
    const cs = dom['hud-callsign'];
    pill.classList.remove('is-flying', 'is-paused');

    if (!state.activeFlight) {
      text.textContent = 'HAZIR';
      cs.hidden = true;
      document.title = DEFAULT_TITLE;
    } else if (state.activeFlight.isPaused) {
      pill.classList.add('is-paused');
      text.textContent = 'DURAKLATILDI';
      cs.textContent = state.activeFlight.callsign;
      cs.hidden = false;
    } else {
      pill.classList.add('is-flying');
      text.textContent = 'UÇUŞTA';
      cs.textContent = state.activeFlight.callsign;
      cs.hidden = false;
    }
  }

  function syncFollowButton() {
    const btn = dom['btn-follow-plane'];
    btn.setAttribute('aria-pressed', String(state.followPlane));
    btn.textContent = state.followPlane ? 'Takip: Açık' : 'Takip: Kapalı';
  }

  /* ------------------------------------------------------------------------
     Biniş Kartı & Canlı Uçuş Yaşam Döngüsü
     ------------------------------------------------------------------------ */

  let pendingFlightDraft = null;

  function openBoardingPass() {
    if (state.activeFlight) {
      switchTab('plan');
      return;
    }
    const distKm = AU.haversineKm(state.origin.lat, state.origin.lng, state.dest.lat, state.dest.lng);
    if (distKm < 1) {
      showToast('Farklı kalkış ve varış noktaları seç.', 'warn');
      return;
    }

    pendingFlightDraft = {
      id: 'fl_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      callsign: generateCallsign(),
      gate: generateGate(),
      origin: Object.assign({}, state.origin),
      dest: Object.assign({}, state.dest),
      totalMinutes: state.durationMin,
      totalMs: state.durationMin * 60 * 1000,
      distanceKm: distKm,
      tag: state.tag,
      seat: state.seat
    };

    dom['bp-callsign'].textContent = pendingFlightDraft.callsign;
    dom['bp-origin-code'].textContent = pendingFlightDraft.origin.code;
    dom['bp-origin-city'].textContent = pendingFlightDraft.origin.city;
    dom['bp-dest-code'].textContent = pendingFlightDraft.dest.code;
    dom['bp-dest-city'].textContent = pendingFlightDraft.dest.city;
    dom['bp-date'].textContent = formatShortDate(Date.now());
    dom['bp-duration'].textContent = formatFlightDurationText(pendingFlightDraft.totalMinutes);
    dom['bp-seat'].textContent = pendingFlightDraft.seat;
    dom['bp-gate'].textContent = pendingFlightDraft.gate;
    dom['bp-distance'].textContent = formatDistance(pendingFlightDraft.distanceKm);
    dom['bp-tag'].textContent = pendingFlightDraft.tag;

    openModal('modal-boarding');
  }

  function startFlightFromDraft() {
    if (!pendingFlightDraft) return;
    if (state.pinMode.active) exitPinMode();

    const now = Date.now();
    state.activeFlight = {
      id: pendingFlightDraft.id,
      callsign: pendingFlightDraft.callsign,
      gate: pendingFlightDraft.gate,
      origin: pendingFlightDraft.origin,
      dest: pendingFlightDraft.dest,
      totalMinutes: pendingFlightDraft.totalMinutes,
      totalMs: pendingFlightDraft.totalMs,
      distanceKm: pendingFlightDraft.distanceKm,
      tag: pendingFlightDraft.tag,
      seat: pendingFlightDraft.seat,
      startedAt: now,
      endTime: now + pendingFlightDraft.totalMs,
      isPaused: false,
      pausedRemainingMs: pendingFlightDraft.totalMs,
      descentChimed: false
    };
    pendingFlightDraft = null;

    state.followPlane = Boolean(state.settings.autoFollow);
    saveActiveFlight();
    closeAllModals();

    syncHudStatus();
    syncFollowButton();
    renderInFlightStatic();
    switchTab('plan');
    renderRouteOnMap(0, true);
    updateFlightTick();
    startTimerLoop();

    audioEngine.playChime('takeoff');
    requestWakeLock();
    showToast('İyi uçuşlar! Odak modu başladı.', 'success');
  }

  function saveActiveFlight() {
    if (state.activeFlight) {
      writeJsonStorage(STORAGE_KEYS.activeFlight, state.activeFlight);
    } else {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.activeFlight);
      } catch (e) {
        // Yoksay
      }
    }
  }

  function getRemainingMs() {
    const fl = state.activeFlight;
    if (!fl) return 0;
    if (fl.isPaused) return clamp(fl.pausedRemainingMs, 0, fl.totalMs);
    return Math.max(0, fl.endTime - Date.now());
  }

  function getCurrentProgress() {
    const fl = state.activeFlight;
    if (!fl || fl.totalMs <= 0) return 0;
    return clamp(1 - getRemainingMs() / fl.totalMs, 0, 1);
  }

  function renderInFlightStatic() {
    const fl = state.activeFlight;
    if (!fl) return;
    dom['live-callsign'].textContent = fl.callsign;
    dom['live-seat'].textContent = fl.seat;
    dom['live-tag'].textContent = fl.tag;
    dom['live-origin-code'].textContent = fl.origin.code;
    dom['live-origin-city'].textContent = fl.origin.city;
    dom['live-dest-code'].textContent = fl.dest.code;
    dom['live-dest-city'].textContent = fl.dest.city;
    dom['pause-btn-label'].textContent = fl.isPaused ? 'Devam Et' : 'Duraklat';
    dom['live-volume-slider'].value = String(state.volume);
    setSliderProgress(dom['live-volume-slider']);
    syncSoundButtons();
  }

  function startTimerLoop() {
    stopTimerLoop();
    state.lastHudSecond = -1;
    state.timerId = window.setInterval(updateFlightTick, 350);
  }

  function stopTimerLoop() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function updateFlightTick() {
    const fl = state.activeFlight;
    if (!fl) {
      stopTimerLoop();
      return;
    }

    const remMs = getRemainingMs();
    const elapsedMs = Math.max(0, fl.totalMs - remMs);
    const progress = fl.totalMs > 0 ? clamp(elapsedMs / fl.totalMs, 0, 1) : 1;

    // Alçalma zili (sadece bir kere)
    if (!fl.isPaused && !fl.descentChimed && progress >= 0.84 && progress < 0.99) {
      fl.descentChimed = true;
      saveActiveFlight();
      audioEngine.playChime('descent');
      showToast('Alçalma başladı. Son düzlükteyiz!');
    }

    const remSec = Math.ceil(remMs / 1000);
    if (remSec !== state.lastHudSecond || fl.isPaused) {
      state.lastHudSecond = remSec;
      const clock = formatClock(remMs);
      dom['live-timer'].textContent = clock;
      dom['live-eta'].textContent = fl.isPaused ? '--:--' : formatTimeOfDay(Date.now() + remMs);
      dom['live-elapsed'].textContent = Math.floor(elapsedMs / 60000) + ' dk geçti';
      dom['live-percent'].textContent = Math.round(progress * 100) + '%';
      dom['live-progress-fill'].style.width = (progress * 100).toFixed(2) + '%';
      dom['live-progress-plane'].style.left = (progress * 100).toFixed(2) + '%';

      const tel = computeTelemetry(fl.distanceKm, progress, fl.isPaused);
      dom['live-phase'].textContent = tel.phase;
      dom['live-phase'].classList.toggle('is-paused', fl.isPaused);
      dom['tel-dist-rem'].textContent = formatDistance(tel.remainingKm);
      dom['tel-altitude'].textContent = formatAltitude(tel.altitudeFt);
      dom['tel-speed'].textContent = formatSpeed(tel.speedKmh);

      const sample = state.cachedRoute ? sampleRoute(state.cachedRoute, progress) : null;
      const hdg = sample ? Math.round(sample.trueHeading) : 0;
      dom['tel-heading'].textContent = String(hdg).padStart(3, '0') + '°';

      document.title = clock + ' • ' + fl.origin.code + '→' + fl.dest.code;
    }

    updatePlaneOnMap(progress, false);

    if (remMs <= 0 && !fl.isPaused) {
      completeFlight('completed');
    }
  }

  function pauseFlight() {
    const fl = state.activeFlight;
    if (!fl || fl.isPaused) return;
    fl.pausedRemainingMs = Math.max(0, fl.endTime - Date.now());
    fl.isPaused = true;
    saveActiveFlight();
    syncHudStatus();
    renderInFlightStatic();
    releaseWakeLock();
    updateFlightTick();
  }

  function resumeFlight() {
    const fl = state.activeFlight;
    if (!fl || !fl.isPaused) return;
    fl.endTime = Date.now() + Math.max(1000, fl.pausedRemainingMs);
    fl.isPaused = false;
    saveActiveFlight();
    syncHudStatus();
    renderInFlightStatic();
    requestWakeLock();
    updateFlightTick();
  }

  function togglePauseFlight() {
    if (!state.activeFlight) return;
    if (state.activeFlight.isPaused) {
      resumeFlight();
      showToast('Uçuş devam ediyor.');
    } else {
      pauseFlight();
      showToast('Uçuş duraklatıldı.', 'warn');
    }
  }

  function openAbortModal() {
    if (!state.activeFlight) return;
    state.wasPausedBeforeAbort = state.activeFlight.isPaused;
    if (!state.activeFlight.isPaused) {
      pauseFlight();
    }
    openModal('modal-abort');
  }

  function resumeFromAbort() {
    closeModal('modal-abort');
    if (state.activeFlight && !state.wasPausedBeforeAbort) {
      resumeFlight();
    }
  }

  function completeFlight(status) {
    const fl = state.activeFlight;
    if (!fl) return;

    stopTimerLoop();
    releaseWakeLock();

    const remMs = getRemainingMs();
    const elapsedMs = status === 'completed' ? fl.totalMs : Math.max(0, fl.totalMs - remMs);
    const progress = fl.totalMs > 0 ? clamp(elapsedMs / fl.totalMs, 0, 1) : 1;
    const actualMinutes = status === 'completed' ? fl.totalMinutes : Math.max(1, Math.round(elapsedMs / 60000));
    const flownKm = status === 'completed' ? fl.distanceKm : Math.round(fl.distanceKm * progress);

    const record = {
      id: fl.id,
      callsign: fl.callsign,
      origin: fl.origin,
      dest: fl.dest,
      plannedMinutes: fl.totalMinutes,
      actualMinutes: actualMinutes,
      distanceKm: flownKm,
      tag: fl.tag,
      seat: fl.seat,
      gate: fl.gate,
      status: status,
      completedAt: Date.now(),
      note: ''
    };

    // Bir sonraki uçuş için kalkışı varış havalimanı yap (gerçek dünya sürekliliği)
    state.origin = hydratePoint(fl.dest, fl.dest.code);
    persistPlan();

    state.activeFlight = null;
    saveActiveFlight();
    syncHudStatus();

    // Uçuşu hemen kaydet ki kullanıcı modalı kapatsa bile veri kaybolmasın
    state.history.unshift(record);
    writeJsonStorage(STORAGE_KEYS.history, state.history);
    state.pendingArrival = record;

    // İniş modalını doldur
    dom['arrival-stamp-code'].textContent = record.dest.code;
    dom['arrival-stamp-date'].textContent = formatShortDate(record.completedAt);
    dom['arrival-title'].textContent = status === 'completed' ? 'Tebrikler, Güvenli İniş!' : 'Erken İniş Kaydedildi';
    dom['arrival-route-text'].textContent = record.origin.code + ' → ' + record.dest.code + ' (' + record.dest.city + ')';
    dom['arrival-duration'].textContent = formatFlightDurationText(record.actualMinutes);
    dom['arrival-distance'].textContent = formatDistance(record.distanceKm);
    dom['arrival-tag'].textContent = record.tag;
    dom['arrival-note'].value = '';

    closeAllModals();
    openModal('modal-arrival');
    renderPlanView();
    renderLogView();
    switchTab('plan');
    renderRouteOnMap(0, true);

    if (status === 'completed') {
      audioEngine.playChime('landing');
      sendLandingNotification(record);
    }
  }

  function discardFlight() {
    stopTimerLoop();
    releaseWakeLock();
    state.activeFlight = null;
    saveActiveFlight();
    closeModal('modal-abort');
    syncHudStatus();
    switchTab('plan');
    renderRouteOnMap(0, true);
    showToast('Uçuş iptal edildi.');
  }

  function saveArrivalNoteAndClose() {
    if (state.pendingArrival) {
      const note = dom['arrival-note'].value.trim().slice(0, 280);
      if (note) {
        const idx = state.history.findIndex(function (item) { return item.id === state.pendingArrival.id; });
        if (idx !== -1) {
          state.history[idx].note = note;
          writeJsonStorage(STORAGE_KEYS.history, state.history);
        }
      }
      state.pendingArrival = null;
    }
    closeModal('modal-arrival');
    renderLogView();
    showToast('Uçuş pasaportuna işlendi.', 'success');
  }

  /* ------------------------------------------------------------------------
     Ses Seçici Kontrolleri
     ------------------------------------------------------------------------ */

  function setSoundPreset(preset) {
    state.soundPreset = preset || 'off';
    if (state.soundPreset !== 'off') {
      state.lastActiveSound = state.soundPreset;
    }
    audioEngine.playAmbient(state.soundPreset);
    syncSoundButtons();
  }

  function syncSoundButtons() {
    const isPlaying = state.soundPreset !== 'off';
    dom['btn-audio-quick'].setAttribute('aria-pressed', String(isPlaying));

    const chips = dom['live-sound-presets'].querySelectorAll('.chip');
    for (let i = 0; i < chips.length; i += 1) {
      chips[i].classList.toggle('is-selected', chips[i].getAttribute('data-sound') === state.soundPreset);
    }
  }

  /* ------------------------------------------------------------------------
     Pasaport, Mühürler & Uçuş Günlüğü
     ------------------------------------------------------------------------ */

  function computeStreakDays(history) {
    if (!history.length) return 0;
    const daysSet = Object.create(null);
    for (let i = 0; i < history.length; i += 1) {
      if (history[i].completedAt) {
        daysSet[formatLocalDateKey(history[i].completedAt)] = true;
      }
    }

    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);
    if (!daysSet[formatLocalDateKey(cursor.getTime())]) {
      cursor.setDate(cursor.getDate() - 1);
      if (!daysSet[formatLocalDateKey(cursor.getTime())]) {
        return 0;
      }
    }

    let streak = 0;
    while (daysSet[formatLocalDateKey(cursor.getTime())]) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function renderLogView() {
    const list = state.history;
    let totalMinutes = 0;
    let totalKm = 0;
    const stampsMap = Object.create(null);

    for (let i = 0; i < list.length; i += 1) {
      const f = list[i];
      totalMinutes += Number(f.actualMinutes) || 0;
      totalKm += Number(f.distanceKm) || 0;
      const destCode = f.dest && f.dest.code ? f.dest.code : 'PIN';
      if (!stampsMap[destCode]) {
        stampsMap[destCode] = {
          code: destCode,
          city: f.dest && f.dest.city ? f.dest.city : '',
          country: f.dest && f.dest.country ? f.dest.country : '',
          count: 0,
          lastAt: f.completedAt || 0
        };
      }
      stampsMap[destCode].count += 1;
      if ((f.completedAt || 0) > stampsMap[destCode].lastAt) {
        stampsMap[destCode].lastAt = f.completedAt;
      }
    }

    dom['stat-flights'].textContent = String(list.length);
    dom['stat-hours'].textContent = formatFlightDurationText(totalMinutes);
    dom['stat-distance'].textContent = formatDistance(totalKm, true);
    dom['stat-streak'].textContent = computeStreakDays(list) + ' gün';

    const stamps = Object.values(stampsMap).sort(function (a, b) {
      return b.lastAt - a.lastAt;
    });
    dom['stamp-count'].textContent = String(stamps.length);

    if (!stamps.length) {
      dom['passport-stamps'].innerHTML = '<p class="empty-hint">İlk uçuşunu tamamladığında pasaport mühürlerin burada belirecek.</p>';
    } else {
      const rotAngles = [-4, 2, -2, 3, -3, 1.5];
      dom['passport-stamps'].innerHTML = stamps.map(function (st, idx) {
        return (
          '<div class="stamp-card" style="--stamp-rot:' + rotAngles[idx % rotAngles.length] + 'deg;">' +
            '<strong>' + escapeHtml(st.code) + '</strong>' +
            '<span>' + escapeHtml(st.city || st.country) + '</span>' +
            '<small>' + st.count + 'x giriş</small>' +
          '</div>'
        );
      }).join('');
    }

    if (!list.length) {
      dom['flight-history-list'].innerHTML = '<p class="empty-hint">Henüz kaydedilmiş bir uçuş yok.</p>';
    } else {
      dom['flight-history-list'].innerHTML = list.slice(0, 60).map(function (f) {
        const isEarly = f.status === 'early';
        const noteHtml = f.note ? '<div class="history-note">' + escapeHtml(f.note) + '</div>' : '';
        return (
          '<article class="history-item">' +
            '<div class="history-item-top">' +
              '<span class="history-route">' + escapeHtml(f.origin.code + ' → ' + f.dest.code) + ' • ' + escapeHtml(f.callsign || 'FF') + '</span>' +
              '<span class="history-status' + (isEarly ? ' is-early' : '') + '">' + (isEarly ? 'ERKEN İNİŞ' : 'İNİŞ') + '</span>' +
            '</div>' +
            '<div class="history-meta">' +
              '<span>' + escapeHtml(formatShortDate(f.completedAt || Date.now())) + '</span>' +
              '<span>' + escapeHtml(formatFlightDurationText(f.actualMinutes || 0)) + '</span>' +
              '<span>' + escapeHtml(formatDistance(f.distanceKm || 0)) + '</span>' +
              '<span>' + escapeHtml(f.tag || 'Odak') + '</span>' +
            '</div>' +
            noteHtml +
          '</article>'
        );
      }).join('');
    }
  }

  function exportHistoryJson() {
    if (!state.history.length) {
      showToast('Dışa aktarılacak uçuş kaydı yok.', 'warn');
      return;
    }
    const payload = {
      app: 'FocusFlightPWA',
      version: 1,
      exportedAt: new Date().toISOString(),
      history: state.history
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'focus-flight-pasaport-' + formatLocalDateKey(Date.now()) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    showToast('Pasaport yedeği indirildi.', 'success');
  }

  function importHistoryFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.history) ? parsed.history : null);
        if (!incoming) throw new Error('Geçersiz biçim');

        const existingIds = Object.create(null);
        for (let i = 0; i < state.history.length; i += 1) {
          existingIds[state.history[i].id] = true;
        }

        let added = 0;
        for (let i = 0; i < incoming.length; i += 1) {
          const item = incoming[i];
          if (!item || !item.origin || !item.dest) continue;
          const id = String(item.id || ('imp_' + Date.now() + '_' + i));
          if (existingIds[id]) continue;
          existingIds[id] = true;

          state.history.push({
            id: id,
            callsign: String(item.callsign || 'FF-000').slice(0, 16),
            origin: {
              code: String(item.origin.code || 'PIN').slice(0, 6),
              city: String(item.origin.city || '').slice(0, 60),
              country: String(item.origin.country || '').slice(0, 60),
              lat: Number(item.origin.lat) || 0,
              lng: Number(item.origin.lng) || 0,
              custom: Boolean(item.origin.custom)
            },
            dest: {
              code: String(item.dest.code || 'PIN').slice(0, 6),
              city: String(item.dest.city || '').slice(0, 60),
              country: String(item.dest.country || '').slice(0, 60),
              lat: Number(item.dest.lat) || 0,
              lng: Number(item.dest.lng) || 0,
              custom: Boolean(item.dest.custom)
            },
            plannedMinutes: Math.max(1, Number(item.plannedMinutes) || 25),
            actualMinutes: Math.max(1, Number(item.actualMinutes) || 25),
            distanceKm: Math.max(0, Number(item.distanceKm) || 0),
            tag: String(item.tag || 'Odak').slice(0, 40),
            seat: String(item.seat || '12A').slice(0, 6),
            gate: String(item.gate || 'G01').slice(0, 6),
            status: item.status === 'early' ? 'early' : 'completed',
            completedAt: Number(item.completedAt) || Date.now(),
            note: String(item.note || '').slice(0, 280)
          });
          added += 1;
        }

        state.history.sort(function (a, b) {
          return (b.completedAt || 0) - (a.completedAt || 0);
        });
        writeJsonStorage(STORAGE_KEYS.history, state.history);
        renderLogView();
        showToast(added + ' uçuş kaydı içe aktarıldı.', 'success');
      } catch (e) {
        showToast('Dosya okunamadı. Geçerli bir Focus Flight yedeği seç.', 'error');
      } finally {
        dom['import-file-input'].value = '';
      }
    };
    reader.readAsText(file);
  }

  function clearHistory() {
    if (!state.history.length) return;
    if (!window.confirm('Tüm uçuş geçmişini ve pasaport mühürlerini silmek istediğine emin misin?')) return;
    state.history = [];
    writeJsonStorage(STORAGE_KEYS.history, state.history);
    renderLogView();
    showToast('Uçuş günlüğü temizlendi.');
  }

  /* ------------------------------------------------------------------------
     Telefon Yerel Haritalarına Bağlantı (Google / Apple / geo:)
     ------------------------------------------------------------------------ */

  function buildMapsUrls(ctx) {
    if (ctx.mode === 'point' && ctx.point) {
      const lat = ctx.point.lat.toFixed(5);
      const lng = ctx.point.lng.toFixed(5);
      const label = encodeURIComponent(ctx.point.code + ' ' + ctx.point.city);
      return {
        google: 'https://www.google.com/maps/search/?api=1&query=' + lat + ',' + lng,
        apple: 'https://maps.apple.com/?ll=' + lat + ',' + lng + '&q=' + label,
        geo: 'geo:' + lat + ',' + lng + '?q=' + lat + ',' + lng + '(' + label + ')',
        copyText: lat + ', ' + lng
      };
    }

    const o = ctx.origin;
    const d = ctx.dest;
    const oStr = o.lat.toFixed(5) + ',' + o.lng.toFixed(5);
    const dStr = d.lat.toFixed(5) + ',' + d.lng.toFixed(5);
    const dLabel = encodeURIComponent(d.code + ' ' + d.city);
    return {
      google: 'https://www.google.com/maps/dir/?api=1&origin=' + oStr + '&destination=' + dStr,
      apple: 'https://maps.apple.com/?saddr=' + oStr + '&daddr=' + dStr,
      geo: 'geo:' + dStr + '?q=' + dStr + '(' + dLabel + ')',
      copyText: oStr + ' → ' + dStr
    };
  }

  function triggerOpenMaps(ctx) {
    state.mapsContext = ctx;
    const urls = buildMapsUrls(ctx);
    const pref = state.settings.mapApp;

    if (pref === 'google') {
      window.open(urls.google, '_blank', 'noopener,noreferrer');
      return;
    }
    if (pref === 'apple') {
      window.open(urls.apple, '_blank', 'noopener,noreferrer');
      return;
    }
    if (pref === 'geo') {
      window.location.href = urls.geo;
      return;
    }

    dom['maps-modal-title'].textContent = ctx.mode === 'point' ? 'Haritada Keşfet' : 'Rotayı Telefon Haritasında Aç';
    dom['maps-modal-subtitle'].textContent = ctx.title;
    dom['link-google-maps'].href = urls.google;
    dom['link-apple-maps'].href = urls.apple;
    dom['link-geo-maps'].href = urls.geo;
    dom['copy-coords-preview'].textContent = urls.copyText;

    openModal('modal-maps');
  }

  function copyMapsCoords() {
    if (!state.mapsContext) return;
    const urls = buildMapsUrls(state.mapsContext);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(urls.copyText).then(function () {
        showToast('Koordinatlar panoya kopyalandı.', 'success');
      }).catch(function () {
        showToast(urls.copyText);
      });
    } else {
      showToast(urls.copyText);
    }
    closeModal('modal-maps');
  }

  /* ------------------------------------------------------------------------
     Havalimanı Seçim Modalı
     ------------------------------------------------------------------------ */

  function openAirportModal(target) {
    state.airportModalTarget = target === 'origin' ? 'origin' : 'dest';
    dom['airport-modal-title'].textContent = state.airportModalTarget === 'origin'
      ? 'Kalkış Havalimanı Seç'
      : 'Varış Havalimanı Seç';

    dom['airport-search-input'].value = '';
    state.airportRegion = 'ALL';
    syncRegionFilterChips();
    renderAirportList();
    openModal('modal-airport');
    window.setTimeout(function () {
      dom['airport-search-input'].focus();
    }, 80);
  }

  function syncRegionFilterChips() {
    const chips = dom['airport-region-filters'].querySelectorAll('.chip');
    for (let i = 0; i < chips.length; i += 1) {
      chips[i].classList.toggle('is-selected', chips[i].getAttribute('data-region') === state.airportRegion);
    }
  }

  function renderAirportList() {
    const query = dom['airport-search-input'].value;
    const results = AU.search(query, state.airportRegion);
    const refPoint = state.airportModalTarget === 'origin' ? state.dest : state.origin;
    const currentPoint = state.airportModalTarget === 'origin' ? state.origin : state.dest;

    if (!results.length) {
      dom['airport-list'].innerHTML =
        '<p class="empty-hint">Sonuç bulunamadı. Üstteki "Haritadan Seç" ile dünyadaki herhangi bir noktayı işaretleyebilirsin.</p>';
      return;
    }

    dom['airport-list'].innerHTML = results.map(function (ap) {
      const dist = AU.haversineKm(refPoint.lat, refPoint.lng, ap.lat, ap.lng);
      const isCurr = !currentPoint.custom && currentPoint.code === ap.code;
      return (
        '<button type="button" class="airport-item' + (isCurr ? ' is-current' : '') + '" data-select-code="' + escapeHtml(ap.code) + '" role="option" aria-selected="' + isCurr + '">' +
          '<span class="airport-item-code">' + escapeHtml(ap.code) + '</span>' +
          '<span class="airport-item-info">' +
            '<strong>' + escapeHtml(ap.city) + ' — ' + escapeHtml(ap.country) + '</strong>' +
            '<span>' + escapeHtml(ap.name) + '</span>' +
          '</span>' +
          '<span class="airport-item-dist">' + escapeHtml(formatDistance(dist, true)) + '</span>' +
        '</button>'
      );
    }).join('');
  }

  /* ------------------------------------------------------------------------
     Modal Açma / Kapama
     ------------------------------------------------------------------------ */

  const MODAL_IDS = ['modal-airport', 'modal-boarding', 'modal-arrival', 'modal-maps', 'modal-abort'];

  function openModal(id) {
    const el = dom[id];
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = dom[id];
    if (el) el.hidden = true;
  }

  function closeAllModals() {
    for (let i = 0; i < MODAL_IDS.length; i += 1) {
      closeModal(MODAL_IDS[i]);
    }
  }

  /* ------------------------------------------------------------------------
     Ayarlar & PWA Yükleme / Önbellek Sıfırlama
     ------------------------------------------------------------------------ */

  function syncSettingsUi() {
    const segBtns = dom['unit-toggle'].querySelectorAll('.seg-btn');
    for (let i = 0; i < segBtns.length; i += 1) {
      segBtns[i].classList.toggle('is-selected', segBtns[i].getAttribute('data-unit') === state.settings.unit);
    }
    dom['setting-map-layer'].value = state.settings.mapLayer;
    dom['setting-map-app'].value = state.settings.mapApp;
    dom['setting-chime'].checked = Boolean(state.settings.chime);
    dom['setting-wakelock'].checked = Boolean(state.settings.wakeLock);
    dom['setting-autofollow'].checked = Boolean(state.settings.autoFollow);
    updateNotifButtonLabel();
    syncInstallUi();
  }

  function saveSettings() {
    writeJsonStorage(STORAGE_KEYS.settings, state.settings);
  }

  function syncInstallUi() {
    if (isStandalonePwa()) {
      dom['install-hint'].textContent = 'Uygulama cihazına kurulu';
      dom['btn-install-pwa'].textContent = 'Kurulu';
      dom['btn-install-pwa'].disabled = true;
      dom['btn-install-pwa'].classList.remove('pill-btn-accent');
    } else if (state.deferredInstallPrompt) {
      dom['install-hint'].textContent = 'Tek dokunuşla ana ekrana ekle';
      dom['btn-install-pwa'].textContent = 'Yükle';
      dom['btn-install-pwa'].disabled = false;
      dom['btn-install-pwa'].classList.add('pill-btn-accent');
    } else if (isIosDevice()) {
      dom['install-hint'].textContent = 'Safari → Paylaş → Ana Ekrana Ekle';
      dom['btn-install-pwa'].textContent = 'Nasıl?';
      dom['btn-install-pwa'].disabled = false;
    } else {
      dom['install-hint'].textContent = 'Tarayıcı menüsünden Ana Ekrana Ekle';
      dom['btn-install-pwa'].textContent = 'Bilgi';
      dom['btn-install-pwa'].disabled = false;
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function (err) {
      console.warn('Service Worker kaydı başarısız:', err);
    });
  }

  async function resetOfflineCache() {
    showToast('Önbellek yenileniyor...');
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map(function (k) { return window.caches.delete(k); }));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(function (r) { return r.unregister(); }));
      }
    } catch (e) {
      // Hata olsa da yeniden yüklemeyi dene
    }
    window.location.reload();
  }

  /* ------------------------------------------------------------------------
     Alt Panel Sürükleme (Pointer Drag)
     ------------------------------------------------------------------------ */

  function bindSheetDrag() {
    const handle = dom['sheet-handle'];
    let startY = 0;
    let moved = false;
    let pointerDown = false;

    handle.addEventListener('pointerdown', function (ev) {
      pointerDown = true;
      moved = false;
      startY = ev.clientY;
    });

    handle.addEventListener('pointermove', function (ev) {
      if (!pointerDown) return;
      const dy = ev.clientY - startY;
      if (Math.abs(dy) > 26) {
        moved = true;
        pointerDown = false;
        setSheetState(dy > 0 ? 'collapsed' : 'expanded');
      }
    });

    const resetDrag = function () {
      pointerDown = false;
    };
    handle.addEventListener('pointerup', resetDrag);
    handle.addEventListener('pointercancel', resetDrag);

    handle.addEventListener('click', function () {
      if (moved) {
        moved = false;
        return;
      }
      setSheetState(state.sheetState === 'expanded' ? 'collapsed' : 'expanded');
    });
  }

  /* ------------------------------------------------------------------------
     Tüm Olay Dinleyicileri
     ------------------------------------------------------------------------ */

  function bindEvents() {
    bindSheetDrag();

    // HUD Araçları
    dom['btn-pin-mode'].addEventListener('click', function () {
      if (state.pinMode.active) exitPinMode();
      else enterPinMode('dest');
    });

    dom['btn-pin-target-toggle'].addEventListener('click', function () {
      state.pinMode.target = state.pinMode.target === 'dest' ? 'origin' : 'dest';
      syncPinBanner();
    });

    dom['btn-pin-cancel'].addEventListener('click', exitPinMode);

    dom['btn-gps'].addEventListener('click', function () {
      useDeviceGps('origin');
    });

    dom['btn-map-style'].addEventListener('click', function () {
      const idx = MAP_LAYER_ORDER.indexOf(state.settings.mapLayer);
      const next = MAP_LAYER_ORDER[(idx + 1) % MAP_LAYER_ORDER.length];
      applyMapLayer(next);
      saveSettings();
      showToast('Harita: ' + TILE_LAYERS[next].name);
    });

    dom['btn-audio-quick'].addEventListener('click', function () {
      if (state.soundPreset === 'off') {
        setSoundPreset(state.lastActiveSound || 'cabin');
        showToast('Kabin ortam sesi açıldı.');
      } else {
        setSoundPreset('off');
        showToast('Kabin ortam sesi kapatıldı.');
      }
    });

    dom['btn-fit-route'].addEventListener('click', function () {
      if (state.activeFlight) {
        state.followPlane = false;
        syncFollowButton();
      }
      fitRouteOnMap();
    });

    // Plan Görünümü
    dom['btn-select-origin'].addEventListener('click', function () { openAirportModal('origin'); });
    dom['btn-select-dest'].addEventListener('click', function () { openAirportModal('dest'); });
    dom['btn-swap-route'].addEventListener('click', swapRoute);

    dom['duration-presets'].addEventListener('click', function (ev) {
      const chip = ev.target.closest('.chip[data-minutes]');
      if (chip) setDuration(Number(chip.getAttribute('data-minutes')));
    });

    dom['duration-slider'].addEventListener('input', function () {
      setDuration(Number(this.value));
    });

    dom['btn-match-real-time'].addEventListener('click', function () {
      const distKm = AU.haversineKm(state.origin.lat, state.origin.lng, state.dest.lat, state.dest.lng);
      const realMins = estimateRealFlightMinutes(distKm);
      setDuration(realMins);
      if (realMins > 360) {
        showToast('Gerçek süre 6 saati aşıyor; maksimum 360 dk seçildi.', 'warn');
      } else {
        showToast('Süre gerçek uçuşla eşitlendi: ' + formatFlightDurationText(state.durationMin), 'success');
      }
    });

    dom['btn-cycle-seat'].addEventListener('click', function () {
      const idx = SEAT_OPTIONS.indexOf(state.seat);
      state.seat = SEAT_OPTIONS[(idx + 1) % SEAT_OPTIONS.length];
      dom['seat-display'].textContent = state.seat;
      persistPlan();
    });

    dom['tag-selector'].addEventListener('click', function (ev) {
      const chip = ev.target.closest('.chip[data-tag]');
      if (!chip) return;
      state.tag = chip.getAttribute('data-tag');
      renderPlanView();
      persistPlan();
    });

    dom['btn-start-flight'].addEventListener('click', openBoardingPass);
    dom['btn-confirm-takeoff'].addEventListener('click', startFlightFromDraft);

    dom['btn-open-maps-plan'].addEventListener('click', function () {
      triggerOpenMaps({
        mode: 'route',
        origin: state.origin,
        dest: state.dest,
        title: state.origin.code + ' → ' + state.dest.code + ' (' + state.dest.city + ')'
      });
    });

    // Canlı Uçuş Kontrolleri
    dom['live-volume-slider'].addEventListener('input', function () {
      state.volume = Number(this.value);
      setSliderProgress(this);
      audioEngine.setVolume(state.volume);
    });

    dom['live-sound-presets'].addEventListener('click', function (ev) {
      const chip = ev.target.closest('.chip[data-sound]');
      if (!chip) return;
      setSoundPreset(chip.getAttribute('data-sound'));
    });

    dom['btn-pause-flight'].addEventListener('click', togglePauseFlight);

    dom['btn-follow-plane'].addEventListener('click', function () {
      state.followPlane = !state.followPlane;
      syncFollowButton();
      if (state.followPlane && state.activeFlight) {
        updatePlaneOnMap(getCurrentProgress(), true);
      }
    });

    dom['btn-open-maps-live'].addEventListener('click', function () {
      if (!state.activeFlight) return;
      triggerOpenMaps({
        mode: 'route',
        origin: state.activeFlight.origin,
        dest: state.activeFlight.dest,
        title: state.activeFlight.origin.code + ' → ' + state.activeFlight.dest.code
      });
    });

    dom['btn-abort-flight'].addEventListener('click', openAbortModal);
    dom['btn-abort-resume'].addEventListener('click', resumeFromAbort);
    dom['btn-abort-save'].addEventListener('click', function () { completeFlight('early'); });
    dom['btn-abort-discard'].addEventListener('click', discardFlight);

    // İniş Modalı
    dom['btn-arrival-close'].addEventListener('click', saveArrivalNoteAndClose);
    dom['btn-arrival-maps'].addEventListener('click', function () {
      if (!state.pendingArrival) return;
      const dest = state.pendingArrival.dest;
      triggerOpenMaps({
        mode: 'point',
        point: dest,
        title: dest.code + ' • ' + dest.city + ', ' + dest.country
      });
    });

    // Pasaport / Günlük
    dom['btn-export-log'].addEventListener('click', exportHistoryJson);
    dom['btn-import-log'].addEventListener('click', function () { dom['import-file-input'].click(); });
    dom['import-file-input'].addEventListener('change', function () {
      if (this.files && this.files[0]) importHistoryFile(this.files[0]);
    });
    dom['btn-clear-log'].addEventListener('click', clearHistory);

    // Ayarlar
    dom['unit-toggle'].addEventListener('click', function (ev) {
      const btn = ev.target.closest('.seg-btn[data-unit]');
      if (!btn) return;
      state.settings.unit = btn.getAttribute('data-unit');
      saveSettings();
      syncSettingsUi();
      renderPlanView();
      renderLogView();
      if (state.activeFlight) updateFlightTick();
    });

    dom['setting-map-layer'].addEventListener('change', function () {
      applyMapLayer(this.value);
      saveSettings();
    });

    dom['setting-map-app'].addEventListener('change', function () {
      state.settings.mapApp = this.value;
      saveSettings();
    });

    dom['setting-chime'].addEventListener('change', function () {
      state.settings.chime = this.checked;
      saveSettings();
    });

    dom['setting-wakelock'].addEventListener('change', function () {
      state.settings.wakeLock = this.checked;
      saveSettings();
      if (this.checked) requestWakeLock();
      else releaseWakeLock();
    });

    dom['setting-autofollow'].addEventListener('change', function () {
      state.settings.autoFollow = this.checked;
      state.followPlane = this.checked;
      syncFollowButton();
      saveSettings();
    });

    dom['btn-enable-notif'].addEventListener('click', function () {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'granted') {
        showToast('İniş bildirimleri zaten açık.', 'success');
        return;
      }
      Notification.requestPermission().then(function (perm) {
        updateNotifButtonLabel();
        if (perm === 'granted') showToast('İniş bildirimleri açıldı.', 'success');
        else showToast('Bildirim izni verilmedi.', 'warn');
      }).catch(function () {});
    });

    dom['btn-install-pwa'].addEventListener('click', function () {
      if (state.deferredInstallPrompt) {
        state.deferredInstallPrompt.prompt();
        state.deferredInstallPrompt.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') {
            showToast('Uygulama ana ekrana ekleniyor!', 'success');
          }
          state.deferredInstallPrompt = null;
          syncInstallUi();
        }).catch(function () {});
      } else if (isIosDevice()) {
        showToast('Safari alt menüsündeki Paylaş simgesine dokunup "Ana Ekrana Ekle" seç.');
      } else {
        showToast('Tarayıcı menüsünden "Uygulamayı yükle" veya "Ana ekrana ekle" seç.');
      }
    });

    dom['btn-reset-cache'].addEventListener('click', resetOfflineCache);

    // Alt Sekme Çubuğu
    dom['tab-bar'].addEventListener('click', function (ev) {
      const btn = ev.target.closest('.tab-btn[data-tab]');
      if (btn) switchTab(btn.getAttribute('data-tab'));
    });

    // Havalimanı Modalı
    dom['airport-search-input'].addEventListener('input', renderAirportList);
    dom['airport-region-filters'].addEventListener('click', function (ev) {
      const chip = ev.target.closest('.chip[data-region]');
      if (!chip) return;
      state.airportRegion = chip.getAttribute('data-region');
      syncRegionFilterChips();
      renderAirportList();
    });
    dom['airport-list'].addEventListener('click', function (ev) {
      const item = ev.target.closest('.airport-item[data-select-code]');
      if (!item) return;
      const ap = AU.getByCode(item.getAttribute('data-select-code'));
      if (ap) {
        applyEndpoint(state.airportModalTarget, ap);
        closeModal('modal-airport');
      }
    });
    dom['btn-modal-gps'].addEventListener('click', function () {
      closeModal('modal-airport');
      useDeviceGps(state.airportModalTarget);
    });
    dom['btn-modal-pin'].addEventListener('click', function () {
      enterPinMode(state.airportModalTarget);
    });

    // Harita Sağlayıcı Modalı
    dom['btn-copy-coords'].addEventListener('click', copyMapsCoords);
    const mapLinks = [dom['link-google-maps'], dom['link-apple-maps'], dom['link-geo-maps']];
    for (let i = 0; i < mapLinks.length; i += 1) {
      mapLinks[i].addEventListener('click', function () {
        closeModal('modal-maps');
      });
    }

    // Genel Modal Kapatma Butonları & Backdrop
    const closeBtns = document.querySelectorAll('[data-close-modal]');
    for (let i = 0; i < closeBtns.length; i += 1) {
      closeBtns[i].addEventListener('click', function () {
        const targetId = this.getAttribute('data-close-modal');
        if (targetId === 'modal-abort') resumeFromAbort();
        else closeModal(targetId);
      });
    }

    for (let i = 0; i < MODAL_IDS.length; i += 1) {
      const id = MODAL_IDS[i];
      const backdrop = dom[id];
      backdrop.addEventListener('click', function (ev) {
        if (ev.target !== backdrop) return;
        if (id === 'modal-arrival') return; // İniş notunu kazara kapatmayı önle
        if (id === 'modal-abort') resumeFromAbort();
        else closeModal(id);
      });
    }

    // Klavye ESC desteği
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!dom['modal-airport'].hidden) closeModal('modal-airport');
      else if (!dom['modal-boarding'].hidden) closeModal('modal-boarding');
      else if (!dom['modal-maps'].hidden) closeModal('modal-maps');
      else if (!dom['modal-abort'].hidden) resumeFromAbort();
      else if (state.pinMode.active) exitPinMode();
    });

    // Arka plandan dönüşte zamanlayıcıyı ve ekran kilidini anında eşitle
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && state.activeFlight) {
        updateFlightTick();
        requestWakeLock();
      }
    });

    // Android PWA yükleme yakalayıcı
    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      state.deferredInstallPrompt = ev;
      syncInstallUi();
    });

    window.addEventListener('appinstalled', function () {
      state.deferredInstallPrompt = null;
      syncInstallUi();
      showToast('Focus Flight ana ekrana eklendi!', 'success');
    });

    // Çevrimiçi / çevrimdışı durum bildirimi
    window.addEventListener('offline', function () {
      showToast('Çevrimdışı mod — zamanlayıcı ve günlük çalışmaya devam eder.', 'warn');
    });
  }

  /* ------------------------------------------------------------------------
     Başlatma (Bootstrap)
     ------------------------------------------------------------------------ */

  function loadPersistedState() {
    const savedSettings = readJsonStorage(STORAGE_KEYS.settings, null);
    if (savedSettings && typeof savedSettings === 'object') {
      state.settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings);
      if (!TILE_LAYERS[state.settings.mapLayer]) state.settings.mapLayer = 'dark';
    }

    const savedHistory = readJsonStorage(STORAGE_KEYS.history, []);
    state.history = Array.isArray(savedHistory) ? savedHistory : [];

    const savedPlan = readJsonStorage(STORAGE_KEYS.plan, null);
    if (savedPlan && typeof savedPlan === 'object') {
      state.origin = hydratePoint(savedPlan.origin, 'IST');
      state.dest = hydratePoint(savedPlan.dest, 'HND');
      if (typeof savedPlan.durationMin === 'number') state.durationMin = clamp(savedPlan.durationMin, 5, 360);
      if (typeof savedPlan.tag === 'string' && savedPlan.tag) state.tag = savedPlan.tag;
      if (typeof savedPlan.seat === 'string' && savedPlan.seat) state.seat = savedPlan.seat;
    }

    const savedFlight = readJsonStorage(STORAGE_KEYS.activeFlight, null);
    if (savedFlight && savedFlight.origin && savedFlight.dest && typeof savedFlight.totalMs === 'number') {
      state.activeFlight = savedFlight;
    }
  }

  function handleUrlShortcuts() {
    if (!window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const action = params.get('action');

    if (tab === 'log') {
      switchTab('log');
    } else if (action === 'new' && !state.activeFlight) {
      switchTab('plan');
      openAirportModal('dest');
    }

    if (window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (e) {
        // Yoksay
      }
    }
  }

  function init() {
    cacheDom();
    loadPersistedState();
    syncSettingsUi();
    renderPlanView();
    renderLogView();
    bindEvents();
    initMap();
    registerServiceWorker();

    if (state.activeFlight) {
      state.followPlane = Boolean(state.settings.autoFollow);
      syncHudStatus();
      syncFollowButton();
      renderInFlightStatic();
      switchTab('plan');
      renderRouteOnMap(getCurrentProgress(), true);
      updateFlightTick();
      if (state.activeFlight) {
        startTimerLoop();
        requestWakeLock();
      }
    } else {
      syncHudStatus();
      switchTab('plan');
    }

    handleUrlShortcuts();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
