/* ==========================================================================
   Odak Uçuşu PWA v4 — Ana Uygulama Motoru (app.js)
   - Sabit hız: 500 km/sa (minimum süre yok, saniye hassasiyeti)
   - Zoom kademeleri (+3): Çok Yakın 14 / Yakın 12 / Orta 10 / Geniş 8
   - Akıcı harita & siyah-karesiz Uçak Yönü modu (invalidateSize tek sefer)
   - Parmakla sürüklenebilir alt panel + Tam ekran Mola katmanı
   - Kabin koltuk seçici, özel odak etiketleri, yırtılabilir barkodlu biniş
     kartı ve kalkış geçiş perdesi
   - v3 verileri kayıpsız olarak v4'e otomatik aktarılır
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

  var STORAGE_KEY = 'focus-flight-state-v4';
  var MIGRATE_FROM_KEY = 'focus-flight-state-v3';
  var LEGACY_KEYS = ['focus-flight-state-v2', 'focus-flight-state-v1'];

  // Sabit ortalama uçuş hızı (airports.js değiştirilmeden doğrudan buradan yönetilir)
  var CRUISE_SPEED_KMH = 500;
  var KM_TO_MI = 0.621371;
  var DEFAULT_CRUISE_ALT_FT = 35000;

  // Tüm yakınlaştırma kademeleri eşit oranda +3 artırıldı
  var ZOOM_PRESETS = {
    ultra: 14,
    close: 12,
    medium: 10,
    wide: 8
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

  var DEFAULT_TAGS = [
    { name: 'Derin Çalışma', color: '#38bdf8', builtin: true },
    { name: 'Ders', color: '#f59e0b', builtin: true },
    { name: 'Kodlama', color: '#34d399', builtin: true },
    { name: 'Okuma', color: '#60a5fa', builtin: true },
    { name: 'Tasarım', color: '#fb7185', builtin: true }
  ];

  var CUSTOM_TAG_PALETTE = ['#2dd4bf', '#fbbf24', '#38bdf8', '#fb7185', '#4ade80', '#f97316', '#93c5fd'];

  // Kadran ölçeği: etiketlerin çakışmaması için geniş yay aralığı
  var DIAL_POS_MIN = 0;
  var DIAL_POS_MID = 115;
  var DIAL_POS_MAX = 235;
  var DIAL_DEG_PER_POS = 0.84;
  var DIAL_RADIUS = 410;
  var DIAL_CX = 210;
  var DIAL_CY = 422;

  /* ------------------------------------------------------------------------
     Uygulama Durumu
     ------------------------------------------------------------------------ */

  function cloneDefaultTags() {
    return DEFAULT_TAGS.map(function (t) {
      return { name: t.name, color: t.color, builtin: true };
    });
  }

  function createDefaultState() {
    return {
      homeAirportCode: null,
      homeLocked: false,
      discoveredCodes: [],
      history: [],
      activeFlight: null,
      dialMinutes: 30,
      selectedTag: 'Derin Çalışma',
      selectedSeat: '1A',
      customTags: cloneDefaultTags(),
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
  var cabinOccupiedSet = new Set();
  var lastArrivalRecord = null;
  var onboardingRegion = 'ALL';
  var destSearchRegion = 'ALL';
  var chartPeriod = '7d';

  // Kalkış geçişi & koçan yırtma kontrolü
  var takeoffTimer = null;
  var flightLaunchLock = false;
  var stubDragging = false;
  var stubStartY = 0;
  var stubLastY = 0;
  var stubStartTime = 0;
  var stubTorn = false;

  // Canlı kamera & performans bayrakları
  var liveCameraMode = 'north';
  var liveZoomPreset = 'medium';
  var sheetState = 'expanded';
  var lastFlightTickId = null;
  var isProgrammaticMove = false;
  var layerChipTimer = null;
  var lastHeadingModeState = false;
  var lastRenderedRot = 0;
  var lastTimerSecond = -1;
  var lastRouteFraction = -1;
  var lastFogDrawMs = 0;
  var fogRafPending = false;

  // Alt panel parmak sürükleme durumu
  var sheetDragging = false;
  var sheetStartY = 0;
  var sheetCurrentDy = 0;
  var sheetStartTime = 0;
  var sheetDragMoved = false;

  // Kadran sürükleme durumu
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
      'mini-title', 'mini-sub', 'btn-mini-expand', 'inflight-body', 'inflight-drag-zone',
      'live-timer', 'live-phase', 'live-callsign', 'live-seat', 'live-tag', 'live-eta',
      'live-origin-code', 'live-origin-city', 'live-progress-fill', 'live-progress-plane',
      'live-elapsed', 'live-percent', 'live-dest-code', 'live-dest-city',
      'tel-dist-rem', 'tel-altitude', 'tel-speed', 'tel-heading',
      'btn-recenter-plane', 'camera-mode-group', 'camera-zoom-group',
      'live-volume-slider', 'live-sound-presets',
      'btn-pause-flight', 'pause-btn-label', 'btn-abort-flight',
      'pause-overlay', 'pause-route', 'btn-pause-peek', 'pause-timer', 'pause-dist',
      'btn-pause-stop', 'btn-pause-resume',
      'takeoff-screen', 'takeoff-route', 'takeoff-sub', 'takeoff-progress-fill', 'btn-takeoff-now',
      'onboarding-screen', 'onboarding-search-input', 'btn-onboarding-gps',
      'onboarding-filters', 'onboarding-airport-list', 'onboarding-db-note',
      'modal-cabin', 'btn-cabin-back', 'cabin-seat-class', 'cabin-seat-code',
      'cabin-origin-code', 'cabin-origin-city', 'cabin-duration',
      'cabin-dest-code', 'cabin-dest-city', 'cabin-seat-map',
      'btn-open-session-type', 'cabin-tag-dot', 'cabin-tag-label', 'btn-cabin-checkin',
      'session-type-sheet', 'btn-close-session-type', 'session-type-seat-meta',
      'session-type-list', 'btn-toggle-add-tag', 'add-tag-form', 'new-tag-input',
      'btn-save-new-tag', 'btn-session-type-done',
      'modal-boarding', 'btn-bp-back', 'bp-ticket-shell', 'bp-main-card',
      'bp-origin-code', 'bp-origin-city', 'bp-duration', 'bp-dest-code', 'bp-dest-city',
      'bp-special-badges', 'bp-new-badge', 'bp-military-badge', 'bp-closed-badge',
      'bp-callsign', 'bp-class', 'bp-distance', 'bp-gate', 'bp-terminal',
      'btn-bp-seat', 'bp-seat', 'btn-bp-tag', 'bp-tag-label',
      'bp-stub', 'bp-stub-route', 'bp-stub-callsign', 'bp-stub-date',
      'bp-stub-class', 'bp-stub-gate', 'bp-stub-seat', 'bp-barcode',
      'bp-tear-hint', 'btn-confirm-takeoff',
      'modal-dest-search', 'dest-search-input', 'dest-region-filters', 'dest-search-list',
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
    }, 2600);
  }

  /* ------------------------------------------------------------------------
     Matematik, Hız (500 km/sa), Süre & Deterministik Yardımcılar
     ------------------------------------------------------------------------ */

  function estimateFlightSeconds(distKm) {
    var d = Math.max(0, Number(distKm) || 0);
    if (d <= 0) return 1;
    return Math.max(1, Math.round((d / CRUISE_SPEED_KMH) * 3600));
  }

  function hashString(str) {
    var h = 2166136261;
    var s = String(str || '');
    for (var i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getSeatClass(seatCode) {
    var rowNum = parseInt(String(seatCode || '1A'), 10);
    return (rowNum >= 1 && rowNum <= 3) ? 'Business' : 'Ekonomi';
  }

  function findTagObj(name) {
    var list = state.customTags || DEFAULT_TAGS;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].name === name) return list[i];
    }
    return list[0] || DEFAULT_TAGS[0];
  }

  function ensureTagsValid() {
    if (!Array.isArray(state.customTags) || !state.customTags.length) {
      state.customTags = cloneDefaultTags();
    }
    var found = state.customTags.some(function (t) { return t && t.name === state.selectedTag; });
    if (!found) {
      state.selectedTag = state.customTags[0].name;
    }
  }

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
    if (s === 0 || m >= 10) return m + ' dk';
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
      return Math.round(CRUISE_SPEED_KMH * KM_TO_MI) + ' mph';
    }
    return CRUISE_SPEED_KMH + ' km/sa';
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
    return 'OU-' + (100 + Math.floor(Math.random() * 899));
  }

  function generateGate() {
    var letters = 'ABCDE';
    return letters.charAt(Math.floor(Math.random() * letters.length)) + (1 + Math.floor(Math.random() * 18));
  }

  function generateTerminal() {
    return 'T' + (1 + Math.floor(Math.random() * 3));
  }

  /* ------------------------------------------------------------------------
     Durum Kayıt / Yükleme & v3 -> v4 Kayıpsız Geçiş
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
      if (!raw) {
        raw = localStorage.getItem(MIGRATE_FROM_KEY);
      }
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          var base = createDefaultState();
          state = Object.assign({}, base, parsed);
          state.settings = Object.assign({}, base.settings, parsed.settings || {});
          if (!Array.isArray(state.history)) state.history = [];
          if (!Array.isArray(state.discoveredCodes)) state.discoveredCodes = [];
          if (!Array.isArray(state.customTags) || !state.customTags.length) {
            state.customTags = cloneDefaultTags();
          }
        }
      }
      for (var k = 0; k < LEGACY_KEYS.length; k += 1) {
        if (localStorage.getItem(LEGACY_KEYS[k])) {
          localStorage.removeItem(LEGACY_KEYS[k]);
        }
      }
    } catch (err) {
      state = createDefaultState();
    }
    ensureTagsValid();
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
        scheduleFogRender(true);
      }, 80);
    } else if (usingFallbackMap) {
      renderFallbackMap();
    }
  }

  /* ------------------------------------------------------------------------
     Harita Kurulumu, Katmanlar & Siyah-Karesiz Dönüş Motoru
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
      zoom: 6,
      minZoom: 2,
      maxZoom: 18,
      zoomSnap: 1,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
      preferCanvas: true,
      fadeAnimation: true,
      zoomAnimation: true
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
        scheduleFogRender(true);
      }, 90);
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
    scheduleFogRender(true);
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
        keepBuffer: 6,
        updateWhenIdle: false,
        updateWhenZooming: false,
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

  // KRİTİK FPS DÜZELTMESİ: invalidateSize() yalnızca mod değiştiğinde 1 kez çalışır!
  function setMapRotation(deg) {
    var target = Number(deg) || 0;
    var diff = ((target - currentMapRotation + 540) % 360) - 180;
    currentMapRotation += diff;

    var isHeading = (currentView === 'inflight' && liveCameraMode === 'heading');
    var modeChanged = (isHeading !== lastHeadingModeState);
    var rotChanged = Math.abs(currentMapRotation - lastRenderedRot) > 0.25;

    if (modeChanged) {
      lastHeadingModeState = isHeading;
      dom['map-rotator'].classList.toggle('is-heading-mode', isHeading);
    }

    if (modeChanged || rotChanged) {
      lastRenderedRot = currentMapRotation;
      dom['map-rotator'].style.setProperty('--map-rot', currentMapRotation.toFixed(2) + 'deg');
      dom['map-stage'].style.setProperty('--label-counter-rot', (-currentMapRotation).toFixed(2) + 'deg');

      if (dom['hud-compass'] && dom['hud-compass-needle']) {
        var showCompass = isHeading && Math.abs(currentMapRotation % 360) > 1;
        dom['hud-compass'].hidden = !showCompass;
        dom['hud-compass-needle'].style.transform = 'rotate(' + currentMapRotation.toFixed(1) + 'deg)';
      }
    }

    if (modeChanged && map) {
      requestAnimationFrame(function () {
        if (!map) return;
        map.invalidateSize({ animate: false });
        resizeFogCanvas();
        scheduleFogRender(true);
      });
    }
  }

  /* ------------------------------------------------------------------------
     Keşif Sisi (Fog of War) Canvas Katmanı — rAF Seyreltmeli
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

  function scheduleFogRender(force) {
    if (!state.settings.fogEnabled || !map || usingFallbackMap) {
      if (dom['fog-canvas']) dom['fog-canvas'].classList.add('is-hidden');
      return;
    }
    var now = Date.now();
    if (!force && (now - lastFogDrawMs < 130 || fogRafPending)) return;
    fogRafPending = true;
    requestAnimationFrame(function () {
      fogRafPending = false;
      lastFogDrawMs = Date.now();
      renderFogOverlay();
    });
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
    if (Math.abs(currentMapRotation % 360) < 0.05 && !lastHeadingModeState) {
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

    var alpha = currentView === 'picker' ? 0.42 : 0.62;
    ctx.fillStyle = 'rgba(4, 9, 20, ' + alpha + ')';
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'destination-out';

    var baseKm = FOG_BASE_KM[state.settings.fogRadius] || 190;
    var origin = getOriginAirport();
    if (origin) {
      var oPt = latLonToStagePx(origin.lat, origin.lon);
      drawSoftHole(ctx, oPt.x, oPt.y, Math.max(46, kmToPixelsAt(origin.lat, baseKm)));
    }

    if (currentView === 'picker' && origin) {
      var pPt = latLonToStagePx(origin.lat, origin.lon);
      var dialKm = (state.dialMinutes / 60) * CRUISE_SPEED_KMH;
      drawSoftHole(ctx, pPt.x, pPt.y, kmToPixelsAt(origin.lat, dialKm * 1.18));
    }

    var codes = state.discoveredCodes || [];
    for (var i = 0; i < codes.length; i += 1) {
      var a = FA.getByCode(codes[i]);
      if (!a) continue;
      var pt = latLonToStagePx(a.lat, a.lon);
      if (pt.x < -300 || pt.x > w + 300 || pt.y < -300 || pt.y > h + 300) continue;
      drawSoftHole(ctx, pt.x, pt.y, Math.max(30, kmToPixelsAt(a.lat, 200)));
    }

    var maxRoutes = Math.min(state.history.length, 50);
    for (var r = 0; r < maxRoutes; r += 1) {
      var hItem = state.history[r];
      var o = FA.getByCode(hItem.originCode);
      var d = FA.getByCode(hItem.destCode);
      if (!o || !d) continue;
      var segs = FA.sampleRoutePoints(o.lat, o.lon, d.lat, d.lon, 8);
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

    if (state.activeFlight) {
      var prog = getActiveFlightProgress();
      if (prog) {
        var planePt = latLonToStagePx(prog.lat, prog.lon);
        drawSoftHole(ctx, planePt.x, planePt.y, Math.max(66, kmToPixelsAt(prog.lat, 260)));
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Çevrimdışı Yedek Canvas Haritası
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
     Harita Üzerindeki Havalimanı Noktaları
     ------------------------------------------------------------------------ */

  function renderAirportDots() {
    if (!map || !airportLayerGroup) return;
    airportLayerGroup.clearLayers();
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
        maxPoints: 95,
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
      window.L.marker([a.lat, a.lon], { icon: icon, interactive: false }).addTo(airportLayerGroup);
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

    if (viewName !== 'inflight') {
      dom['pause-overlay'].hidden = true;
      setMapRotation(0);
    }

    if (homeOverlayGroup) homeOverlayGroup.clearLayers();
    if (pickerOverlayGroup) pickerOverlayGroup.clearLayers();
    if (flightOverlayGroup) flightOverlayGroup.clearLayers();
    pickerPillMarkers.clear();
    pickerRadiusCircle = null;
    pickerRouteLine = null;
    flightTrailLine = null;
    flightRemLine = null;
    flightPlaneMarker = null;

    if (viewName === 'home') {
      renderHomeView();
    } else if (viewName === 'picker') {
      openPickerView();
    } else if (viewName === 'inflight') {
      renderInflightStatic();
    }

    renderAirportDots();
    scheduleFogRender(true);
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
      map.setView([origin.lat, origin.lon], 5, { animate: true, duration: 0.6 });
      setTimeout(function () { isProgrammaticMove = false; }, 650);
    }
  }

  /* ------------------------------------------------------------------------
     Varış Seçici (Kavisli Zaman Kadranı — 500 km/sa, Etiketler Çakışmaz)
     ------------------------------------------------------------------------ */

  function dialPosToMinutes(pos) {
    var p = Math.max(DIAL_POS_MIN, Math.min(DIAL_POS_MAX, pos));
    if (p <= DIAL_POS_MID) return Math.round(5 + p);
    return Math.round(120 + (p - DIAL_POS_MID) * 5);
  }

  function minutesToDialPos(min) {
    var m = Math.max(5, Math.min(720, Number(min) || 30));
    if (m <= 120) return m - 5;
    return DIAL_POS_MID + (m - 120) / 5;
  }

  function renderDialSvg() {
    var svg = dom['picker-dial-svg'];
    if (!svg) return;

    var visibleHalfDeg = 28;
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
        if (mins % 10 === 0) {
          isMajor = true;
          labelText = formatDialTickLabel(mins);
        } else if (mins % 5 === 0) {
          isMajor = (mins === 5);
          isMid = (mins !== 5);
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
      var outerR = DIAL_RADIUS - 24;
      var len = isMajor ? 18 : (isMid ? 12 : 7);
      var innerR = outerR - len;

      var x1 = DIAL_CX + outerR * sin;
      var y1 = DIAL_CY - outerR * cos;
      var x2 = DIAL_CX + innerR * sin;
      var y2 = DIAL_CY - innerR * cos;

      var fade = Math.max(0.14, 1 - Math.abs(angleDeg) / (visibleHalfDeg * 1.04));
      var stroke = isCurrent ? '#0284c7' : (isMajor ? '#334155' : '#94a3b8');
      var strokeW = isCurrent ? 2.5 : (isMajor ? 1.8 : 1.1);

      parts.push(
        '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) +
        '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
        '" stroke="' + stroke + '" stroke-width="' + strokeW +
        '" stroke-linecap="round" opacity="' + fade.toFixed(2) + '" />'
      );

      if (labelText && Math.abs(angleDeg) > 4.2) {
        var labelR = DIAL_RADIUS - 6;
        var lx = DIAL_CX + labelR * sin;
        var ly = DIAL_CY - labelR * cos;
        parts.push(
          '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) +
          '" text-anchor="middle" dominant-baseline="middle"' +
          ' font-size="11" font-weight="700" fill="#475569"' +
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
    dom['picker-dial-sub'].textContent = CRUISE_SPEED_KMH + ' km/sa ortalama • ~' +
      formatDistance((currentMin / 60) * CRUISE_SPEED_KMH);
  }

  function findCandidatesByDuration(origin, targetMinutes, opts) {
    var all = FA.getAll();
    var target = Math.max(5, Math.min(720, Number(targetMinutes) || 30));
    var includeClosed = opts.includeClosed !== false;
    var includeMilitary = opts.includeMilitary !== false;
    var limit = opts.limit || 18;
    var maxTolerance = Math.max(4, target * 0.28);
    var list = [];

    for (var i = 0; i < all.length; i += 1) {
      var a = all[i];
      if (!a || a.code === origin.code) continue;
      if (a.closed && !includeClosed) continue;
      if (a.military && !includeMilitary) continue;

      var distKm = FA.haversineKm(origin.lat, origin.lon, a.lat, a.lon);
      if (!distKm || distKm < 0.5) continue;
      var secs = estimateFlightSeconds(distKm);
      var mins = secs / 60;
      var diff = Math.abs(mins - target);
      if (diff > maxTolerance) continue;

      var penalty = (a.military ? 1.4 : 0) + (a.closed ? 1.8 : 0);
      list.push({
        airport: a,
        distanceKm: distKm,
        seconds: secs,
        minutes: mins,
        diff: diff,
        sortScore: diff + penalty
      });
    }

    list.sort(function (x, y) { return x.sortScore - y.sortScore; });

    if (!list.length) {
      for (var j = 0; j < all.length; j += 1) {
        var b = all[j];
        if (!b || b.code === origin.code) continue;
        if (b.closed && !includeClosed) continue;
        if (b.military && !includeMilitary) continue;
        var dk = FA.haversineKm(origin.lat, origin.lon, b.lat, b.lon);
        if (!dk || dk < 0.5) continue;
        var sc = estimateFlightSeconds(dk);
        var mn = sc / 60;
        var df = Math.abs(mn - target);
        list.push({
          airport: b,
          distanceKm: dk,
          seconds: sc,
          minutes: mn,
          diff: df,
          sortScore: df
        });
      }
      list.sort(function (x, y) { return x.sortScore - y.sortScore; });
    }

    return { items: list.slice(0, limit) };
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

    var res = findCandidatesByDuration(origin, state.dialMinutes, {
      includeClosed: state.settings.showClosed,
      includeMilitary: state.settings.showMilitary,
      limit: 18
    });

    pickerCandidates = res.items || [];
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
    var dialKm = (dialPosToMinutes(pickerDialPos) / 60) * CRUISE_SPEED_KMH;
    pickerRadiusCircle.setRadius(Math.max(500, dialKm * 1000));
    scheduleFogRender(false);
  }

  function renderPickerMapOverlays(shouldFit) {
    var origin = getOriginAirport();
    if (!map || !pickerOverlayGroup || !origin) return;

    pickerOverlayGroup.clearLayers();
    pickerPillMarkers.clear();

    var dialKm = (state.dialMinutes / 60) * CRUISE_SPEED_KMH;
    var radiusMeters = Math.max(500, dialKm * 1000);

    pickerRadiusCircle = window.L.circle([origin.lat, origin.lon], {
      radius: radiusMeters,
      color: 'rgba(125, 211, 252, 0.55)',
      weight: 1.5,
      fillColor: '#38bdf8',
      fillOpacity: 0.1,
      interactive: false
    }).addTo(pickerOverlayGroup);

    var selectedItem = findCandidate(pickerSelectedCode);
    if (selectedItem) {
      var linePts = FA.sampleRoutePoints(origin.lat, origin.lon, selectedItem.airport.lat, selectedItem.airport.lon, 30);
      pickerRouteLine = window.L.polyline(linePts, {
        color: '#f8fafc',
        weight: 2.5,
        opacity: 0.92,
        interactive: false
      }).addTo(pickerOverlayGroup);
    }

    var oIcon = window.L.divIcon({
      className: 'ff-picker-origin-icon',
      html: '<div class="ff-picker-origin-dot"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    window.L.marker([origin.lat, origin.lon], { icon: oIcon, interactive: false, zIndexOffset: 500 }).addTo(pickerOverlayGroup);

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
        maxZoom: 13,
        animate: true,
        duration: 0.45
      });
      setTimeout(function () { isProgrammaticMove = false; }, 500);
    }

    scheduleFogRender(true);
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
      var nextPos = Math.max(DIAL_POS_MIN, Math.min(DIAL_POS_MAX, dialStartPos - dx / 7.5));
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
     Kabin Koltuk Seçimi & Özel Odak Etiketi Alt Paneli
     ------------------------------------------------------------------------ */

  var OCCUPIED_ICONS = [
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="6" width="16" height="10" rx="1.8"/><path d="M2 18h20v1.5H2z"/></svg>',
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21V5.5zM20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2V5.5z"/></svg>',
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4zm2-2v2h2V5h-2z"/></svg>',
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.3 5.8L20 10l-5.7 2.2L12 18l-2.3-5.8L4 10l5.7-2.2L12 2z"/></svg>'
  ];

  var SELECTED_SEAT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  function buildOccupiedSeats(originCode, destCode) {
    var set = new Set();
    var seed = hashString(originCode + ':' + destCode + ':cabin');
    var cols = ['A', 'B', 'C', 'D'];
    for (var row = 1; row <= 12; row += 1) {
      for (var c = 0; c < cols.length; c += 1) {
        var code = row + cols[c];
        if (code === '1A' || code === '4A') continue;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        if ((seed % 100) < 28) {
          set.add(code);
        }
      }
    }
    return set;
  }

  function openCabinForDestination(destAirport) {
    var origin = getOriginAirport();
    if (!origin || !destAirport || destAirport.code === origin.code) return;

    var distKm = FA.haversineKm(origin.lat, origin.lon, destAirport.lat, destAirport.lon);
    var durationSec = estimateFlightSeconds(distKm);
    ensureTagsValid();
    cabinOccupiedSet = buildOccupiedSeats(origin.code, destAirport.code);

    var initialSeat = state.selectedSeat || '1A';
    var validFormat = /^([1-9]|1[0-2])[ABCD]$/.test(initialSeat);
    if (!validFormat || cabinOccupiedSet.has(initialSeat)) {
      initialSeat = '1A';
    }

    pendingBoarding = {
      origin: origin,
      dest: destAirport,
      distanceKm: distKm,
      durationSec: durationSec,
      callsign: generateCallsign(),
      gate: generateGate(),
      terminal: generateTerminal(),
      seat: initialSeat,
      tag: state.selectedTag
    };

    dom['cabin-origin-code'].textContent = origin.code;
    dom['cabin-origin-city'].textContent = origin.city;
    dom['cabin-dest-code'].textContent = destAirport.code;
    dom['cabin-dest-city'].textContent = destAirport.city;
    dom['cabin-duration'].textContent = formatDuration(durationSec, true);

    syncCabinSeatHeader();
    syncCabinTagUI();
    renderCabinSeatMap();
    dom['session-type-sheet'].hidden = true;
    openModal('modal-cabin');
  }

  function syncCabinSeatHeader() {
    if (!pendingBoarding) return;
    dom['cabin-seat-code'].textContent = pendingBoarding.seat;
    dom['cabin-seat-class'].textContent = getSeatClass(pendingBoarding.seat);
  }

  function syncCabinTagUI() {
    if (!pendingBoarding) return;
    var tagObj = findTagObj(pendingBoarding.tag);
    dom['cabin-tag-label'].textContent = tagObj.name;
    dom['cabin-tag-dot'].style.background = tagObj.color;
    dom['session-type-seat-meta'].textContent = 'Koltuk ' + pendingBoarding.seat + ' • ' + getSeatClass(pendingBoarding.seat);
  }

  function renderCabinSeatMap() {
    var container = dom['cabin-seat-map'];
    if (!container || !pendingBoarding) return;

    var cols = ['A', 'B', 'C', 'D'];
    var html = [];
    var pushColHeaders = function () {
      html.push('<div class="cabin-col-headers"><span>A</span><span>B</span><span></span><span>C</span><span>D</span></div>');
    };

    html.push('<div class="cabin-section-label">Business</div>');
    pushColHeaders();

    for (var row = 1; row <= 12; row += 1) {
      if (row === 4) {
        html.push('<div class="cabin-section-label is-eco">Ekonomi</div>');
        pushColHeaders();
      }
      var isBiz = row <= 3;
      html.push('<div class="cabin-row">');
      for (var c = 0; c < 4; c += 1) {
        if (c === 2) {
          html.push('<span class="cabin-row-num">' + String(row).padStart(2, '0') + '</span>');
        }
        var seatCode = row + cols[c];
        var isOccupied = cabinOccupiedSet.has(seatCode);
        var isSelected = pendingBoarding.seat === seatCode;
        var cls = 'seat-btn' + (isBiz ? ' is-business' : '');
        var inner = '';
        if (isOccupied) {
          cls += ' is-occupied';
          inner = OCCUPIED_ICONS[hashString(seatCode) % OCCUPIED_ICONS.length];
        } else if (isSelected) {
          cls += ' is-selected';
          inner = SELECTED_SEAT_ICON;
        }
        html.push(
          '<button type="button" class="' + cls + '" data-seat="' + seatCode + '"' +
          (isOccupied ? ' disabled aria-label="Dolu koltuk ' + seatCode + '"' : ' aria-label="Koltuk ' + seatCode + ' ' + (isBiz ? 'Business' : 'Ekonomi') + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '"') +
          '>' + inner + '</button>'
        );
      }
      html.push('</div>');
    }

    container.innerHTML = html.join('');
  }

  function renderSessionTypeList() {
    var container = dom['session-type-list'];
    if (!container || !pendingBoarding) return;
    ensureTagsValid();

    var html = [];
    for (var i = 0; i < state.customTags.length; i += 1) {
      var t = state.customTags[i];
      var isSel = pendingBoarding.tag === t.name;
      html.push(
        '<button type="button" class="session-tag-pill' + (isSel ? ' is-selected' : '') + '"' +
        ' data-tag-name="' + escapeHtml(t.name) + '" style="--tag-color:' + escapeHtml(t.color) + '">' +
          '<span class="tag-dot" aria-hidden="true"></span>' +
          '<span>' + escapeHtml(t.name) + '</span>' +
          (!t.builtin ? '<span class="session-tag-del" data-del-tag="' + escapeHtml(t.name) + '" role="button" aria-label="Etiketi sil">×</span>' : '') +
        '</button>'
      );
    }
    container.innerHTML = html.join('');
  }

  function addCustomTag() {
    var raw = (dom['new-tag-input'].value || '').trim();
    if (!raw) return;
    var clean = raw.slice(0, 18);
    var exists = state.customTags.some(function (t) {
      return t.name.toLowerCase() === clean.toLowerCase();
    });
    if (exists) {
      showToast('Bu etiket zaten ekli', 'warn');
      return;
    }
    var color = CUSTOM_TAG_PALETTE[state.customTags.length % CUSTOM_TAG_PALETTE.length];
    state.customTags.push({ name: clean, color: color, builtin: false });
    if (pendingBoarding) pendingBoarding.tag = clean;
    state.selectedTag = clean;
    saveState();

    dom['new-tag-input'].value = '';
    dom['add-tag-form'].hidden = true;
    renderSessionTypeList();
    syncCabinTagUI();
    showToast('"' + clean + '" etiketi eklendi', 'success');
  }

  /* ------------------------------------------------------------------------
     Yırtılabilir Biniş Kartı, Barkod & Kalkış Geçiş Perdesi
     ------------------------------------------------------------------------ */

  function renderBarcodeSvg(seedText) {
    var svg = dom['bp-barcode'];
    if (!svg) return;
    var seed = hashString(seedText);
    var y = 4;
    var bars = [];
    while (y < 82) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      var h = 2 + (seed % 4);
      var gap = 2 + ((seed >> 3) % 3);
      var w = ((seed >> 6) % 5 === 0) ? 46 : 52;
      bars.push('<rect x="' + (60 - w - 4) + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="1" fill="#0f172a" />');
      y += h + gap;
    }
    svg.innerHTML = bars.join('');
  }

  function resetBoardingStubVisual() {
    stubTorn = false;
    stubDragging = false;
    var stub = dom['bp-stub'];
    if (stub) {
      stub.classList.remove('is-dragging', 'is-torn');
      stub.style.transform = '';
      stub.style.opacity = '';
    }
    if (dom['bp-tear-hint']) dom['bp-tear-hint'].hidden = false;
  }

  function openBoardingPassFromCabin() {
    if (!pendingBoarding) return;
    closeModal('modal-cabin');

    var p = pendingBoarding;
    var seatCls = getSeatClass(p.seat);
    var dateStr = formatShortDate(new Date().toISOString());

    dom['bp-origin-code'].textContent = p.origin.code;
    dom['bp-origin-city'].textContent = p.origin.city;
    dom['bp-dest-code'].textContent = p.dest.code;
    dom['bp-dest-city'].textContent = p.dest.city;
    dom['bp-duration'].textContent = formatDuration(p.durationSec, true);
    dom['bp-callsign'].textContent = p.callsign;
    dom['bp-class'].textContent = seatCls;
    dom['bp-distance'].textContent = formatDistance(p.distanceKm);
    dom['bp-gate'].textContent = p.gate;
    dom['bp-terminal'].textContent = p.terminal;
    dom['bp-seat'].textContent = p.seat;
    dom['bp-tag-label'].textContent = p.tag;

    dom['bp-stub-route'].textContent = p.origin.code + ' → ' + p.dest.code;
    dom['bp-stub-callsign'].textContent = p.callsign;
    dom['bp-stub-date'].textContent = dateStr;
    dom['bp-stub-class'].textContent = seatCls;
    dom['bp-stub-gate'].textContent = p.gate;
    dom['bp-stub-seat'].textContent = p.seat;

    var isNew = !discoveredSet.has(p.dest.code);
    var isMil = Boolean(p.dest.military);
    var isClosed = Boolean(p.dest.closed);
    dom['bp-new-badge'].hidden = !isNew;
    dom['bp-military-badge'].hidden = !isMil;
    dom['bp-closed-badge'].hidden = !isClosed;
    dom['bp-special-badges'].hidden = !(isNew || isMil || isClosed);

    renderBarcodeSvg(p.callsign + ':' + p.origin.code + ':' + p.dest.code + ':' + p.seat);
    resetBoardingStubVisual();
    openModal('modal-boarding');
  }

  function triggerStubTearAndTakeoff() {
    if (!pendingBoarding || stubTorn) return;
    stubTorn = true;
    var stub = dom['bp-stub'];
    stub.classList.remove('is-dragging');
    stub.style.transform = '';
    stub.style.opacity = '';
    stub.classList.add('is-torn');
    if (dom['bp-tear-hint']) dom['bp-tear-hint'].hidden = true;
    playChime('rip');

    setTimeout(function () {
      closeModal('modal-boarding');
      showTakeoffCurtain();
    }, 280);
  }

  function showTakeoffCurtain() {
    if (!pendingBoarding) return;
    flightLaunchLock = false;
    dom['takeoff-route'].textContent = pendingBoarding.origin.code + ' → ' + pendingBoarding.dest.code;
    dom['takeoff-sub'].textContent = 'Kalkış için hazırız. Odak oturumun başlıyor.';
    dom['takeoff-progress-fill'].style.transition = 'none';
    dom['takeoff-progress-fill'].style.width = '0%';
    dom['takeoff-screen'].hidden = false;

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        dom['takeoff-progress-fill'].style.transition = 'width 1.35s linear';
        dom['takeoff-progress-fill'].style.width = '100%';
      });
    });

    if (takeoffTimer) clearTimeout(takeoffTimer);
    takeoffTimer = setTimeout(function () {
      finalizeTakeoffLaunch();
    }, 1450);
  }

  function finalizeTakeoffLaunch() {
    if (flightLaunchLock || !pendingBoarding) return;
    flightLaunchLock = true;
    if (takeoffTimer) {
      clearTimeout(takeoffTimer);
      takeoffTimer = null;
    }
    dom['takeoff-screen'].hidden = true;
    startFlightFromBoarding();
  }

  function startFlightFromBoarding() {
    if (!pendingBoarding) return;
    var p = pendingBoarding;
    var nowMs = Date.now();
    state.selectedSeat = p.seat;
    state.selectedTag = p.tag;
    state.activeFlight = {
      id: 'fl-' + nowMs,
      callsign: p.callsign,
      originCode: p.origin.code,
      destCode: p.dest.code,
      distanceKm: p.distanceKm,
      durationSec: p.durationSec,
      gate: p.gate,
      terminal: p.terminal,
      seat: p.seat,
      tag: p.tag,
      startTimeMs: nowMs,
      paused: false,
      pausedAtMs: null,
      pausedAccumMs: 0,
      descentChimePlayed: false,
      wasNew: !discoveredSet.has(p.dest.code)
    };
    liveCameraMode = state.settings.defaultCameraMode || 'north';
    sheetState = 'expanded';
    lastTimerSecond = -1;
    lastRouteFraction = -1;
    saveState();

    playChime('takeoff');
    requestWakeLock();
    setView('inflight');
    startFlightLoop();
    showToast(p.origin.code + ' → ' + p.dest.code + ' kalkış yapıldı!', 'success');
    pendingBoarding = null;
  }

  function initBoardingStubDrag() {
    var stub = dom['bp-stub'];
    if (!stub) return;

    var onDown = function (e) {
      if (stubTorn) return;
      stubDragging = true;
      stubStartY = e.clientY;
      stubLastY = e.clientY;
      stubStartTime = Date.now();
      stub.classList.add('is-dragging');
      if (stub.setPointerCapture) {
        try { stub.setPointerCapture(e.pointerId); } catch (err) {}
      }
    };

    var onMove = function (e) {
      if (!stubDragging || stubTorn) return;
      stubLastY = e.clientY;
      var dy = Math.max(0, e.clientY - stubStartY);
      stub.style.transform = 'translateY(' + dy.toFixed(1) + 'px) rotate(' + (dy * 0.04).toFixed(2) + 'deg)';
      stub.style.opacity = String(Math.max(0.2, 1 - dy / 170));
      if (dy > 110) {
        stubDragging = false;
        triggerStubTearAndTakeoff();
      }
    };

    var onUp = function () {
      if (!stubDragging || stubTorn) return;
      stubDragging = false;
      var dy = Math.max(0, stubLastY - stubStartY);
      var dt = Math.max(1, Date.now() - stubStartTime);
      var vel = dy / dt;
      if (dy > 70 || (dy > 26 && vel > 0.45)) {
        triggerStubTearAndTakeoff();
      } else {
        stub.classList.remove('is-dragging');
        stub.style.transform = '';
        stub.style.opacity = '';
      }
    };

    stub.addEventListener('pointerdown', onDown);
    stub.addEventListener('pointermove', onMove);
    stub.addEventListener('pointerup', onUp);
    stub.addEventListener('pointercancel', onUp);
    stub.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerStubTearAndTakeoff();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Canlı Uçuş Döngüsü & Akıcı Kamera Takibi (+3 Zoom: 14/12/10/8)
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

  function applySheetState(nextState) {
    sheetState = nextState;
    var sheet = dom['inflight-sheet'];
    sheet.classList.remove('is-dragging');
    sheet.style.transform = '';
    sheet.setAttribute('data-sheet-state', sheetState);
    dom['inflight-handle'].setAttribute('aria-expanded', sheetState === 'expanded' ? 'true' : 'false');
    if (currentView === 'inflight' && liveCameraMode !== 'free') {
      centerCameraOnFlight(false);
    }
  }

  function initSheetSwipeGestures() {
    var sheet = dom['inflight-sheet'];
    var targets = [dom['inflight-handle'], dom['inflight-drag-zone']];

    for (var i = 0; i < targets.length; i += 1) {
      (function (el, isHandle) {
        if (!el) return;

        el.addEventListener('pointerdown', function (e) {
          sheetDragging = true;
          sheetStartY = e.clientY;
          sheetCurrentDy = 0;
          sheetStartTime = Date.now();
          sheetDragMoved = false;
          sheet.classList.add('is-dragging');
          if (el.setPointerCapture) {
            try { el.setPointerCapture(e.pointerId); } catch (err) {}
          }
        });

        el.addEventListener('pointermove', function (e) {
          if (!sheetDragging) return;
          var dy = e.clientY - sheetStartY;
          if (Math.abs(dy) > 5) sheetDragMoved = true;

          if (sheetState === 'expanded') {
            sheetCurrentDy = Math.max(0, dy);
            sheet.style.transform = 'translateY(' + sheetCurrentDy.toFixed(1) + 'px)';
          } else {
            sheetCurrentDy = Math.min(0, Math.max(-140, dy));
            sheet.style.transform = 'translateY(' + sheetCurrentDy.toFixed(1) + 'px)';
          }
        });

        var endDrag = function () {
          if (!sheetDragging) return;
          sheetDragging = false;
          sheet.classList.remove('is-dragging');
          var dt = Math.max(1, Date.now() - sheetStartTime);
          var vel = sheetCurrentDy / dt;

          if (!sheetDragMoved && isHandle) {
            applySheetState(sheetState === 'expanded' ? 'collapsed' : 'expanded');
            return;
          }

          if (sheetState === 'expanded') {
            if (sheetCurrentDy > 68 || (sheetCurrentDy > 26 && vel > 0.45)) {
              applySheetState('collapsed');
            } else {
              sheet.style.transform = '';
            }
          } else {
            if (sheetCurrentDy < -36 || (sheetCurrentDy < -14 && vel < -0.35)) {
              applySheetState('expanded');
            } else {
              sheet.style.transform = '';
            }
          }
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);
      })(targets[i], targets[i] === dom['inflight-handle']);
    }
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
    applySheetState(sheetState);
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

    lastTimerSecond = -1;
    lastRouteFraction = -1;
    updateFlightUI(true);
    centerCameraOnFlight(true);
  }

  function startFlightLoop() {
    stopFlightLoop();
    lastFlightTickId = setInterval(function () {
      if (!state.activeFlight) {
        stopFlightLoop();
        return;
      }
      updateFlightUI(false);
    }, 250);
  }

  function stopFlightLoop() {
    if (lastFlightTickId) {
      clearInterval(lastFlightTickId);
      lastFlightTickId = null;
    }
  }

  function updateFlightUI(forceFull) {
    var fl = state.activeFlight;
    if (!fl) return;
    var prog = getActiveFlightProgress();
    if (!prog) return;

    if (!fl.paused && prog.fraction >= 0.85 && !fl.descentChimePlayed) {
      fl.descentChimePlayed = true;
      saveState();
      playChime('descent');
    }

    var secInt = Math.ceil(prog.remainingSec);
    if (forceFull || secInt !== lastTimerSecond) {
      lastTimerSecond = secInt;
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

      if (!dom['pause-overlay'].hidden) {
        dom['pause-timer'].textContent = formatCountdown(prog.remainingSec);
        dom['pause-dist'].textContent = formatDistance(prog.distanceRemKm);
      }
    }

    if (map && flightPlaneMarker) {
      flightPlaneMarker.setLatLng([prog.lat, prog.lon]);
      var pEl = document.getElementById('ff-live-plane-el');
      if (pEl) {
        pEl.style.transform = 'rotate(' + prog.heading.toFixed(1) + 'deg)';
      }

      if (forceFull || Math.abs(prog.fraction - lastRouteFraction) > 0.002) {
        lastRouteFraction = prog.fraction;
        var trailPts = FA.sampleRoutePoints(prog.origin.lat, prog.origin.lon, prog.lat, prog.lon, 18);
        var remPts = FA.sampleRoutePoints(prog.lat, prog.lon, prog.dest.lat, prog.dest.lon, 20);
        if (flightTrailLine) flightTrailLine.setLatLngs(trailPts);
        if (flightRemLine) flightRemLine.setLatLngs(remPts);
      }

      if (!fl.paused && liveCameraMode !== 'free' && liveZoomPreset !== 'fit') {
        centerCameraOnFlight(false);
      }
      scheduleFogRender(forceFull);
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
      if (!forceZoom) return;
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
        duration: 0.45
      });
      setTimeout(function () { isProgrammaticMove = false; }, 500);
      return;
    }

    var targetZoom = ZOOM_PRESETS[liveZoomPreset] || 10;
    var z = forceZoom ? targetZoom : map.getZoom();

    if (liveCameraMode === 'heading') {
      setMapRotation(-prog.heading);
    } else {
      setMapRotation(0);
    }

    var targetLatLng = window.L.latLng(prog.lat, prog.lon);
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

    // Küçük piksel oynamalarında gereksiz setView() çağrısı yapma (FPS kazancı)
    if (!forceZoom && map.getZoom() === z) {
      var curPt = map.project(map.getCenter(), z);
      var tgtPt = map.project(targetLatLng, z);
      if (Math.hypot(curPt.x - tgtPt.x, curPt.y - tgtPt.y) < 1.2) return;
    }

    isProgrammaticMove = true;
    map.setView(targetLatLng, z, { animate: forceZoom, duration: 0.35 });
    setTimeout(function () { isProgrammaticMove = false; }, forceZoom ? 400 : 40);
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

  /* ------------------------------------------------------------------------
     Tam Ekran Mola / Duraklatma Yönetimi
     ------------------------------------------------------------------------ */

  function showPauseOverlay() {
    var fl = state.activeFlight;
    if (!fl) return;
    var prog = getActiveFlightProgress();
    if (!prog) return;
    dom['pause-route'].textContent = prog.origin.code + ' → ' + prog.dest.code;
    dom['pause-timer'].textContent = formatCountdown(prog.remainingSec);
    dom['pause-dist'].textContent = formatDistance(prog.distanceRemKm);
    dom['pause-overlay'].hidden = false;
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
      dom['pause-overlay'].hidden = true;
      requestWakeLock();
      showToast('Uçuş devam ediyor', 'success');
    } else {
      fl.paused = true;
      fl.pausedAtMs = Date.now();
      releaseWakeLock();
      showPauseOverlay();
    }
    saveState();
    updateFlightUI(true);
  }

  function completeActiveFlight(isEarly) {
    stopFlightLoop();
    releaseWakeLock();
    dom['pause-overlay'].hidden = true;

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
    dom['arrival-unlock-text'].textContent = wasNew
      ? ('Yeni keşif mührü açıldı! Sonraki kalkışın: ' + dest.code)
      : ('Yeni kilitli kalkış noktan: ' + dest.city + ' (' + dest.code + ')');
    dom['arrival-unlock-text'].hidden = false;

    openModal('modal-arrival');
  }

  function discardActiveFlight() {
    stopFlightLoop();
    releaseWakeLock();
    dom['pause-overlay'].hidden = true;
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
        var secs = estimateFlightSeconds(dKm);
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
     Ayarlar & Veritabanı Durumu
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
      ? 'DİKKAT: Tüm uçuş geçmişi, mühürler, kilitli kalkış noktan, özel etiketlerin VE indirilen havalimanı veritabanı silinecek. Devam edilsin mi?'
      : 'Uçuş geçmişin, mühürlerin ve kilitli kalkış noktan sıfırlanacak (havalimanı veritabanı korunur). Devam edilsin mi?';

    if (!window.confirm(msg)) return;

    stopFlightLoop();
    releaseWakeLock();
    stopAmbientSound();
    dom['pause-overlay'].hidden = true;
    dom['takeoff-screen'].hidden = true;

    var preservedSettings = Object.assign({}, state.settings);
    var preservedTags = state.customTags.slice();
    state = createDefaultState();
    if (!wipeDatabase) {
      state.settings = preservedSettings;
      state.customTags = preservedTags;
    }
    discoveredSet = new Set();
    saveState();
    localStorage.removeItem(MIGRATE_FROM_KEY);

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

    if (type === 'rip') {
      var oscR = ctx.createOscillator();
      var gR = ctx.createGain();
      oscR.type = 'triangle';
      oscR.frequency.setValueAtTime(420, ctx.currentTime);
      oscR.frequency.exponentialRampToValueAtTime(920, ctx.currentTime + 0.08);
      gR.gain.setValueAtTime(0.06, ctx.currentTime);
      gR.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.11);
      oscR.connect(gR);
      gR.connect(ctx.destination);
      oscR.start();
      oscR.stop(ctx.currentTime + 0.12);
      return;
    }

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
     Wake Lock, Bildirimler & Yedekleme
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
      new Notification('Odak Uçuşu — Güvenli İniş!', {
        body: originCode + ' → ' + destCity + ' (' + destCode + ') uçuşun tamamlandı.',
        icon: './icon.svg'
      });
    } catch (err) {}
  }

  function exportHistoryJson() {
    var payload = {
      app: 'Odak Uçuşu',
      version: 4,
      exportedAt: new Date().toISOString(),
      homeAirportCode: state.homeAirportCode,
      discoveredCodes: state.discoveredCodes,
      customTags: state.customTags,
      history: state.history
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'odak-ucusu-yedek.json';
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
          if (Array.isArray(parsed.customTags) && parsed.customTags.length) {
            state.customTags = parsed.customTags;
            ensureTagsValid();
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
      scheduleFogRender(true);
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
      var dest = item ? item.airport : FA.getByCode(pickerSelectedCode);
      if (dest) openCabinForDestination(dest);
    });

    // Kabin koltuk seçimi & Odak Türü alt paneli
    dom['btn-cabin-back'].addEventListener('click', function () {
      dom['session-type-sheet'].hidden = true;
      closeModal('modal-cabin');
    });

    dom['cabin-seat-map'].addEventListener('click', function (e) {
      var btn = e.target.closest('[data-seat]');
      if (!btn || btn.disabled || !pendingBoarding) return;
      pendingBoarding.seat = btn.getAttribute('data-seat');
      state.selectedSeat = pendingBoarding.seat;
      syncCabinSeatHeader();
      syncCabinTagUI();
      renderCabinSeatMap();
    });

    dom['btn-open-session-type'].addEventListener('click', function () {
      renderSessionTypeList();
      dom['add-tag-form'].hidden = true;
      dom['session-type-sheet'].hidden = false;
    });

    dom['btn-close-session-type'].addEventListener('click', function () {
      dom['session-type-sheet'].hidden = true;
    });

    dom['btn-session-type-done'].addEventListener('click', function () {
      dom['session-type-sheet'].hidden = true;
      syncCabinTagUI();
    });

    dom['session-type-list'].addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-del-tag]');
      if (delBtn) {
        e.stopPropagation();
        var delName = delBtn.getAttribute('data-del-tag');
        state.customTags = state.customTags.filter(function (t) { return t.name !== delName; });
        ensureTagsValid();
        if (pendingBoarding && pendingBoarding.tag === delName) {
          pendingBoarding.tag = state.selectedTag;
        }
        saveState();
        renderSessionTypeList();
        syncCabinTagUI();
        return;
      }

      var pill = e.target.closest('[data-tag-name]');
      if (!pill || !pendingBoarding) return;
      var chosen = pill.getAttribute('data-tag-name');
      pendingBoarding.tag = chosen;
      state.selectedTag = chosen;
      saveState();
      renderSessionTypeList();
      syncCabinTagUI();
    });

    dom['btn-toggle-add-tag'].addEventListener('click', function () {
      dom['add-tag-form'].hidden = !dom['add-tag-form'].hidden;
      if (!dom['add-tag-form'].hidden) {
        dom['new-tag-input'].focus();
      }
    });

    dom['btn-save-new-tag'].addEventListener('click', addCustomTag);
    dom['new-tag-input'].addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomTag();
      }
    });

    dom['btn-cabin-checkin'].addEventListener('click', openBoardingPassFromCabin);

    // Yırtılabilir biniş kartı
    dom['btn-bp-back'].addEventListener('click', function () {
      closeModal('modal-boarding');
      if (pendingBoarding) {
        syncCabinSeatHeader();
        syncCabinTagUI();
        renderCabinSeatMap();
        openModal('modal-cabin');
      }
    });

    dom['btn-bp-seat'].addEventListener('click', function () {
      closeModal('modal-boarding');
      if (pendingBoarding) {
        syncCabinSeatHeader();
        syncCabinTagUI();
        renderCabinSeatMap();
        openModal('modal-cabin');
      }
    });

    dom['btn-bp-tag'].addEventListener('click', function () {
      if (!pendingBoarding) return;
      ensureTagsValid();
      var idx = -1;
      for (var i = 0; i < state.customTags.length; i += 1) {
        if (state.customTags[i].name === pendingBoarding.tag) { idx = i; break; }
      }
      var nextTag = state.customTags[(idx + 1) % state.customTags.length].name;
      pendingBoarding.tag = nextTag;
      state.selectedTag = nextTag;
      saveState();
      dom['bp-tag-label'].textContent = nextTag;
    });

    dom['btn-confirm-takeoff'].addEventListener('click', triggerStubTearAndTakeoff);
    dom['btn-takeoff-now'].addEventListener('click', finalizeTakeoffLaunch);

    // Canlı uçuş kontrolleri & panel açma
    dom['btn-mini-expand'].addEventListener('click', function () {
      applySheetState('expanded');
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

    // Tam ekran Mola katmanı düğmeleri
    dom['btn-pause-peek'].addEventListener('click', function () {
      dom['pause-overlay'].hidden = true;
    });
    dom['btn-pause-resume'].addEventListener('click', function () {
      if (state.activeFlight && state.activeFlight.paused) {
        togglePauseFlight();
      } else {
        dom['pause-overlay'].hidden = true;
      }
    });
    dom['btn-pause-stop'].addEventListener('click', function () {
      dom['pause-overlay'].hidden = true;
      openModal('modal-abort');
    });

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
      var secs = estimateFlightSeconds(distKm);
      var item = {
        airport: airport,
        distanceKm: distKm,
        seconds: secs,
        minutes: secs / 60,
        diff: 0,
        sortScore: 0
      };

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
        updateFlightUI(true);
      }
    });
    dom['setting-fog-enabled'].addEventListener('change', function () {
      state.settings.fogEnabled = dom['setting-fog-enabled'].checked;
      saveState();
      dom['btn-home-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      dom['btn-inflight-fog'].setAttribute('aria-pressed', state.settings.fogEnabled ? 'true' : 'false');
      scheduleFogRender(true);
      renderAirportDots();
    });
    dom['setting-fog-radius'].addEventListener('change', function () {
      state.settings.fogRadius = dom['setting-fog-radius'].value;
      saveState();
      scheduleFogRender(true);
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

    // Modal kapatma düğmeleri & arka plan tıklaması
    var closeBtns = document.querySelectorAll('[data-close-modal]');
    for (var i = 0; i < closeBtns.length; i += 1) {
      closeBtns[i].addEventListener('click', function () {
        closeModal(this.getAttribute('data-close-modal'));
      });
    }
    var overlays = document.querySelectorAll('.modal-overlay');
    for (var j = 0; j < overlays.length; j += 1) {
      overlays[j].addEventListener('click', function (e) {
        if (
          e.target === this &&
          this.id !== 'modal-abort' &&
          this.id !== 'modal-arrival' &&
          this.id !== 'modal-cabin' &&
          this.id !== 'modal-boarding'
        ) {
          this.hidden = true;
        }
      });
    }

    initDialInteractions();
    initSheetSwipeGestures();
    initBoardingStubDrag();

    window.addEventListener('ff:airports-updated', function () {
      updateDbStatusText();
      if (!dom['onboarding-screen'].hidden) refreshOnboardingList();
      if (currentView === 'picker') refreshPickerCandidates(false);
      renderAirportDots();
    });

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (dom['install-hint']) dom['install-hint'].textContent = 'Yüklemeye hazır';
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        if (state.activeFlight && !state.activeFlight.paused) {
          requestWakeLock();
          updateFlightUI(true);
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
        if (state.activeFlight.paused) {
          showPauseOverlay();
        } else {
          requestWakeLock();
        }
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
