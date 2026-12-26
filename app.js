/* ==========================================================================
   Focus Flight PWA v3 — Ana Uygulama Motoru (app.js)
   - Referans uyumlu tam ekran harita, beyaz küre & kavisli zaman kadranı
   - Kilitli kalkış noktası: İniş yaptığın yer bir sonraki kalkış noktan olur
   - Minimum süre yok: 800 km/sa sabit ortalama hız ile saniye hassasiyeti
   - Takip modunda Çok Yakın (zoom 11) seçeneği + Keşif Sisi + Kabin Sesi
   - Ayarlar'da Yolculuğu Sıfırla ve Her Şeyi Sıfırla
   ========================================================================== */

(function () {
  'use strict';

  var FA = window.FocusAirports;
  if (!FA) {
    console.error('FocusAirports modülü yüklenemedi.');
    return;
  }

  /* ------------------------------------------------------------------------
     Sabitler & Yapılandırma
     ------------------------------------------------------------------------ */

  var STORAGE_KEY = 'focus-flight-state-v3';
  var LEGACY_KEYS = ['focus-flight-state-v2', 'focus-flight-state-v1'];

  var KM_TO_MI = 0.621371;
  var DEFAULT_CRUISE_ALT_FT = 35000;
  var ZOOM_PRESETS = {
    ultra: 11,
    close: 9,
    medium: 7,
    wide: 5
  };

  var LAYER_ORDER = ['satellite', 'dark', 'slate', 'topo', 'gray', 'streets', 'light'];
  var LAYER_DEFS = {
    satellite: {
      label: 'Uydu (Esri)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 18
    },
    dark: {
      label: 'Koyu Radar',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18
    },
    slate: {
      label: 'Gece Mavisi',
      url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 18
    },
    topo: {
      label: 'Topoğrafik',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenTopoMap',
      maxZoom: 16
    },
    gray: {
      label: 'Sade Gri',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 16
    },
    streets: {
      label: 'Sokak (Esri)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 18
    },
    light: {
      label: 'Açık (OSM)',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18
    }
  };

  var FOG_BASE_KM = {
    airport: 190,
    country: 680,
    region: 1450
  };

  // Kadran ölçeği: 0..115 => 5..120 dk (1 dk/birim), 115..235 => 120..720 dk (5 dk/birim)
  var DIAL_POS_MIN = 0;
  var DIAL_POS_MID = 115;
  var DIAL_POS_MAX = 235;
  var DIAL_DEG_PER_POS = 0.65;
  var DIAL_RADIUS = 410;
  var DIAL_CX = 210;
  var DIAL_CY = 422;

  /* ------------------------------------------------------------------------
     Uygulama Durumu
     ------------------------------------------------------------------------ */

  function createDefaultState() {
    return {
      homeAirportCode: null,
      homeLocked: false,
      discoveredCodes: [],
      history: [],
      activeFlight: null,
      dialMinutes: 30,
      selectedTag: 'Derin Çalışma',
      selectedSeat: '12A',
      settings: {
        mapLayer: 'satellite',
        defaultCameraMode: 'north',
        unit: 'km',
        fogEnabled: true,
        fogRadius: 'airport',
        showMilitary: true,
        showClosed: true,
        chimeEnabled: true,
        wakeLockEnabled: true,
        ambientSound: 'off',
        ambientVolume: 45
      }
    };
  }

  var state = createDefaultState();
  var discoveredSet = new Set();

  // Görünüm durumu: 'home' | 'picker' | 'inflight'
  var currentView = 'home';
  var pickerSelectedCode = null;
  var pickerCandidates = [];
  var pendingBoarding = null;
  var lastArrivalRecord = null;
  var onboardingRegion = 'ALL';
  var destSearchRegion = 'ALL';
  var chartPeriod = '7d';

  // Canlı kamera durumu
  var liveCameraMode = 'north';
  var liveZoomPreset = 'medium';
  var sheetState = 'expanded';
  var lastFlightTickId = null;
  var isProgrammaticMove = false;
  var layerChipTimer = null;
  var pickerDialPos = minutesToDialPos(30);
  var dialDragging = false;
  var dialStartX = 0;
  var dialStartPos = 0;
  var dialRefreshTimer = null;
  var mapMoveDebounce = null;
  var gpsMarker = null;

  // Harita nesneleri
  var map = null;
  var activeTileLayer = null;
  var usingFallbackMap = false;
  var airportLayerGroup = null;
  var homeOverlayGroup = null;
  var pickerOverlayGroup = null;
  var flightOverlayGroup = null;
  var pickerRadiusCircle = null;
  var pickerRouteLine = null;
  var pickerPillMarkers = new Map();
  var flightTrailLine = null;
  var flightRemLine = null;
  var flightPlaneMarker = null;
  var currentMapRotation = 0;
  var currentPlaneHeading = 0;

  // Ses / Wake Lock / PWA
  var audioCtx = null;
  var ambientGain = null;
  var ambientSource = null;
  var ambientFilter = null;
  var wakeLockSentinel = null;
  var deferredInstallPrompt = null;

  /* ------------------------------------------------------------------------
     DOM Yardımcıları
     ------------------------------------------------------------------------ */

  var $ = function (id) {
    return document.getElementById(id);
  };

  var dom = {};

  function cacheDom() {
    var ids = [
      'map-stage', 'map-rotator', 'map', 'fog-canvas', 'fallback-map',
      'hud-compass', 'hud-compass-needle', 'hud-layer-chip',
      'home-ui', 'home-city', 'home-airport-name',
      'btn-open-log', 'btn-open-stats', 'btn-open-settings',
      'btn-home-fog', 'btn-home-layer', 'btn-open-picker',
      'picker-ui', 'btn-picker-back', 'picker-origin-code', 'picker-origin-city',
      'btn-picker-search', 'picker-cards',
      'picker-dial-value', 'picker-dial-sub', 'picker-dial-touch', 'picker-dial-svg',
      'btn-picker-book',
      'inflight-ui', 'hud-status-pill', 'hud-status-text', 'hud-callsign',
      'btn-inflight-fog', 'btn-inflight-layer', 'btn-inflight-audio',
      'inflight-sheet', 'inflight-handle', 'inflight-mini',
      'mini-title', 'mini-sub', 'btn-mini-expand', 'inflight-body',
      'live-timer', 'live-phase', 'live-callsign', 'live-seat', 'live-tag', 'live-eta',
      'live-origin-code', 'live-origin-city', 'live-progress-fill', 'live-progress-plane',
      'live-elapsed', 'live-percent', 'live-dest-code', 'live-dest-city',
      'tel-dist-rem', 'tel-altitude', 'tel-speed', 'tel-heading',
      'btn-recenter-plane', 'camera-mode-group', 'camera-zoom-group',
      'live-volume-slider', 'live-sound-presets',
      'btn-pause-flight', 'pause-btn-label', 'btn-abort-flight',
      'onboarding-screen', 'onboarding-search-input', 'btn-onboarding-gps',
      'onboarding-filters', 'onboarding-airport-list', 'onboarding-db-note',
      'modal-dest-search', 'dest-search-input', 'dest-region-filters', 'dest-search-list',
      'modal-boarding', 'bp-callsign', 'bp-date',
      'bp-origin-code', 'bp-origin-city', 'bp-dest-code', 'bp-dest-city',
      'bp-special-badges', 'bp-new-badge', 'bp-military-badge', 'bp-closed-badge',
      'bp-duration', 'bp-distance', 'bp-gate', 'btn-bp-seat', 'bp-seat',
      'bp-tag-selector', 'btn-confirm-takeoff',
      'modal-log', 'stamp-count', 'log-subtabs', 'log-panel-stamps', 'passport-stamps',
      'log-panel-history', 'history-filter-select',
      'btn-export-log', 'btn-import-log', 'import-file-input', 'flight-history-list',
      'modal-stats', 'stat-flights', 'stat-hours', 'stat-distance', 'stat-streak',
      'stat-best-streak', 'stat-avg-min', 'stat-completion', 'stat-military-visited',
      'explore-percent-badge', 'explore-airports-text', 'explore-airports-bar',
      'explore-countries-text', 'explore-countries-bar',
      'explore-regions-text', 'explore-regions-bar',
      'chart-period-toggle', 'activity-bar-chart',
      'rec-longest-flight', 'rec-farthest-route', 'rec-top-route', 'rec-fav-hour',
      'tag-breakdown-list', 'activity-heatmap',
      'modal-settings', 'setting-map-layer', 'setting-camera-mode', 'unit-toggle',
      'setting-fog-enabled', 'setting-fog-radius', 'setting-show-military',
      'setting-show-closed', 'db-status-text',
      'btn-load-full-db', 'btn-import-airport-db', 'airport-db-file-input',
      'setting-chime', 'setting-wakelock', 'btn-enable-notif',
      'row-install-pwa', 'install-hint', 'btn-install-pwa', 'btn-reset-cache',
      'btn-reset-journey', 'btn-reset-all',
      'modal-abort', 'btn-abort-resume', 'btn-abort-save', 'btn-abort-discard',
      'modal-arrival', 'arrival-stamp-code', 'arrival-stamp-date',
      'arrival-route-text', 'arrival-unlock-text',
      'arrival-duration', 'arrival-distance', 'arrival-tag',
      'arrival-note', 'btn-arrival-close',
      'toast-container'
    ];
    for (var i = 0; i < ids.length; i += 1) {
      dom[ids[i]] = $(ids[i]);
    }
  }

  function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, type) {
    if (!dom['toast-container']) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' is-' + type : '');
    el.textContent = msg;
    dom['toast-container'].appendChild(el);
    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 240);
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     Biçimlendirme (Süre, Mesafe, Tarih) — Minimum Süre Sınırı Yok
     ------------------------------------------------------------------------ */

  function formatDuration(seconds, compact) {
    var total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total === 0) return '0 sn';
    if (total < 60) return total + ' sn';
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) {
      if (m === 0) return h + ' sa';
      return compact ? (h + 's ' + m + 'd') : (h + ' sa ' + m + ' dk');
    }
    if (s === 0 || m >= 10) return m + (compact ? ' dk' : ' dk');
    return compact ? (m + 'd ' + s + 's') : (m + ' dk ' + s + ' sn');
  }

  function formatDialShort(minutes) {
    var m = Math.round(minutes);
    if (m < 60) return m + ' dk';
    var h = Math.floor(m / 60);
    var rem = m % 60;
    if (rem === 0) return h + ' sa';
    return h + ' sa ' + rem + ' dk';
  }

  function formatDialTickLabel(minutes) {
    if (minutes < 60) return minutes + 'dk';
    var h = Math.floor(minutes / 60);
    var rem = minutes % 60;
    if (rem === 0) return h + 's';
    return h + 's' + rem;
  }

  function formatCountdown(seconds) {
    var total = Math.max(0, Math.ceil(Number(seconds) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    if (h > 0) return h + ':' + pad(m) + ':' + pad(s);
    return pad(m) + ':' + pad(s);
  }

  function formatDistance(distKm) {
    var d = Math.max(0, Number(distKm) || 0);
    if (state.settings.unit === 'mi') {
      var mi = d * KM_TO_MI;
      return (mi < 10 ? mi.toFixed(1) : Math.round(mi).toLocaleString('tr-TR')) + ' mil';
    }
    return (d < 10 ? d.toFixed(1) : Math.round(d).toLocaleString('tr-TR')) + ' km';
  }

  function formatSpeed() {
    if (state.settings.unit === 'mi') {
      return Math.round(FA.CRUISE_SPEED_KMH * KM_TO_MI) + ' mph';
    }
    return FA.CRUISE_SPEED_KMH + ' km/sa';
  }

  function formatShortDate(iso) {
    var d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatClock(ms) {
    return new Date(ms).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }

  function dayKey(dateObj) {
    var y = dateObj.getFullYear();
    var m = dateObj.getMonth() + 1;
    var d = dateObj.getDate();
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
  }

  function generateCallsign() {
    return 'FF-' + (100 + Math.floor(Math.random() * 899));
  }

  function generateGate() {
    var letters = 'ABCDE';
    return letters.charAt(Math.floor(Math.random() * letters.length)) + (1 + Math.floor(Math.random() * 18));
  }

  function nextSeatCode(current) {
    var seats = ['1A', '3F', '7A', '12A', '12F', '14C', '18A', '21F', '24A', '27D'];
    var idx = seats.indexOf(current);
    return seats[(idx + 1) % seats.length];
  }

  /* ------------------------------------------------------------------------
     Durum Kayıt / Yükleme & Eski Sürüm Temizliği
     ------------------------------------------------------------------------ */

  function syncDiscoveredSet() {
    discoveredSet = new Set(state.discoveredCodes || []);
    if (state.homeAirportCode) discoveredSet.add(state.homeAirportCode);
    for (var i = 0; i < state.history.length; i += 1) {
      var h = state.history[i];
      if (h.originCode) discoveredSet.add(h.originCode);
      if (h.destCode) discoveredSet.add(h.destCode);
    }
    state.discoveredCodes = Array.from(discoveredSet);
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Kayıt yazılamadı:', err);
    }
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          var base = createDefaultState();
          state = Object.assign({}, base, parsed);
          state.settings = Object.assign({}, base.settings, parsed.settings || {});
          if (!Array.isArray(state.history)) state.history = [];
          if (!Array.isArray(state.discoveredCodes)) state.discoveredCodes = [];
        }
      }
      // v1/v2 kayıtlarını sessizce temizle (eski kapalı meydan ID çakışmasını önler)
      for (var k = 0; k < LEGACY_KEYS.length; k += 1) {
        if (localStorage.getItem(LEGACY_KEYS[k])) {
          localStorage.removeItem(LEGACY_KEYS[k]);
        }
      }
    } catch (err) {
      state = createDefaultState();
    }
    syncDiscoveredSet();
    state.dialMinutes = Math.max(5, Math.min(720, Number(state.dialMinutes) || 30));
    pickerDialPos = minutesToDialPos(state.dialMinutes);
    liveCameraMode = state.settings.defaultCameraMode || 'north';
  }

  function getOriginAirport() {
    if (!state.homeAirportCode) return null;
    return FA.getByCode(state.homeAirportCode);
  }

  /* ------------------------------------------------------------------------
     Viewport Yüksekliği (iOS/Android Alt Boşluk Sıfırlama)
     ------------------------------------------------------------------------ */

  function updateViewportHeight() {
    var vh = (window.visualViewport && window.visualViewport.height)
      ? Math.round(window.visualViewport.height)
      : window.innerHeight;
    if (vh > 200) {
      document.documentElement.style.setProperty('--app-vh', vh + 'px');
    }
    if (map) {
      setTimeout(function () {
        map.invalidateSize({ animate: false });
        resizeFogCanvas();
        renderFogOverlay();
      }, 60);
    } else if (usingFallbackMap) {
      renderFallbackMap();
    }
  }

  /* ------------------------------------------------------------------------
     Harita Kurulumu & Katman Yönetimi
     ------------------------------------------------------------------------ */

  function initMap() {
    if (typeof window.L === 'undefined') {
      usingFallbackMap = true;
      dom['map-stage'].classList.add('using-fallback-map');
      renderFallbackMap();
      return;
    }

    map = window.L.map(dom.map, {
      center: [39.5, 31.0],
      zoom: 5,
      minZoom: 2,
      maxZoom: 16,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
      preferCanvas: true
    });

    airportLayerGroup = window.L.layerGroup().addTo(map);
    homeOverlayGroup = window.L.layerGroup().addTo(map);
    pickerOverlayGroup = window.L.layerGroup().addTo(map);
    flightOverlayGroup = window.L.layerGroup().addTo(map);

    applyMapLayer(state.settings.mapLayer, false);

    map.on('moveend zoomend resize', function () {
      if (mapMoveDebounce) clearTimeout(mapMoveDebounce);
      mapMoveDebounce = setTimeout(function () {
        renderAirportDots();
        renderFogOverlay();
      }, 80);
    });

    map.on('dragstart', function () {
      if (currentView === 'inflight' && !isProgrammaticMove && liveCameraMode !== 'free') {
        liveCameraMode = 'free';
        setMapRotation(0);
        syncCameraControlButtons();
        showToast('Kamera serbest moda geçti', 'warn');
      }
    });

    resizeFogCanvas();
    renderFogOverlay();
  }

  function applyMapLayer(layerKey, showChip) {
    var key = LAYER_DEFS[layerKey] ? layerKey : 'satellite';
    state.settings.mapLayer = key;
    saveState();

    for (var i = 0; i < LAYER_ORDER.length; i += 1) {
      dom['map-stage'].classList.remove('ff-layer-' + LAYER_ORDER[i]);
    }
    dom['map-stage'].classList.add('ff-layer-' + key);

    if (dom['setting-map-layer']) {
      dom['setting-map-layer'].value = key;
    }

    if (map && typeof window.L !== 'undefined') {
      if (activeTileLayer) {
        map.removeLayer(activeTileLayer);
      }
      var def = LAYER_DEFS[key];
      var opts = {
        attribution: def.attribution,
        maxZoom: def.maxZoom || 18,
        crossOrigin: true
      };
      if (def.subdomains) opts.subdomains = def.subdomains;
      activeTileLayer = window.L.tileLayer(def.url, opts).addTo(map);
      if (typeof activeTileLayer.bringToBack === 'function') {
        activeTileLayer.bringToBack();
      }
    }

    if (showChip && dom['hud-layer-chip']) {
      dom['hud-layer-chip'].textContent = LAYER_DEFS[key].label;
      dom['hud-layer-chip'].hidden = false;
      if (layerChipTimer) clearTimeout(layerChipTimer);
      layerChipTimer = setTimeout(function () {
        dom['hud-layer-chip'].hidden = true;
      }, 1800);
    }
  }

  function cycleMapLayer() {
    var idx = LAYER_ORDER.indexOf(state.settings.mapLayer);
    var nextKey = LAYER_ORDER[(idx + 1) % LAYER_ORDER.length];
    applyMapLayer(nextKey, true);
  }

  function setMapRotation(deg) {
    var target = Number(deg) || 0;
    // En kısa dönüş açısını seç (355° -> 5° zıplamasın)
    var diff = ((target - currentMapRotation + 540) % 360) - 180;
    currentMapRotation += diff;

    var isHeading = (currentView === 'inflight' && liveCameraMode === 'heading');
    dom['map-rotator'].classList.toggle('is-heading-mode', isHeading);
    dom['map-rotator'].style.setProperty('--map-rot', currentMapRotation.toFixed(2) + 'deg');
    dom['map-stage'].style.setProperty('--label-counter-rot', (-currentMapRotation).toFixed(2) + 'deg');

    if (dom['hud-compass'] && dom['hud-compass-needle']) {
      var showCompass = isHeading && Math.abs(currentMapRotation % 360) > 1;
      dom['hud-compass'].hidden = !showCompass;
      dom['hud-compass-needle'].style.transform = 'rotate(' + currentMapRotation.toFixed(1) + 'deg)';
    }

    if (map) {
      setTimeout(function () {
        map.invalidateSize({ animate: false });
        resizeFogCanvas();
        renderFogOverlay();
      }, 40);
    }
  }

  /* ------------------------------------------------------------------------
     Keşif Sisi (Fog of War) Canvas Katmanı
     ------------------------------------------------------------------------ */

  function resizeFogCanvas() {
    var canvas = dom['fog-canvas'];
    if (!canvas) return;
    var stage = dom['map-stage'];
    var w = stage.clientWidth || window.innerWidth;
    var h = stage.clientHeight || window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }

  function kmToPixelsAt(lat, km) {
    if (!map) return 0;
    var z = map.getZoom();
    var mpp = (156543.03392 * Math.cos(lat * Math.PI / 180)) / Math.pow(2, z);
    return mpp > 0 ? (km * 1000) / mpp : 0;
  }

  function latLonToStagePx(lat, lon) {
    var pt = map.latLngToContainerPoint([lat, lon]);
    var w = dom['map-stage'].clientWidth || window.innerWidth;
    var h = dom['map-stage'].clientHeight || window.innerHeight;
    // Heading modunda harita container büyütülüp döndürüldüğü için merkez göreli projeksiyon
    if (Math.abs(currentMapRotation % 360) < 0.01 && !dom['map-rotator'].classList.contains('is-heading-mode')) {
      return { x: pt.x, y: pt.y };
    }
    var mapSize = map.getSize();
    var dx = pt.x - mapSize.x / 2;
    var dy = pt.y - mapSize.y / 2;
    var rad = (currentMapRotation * Math.PI) / 180;
    var cos = Math.cos(rad);
    var sin = Math.sin(rad);
    return {
      x: w / 2 + dx * cos - dy * sin,
      y: h / 2 + dx * sin + dy * cos
    };
  }

  function drawSoftHole(ctx, x, y, radiusPx) {
    if (radiusPx < 4) return;
    var r = Math.min(radiusPx, 1600);
    var grad = ctx.createRadialGradient(x, y, r * 0.25, x, y, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.86)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderFogOverlay() {
    var canvas = dom['fog-canvas'];
    if (!canvas) return;
    var enabled = Boolean(state.settings.fogEnabled && map && !usingFallbackMap);
    canvas.classList.toggle('is-hidden', !enabled);
    if (!enabled) return;

    resizeFogCanvas();
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.width / dpr;
    var h = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Picker ekranında yarıçap çemberini net görmek için sisi hafiflet
    var alpha = currentView === 'picker' ? 0.42 : 0.64;
    ctx.fillStyle = 'rgba(4, 9, 20, ' + alpha + ')';
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'destination-out';

    var baseKm = FOG_BASE_KM[state.settings.fogRadius] || 190;
    var origin = getOriginAirport();
    if (origin) {
      var oPt = latLonToStagePx(origin.lat, origin.lon);
      drawSoftHole(ctx, oPt.x, oPt.y, Math.max(46, kmToPixelsAt(origin.lat, baseKm)));
    }

    // Seçili hedef yarıçap çemberinin içini aç
    if (currentView === 'picker' && origin) {
      var pPt = latLonToStagePx(origin.lat, origin.lon);
      var dialKm = (state.dialMinutes / 60) * FA.CRUISE_SPEED_KMH;
      drawSoftHole(ctx, pPt.x, pPt.y, kmToPixelsAt(origin.lat, dialKm * 1.18));
    }

    // Keşfedilen havalimanları
    var codes = state.discoveredCodes || [];
    for (var i = 0; i < codes.length; i += 1) {
      var a = FA.getByCode(codes[i]);
      if (!a) continue;
      var pt = latLonToStagePx(a.lat, a.lon);
      if (pt.x < -300 || pt.x > w + 300 || pt.y < -300 || pt.y > h + 300) continue;
      drawSoftHole(ctx, pt.x, pt.y, Math.max(30, kmToPixelsAt(a.lat, 200)));
    }

    // Tamamlanan rota koridorları
    var maxRoutes = Math.min(state.history.length, 60);
    for (var r = 0; r < maxRoutes; r += 1) {
      var hItem = state.history[r];
      var o = FA.getByCode(hItem.originCode);
      var d = FA.getByCode(hItem.destCode);
      if (!o || !d) continue;
      var segs = FA.sampleRoutePoints(o.lat, o.lon, d.lat, d.lon, 10);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = Math.max(16, Math.min(68, kmToPixelsAt((o.lat + d.lat) / 2, 120)));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (var s = 0; s < segs.length; s += 1) {
        var sp = latLonToStagePx(segs[s][0], segs[s][1]);
        if (s === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }
      ctx.stroke();
    }

    // Aktif uçuş uçağının çevresi ve kat edilen iz
    if (state.activeFlight) {
      var prog = getActiveFlightProgress();
      if (prog) {
        var planePt = latLonToStagePx(prog.lat, prog.lon);
        drawSoftHole(ctx, planePt.x, planePt.y, Math.max(62, kmToPixelsAt(prog.lat, 260)));
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Çevrimdışı Yedek Canvas Haritası (Leaflet CDN yoksa)
     ------------------------------------------------------------------------ */

  function renderFallbackMap() {
    var canvas = dom['fallback-map'];
    if (!canvas) return;
    var w = dom['map-stage'].clientWidth || window.innerWidth;
    var h = dom['map-stage'].clientHeight || window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var grad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(w, h) * 0.7);
    grad.addColorStop(0, '#10203a');
    grad.addColorStop(1, '#040914');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (var lon = -180; lon <= 180; lon += 30) {
      var x = ((lon + 180) / 360) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (var lat = -60; lat <= 60; lat += 30) {
      var y = ((90 - lat) / 180) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    var toXY = function (la, lo) {
      return { x: ((lo + 180) / 360) * w, y: ((90 - la) / 180) * h };
    };

    var all = FA.getAll();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
    for (var i = 0; i < Math.min(all.length, 400); i += 1) {
      var p = toXY(all[i].lat, all[i].lon);
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }

    var origin = getOriginAirport();
    if (origin) {
      var op = toXY(origin.lat, origin.lon);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(op.x, op.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ------------------------------------------------------------------------
     Harita Üzerindeki Havalimanı Noktaları (Home / Inflight)
     ------------------------------------------------------------------------ */

  function renderAirportDots() {
    if (!map || !airportLayerGroup) return;
    airportLayerGroup.clearLayers();

    // Picker ekranında sadece yarıçap içi temiz pill işaretçilerini göster
    if (currentView === 'picker') return;

    var bounds = map.getBounds();
    var always = new Set();
    if (state.homeAirportCode) always.add(state.homeAirportCode);
    if (state.activeFlight) {
      always.add(state.activeFlight.originCode);
      always.add(state.activeFlight.destCode);
    }

    var list = FA.getInBounds(
      {
        south: bounds.getSouth(),
        north: bounds.getNorth(),
        west: bounds.getWest(),
        east: bounds.getEast()
      },
      {
        maxPoints: 110,
        zoom: map.getZoom(),
        includeClosed: state.settings.showClosed,
        includeMilitary: state.settings.showMilitary,
        alwaysIncludeCodes: always
      }
    );

    for (var i = 0; i < list.length; i += 1) {
      var a = list[i];
      if (always.has(a.code)) continue;
      var cls = 'ff-airport-dot';
      if (discoveredSet.has(a.code)) cls += ' is-discovered';
      else if (a.closed) cls += ' is-closed';
      else if (a.military) cls += ' is-military';
      else if (state.settings.fogEnabled) cls += ' is-fog';

      var icon = window.L.divIcon({
        className: 'ff-airport-icon',
        html: '<div class="' + cls + '" title="' + escapeHtml(a.code + ' • ' + a.city) + '"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7]
      });
      var m = window.L.marker([a.lat, a.lon], { icon: icon, interactive: false });
      m.addTo(airportLayerGroup);
    }
  }

  /* ------------------------------------------------------------------------
     Görünüm Geçişleri: Ana Ekran / Varış Seçici / Canlı Uçuş
     ------------------------------------------------------------------------ */

  function setView(viewName) {
    currentView = viewName;
    dom['home-ui'].hidden = viewName !== 'home';
    dom['picker-ui'].hidden = viewName !== 'picker';
    dom['inflight-ui'].hidden = viewName !== 'inflight';

    if (homeOverlayGroup) homeOverlayGroup.clearLayers();
    if (pickerOverlayGroup) pickerOverlayGroup.clearLayers();
    if (flightOverlayGroup) flightOverlayGroup.clearLayers();
    pickerPillMarkers.clear();
    pickerRadiusCircle = null;
    pickerRouteLine = null;
    flightTrailLine = null;
    flightRemLine = null;
    flightPlaneMarker = null;

    if (viewName !== 'inflight') {
      setMapRotation(0);
    }

    if (viewName === 'home') {
      renderHomeView();
    } else if (viewName === 'picker') {
      openPickerView();
    } else if (viewName === 'inflight') {
      renderInflightStatic();
    }

    renderAirportDots();
    renderFogOverlay();
  }

  function renderHomeView() {
    var origin = getOriginAirport();
    if (!origin) {
      dom['home-city'].textContent = '---';
      dom['home-airport-name'].textContent = 'Başlangıç havalimanı seçiliyor...';
      return;
    }

    dom['home-city'].textContent = origin.city;
    var subName = origin.name;
    if (origin.code && subName.indexOf(origin.code) === -1) {
      subName += ' (' + origin.code + ')';
    }
    dom['home-airport-name'].textContent = subName;

    dom['btn-home-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');

    if (map && homeOverlayGroup) {
      homeOverlayGroup.clearLayers();
      var orbIcon = window.L.divIcon({
        className: 'ff-home-ring-icon',
        html: '<div class="ff-home-orb"><div class="ff-home-orb-ring"></div><div class="ff-home-orb-core"></div></div>',
        iconSize: [56, 56],
        iconAnchor: [28, 28]
      });
      window.L.marker([origin.lat, origin.lon], { icon: orbIcon, interactive: false }).addTo(homeOverlayGroup);

      isProgrammaticMove = true;
      map.setView([origin.lat, origin.lon], 5, { animate: true, duration: 0.65 });
      setTimeout(function () { isProgrammaticMove = false; }, 700);
    }
  }

  /* ------------------------------------------------------------------------
     Varış Seçici (Referans Uygulama — Kavisli Zaman Kadranı + Yarıçap Halkası)
     ------------------------------------------------------------------------ */

  function dialPosToMinutes(pos) {
    var p = Math.max(DIAL_POS_MIN, Math.min(DIAL_POS_MAX, pos));
    if (p <= DIAL_POS_MID) {
      return Math.round(5 + p);
    }
    return Math.round(120 + (p - DIAL_POS_MID) * 5);
  }

  function minutesToDialPos(min) {
    var m = Math.max(5, Math.min(720, Number(min) || 30));
    if (m <= 120) {
      return m - 5;
    }
    return DIAL_POS_MID + (m - 120) / 5;
  }

  function renderDialSvg() {
    var svg = dom['picker-dial-svg'];
    if (!svg) return;

    var visibleHalfDeg = 34;
    var minVisiblePos = Math.max(DIAL_POS_MIN, Math.floor(pickerDialPos - visibleHalfDeg / DIAL_DEG_PER_POS));
    var maxVisiblePos = Math.min(DIAL_POS_MAX, Math.ceil(pickerDialPos + visibleHalfDeg / DIAL_DEG_PER_POS));

    var parts = [];
    for (var pos = minVisiblePos; pos <= maxVisiblePos; pos += 1) {
      var mins = dialPosToMinutes(pos);
      var angleDeg = (pos - pickerDialPos) * DIAL_DEG_PER_POS;
      var rad = (angleDeg * Math.PI) / 180;
      var sin = Math.sin(rad);
      var cos = Math.cos(rad);

      var isMajor = false;
      var isMid = false;
      var labelText = '';

      if (mins <= 120) {
        if (mins % 10 === 0 || mins === 5) {
          isMajor = true;
          labelText = formatDialTickLabel(mins);
        } else if (mins % 5 === 0) {
          isMid = true;
        }
      } else {
        if (mins % 60 === 0) {
          isMajor = true;
          labelText = formatDialTickLabel(mins);
        } else if (mins % 30 === 0) {
          isMid = true;
        }
      }

      var isCurrent = Math.abs(pos - pickerDialPos) < 0.5;
      var outerR = DIAL_RADIUS - 22;
      var len = isMajor ? 18 : (isMid ? 12 : 7);
      var innerR = outerR - len;

      var x1 = DIAL_CX + outerR * sin;
      var y1 = DIAL_CY - outerR * cos;
      var x2 = DIAL_CX + innerR * sin;
      var y2 = DIAL_CY - innerR * cos;

      var fade = Math.max(0.15, 1 - Math.abs(angleDeg) / (visibleHalfDeg * 1.05));
      var stroke = isCurrent ? '#0a0f1c' : (isMajor ? '#334155' : '#94a3b8');
      var strokeW = isCurrent ? 2.4 : (isMajor ? 1.8 : 1.1);

      parts.push(
        '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) +
        '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
        '" stroke="' + stroke + '" stroke-width="' + strokeW +
        '" stroke-linecap="round" opacity="' + fade.toFixed(2) + '" />'
      );

      if (labelText && Math.abs(angleDeg) > 4.2) {
        var labelR = DIAL_RADIUS - 4;
        var lx = DIAL_CX + labelR * sin;
        var ly = DIAL_CY - labelR * cos;
        parts.push(
          '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) +
          '" text-anchor="middle" dominant-baseline="middle"' +
          ' font-size="11.5" font-weight="600" fill="#475569"' +
          ' opacity="' + (fade * 0.92).toFixed(2) + '"' +
          ' transform="rotate(' + angleDeg.toFixed(1) + ' ' + lx.toFixed(1) + ' ' + ly.toFixed(1) + ')">' +
          labelText + '</text>'
        );
      }
    }

    svg.innerHTML = parts.join('');
    var currentMin = dialPosToMinutes(Math.round(pickerDialPos));
    dom['picker-dial-value'].textContent = formatDialShort(currentMin);
    dom['picker-dial-touch'].setAttribute('aria-valuenow', String(currentMin));
    dom['picker-dial-sub'].textContent = FA.CRUISE_SPEED_KMH + ' km/sa ortalama • ~' +
      formatDistance((currentMin / 60) * FA.CRUISE_SPEED_KMH);
  }

  function openPickerView() {
    var origin = getOriginAirport();
    if (!origin) return;

    dom['picker-origin-code'].textContent = origin.code;
    dom['picker-origin-city'].textContent = origin.city;
    pickerDialPos = minutesToDialPos(state.dialMinutes);
    renderDialSvg();
    refreshPickerCandidates(true);
  }

  function refreshPickerCandidates(shouldFit) {
    var origin = getOriginAirport();
    if (!origin) return;

    var res = FA.findByDuration(origin, state.dialMinutes, {
      includeClosed: state.settings.showClosed,
      includeMilitary: state.settings.showMilitary,
      limit: 18
    });

    pickerCandidates = res.items || [];

    // Mevcut seçili meydan hâlâ listede mi? Değilse en yakın olanı seç
    var exists = pickerCandidates.some(function (item) {
      return item.airport.code === pickerSelectedCode;
    });
    if (!exists) {
      pickerSelectedCode = pickerCandidates.length ? pickerCandidates[0].airport.code : null;
    }

    renderPickerCards();
    renderPickerMapOverlays(shouldFit);
    syncPickerBookButton();
  }

  function renderPickerCards() {
    var container = dom['picker-cards'];
    if (!container) return;

    if (!pickerCandidates.length) {
      container.innerHTML = '<div class="picker-card-empty">Bu sürede uygun havalimanı bulunamadı. Kadranı çevirebilir veya arayabilirsin.</div>';
      return;
    }

    var planeSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>';
    var html = [];

    for (var i = 0; i < pickerCandidates.length; i += 1) {
      var item = pickerCandidates[i];
      var a = item.airport;
      var selected = a.code === pickerSelectedCode;
      var badgeHtml = '';
      if (a.closed) badgeHtml = '<span class="picker-card-badge is-closed">Tarihi</span>';
      else if (a.military) badgeHtml = '<span class="picker-card-badge">Askeri</span>';

      html.push(
        '<button type="button" class="picker-card' + (selected ? ' is-selected' : '') + '"' +
        ' data-dest-code="' + escapeHtml(a.code) + '" role="option" aria-selected="' + (selected ? 'true' : 'false') + '">' +
          '<div class="picker-card-top">' + planeSvg + '<span>' + escapeHtml(a.code) + '</span>' + badgeHtml + '</div>' +
          '<div class="picker-card-city">' + escapeHtml(a.city) + '</div>' +
          '<div class="picker-card-meta">' + escapeHtml(formatDuration(item.seconds, true)) + ' • ' + escapeHtml(formatDistance(item.distanceKm)) + '</div>' +
        '</button>'
      );
    }

    container.innerHTML = html.join('');
    scrollSelectedPickerCardIntoView();
  }

  function scrollSelectedPickerCardIntoView() {
    var container = dom['picker-cards'];
    if (!container || !pickerSelectedCode) return;
    var el = container.querySelector('[data-dest-code="' + pickerSelectedCode.replace(/"/g, '') + '"]');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }

  function syncPickerBookButton() {
    var btn = dom['btn-picker-book'];
    if (!btn) return;
    var selectedItem = findCandidate(pickerSelectedCode);
    if (!selectedItem) {
      btn.disabled = true;
      btn.textContent = 'Varış Seç';
      return;
    }
    btn.disabled = false;
    btn.textContent = 'Uçuşu Onayla • ' + formatDuration(selectedItem.seconds, true);
  }

  function findCandidate(code) {
    if (!code) return null;
    for (var i = 0; i < pickerCandidates.length; i += 1) {
      if (pickerCandidates[i].airport.code === code) return pickerCandidates[i];
    }
    return null;
  }

  function updatePickerRadiusOnly() {
    if (!map || !pickerRadiusCircle) return;
    var dialKm = (dialPosToMinutes(pickerDialPos) / 60) * FA.CRUISE_SPEED_KMH;
    pickerRadiusCircle.setRadius(Math.max(500, dialKm * 1000));
    renderFogOverlay();
  }

  function renderPickerMapOverlays(shouldFit) {
    var origin = getOriginAirport();
    if (!map || !pickerOverlayGroup || !origin) return;

    pickerOverlayGroup.clearLayers();
    pickerPillMarkers.clear();

    var dialKm = (state.dialMinutes / 60) * FA.CRUISE_SPEED_KMH;
    var radiusMeters = Math.max(500, dialKm * 1000);

    // Yarıçap çemberi (referans görseldeki gibi yumuşak açık daire)
    pickerRadiusCircle = window.L.circle([origin.lat, origin.lon], {
      radius: radiusMeters,
      color: 'rgba(226, 232, 240, 0.5)',
      weight: 1.5,
      fillColor: '#cbd5e1',
      fillOpacity: 0.14,
      interactive: false
    }).addTo(pickerOverlayGroup);

    // Seçili hedefe düz/büyük çember çizgi
    var selectedItem = findCandidate(pickerSelectedCode);
    if (selectedItem) {
      var linePts = FA.sampleRoutePoints(origin.lat, origin.lon, selectedItem.airport.lat, selectedItem.airport.lon, 32);
      pickerRouteLine = window.L.polyline(linePts, {
        color: '#ffffff',
        weight: 2.5,
        opacity: 0.92,
        interactive: false
      }).addTo(pickerOverlayGroup);
    }

    // Başlangıç noktası siyah-beyaz çekirdek
    var oIcon = window.L.divIcon({
      className: 'ff-picker-origin-icon',
      html: '<div class="ff-picker-origin-dot"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    window.L.marker([origin.lat, origin.lon], { icon: oIcon, interactive: false, zIndexOffset: 500 }).addTo(pickerOverlayGroup);

    // Aday varış hapları (en fazla 10 tanesini haritada göster ki kalabalık olmasın)
    var planeMiniSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>';
    var visibleList = pickerCandidates.slice(0, 12);
    if (selectedItem && !visibleList.some(function (x) { return x.airport.code === selectedItem.airport.code; })) {
      visibleList.push(selectedItem);
    }

    for (var i = 0; i < visibleList.length; i += 1) {
      (function (item) {
        var a = item.airport;
        var isSel = a.code === pickerSelectedCode;
        var cls = 'ff-picker-pill';
        if (a.closed) cls += ' is-closed';
        else if (a.military) cls += ' is-military';
        if (isSel) cls += ' is-selected';

        var icon = window.L.divIcon({
          className: 'ff-picker-pill-icon',
          html: '<div class="' + cls + '">' + planeMiniSvg + '<span>' + escapeHtml(a.code) + '</span></div>',
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        });

        var marker = window.L.marker([a.lat, a.lon], {
          icon: icon,
          zIndexOffset: isSel ? 800 : 200
        });
        marker.on('click', function () {
          selectPickerDestination(a.code, false);
        });
        marker.addTo(pickerOverlayGroup);
        pickerPillMarkers.set(a.code, marker);
      })(visibleList[i]);
    }

    if (shouldFit) {
      var fitTarget = pickerRadiusCircle.getBounds();
      if (selectedItem) {
        fitTarget = fitTarget.extend([selectedItem.airport.lat, selectedItem.airport.lon]);
      }
      isProgrammaticMove = true;
      map.fitBounds(fitTarget, {
        paddingTopLeft: [24, 68],
        paddingBottomRight: [24, 290],
        maxZoom: 12,
        animate: true,
        duration: 0.48
      });
      setTimeout(function () { isProgrammaticMove = false; }, 520);
    }

    renderFogOverlay();
  }

  function selectPickerDestination(code, shouldFit) {
    if (!code) return;
    pickerSelectedCode = code;
    renderPickerCards();
    renderPickerMapOverlays(shouldFit);
    syncPickerBookButton();
  }

  function initDialInteractions() {
    var touchEl = dom['picker-dial-touch'];
    if (!touchEl) return;

    var onPointerDown = function (e) {
      dialDragging = true;
      dialStartX = e.clientX;
      dialStartPos = pickerDialPos;
      if (touchEl.setPointerCapture) {
        try { touchEl.setPointerCapture(e.pointerId); } catch (err) {}
      }
    };

    var onPointerMove = function (e) {
      if (!dialDragging) return;
      var dx = e.clientX - dialStartX;
      var nextPos = Math.max(DIAL_POS_MIN, Math.min(DIAL_POS_MAX, dialStartPos - dx / 7.2));
      pickerDialPos = nextPos;
      state.dialMinutes = dialPosToMinutes(Math.round(nextPos));
      renderDialSvg();
      updatePickerRadiusOnly();

      if (dialRefreshTimer) clearTimeout(dialRefreshTimer);
      dialRefreshTimer = setTimeout(function () {
        refreshPickerCandidates(false);
      }, 95);
    };

    var onPointerEnd = function () {
      if (!dialDragging) return;
      dialDragging = false;
      pickerDialPos = Math.round(pickerDialPos);
      state.dialMinutes = dialPosToMinutes(pickerDialPos);
      saveState();
      renderDialSvg();
      if (dialRefreshTimer) clearTimeout(dialRefreshTimer);
      refreshPickerCandidates(true);
    };

    touchEl.addEventListener('pointerdown', onPointerDown);
    touchEl.addEventListener('pointermove', onPointerMove);
    touchEl.addEventListener('pointerup', onPointerEnd);
    touchEl.addEventListener('pointercancel', onPointerEnd);

    touchEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      var delta = e.deltaY > 0 || e.deltaX > 0 ? 1 : -1;
      pickerDialPos = Math.max(DIAL_POS_MIN, Math.min(DIAL_POS_MAX, pickerDialPos + delta));
      state.dialMinutes = dialPosToMinutes(Math.round(pickerDialPos));
      saveState();
      renderDialSvg();
      refreshPickerCandidates(true);
    }, { passive: false });

    touchEl.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        pickerDialPos = Math.min(DIAL_POS_MAX, pickerDialPos + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        pickerDialPos = Math.max(DIAL_POS_MIN, pickerDialPos - 1);
      } else {
        return;
      }
      e.preventDefault();
      state.dialMinutes = dialPosToMinutes(Math.round(pickerDialPos));
      saveState();
      renderDialSvg();
      refreshPickerCandidates(true);
    });
  }

  /* ------------------------------------------------------------------------
     Biniş Kartı & Uçuş Başlatma (Gerçek Süre, Minimum Yok)
     ------------------------------------------------------------------------ */

  function openBoardingModalFor(destAirport) {
    var origin = getOriginAirport();
    if (!origin || !destAirport || destAirport.code === origin.code) return;

    var distKm = FA.haversineKm(origin.lat, origin.lon, destAirport.lat, destAirport.lon);
    var durationSec = FA.estimateFlightSeconds(distKm);

    pendingBoarding = {
      origin: origin,
      dest: destAirport,
      distanceKm: distKm,
      durationSec: durationSec,
      callsign: generateCallsign(),
      gate: generateGate(),
      seat: state.selectedSeat || '12A',
      tag: state.selectedTag || 'Derin Çalışma'
    };

    dom['bp-callsign'].textContent = pendingBoarding.callsign;
    dom['bp-date'].textContent = formatShortDate(new Date().toISOString());
    dom['bp-origin-code'].textContent = origin.code;
    dom['bp-origin-city'].textContent = origin.city;
    dom['bp-dest-code'].textContent = destAirport.code;
    dom['bp-dest-city'].textContent = destAirport.city;
    dom['bp-duration'].textContent = formatDuration(durationSec, false);
    dom['bp-distance'].textContent = formatDistance(distKm);
    dom['bp-gate'].textContent = pendingBoarding.gate;
    dom['bp-seat'].textContent = pendingBoarding.seat;

    var isNew = !discoveredSet.has(destAirport.code);
    var isMil = Boolean(destAirport.military);
    var isClosed = Boolean(destAirport.closed);
    dom['bp-new-badge'].hidden = !isNew;
    dom['bp-military-badge'].hidden = !isMil;
    dom['bp-closed-badge'].hidden = !isClosed;
    dom['bp-special-badges'].hidden = !(isNew || isMil || isClosed);

    var tagBtns = dom['bp-tag-selector'].querySelectorAll('[data-tag]');
    for (var i = 0; i < tagBtns.length; i += 1) {
      tagBtns[i].classList.toggle('is-selected', tagBtns[i].getAttribute('data-tag') === pendingBoarding.tag);
    }

    openModal('modal-boarding');
  }

  function startFlightFromBoarding() {
    if (!pendingBoarding) return;
    closeModal('modal-boarding');

    var nowMs = Date.now();
    state.selectedSeat = pendingBoarding.seat;
    state.selectedTag = pendingBoarding.tag;
    state.activeFlight = {
      id: 'fl-' + nowMs,
      callsign: pendingBoarding.callsign,
      originCode: pendingBoarding.origin.code,
      destCode: pendingBoarding.dest.code,
      distanceKm: pendingBoarding.distanceKm,
      durationSec: pendingBoarding.durationSec,
      gate: pendingBoarding.gate,
      seat: pendingBoarding.seat,
      tag: pendingBoarding.tag,
      startTimeMs: nowMs,
      paused: false,
      pausedAtMs: null,
      pausedAccumMs: 0,
      descentChimePlayed: false,
      wasNew: !discoveredSet.has(pendingBoarding.dest.code)
    };
    liveCameraMode = state.settings.defaultCameraMode || 'north';
    sheetState = 'expanded';
    saveState();

    playChime('takeoff');
    requestWakeLock();
    setView('inflight');
    startFlightLoop();
    showToast(pendingBoarding.origin.code + ' → ' + pendingBoarding.dest.code + ' kalkış yapıldı!', 'success');
    pendingBoarding = null;
  }

  /* ------------------------------------------------------------------------
     Canlı Uçuş Döngüsü & Kamera Takibi (Çok Yakın = zoom 11 dahil)
     ------------------------------------------------------------------------ */

  function getActiveFlightProgress() {
    var fl = state.activeFlight;
    if (!fl) return null;
    var o = FA.getByCode(fl.originCode);
    var d = FA.getByCode(fl.destCode);
    if (!o || !d) return null;

    var nowMs = fl.paused && fl.pausedAtMs ? fl.pausedAtMs : Date.now();
    var elapsedMs = Math.max(0, nowMs - fl.startTimeMs - (fl.pausedAccumMs || 0));
    var totalMs = Math.max(1000, fl.durationSec * 1000);
    var fraction = Math.max(0, Math.min(1, elapsedMs / totalMs));
    var pos = FA.interpolateGreatCircle(o.lat, o.lon, d.lat, d.lon, fraction);

    var remSec = Math.max(0, (totalMs - elapsedMs) / 1000);
    var distRem = Math.max(0, fl.distanceKm * (1 - fraction));

    // Kısa mesafe uçuşlarda tırmanış/alçalma irtifasını mesafeye orantılı ölçekle
    var maxCruiseFt = Math.min(DEFAULT_CRUISE_ALT_FT, Math.max(1800, Math.round(fl.distanceKm * 180)));
    var altFt = maxCruiseFt;
    var phase = 'SEYİR';
    if (fl.paused) {
      phase = 'BEKLEMEDE';
    } else if (fraction < 0.14) {
      altFt = Math.round(maxCruiseFt * (fraction / 0.14));
      phase = 'TIRMANIŞ';
    } else if (fraction > 0.84) {
      altFt = Math.round(maxCruiseFt * Math.max(0, (1 - fraction) / 0.16));
      phase = 'ALÇALMA';
    }

    return {
      origin: o,
      dest: d,
      fraction: fraction,
      elapsedSec: elapsedMs / 1000,
      remainingSec: remSec,
      distanceRemKm: distRem,
      lat: pos.lat,
      lon: pos.lon,
      heading: pos.heading,
      altitudeFt: altFt,
      phase: phase,
      etaMs: nowMs + remSec * 1000
    };
  }

  function renderInflightStatic() {
    var fl = state.activeFlight;
    if (!fl) return;
    var o = FA.getByCode(fl.originCode);
    var d = FA.getByCode(fl.destCode);
    if (!o || !d) return;

    dom['hud-callsign'].textContent = fl.callsign;
    dom['live-callsign'].textContent = fl.callsign;
    dom['live-seat'].textContent = fl.seat;
    dom['live-tag'].textContent = fl.tag;
    dom['live-origin-code'].textContent = o.code;
    dom['live-origin-city'].textContent = o.city;
    dom['live-dest-code'].textContent = d.code;
    dom['live-dest-city'].textContent = d.city;
    dom['tel-speed'].textContent = formatSpeed();
    dom['inflight-sheet'].setAttribute('data-sheet-state', sheetState);
    dom['inflight-handle'].setAttribute('aria-expanded', sheetState === 'expanded' ? 'true' : 'false');
    dom['btn-inflight-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
    syncCameraControlButtons();
    syncAudioUI();

    if (map && flightOverlayGroup) {
      flightOverlayGroup.clearLayers();
      var mkEndpoint = function (a, isDest) {
        var icon = window.L.divIcon({
          className: 'ff-endpoint-icon',
          html: '<div class="ff-endpoint-wrap' + (isDest ? ' is-dest' : '') + '">' +
            '<div class="ff-endpoint-core"></div>' +
            '<div class="ff-endpoint-label">' + escapeHtml(a.code) + '</div>' +
            '</div>',
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        });
        return window.L.marker([a.lat, a.lon], { icon: icon, interactive: false });
      };

      mkEndpoint(o, false).addTo(flightOverlayGroup);
      mkEndpoint(d, true).addTo(flightOverlayGroup);

      flightRemLine = window.L.polyline([[o.lat, o.lon], [d.lat, d.lon]], {
        color: '#38bdf8',
        weight: 2.5,
        dashArray: '6, 8',
        opacity: 0.72,
        interactive: false
      }).addTo(flightOverlayGroup);

      flightTrailLine = window.L.polyline([[o.lat, o.lon]], {
        color: '#f59e0b',
        weight: 3,
        opacity: 0.95,
        interactive: false
      }).addTo(flightOverlayGroup);

      var planeSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>';
      var pIcon = window.L.divIcon({
        className: 'ff-plane-icon',
        html: '<div id="ff-live-plane-el" class="ff-plane-wrap">' + planeSvg + '</div>',
        iconSize: [46, 46],
        iconAnchor: [23, 23]
      });
      flightPlaneMarker = window.L.marker([o.lat, o.lon], { icon: pIcon, interactive: false, zIndexOffset: 900 }).addTo(flightOverlayGroup);
    }

    updateFlightUI();
    centerCameraOnFlight(true);
  }

  function startFlightLoop() {
    stopFlightLoop();
    lastFlightTickId = setInterval(function () {
      if (!state.activeFlight) {
        stopFlightLoop();
        return;
      }
      updateFlightUI();
    }, 250);
  }

  function stopFlightLoop() {
    if (lastFlightTickId) {
      clearInterval(lastFlightTickId);
      lastFlightTickId = null;
    }
  }

  function updateFlightUI() {
    var fl = state.activeFlight;
    if (!fl) return;
    var prog = getActiveFlightProgress();
    if (!prog) return;

    currentPlaneHeading = prog.heading;

    if (!fl.paused && prog.fraction >= 0.85 && !fl.descentChimePlayed) {
      fl.descentChimePlayed = true;
      saveState();
      playChime('descent');
    }

    var pct = Math.round(prog.fraction * 100);
    dom['live-timer'].textContent = formatCountdown(prog.remainingSec);
    dom['live-phase'].textContent = prog.phase;
    dom['live-phase'].classList.toggle('is-paused', Boolean(fl.paused));
    dom['hud-status-text'].textContent = fl.paused ? 'DURAKLATILDI' : 'UÇUŞTA';
    dom['hud-status-pill'].classList.toggle('is-flying', !fl.paused);
    dom['hud-status-pill'].classList.toggle('is-paused', Boolean(fl.paused));
    dom['pause-btn-label'].textContent = fl.paused ? 'Devam Et' : 'Duraklat';

    dom['live-eta'].textContent = fl.paused ? '--:--' : formatClock(prog.etaMs);
    dom['live-elapsed'].textContent = formatDuration(prog.elapsedSec, true) + ' geçti';
    dom['live-percent'].textContent = '%' + pct;
    dom['live-progress-fill'].style.width = (prog.fraction * 100).toFixed(1) + '%';
    dom['live-progress-plane'].style.left = (prog.fraction * 100).toFixed(1) + '%';

    dom['tel-dist-rem'].textContent = formatDistance(prog.distanceRemKm);
    dom['tel-altitude'].textContent = prog.altitudeFt.toLocaleString('tr-TR') + ' ft';
    dom['tel-heading'].textContent = String(Math.round(prog.heading)).padStart(3, '0') + '°';

    dom['mini-title'].textContent = formatCountdown(prog.remainingSec) + ' • ' + prog.origin.code + ' → ' + prog.dest.code;
    dom['mini-sub'].textContent = prog.phase + ' • %' + pct;

    if (map && flightPlaneMarker) {
      flightPlaneMarker.setLatLng([prog.lat, prog.lon]);
      var pEl = document.getElementById('ff-live-plane-el');
      if (pEl) {
        pEl.style.transform = 'rotate(' + prog.heading.toFixed(1) + 'deg)';
      }

      var trailPts = FA.sampleRoutePoints(prog.origin.lat, prog.origin.lon, prog.lat, prog.lon, 20);
      var remPts = FA.sampleRoutePoints(prog.lat, prog.lon, prog.dest.lat, prog.dest.lon, 24);
      if (flightTrailLine) flightTrailLine.setLatLngs(trailPts);
      if (flightRemLine) flightRemLine.setLatLngs(remPts);

      if (liveCameraMode !== 'free' && liveZoomPreset !== 'fit') {
        centerCameraOnFlight(false);
      }
      renderFogOverlay();
    }

    if (!fl.paused && prog.fraction >= 1) {
      completeActiveFlight(false);
    }
  }

  function centerCameraOnFlight(forceZoom) {
    if (!map || !state.activeFlight) return;
    var prog = getActiveFlightProgress();
    if (!prog) return;

    if (liveZoomPreset === 'fit') {
      setMapRotation(0);
      isProgrammaticMove = true;
      var bounds = window.L.latLngBounds(
        [prog.origin.lat, prog.origin.lon],
        [prog.dest.lat, prog.dest.lon]
      );
      var padBottom = (window.innerWidth < 900 && sheetState === 'expanded') ? 320 : 88;
      map.fitBounds(bounds, {
        paddingTopLeft: [42, 70],
        paddingBottomRight: [42, padBottom],
        animate: true,
        duration: 0.55
      });
      setTimeout(function () { isProgrammaticMove = false; }, 600);
      return;
    }

    var targetZoom = ZOOM_PRESETS[liveZoomPreset] || 7;
    var z = forceZoom ? targetZoom : map.getZoom();

    if (liveCameraMode === 'heading') {
      setMapRotation(-prog.heading);
    } else {
      setMapRotation(0);
    }

    var targetLatLng = window.L.latLng(prog.lat, prog.lon);

    // Mobilde alt panel açıkken uçağı üst yarıda ortala
    if (window.innerWidth < 900 && sheetState === 'expanded') {
      var pt = map.project(targetLatLng, z);
      var shiftY = 128;
      var rotRad = (liveCameraMode === 'heading') ? (prog.heading * Math.PI) / 180 : 0;
      var shifted = window.L.point(
        pt.x - Math.sin(rotRad) * shiftY,
        pt.y + Math.cos(rotRad) * shiftY
      );
      targetLatLng = map.unproject(shifted, z);
    }

    isProgrammaticMove = true;
    map.setView(targetLatLng, z, { animate: forceZoom, duration: 0.45 });
    setTimeout(function () { isProgrammaticMove = false; }, 480);
  }

  function syncCameraControlButtons() {
    var modeBtns = dom['camera-mode-group'].querySelectorAll('[data-camera-mode]');
    for (var i = 0; i < modeBtns.length; i += 1) {
      modeBtns[i].classList.toggle('is-selected', modeBtns[i].getAttribute('data-camera-mode') === liveCameraMode);
    }
    var zoomBtns = dom['camera-zoom-group'].querySelectorAll('[data-zoom-preset]');
    for (var j = 0; j < zoomBtns.length; j += 1) {
      zoomBtns[j].classList.toggle('is-selected', zoomBtns[j].getAttribute('data-zoom-preset') === liveZoomPreset);
    }
  }

  function togglePauseFlight() {
    var fl = state.activeFlight;
    if (!fl) return;
    if (fl.paused) {
      if (fl.pausedAtMs) {
        fl.pausedAccumMs = (fl.pausedAccumMs || 0) + (Date.now() - fl.pausedAtMs);
      }
      fl.paused = false;
      fl.pausedAtMs = null;
      requestWakeLock();
      showToast('Uçuş devam ediyor', 'success');
    } else {
      fl.paused = true;
      fl.pausedAtMs = Date.now();
      releaseWakeLock();
      showToast('Uçuş duraklatıldı', 'warn');
    }
    saveState();
    updateFlightUI();
  }

  function completeActiveFlight(isEarly) {
    stopFlightLoop();
    releaseWakeLock();

    var fl = state.activeFlight;
    if (!fl) return;
    var prog = getActiveFlightProgress();
    var dest = FA.getByCode(fl.destCode);
    var origin = FA.getByCode(fl.originCode);
    if (!dest || !origin) {
      state.activeFlight = null;
      saveState();
      setView('home');
      return;
    }

    var actualSec = isEarly ? Math.max(1, Math.round(prog ? prog.elapsedSec : 1)) : fl.durationSec;
    var actualDist = isEarly ? Math.round((prog ? fl.distanceKm * prog.fraction : fl.distanceKm) * 10) / 10 : Math.round(fl.distanceKm * 10) / 10;
    var nowIso = new Date().toISOString();

    var record = {
      id: fl.id,
      date: nowIso,
      callsign: fl.callsign,
      originCode: origin.code,
      destCode: dest.code,
      distanceKm: actualDist,
      durationSec: actualSec,
      plannedSec: fl.durationSec,
      tag: fl.tag,
      seat: fl.seat,
      early: Boolean(isEarly),
      military: Boolean(dest.military),
      closed: Boolean(dest.closed),
      note: ''
    };

    var wasNew = !discoveredSet.has(dest.code);
    state.history.unshift(record);
    discoveredSet.add(origin.code);
    discoveredSet.add(dest.code);
    state.discoveredCodes = Array.from(discoveredSet);

    // KİLİTLİ ROTA İLERLEYİŞİ: İndiğimiz meydan artık yeni kilitli kalkış noktamız!
    state.homeAirportCode = dest.code;
    state.homeLocked = true;
    state.activeFlight = null;
    lastArrivalRecord = record;
    saveState();

    playChime('landing');
    notifyArrival(origin.code, dest.code, dest.city);

    dom['arrival-stamp-code'].textContent = dest.code;
    dom['arrival-stamp-date'].textContent = formatShortDate(nowIso);
    dom['arrival-route-text'].textContent = origin.city + ' (' + origin.code + ') → ' + dest.city + ' (' + dest.code + ')';
    dom['arrival-duration'].textContent = formatDuration(actualSec, false);
    dom['arrival-distance'].textContent = formatDistance(actualDist);
    dom['arrival-tag'].textContent = fl.tag;
    dom['arrival-note'].value = '';

    if (wasNew) {
      dom['arrival-unlock-text'].textContent = 'Yeni keşif mührü açıldı! Sonraki kalkışın: ' + dest.code;
      dom['arrival-unlock-text'].hidden = false;
    } else {
      dom['arrival-unlock-text'].textContent = 'Yeni kilitli kalkış noktan: ' + dest.city + ' (' + dest.code + ')';
      dom['arrival-unlock-text'].hidden = false;
    }

    openModal('modal-arrival');
  }

  function discardActiveFlight() {
    stopFlightLoop();
    releaseWakeLock();
    state.activeFlight = null;
    saveState();
    closeModal('modal-abort');
    setView('home');
    showToast('Uçuş iptal edildi; kalkış noktan değişmedi.', 'warn');
  }

  /* ------------------------------------------------------------------------
     İlk Açılış (Onboarding) & Arama Listeleri
     ------------------------------------------------------------------------ */

  function renderAirportList(container, airports, options) {
    if (!container) return;
    var opts = options || {};
    var origin = getOriginAirport();

    if (!airports || !airports.length) {
      container.innerHTML = '<p class="empty-hint">Sonuç bulunamadı. Farklı bir şehir veya kod dene.</p>';
      return;
    }

    var html = [];
    for (var i = 0; i < airports.length; i += 1) {
      var a = airports[i];
      var cls = 'airport-item';
      if (a.military) cls += ' is-military';
      if (a.closed) cls += ' is-closed';
      if (opts.currentCode && opts.currentCode === a.code) cls += ' is-current';

      var rightHtml = '';
      if (opts.showDistance && origin && a.code !== origin.code) {
        var dKm = FA.haversineKm(origin.lat, origin.lon, a.lat, a.lon);
        var secs = FA.estimateFlightSeconds(dKm);
        rightHtml += '<span class="airport-item-dist">' + escapeHtml(formatDuration(secs, true)) + ' • ' + escapeHtml(formatDistance(dKm)) + '</span>';
      }
      if (a.closed) rightHtml += '<span class="airport-item-tag">TARİHİ</span>';
      else if (a.military) rightHtml += '<span class="airport-item-tag is-mil">ASKERİ</span>';
      else if (discoveredSet.has(a.code)) rightHtml += '<span class="airport-item-tag is-open">AÇIK</span>';

      html.push(
        '<button type="button" class="' + cls + '" data-airport-code="' + escapeHtml(a.code) + '">' +
          '<span class="airport-item-code">' + escapeHtml(a.code) + '</span>' +
          '<span class="airport-item-info">' +
            '<strong>' + escapeHtml(a.city) + '</strong>' +
            '<span>' + escapeHtml(a.name) + ' • ' + escapeHtml(a.country) + '</span>' +
          '</span>' +
          '<span class="airport-item-right">' + rightHtml + '</span>' +
        '</button>'
      );
    }

    container.innerHTML = html.join('');
  }

  function refreshOnboardingList() {
    var q = dom['onboarding-search-input'].value || '';
    var list = FA.search(q, {
      region: onboardingRegion,
      includeClosed: state.settings.showClosed,
      includeMilitary: state.settings.showMilitary,
      onboarding: true,
      limit: 60
    });
    renderAirportList(dom['onboarding-airport-list'], list, { showDistance: false });
  }

  function refreshDestSearchList() {
    var q = dom['dest-search-input'].value || '';
    var origin = getOriginAirport();
    var list = FA.search(q, {
      region: destSearchRegion,
      includeClosed: state.settings.showClosed,
      includeMilitary: state.settings.showMilitary,
      limit: 70
    });
    if (origin) {
      list = list.filter(function (a) { return a.code !== origin.code; });
    }
    renderAirportList(dom['dest-search-list'], list, { showDistance: true });
  }

  function selectInitialHomeAirport(code) {
    var a = FA.getByCode(code);
    if (!a) return;
    state.homeAirportCode = a.code;
    state.homeLocked = true;
    discoveredSet.add(a.code);
    state.discoveredCodes = Array.from(discoveredSet);
    saveState();

    dom['onboarding-screen'].hidden = true;
    setView('home');
    showToast('Başlangıç noktan kilitlendi: ' + a.city + ' (' + a.code + ')', 'success');
  }

  function handleOnboardingGps() {
    if (!navigator.geolocation) {
      showToast('Bu cihazda konum desteği yok', 'error');
      return;
    }
    showToast('Konum alınıyor...', '');
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        var nearest = FA.findNearest(pos.coords.latitude, pos.coords.longitude, {
          includeClosed: false,
          includeMilitary: false
        });
        if (nearest && nearest.airport) {
          if (map) {
            if (gpsMarker) map.removeLayer(gpsMarker);
            gpsMarker = window.L.marker([pos.coords.latitude, pos.coords.longitude], {
              icon: window.L.divIcon({
                className: 'ff-gps-icon',
                html: '<div class="ff-gps-dot"></div>',
                iconSize: [12, 12],
                iconAnchor: [6, 6]
              })
            }).addTo(map);
          }
          dom['onboarding-search-input'].value = nearest.airport.code;
          onboardingRegion = 'ALL';
          syncRegionChips(dom['onboarding-filters'], 'ALL');
          refreshOnboardingList();
          showToast('En yakın meydan: ' + nearest.airport.city + ' (' + nearest.airport.code + ')', 'success');
        }
      },
      function () {
        showToast('Konum alınamadı, listeden seçebilirsin.', 'warn');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }

  function syncRegionChips(container, region) {
    if (!container) return;
    var btns = container.querySelectorAll('[data-region]');
    for (var i = 0; i < btns.length; i += 1) {
      btns[i].classList.toggle('is-selected', btns[i].getAttribute('data-region') === region);
    }
  }

  /* ------------------------------------------------------------------------
     Pasaport, Mühürler, Geçmiş & İstatistikler
     ------------------------------------------------------------------------ */

  function renderLogModal() {
    var visitedCodes = Array.from(discoveredSet);
    dom['stamp-count'].textContent = String(visitedCodes.length);

    if (!visitedCodes.length) {
      dom['passport-stamps'].innerHTML = '<p class="empty-hint">Henüz mühür yok.</p>';
    } else {
      var stamps = [];
      for (var i = 0; i < visitedCodes.length; i += 1) {
        var code = visitedCodes[i];
        var a = FA.getByCode(code);
        if (!a) continue;
        var cls = 'stamp-card';
        if (a.closed) cls += ' is-closed';
        else if (a.military) cls += ' is-military';
        var rot = ((i * 7) % 9) - 4;
        stamps.push(
          '<div class="' + cls + '" style="--stamp-rot:' + rot + 'deg">' +
            '<strong>' + escapeHtml(a.code) + '</strong>' +
            '<span>' + escapeHtml(a.city) + '</span>' +
            '<small>' + (a.closed ? 'Tarihi' : (a.military ? 'Askeri' : escapeHtml(a.country))) + '</small>' +
          '</div>'
        );
      }
      dom['passport-stamps'].innerHTML = stamps.join('');
    }

    var filter = dom['history-filter-select'].value || 'ALL';
    var filtered = state.history.filter(function (h) {
      if (filter === 'completed') return !h.early;
      if (filter === 'early') return Boolean(h.early);
      return true;
    });

    if (!filtered.length) {
      dom['flight-history-list'].innerHTML = '<p class="empty-hint">Henüz uçuş kaydı yok.</p>';
      return;
    }

    var rows = [];
    for (var j = 0; j < filtered.length; j += 1) {
      var item = filtered[j];
      rows.push(
        '<div class="history-item">' +
          '<div class="history-item-top">' +
            '<span class="history-route">' + escapeHtml(item.originCode + ' → ' + item.destCode) + '</span>' +
            '<span class="history-status' + (item.early ? ' is-early' : '') + '">' + (item.early ? 'ERKEN' : 'TAMAM') + '</span>' +
          '</div>' +
          '<div class="history-meta">' +
            '<span>' + escapeHtml(formatShortDate(item.date)) + '</span>' +
            '<span>' + escapeHtml(formatDuration(item.durationSec, false)) + '</span>' +
            '<span>' + escapeHtml(formatDistance(item.distanceKm)) + '</span>' +
            '<span>' + escapeHtml(item.tag || 'Genel') + '</span>' +
          '</div>' +
          (item.note ? '<div class="history-note">' + escapeHtml(item.note) + '</div>' : '') +
        '</div>'
      );
    }
    dom['flight-history-list'].innerHTML = rows.join('');
  }

  function renderStatsModal() {
    var list = state.history;
    var totalFlights = list.length;
    var totalSec = 0;
    var totalDist = 0;
    var completedCount = 0;
    var militaryCount = 0;
    var longestSec = 0;
    var farthestDist = 0;
    var routeCounts = {};
    var hourCounts = {};
    var tagSecs = {};
    var daySet = new Set();
    var daySecs = {};

    for (var i = 0; i < list.length; i += 1) {
      var h = list[i];
      var sec = Number(h.durationSec) || 0;
      var dk = Number(h.distanceKm) || 0;
      totalSec += sec;
      totalDist += dk;
      if (!h.early) completedCount += 1;
      if (h.military) militaryCount += 1;
      if (sec > longestSec) longestSec = sec;
      if (dk > farthestDist) farthestDist = dk;

      var rKey = h.originCode + '→' + h.destCode;
      routeCounts[rKey] = (routeCounts[rKey] || 0) + 1;

      var tKey = h.tag || 'Genel';
      tagSecs[tKey] = (tagSecs[tKey] || 0) + sec;

      var dt = new Date(h.date);
      var hr = dt.getHours();
      hourCounts[hr] = (hourCounts[hr] || 0) + 1;

      var dKey = dayKey(dt);
      daySet.add(dKey);
      daySecs[dKey] = (daySecs[dKey] || 0) + sec;
    }

    // Güncel & en iyi seri
    var curStreak = 0;
    var cursor = new Date();
    if (!daySet.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (daySet.has(dayKey(cursor))) {
      curStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    var sortedDays = Array.from(daySet).sort();
    var bestStreak = 0;
    var run = 0;
    for (var dIdx = 0; dIdx < sortedDays.length; dIdx += 1) {
      if (dIdx === 0) {
        run = 1;
      } else {
        var prev = new Date(sortedDays[dIdx - 1] + 'T12:00:00');
        var cur = new Date(sortedDays[dIdx] + 'T12:00:00');
        var diffDays = Math.round((cur - prev) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      }
      if (run > bestStreak) bestStreak = run;
    }

    dom['stat-flights'].textContent = String(totalFlights);
    dom['stat-hours'].textContent = formatDuration(totalSec, false);
    dom['stat-distance'].textContent = formatDistance(totalDist);
    dom['stat-streak'].textContent = curStreak + ' gün';
    dom['stat-best-streak'].textContent = bestStreak + ' gün';
    dom['stat-avg-min'].textContent = totalFlights ? formatDuration(totalSec / totalFlights, false) : '0 dk';
    dom['stat-completion'].textContent = '%' + (totalFlights ? Math.round((completedCount / totalFlights) * 100) : 0);
    dom['stat-military-visited'].textContent = String(militaryCount);

    var dbStats = FA.getStats();
    var countrySet = new Set();
    var regionSet = new Set();
    discoveredSet.forEach(function (c) {
      var a = FA.getByCode(c);
      if (!a) return;
      if (a.countryCode) countrySet.add(a.countryCode);
      if (a.region && a.region !== 'TR') regionSet.add(a.region);
      else if (a.region === 'TR') regionSet.add('EU');
    });

    var airPct = dbStats.total ? Math.min(100, (discoveredSet.size / dbStats.total) * 100) : 0;
    var cPct = dbStats.countries ? Math.min(100, (countrySet.size / dbStats.countries) * 100) : 0;
    var rPct = Math.min(100, (regionSet.size / 6) * 100);

    dom['explore-percent-badge'].textContent = '%' + (airPct < 1 && airPct > 0 ? airPct.toFixed(1) : Math.round(airPct));
    dom['explore-airports-text'].textContent = discoveredSet.size.toLocaleString('tr-TR') + ' / ' + dbStats.total.toLocaleString('tr-TR');
    dom['explore-airports-bar'].style.width = Math.max(0, airPct).toFixed(1) + '%';
    dom['explore-countries-text'].textContent = countrySet.size + ' / ' + dbStats.countries;
    dom['explore-countries-bar'].style.width = Math.max(0, cPct).toFixed(1) + '%';
    dom['explore-regions-text'].textContent = regionSet.size + ' / 6';
    dom['explore-regions-bar'].style.width = Math.max(0, rPct).toFixed(1) + '%';

    // Rekorlar
    dom['rec-longest-flight'].textContent = longestSec ? formatDuration(longestSec, false) : '--';
    dom['rec-farthest-route'].textContent = farthestDist ? formatDistance(farthestDist) : '--';

    var topRoute = '--';
    var topRouteVal = 0;
    Object.keys(routeCounts).forEach(function (k) {
      if (routeCounts[k] > topRouteVal) {
        topRouteVal = routeCounts[k];
        topRoute = k + ' (' + topRouteVal + ')';
      }
    });
    dom['rec-top-route'].textContent = topRoute;

    var favHour = '--';
    var favHourVal = 0;
    Object.keys(hourCounts).forEach(function (hKey) {
      if (hourCounts[hKey] > favHourVal) {
        favHourVal = hourCounts[hKey];
        favHour = String(hKey).padStart(2, '0') + ':00';
      }
    });
    dom['rec-fav-hour'].textContent = favHour;

    // Aktivite grafiği
    var bars = [];
    var now = new Date();
    if (chartPeriod === '7d') {
      var daysShort = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];
      for (var d = 6; d >= 0; d -= 1) {
        var dayDt = new Date(now);
        dayDt.setDate(now.getDate() - d);
        bars.push({
          label: daysShort[dayDt.getDay()],
          valMin: Math.round((daySecs[dayKey(dayDt)] || 0) / 60)
        });
      }
    } else {
      for (var w = 3; w >= 0; w -= 1) {
        var wSec = 0;
        for (var wd = 0; wd < 7; wd += 1) {
          var wDt = new Date(now);
          wDt.setDate(now.getDate() - (w * 7 + wd));
          wSec += daySecs[dayKey(wDt)] || 0;
        }
        bars.push({ label: 'H' + (4 - w), valMin: Math.round(wSec / 60) });
      }
    }
    var maxBar = Math.max(10, Math.max.apply(null, bars.map(function (b) { return b.valMin; })));
    dom['activity-bar-chart'].innerHTML = bars.map(function (b) {
      var hPct = Math.round((b.valMin / maxBar) * 100);
      return '<div class="bar-col">' +
        '<span class="bar-val">' + (b.valMin > 0 ? b.valMin + 'd' : '') + '</span>' +
        '<div class="bar-track"><div class="bar-fill" style="height:' + hPct + '%"></div></div>' +
        '<span class="bar-label">' + escapeHtml(b.label) + '</span>' +
      '</div>';
    }).join('');

    // Etiket dağılımı
    var tagKeys = Object.keys(tagSecs).sort(function (a, b) { return tagSecs[b] - tagSecs[a]; });
    if (!tagKeys.length) {
      dom['tag-breakdown-list'].innerHTML = '<p class="empty-hint">Veri yok</p>';
    } else {
      var tHtml = [];
      for (var ti = 0; ti < tagKeys.length; ti += 1) {
        var tk = tagKeys[ti];
        var pct = totalSec > 0 ? Math.round((tagSecs[tk] / totalSec) * 100) : 0;
        tHtml.push(
          '<div>' +
            '<div class="breakdown-top"><span>' + escapeHtml(tk) + '</span><strong>' + escapeHtml(formatDuration(tagSecs[tk], true)) + ' (%' + pct + ')</strong></div>' +
            '<div class="breakdown-rail"><div class="breakdown-fill" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }
      dom['tag-breakdown-list'].innerHTML = tHtml.join('');
    }

    // 12 haftalık ısı haritası (84 hücre)
    var hmHtml = [];
    for (var hi = 83; hi >= 0; hi -= 1) {
      var hDt = new Date(now);
      hDt.setDate(now.getDate() - hi);
      var hMin = (daySecs[dayKey(hDt)] || 0) / 60;
      var lvl = 0;
      if (hMin >= 120) lvl = 4;
      else if (hMin >= 60) lvl = 3;
      else if (hMin >= 25) lvl = 2;
      else if (hMin > 0) lvl = 1;
      hmHtml.push('<div class="hm-cell" data-level="' + lvl + '" title="' + escapeHtml(dayKey(hDt) + ': ' + Math.round(hMin) + ' dk') + '"></div>');
    }
    dom['activity-heatmap'].innerHTML = hmHtml.join('');
  }

  /* ------------------------------------------------------------------------
     Ayarlar & Veritabanı Durumu (Temiz Sivil + Askeri + 7 Tarihi)
     ------------------------------------------------------------------------ */

  function updateDbStatusText() {
    var s = FA.getStats();
    var srcLabel = s.source === 'builtin'
      ? 'Yerleşik paket'
      : (s.source === 'ourairports-open' ? 'OurAirports (Temiz)' : 'Özel dosya');
    var line = srcLabel + ' • ' + s.total.toLocaleString('tr-TR') + ' meydan (' +
      s.civil.toLocaleString('tr-TR') + ' sivil, ' +
      s.military.toLocaleString('tr-TR') + ' askeri, ' +
      s.closed + ' tarihi)';
    if (dom['db-status-text']) dom['db-status-text'].textContent = line;
    if (dom['onboarding-db-note']) dom['onboarding-db-note'].textContent = line;
  }

  function syncSettingsUI() {
    dom['setting-map-layer'].value = state.settings.mapLayer;
    dom['setting-camera-mode'].value = state.settings.defaultCameraMode;
    dom['setting-fog-enabled'].checked = Boolean(state.settings.fogEnabled);
    dom['setting-fog-radius'].value = state.settings.fogRadius;
    dom['setting-show-military'].checked = Boolean(state.settings.showMilitary);
    dom['setting-show-closed'].checked = Boolean(state.settings.showClosed);
    dom['setting-chime'].checked = Boolean(state.settings.chimeEnabled);
    dom['setting-wakelock'].checked = Boolean(state.settings.wakeLockEnabled);

    var uBtns = dom['unit-toggle'].querySelectorAll('[data-unit]');
    for (var i = 0; i < uBtns.length; i += 1) {
      uBtns[i].classList.toggle('is-selected', uBtns[i].getAttribute('data-unit') === state.settings.unit);
    }
    updateDbStatusText();
  }

  function resetJourney(wipeDatabase) {
    var msg = wipeDatabase
      ? 'DİKKAT: Tüm uçuş geçmişi, mühürler, kilitli kalkış noktan VE indirilen havalimanı veritabanı silinecek. Devam edilsin mi?'
      : 'Uçuş geçmişin, mühürlerin ve kilitli kalkış noktan sıfırlanacak (havalimanı veritabanı korunur). Devam edilsin mi?';

    if (!window.confirm(msg)) return;

    stopFlightLoop();
    releaseWakeLock();
    stopAmbientSound();

    var preservedSettings = Object.assign({}, state.settings);
    state = createDefaultState();
    if (!wipeDatabase) state.settings = preservedSettings;
    discoveredSet = new Set();
    saveState();

    closeAllModals();

    var finalize = function () {
      syncSettingsUI();
      updateDbStatusText();
      dom['onboarding-screen'].hidden = false;
      onboardingRegion = 'ALL';
      dom['onboarding-search-input'].value = '';
      syncRegionChips(dom['onboarding-filters'], 'ALL');
      refreshOnboardingList();
      showToast(wipeDatabase ? 'Her şey sıfırlandı!' : 'Yolculuk sıfırlandı; yeni başlangıç seçebilirsin.', 'success');
    };

    if (wipeDatabase) {
      FA.resetDatabase().then(function () {
        if ('caches' in window) {
          caches.keys().then(function (keys) {
            keys.forEach(function (k) {
              if (k.indexOf('focus-flight-') === 0) caches.delete(k);
            });
          });
        }
        finalize();
      });
    } else {
      finalize();
    }
  }

  /* ------------------------------------------------------------------------
     Modal Yönetimi
     ------------------------------------------------------------------------ */

  function openModal(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = false;
    if (id === 'modal-log') renderLogModal();
    else if (id === 'modal-stats') renderStatsModal();
    else if (id === 'modal-settings') syncSettingsUI();
    else if (id === 'modal-dest-search') {
      dom['dest-search-input'].value = '';
      refreshDestSearchList();
      setTimeout(function () { dom['dest-search-input'].focus(); }, 60);
    }
  }

  function closeModal(id) {
    var el = $(id);
    if (el) el.hidden = true;
  }

  function closeAllModals() {
    var modals = document.querySelectorAll('.modal-overlay');
    for (var i = 0; i < modals.length; i += 1) {
      modals[i].hidden = true;
    }
  }

  /* ------------------------------------------------------------------------
     Ortam Ses Sentezleyicisi & Havayolu Zili (Web Audio API)
     ------------------------------------------------------------------------ */

  function ensureAudioCtx() {
    if (!audioCtx) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function stopAmbientSound() {
    if (ambientSource) {
      try { ambientSource.stop(); } catch (err) {}
      try { ambientSource.disconnect(); } catch (err) {}
      ambientSource = null;
    }
    if (ambientFilter) {
      try { ambientFilter.disconnect(); } catch (err) {}
      ambientFilter = null;
    }
    if (ambientGain) {
      try { ambientGain.disconnect(); } catch (err) {}
      ambientGain = null;
    }
  }

  function applyAmbientSound() {
    var mode = state.settings.ambientSound || 'off';
    var vol = Math.max(0, Math.min(100, Number(state.settings.ambientVolume) || 0)) / 100;
    syncAudioUI();

    stopAmbientSound();
    if (mode === 'off' || vol <= 0) return;

    var ctx = ensureAudioCtx();
    if (!ctx) return;

    var sampleRate = ctx.sampleRate;
    var length = sampleRate * 3;
    var buffer = ctx.createBuffer(1, length, sampleRate);
    var data = buffer.getChannelData(0);
    var lastOut = 0;

    for (var i = 0; i < length; i += 1) {
      var white = Math.random() * 2 - 1;
      if (mode === 'cabin') {
        lastOut = (lastOut + 0.025 * white) / 1.025;
        data[i] = lastOut * 2.4;
      } else if (mode === 'rain') {
        data[i] = white * 0.4;
      } else {
        lastOut = (lastOut + 0.05 * white) / 1.05;
        data[i] = lastOut * 1.9;
      }
    }

    ambientSource = ctx.createBufferSource();
    ambientSource.buffer = buffer;
    ambientSource.loop = true;

    ambientFilter = ctx.createBiquadFilter();
    if (mode === 'cabin') {
      ambientFilter.type = 'lowpass';
      ambientFilter.frequency.value = 320;
    } else if (mode === 'rain') {
      ambientFilter.type = 'bandpass';
      ambientFilter.frequency.value = 1800;
      ambientFilter.Q.value = 0.65;
    } else {
      ambientFilter.type = 'bandpass';
      ambientFilter.frequency.value = 520;
      ambientFilter.Q.value = 1.1;
    }

    ambientGain = ctx.createGain();
    ambientGain.gain.value = vol * 0.45;

    ambientSource.connect(ambientFilter);
    ambientFilter.connect(ambientGain);
    ambientGain.connect(ctx.destination);
    ambientSource.start();
  }

  function syncAudioUI() {
    var mode = state.settings.ambientSound || 'off';
    var vol = Number(state.settings.ambientVolume) || 0;
    dom['live-volume-slider'].value = String(vol);
    dom['live-volume-slider'].style.setProperty('--slider-pct', vol + '%');
    dom['btn-inflight-audio'].setAttribute('aria-pressed', mode !== 'off' ? 'true' : 'false');

    var btns = dom['live-sound-presets'].querySelectorAll('[data-sound]');
    for (var i = 0; i < btns.length; i += 1) {
      btns[i].classList.toggle('is-selected', btns[i].getAttribute('data-sound') === mode);
    }
  }

  function playChime(type) {
    if (!state.settings.chimeEnabled) return;
    var ctx = ensureAudioCtx();
    if (!ctx) return;

    var notes = type === 'landing' ? [784, 659, 523] : (type === 'descent' ? [659, 523] : [587, 784]);
    var t = ctx.currentTime;
    for (var i = 0; i < notes.length; i += 1) {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t + i * 0.22);
      g.gain.setValueAtTime(0.0001, t + i * 0.22);
      g.gain.exponentialRampToValueAtTime(0.11, t + i * 0.22 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.22 + 0.55);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t + i * 0.22);
      osc.stop(t + i * 0.22 + 0.6);
    }
  }

  /* ------------------------------------------------------------------------
     Wake Lock, Bildirimler & PWA Kurulumu
     ------------------------------------------------------------------------ */

  function requestWakeLock() {
    if (!state.settings.wakeLockEnabled || !('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (sentinel) {
      wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', function () {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      });
    }).catch(function () {});
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      wakeLockSentinel.release().catch(function () {});
      wakeLockSentinel = null;
    }
  }

  function notifyArrival(originCode, destCode, destCity) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return;
    try {
      new Notification('Focus Flight — Güvenli İniş!', {
        body: originCode + ' → ' + destCity + ' (' + destCode + ') uçuşun tamamlandı.',
        icon: './icon.svg'
      });
    } catch (err) {}
  }

  /* ------------------------------------------------------------------------
     Dışa / İçe Aktarma (Geçmiş Yedeği)
     ------------------------------------------------------------------------ */

  function exportHistoryJson() {
    var payload = {
      app: 'Focus Flight',
      version: 3,
      exportedAt: new Date().toISOString(),
      homeAirportCode: state.homeAirportCode,
      discoveredCodes: state.discoveredCodes,
      history: state.history
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'focus-flight-yedek.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Yedek indirildi', 'success');
  }

  function importHistoryFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || '{}'));
        if (Array.isArray(parsed.history)) {
          state.history = parsed.history;
          if (parsed.homeAirportCode && FA.getByCode(parsed.homeAirportCode)) {
            state.homeAirportCode = parsed.homeAirportCode;
            state.homeLocked = true;
          }
          if (Array.isArray(parsed.discoveredCodes)) {
            state.discoveredCodes = parsed.discoveredCodes;
          }
          syncDiscoveredSet();
          saveState();
          renderLogModal();
          showToast('Yedek başarıyla yüklendi', 'success');
        } else {
          showToast('Geçersiz yedek dosyası', 'error');
        }
      } catch (err) {
        showToast('Dosya okunamadı', 'error');
      }
    };
    reader.readAsText(file);
  }

  /* ------------------------------------------------------------------------
     Olay Dinleyicileri
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Ana ekran
    dom['btn-open-log'].addEventListener('click', function () { openModal('modal-log'); });
    dom['btn-open-stats'].addEventListener('click', function () { openModal('modal-stats'); });
    dom['btn-open-settings'].addEventListener('click', function () { openModal('modal-settings'); });
    dom['btn-open-picker'].addEventListener('click', function () { setView('picker'); });

    dom['btn-home-layer'].addEventListener('click', cycleMapLayer);
    dom['btn-inflight-layer'].addEventListener('click', cycleMapLayer);

    var toggleFog = function () {
      state.settings.fogEnabled = !state.settings.fogEnabled;
      saveState();
      dom['btn-home-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      dom['btn-inflight-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      dom['setting-fog-enabled'].checked = state.settings.fogEnabled;
      renderFogOverlay();
      renderAirportDots();
    };
    dom['btn-home-fog'].addEventListener('click', toggleFog);
    dom['btn-inflight-fog'].addEventListener('click', toggleFog);

    // Picker (Varış seçici)
    dom['btn-picker-back'].addEventListener('click', function () { setView('home'); });
    dom['btn-picker-search'].addEventListener('click', function () { openModal('modal-dest-search'); });

    dom['picker-cards'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dest-code]');
      if (!btn) return;
      selectPickerDestination(btn.getAttribute('data-dest-code'), false);
    });

    dom['btn-picker-book'].addEventListener('click', function () {
      var item = findCandidate(pickerSelectedCode);
      if (item) {
        openBoardingModalFor(item.airport);
      } else {
        var direct = FA.getByCode(pickerSelectedCode);
        if (direct) openBoardingModalFor(direct);
      }
    });

    // Biniş kartı
    dom['btn-bp-seat'].addEventListener('click', function () {
      if (!pendingBoarding) return;
      pendingBoarding.seat = nextSeatCode(pendingBoarding.seat);
      dom['bp-seat'].textContent = pendingBoarding.seat;
    });

    dom['bp-tag-selector'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tag]');
      if (!btn || !pendingBoarding) return;
      pendingBoarding.tag = btn.getAttribute('data-tag');
      var all = dom['bp-tag-selector'].querySelectorAll('[data-tag]');
      for (var i = 0; i < all.length; i += 1) {
        all[i].classList.toggle('is-selected', all[i] === btn);
      }
    });

    dom['btn-confirm-takeoff'].addEventListener('click', startFlightFromBoarding);

    // Canlı uçuş kontrolleri
    dom['inflight-handle'].addEventListener('click', function () {
      sheetState = sheetState === 'expanded' ? 'collapsed' : 'expanded';
      dom['inflight-sheet'].setAttribute('data-sheet-state', sheetState);
      dom['inflight-handle'].setAttribute('aria-expanded', sheetState === 'expanded' ? 'true' : 'false');
      if (liveCameraMode !== 'free') centerCameraOnFlight(false);
    });

    dom['btn-mini-expand'].addEventListener('click', function () {
      sheetState = 'expanded';
      dom['inflight-sheet'].setAttribute('data-sheet-state', 'expanded');
      dom['inflight-handle'].setAttribute('aria-expanded', 'true');
      if (liveCameraMode !== 'free') centerCameraOnFlight(false);
    });

    dom['btn-recenter-plane'].addEventListener('click', function () {
      if (liveCameraMode === 'free') liveCameraMode = 'north';
      if (liveZoomPreset === 'fit') liveZoomPreset = 'medium';
      syncCameraControlButtons();
      centerCameraOnFlight(true);
    });

    dom['camera-mode-group'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-camera-mode]');
      if (!btn) return;
      liveCameraMode = btn.getAttribute('data-camera-mode');
      syncCameraControlButtons();
      if (liveCameraMode !== 'free') centerCameraOnFlight(true);
      else setMapRotation(0);
    });

    dom['camera-zoom-group'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-zoom-preset]');
      if (!btn) return;
      liveZoomPreset = btn.getAttribute('data-zoom-preset');
      if (liveCameraMode === 'free' && liveZoomPreset !== 'fit') {
        liveCameraMode = 'north';
      }
      syncCameraControlButtons();
      centerCameraOnFlight(true);
    });

    dom['btn-inflight-audio'].addEventListener('click', function () {
      state.settings.ambientSound = state.settings.ambientSound === 'off' ? 'cabin' : 'off';
      saveState();
      applyAmbientSound();
    });

    dom['live-sound-presets'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-sound]');
      if (!btn) return;
      state.settings.ambientSound = btn.getAttribute('data-sound');
      saveState();
      applyAmbientSound();
    });

    dom['live-volume-slider'].addEventListener('input', function () {
      var v = Number(dom['live-volume-slider'].value) || 0;
      state.settings.ambientVolume = v;
      dom['live-volume-slider'].style.setProperty('--slider-pct', v + '%');
      if (ambientGain) ambientGain.gain.value = (v / 100) * 0.45;
      saveState();
    });

    dom['btn-pause-flight'].addEventListener('click', togglePauseFlight);
    dom['btn-abort-flight'].addEventListener('click', function () { openModal('modal-abort'); });

    // Abort modal
    dom['btn-abort-resume'].addEventListener('click', function () { closeModal('modal-abort'); });
    dom['btn-abort-save'].addEventListener('click', function () {
      closeModal('modal-abort');
      completeActiveFlight(true);
    });
    dom['btn-abort-discard'].addEventListener('click', discardActiveFlight);

    // İniş modalı
    dom['btn-arrival-close'].addEventListener('click', function () {
      if (lastArrivalRecord) {
        lastArrivalRecord.note = (dom['arrival-note'].value || '').trim();
        saveState();
        lastArrivalRecord = null;
      }
      closeModal('modal-arrival');
      setView('home');
    });

    // Onboarding
    dom['onboarding-search-input'].addEventListener('input', refreshOnboardingList);
    dom['btn-onboarding-gps'].addEventListener('click', handleOnboardingGps);
    dom['onboarding-filters'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-region]');
      if (!btn) return;
      onboardingRegion = btn.getAttribute('data-region');
      syncRegionChips(dom['onboarding-filters'], onboardingRegion);
      refreshOnboardingList();
    });
    dom['onboarding-airport-list'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-airport-code]');
      if (!btn) return;
      selectInitialHomeAirport(btn.getAttribute('data-airport-code'));
    });

    // Varış arama modalı
    dom['dest-search-input'].addEventListener('input', refreshDestSearchList);
    dom['dest-region-filters'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-region]');
      if (!btn) return;
      destSearchRegion = btn.getAttribute('data-region');
      syncRegionChips(dom['dest-region-filters'], destSearchRegion);
      refreshDestSearchList();
    });
    dom['dest-search-list'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-airport-code]');
      if (!btn) return;
      var code = btn.getAttribute('data-airport-code');
      var airport = FA.getByCode(code);
      var origin = getOriginAirport();
      if (!airport || !origin) return;

      closeModal('modal-dest-search');

      var distKm = FA.haversineKm(origin.lat, origin.lon, airport.lat, airport.lon);
      var secs = FA.estimateFlightSeconds(distKm);
      var item = {
        airport: airport,
        distanceKm: distKm,
        seconds: secs,
        minutes: secs / 60,
        diff: 0,
        sortScore: 0
      };

      // Seçili meydanı kart listesinin başına ekle ve gerçek süresini (sn dahil) koru
      pickerCandidates = pickerCandidates.filter(function (x) { return x.airport.code !== code; });
      pickerCandidates.unshift(item);
      pickerSelectedCode = code;
      state.dialMinutes = Math.max(5, Math.min(720, Math.round(item.minutes)));
      pickerDialPos = minutesToDialPos(state.dialMinutes);
      saveState();

      if (currentView !== 'picker') {
        setView('picker');
      } else {
        renderDialSvg();
        renderPickerCards();
        renderPickerMapOverlays(true);
        syncPickerBookButton();
      }
    });

    // Pasaport / Geçmiş
    dom['log-subtabs'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-log-sub]');
      if (!btn) return;
      var sub = btn.getAttribute('data-log-sub');
      var all = dom['log-subtabs'].querySelectorAll('[data-log-sub]');
      for (var i = 0; i < all.length; i += 1) {
        all[i].classList.toggle('is-selected', all[i] === btn);
      }
      dom['log-panel-stamps'].hidden = sub !== 'stamps';
      dom['log-panel-history'].hidden = sub !== 'history';
    });
    dom['history-filter-select'].addEventListener('change', renderLogModal);
    dom['btn-export-log'].addEventListener('click', exportHistoryJson);
    dom['btn-import-log'].addEventListener('click', function () { dom['import-file-input'].click(); });
    dom['import-file-input'].addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        importHistoryFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    // İstatistikler
    dom['chart-period-toggle'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-period]');
      if (!btn) return;
      chartPeriod = btn.getAttribute('data-period');
      var all = dom['chart-period-toggle'].querySelectorAll('[data-period]');
      for (var i = 0; i < all.length; i += 1) {
        all[i].classList.toggle('is-selected', all[i] === btn);
      }
      renderStatsModal();
    });

    // Ayarlar
    dom['setting-map-layer'].addEventListener('change', function () {
      applyMapLayer(dom['setting-map-layer'].value, true);
    });
    dom['setting-camera-mode'].addEventListener('change', function () {
      state.settings.defaultCameraMode = dom['setting-camera-mode'].value;
      liveCameraMode = state.settings.defaultCameraMode;
      saveState();
      syncCameraControlButtons();
    });
    dom['unit-toggle'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-unit]');
      if (!btn) return;
      state.settings.unit = btn.getAttribute('data-unit');
      saveState();
      syncSettingsUI();
      if (currentView === 'picker') {
        renderDialSvg();
        renderPickerCards();
      } else if (currentView === 'inflight') {
        dom['tel-speed'].textContent = formatSpeed();
        updateFlightUI();
      }
    });
    dom['setting-fog-enabled'].addEventListener('change', function () {
      state.settings.fogEnabled = dom['setting-fog-enabled'].checked;
      saveState();
      dom['btn-home-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      dom['btn-inflight-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      renderFogOverlay();
      renderAirportDots();
    });
    dom['setting-fog-radius'].addEventListener('change', function () {
      state.settings.fogRadius = dom['setting-fog-radius'].value;
      saveState();
      renderFogOverlay();
    });
    dom['setting-show-military'].addEventListener('change', function () {
      state.settings.showMilitary = dom['setting-show-military'].checked;
      saveState();
      renderAirportDots();
      if (currentView === 'picker') refreshPickerCandidates(false);
    });
    dom['setting-show-closed'].addEventListener('change', function () {
      state.settings.showClosed = dom['setting-show-closed'].checked;
      saveState();
      renderAirportDots();
      if (currentView === 'picker') refreshPickerCandidates(false);
    });
    dom['setting-chime'].addEventListener('change', function () {
      state.settings.chimeEnabled = dom['setting-chime'].checked;
      saveState();
    });
    dom['setting-wakelock'].addEventListener('change', function () {
      state.settings.wakeLockEnabled = dom['setting-wakelock'].checked;
      saveState();
      if (state.settings.wakeLockEnabled && state.activeFlight) requestWakeLock();
      else releaseWakeLock();
    });

    dom['btn-load-full-db'].addEventListener('click', function () {
      var btn = dom['btn-load-full-db'];
      btn.disabled = true;
      btn.textContent = 'İndiriliyor...';
      FA.downloadFullDatabase(function (msg) {
        dom['db-status-text'].textContent = msg;
      }).then(function (stats) {
        updateDbStatusText();
        renderAirportDots();
        if (currentView === 'picker') refreshPickerCandidates(false);
        showToast(stats.total.toLocaleString('tr-TR') + ' temiz meydan yüklendi!', 'success');
      }).catch(function (err) {
        updateDbStatusText();
        showToast(err && err.message ? err.message : 'Güncelleme başarısız', 'error');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = 'Güncelle';
      });
    });

    dom['btn-import-airport-db'].addEventListener('click', function () {
      dom['airport-db-file-input'].click();
    });
    dom['airport-db-file-input'].addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        FA.importFromText(String(reader.result || ''), file.name)
          .then(function (stats) {
            updateDbStatusText();
            renderAirportDots();
            showToast(stats.total.toLocaleString('tr-TR') + ' meydan içe aktarıldı!', 'success');
          })
          .catch(function (err) {
            showToast(err && err.message ? err.message : 'Dosya okunamadı', 'error');
          });
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    dom['btn-enable-notif'].addEventListener('click', function () {
      if (!('Notification' in window)) {
        showToast('Bu tarayıcı bildirim desteklemiyor.', 'warn');
        return;
      }
      Notification.requestPermission().then(function (perm) {
        if (perm === 'granted') showToast('Bildirim izni verildi!', 'success');
        else showToast('Bildirim izni reddedildi.', 'warn');
      });
    });

    dom['btn-install-pwa'].addEventListener('click', function () {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(function () {
          deferredInstallPrompt = null;
        });
      } else {
        showToast('iOS: Paylaş → Ana Ekrana Ekle kullanabilirsin.', '');
      }
    });

    dom['btn-reset-cache'].addEventListener('click', function () {
      showToast('Önbellek yenileniyor...', '');
      var cleanup = function () {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then(function (regs) {
            return Promise.all(regs.map(function (r) { return r.unregister(); }));
          }).finally(function () {
            window.location.reload();
          });
        } else {
          window.location.reload();
        }
      };
      if ('caches' in window) {
        caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return caches.delete(k); }));
        }).finally(cleanup);
      } else {
        cleanup();
      }
    });

    dom['btn-reset-journey'].addEventListener('click', function () { resetJourney(false); });
    dom['btn-reset-all'].addEventListener('click', function () { resetJourney(true); });

    // Modal kapatma düğmeleri ve arka plan tıklaması
    var closeBtns = document.querySelectorAll('[data-close-modal]');
    for (var i = 0; i < closeBtns.length; i += 1) {
      closeBtns[i].addEventListener('click', function () {
        closeModal(this.getAttribute('data-close-modal'));
      });
    }
    var overlays = document.querySelectorAll('.modal-overlay');
    for (var j = 0; j < overlays.length; j += 1) {
      overlays[j].addEventListener('click', function (e) {
        if (e.target === this && this.id !== 'modal-abort' && this.id !== 'modal-arrival') {
          this.hidden = true;
        }
      });
    }

    // Kadran dokunmatik / mouse / tekerlek
    initDialInteractions();

    // Havalimanı veritabanı güncellendiğinde yenile
    window.addEventListener('ff:airports-updated', function () {
      updateDbStatusText();
      if (!dom['onboarding-screen'].hidden) refreshOnboardingList();
      if (currentView === 'picker') refreshPickerCandidates(false);
      renderAirportDots();
    });

    // PWA yükleme istemi
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (dom['install-hint']) dom['install-hint'].textContent = 'Yüklemeye hazır';
    });

    // Görünürlük & Wake Lock
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        if (state.activeFlight && !state.activeFlight.paused) {
          requestWakeLock();
          updateFlightUI();
        }
      }
    });

    window.addEventListener('resize', updateViewportHeight);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateViewportHeight);
    }
  }

  /* ------------------------------------------------------------------------
     Başlatma
     ------------------------------------------------------------------------ */

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  function boot() {
    cacheDom();
    loadState();
    updateViewportHeight();
    initMap();
    bindEvents();
    syncSettingsUI();
    updateDbStatusText();
    registerServiceWorker();

    FA.ready.then(function () {
      updateDbStatusText();
      if (state.activeFlight && FA.getByCode(state.activeFlight.originCode) && FA.getByCode(state.activeFlight.destCode)) {
        setView('inflight');
        startFlightLoop();
        if (!state.activeFlight.paused) requestWakeLock();
      } else if (state.homeAirportCode && FA.getByCode(state.homeAirportCode)) {
        state.activeFlight = null;
        setView('home');
      } else {
        state.homeAirportCode = null;
        state.homeLocked = false;
        dom['onboarding-screen'].hidden = false;
        refreshOnboardingList();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
