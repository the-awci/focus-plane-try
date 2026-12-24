/* ==========================================================================
   Focus Flight PWA v2 — Ana Uygulama Motoru (app.js)
   - İlk açılış başlangıç havalimanı seçimi
   - Sisli dünya haritası (Fog of War) & canlı rota sisi temizleme
   - Süreye göre hedef havalimanı bulma & A->B otomatik gerçek uçuş süresi kilidi
   - 3 modlu kamera takibi (Serbest / Kuzey Yukarı / Uçak Yönü Heading-Up)
   - 7 ücretsiz harita katmanı (iOS Safari kırpılma korumalı)
   - Detaylı istatistikler, dönem grafikleri, etiket dağılımı, ısı haritası
   - Kabin ortam sesi (Web Audio), bildirimler, Wake Lock, IndexedDB yönetimi
   ========================================================================== */

(function () {
  'use strict';

  var FA = window.FocusAirports;
  if (!FA) {
    console.error('FocusAirports modülü yüklenemedi.');
    return;
  }

  /* ------------------------------------------------------------------------
     Sabitler & Harita Katmanları
     ------------------------------------------------------------------------ */

  var STORAGE_KEY_V2 = 'focus_flight_state_v2';
  var STORAGE_KEY_V1 = 'focus_flight_state_v1';

  var SEATS = [
    '1A', '2F', '4A', '6C', '8A', '10F', '12A', '14C', '16F', '18A',
    '21A', '23F', '25C', '27A', '30F', '32A'
  ];

  var ZOOM_PRESETS = {
    close: 8,
    medium: 6,
    wide: 4,
    fit: 'fit'
  };

  var MAP_LAYER_ORDER = ['dark', 'slate', 'satellite', 'topo', 'gray', 'streets', 'light'];

  var MAP_LAYERS = {
    dark: {
      name: 'Koyu Radar',
      containerClass: 'ff-layer-dark',
      fogColor: 'rgba(5, 10, 22, 0.80)',
      cloudTint: 'rgba(130, 165, 220, 0.14)',
      urls: [
        {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          }
        }
      ]
    },
    slate: {
      name: 'Gece Mavisi',
      containerClass: 'ff-layer-slate',
      fogColor: 'rgba(4, 9, 20, 0.82)',
      cloudTint: 'rgba(96, 165, 250, 0.12)',
      urls: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 16,
            attribution: 'Tiles &copy; Esri'
          }
        },
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 16,
            pane: 'overlayPane'
          }
        }
      ]
    },
    satellite: {
      name: 'Uydu (Esri)',
      containerClass: 'ff-layer-satellite',
      fogColor: 'rgba(6, 12, 24, 0.72)',
      cloudTint: 'rgba(226, 232, 240, 0.18)',
      urls: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 18,
            attribution: 'Tiles &copy; Esri &mdash; Earthstar Geographics'
          }
        },
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 18,
            pane: 'overlayPane'
          }
        }
      ]
    },
    topo: {
      name: 'Topoğrafik',
      containerClass: 'ff-layer-topo',
      fogColor: 'rgba(10, 18, 28, 0.68)',
      cloudTint: 'rgba(241, 245, 249, 0.22)',
      urls: [
        {
          url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
          options: {
            maxZoom: 17,
            subdomains: ['a', 'b', 'c'],
            attribution: '&copy; OpenStreetMap &bull; &copy; OpenTopoMap'
          }
        }
      ]
    },
    gray: {
      name: 'Sade Gri (Esri)',
      containerClass: 'ff-layer-gray',
      fogColor: 'rgba(15, 23, 42, 0.66)',
      cloudTint: 'rgba(248, 250, 252, 0.24)',
      urls: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 16,
            attribution: 'Tiles &copy; Esri'
          }
        },
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 16,
            pane: 'overlayPane'
          }
        }
      ]
    },
    streets: {
      name: 'Sokak (Esri)',
      containerClass: 'ff-layer-streets',
      fogColor: 'rgba(12, 20, 34, 0.68)',
      cloudTint: 'rgba(248, 250, 252, 0.20)',
      urls: [
        {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 18,
            attribution: 'Tiles &copy; Esri'
          }
        }
      ]
    },
    light: {
      name: 'Açık (OSM)',
      containerClass: 'ff-layer-light',
      fogColor: 'rgba(12, 20, 36, 0.68)',
      cloudTint: 'rgba(248, 250, 252, 0.22)',
      urls: [
        {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          }
        }
      ]
    }
  };

  /* ------------------------------------------------------------------------
     Uygulama Durumu & Kalıcı Depolama
     ------------------------------------------------------------------------ */

  function defaultState() {
    return {
      homeCode: null,
      originCode: 'IST',
      destCode: 'NAV',
      planMode: 'duration', // 'duration' | 'route'
      targetMinutes: 45,
      finderOnlyFog: false,
      finderOnlyClosed: false,
      tag: 'Derin Çalışma',
      seat: '12A',
      soundMode: 'off',
      volume: 45,
      cameraMode: 'north', // 'free' | 'north' | 'heading'
      cameraZoom: 'medium', // 'close' | 'medium' | 'wide' | 'fit'
      lastFollowMode: 'north',
      activeFlight: null,
      pendingArrival: null,
      flights: [],
      discoveredCodes: [],
      corridors: [], // { lat1, lon1, lat2, lon2 }
      settings: {
        unit: 'km',
        mapLayer: 'dark',
        cameraMode: 'north',
        fogEnabled: true,
        fogRadius: 'airport', // 'airport' | 'country' | 'region'
        showClosed: true,
        chime: true,
        wakeLock: true
      }
    };
  }

  var state = loadState();
  var discoveredSet = new Set(state.discoveredCodes || []);

  var ui = {
    activeTab: 'plan',
    activeLogTab: 'stats',
    chartPeriod: '7d',
    historyFilter: 'ALL',
    sheetState: 'expanded',
    pinMode: false,
    pinTarget: 'dest', // 'origin' | 'dest'
    airportModalTarget: 'dest',
    airportRegion: 'ALL',
    onboardingRegion: 'ALL',
    onboardingAllowCancel: false,
    deferredInstallPrompt: null,
    lastCallsign: 'FF-402',
    lastGate: 'A14',
    lastNotifAttempted: false,
    layerChipTimer: null,
    tickInterval: null,
    wakeLockSentinel: null,
    pendingTakeoff: null,
    audioCtx: null,
    ambientNodes: null,
    lastPhase: '',
    mapMode: 'leaflet', // 'leaflet' | 'fallback'
    cumulativeMapRot: 0,
    isAutoMoving: false,
    currentHeading: 0,
    gpsMarker: null,
    lastFogDrawTime: 0
  };

  function safeParseJson(raw) {
    try {
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function loadState() {
    var base = defaultState();
    var saved = safeParseJson(localStorage.getItem(STORAGE_KEY_V2));

    if (saved && typeof saved === 'object') {
      base = Object.assign(base, saved);
      base.settings = Object.assign(defaultState().settings, saved.settings || {});
      if (!Array.isArray(base.flights)) base.flights = [];
      if (!Array.isArray(base.discoveredCodes)) base.discoveredCodes = [];
      if (!Array.isArray(base.corridors)) base.corridors = [];
      if (!MAP_LAYERS[base.settings.mapLayer]) base.settings.mapLayer = 'dark';
      return base;
    }

    // v1'den eski uçuş geçmişini koruyarak yumuşak geçiş yap
    var oldV1 = safeParseJson(localStorage.getItem(STORAGE_KEY_V1));
    if (oldV1 && typeof oldV1 === 'object') {
      if (Array.isArray(oldV1.flights)) {
        base.flights = oldV1.flights.map(function (f) {
          return Object.assign({}, f);
        });
        var codes = new Set();
        base.flights.forEach(function (f) {
          if (f.originCode) codes.add(String(f.originCode).toUpperCase());
          if (f.destCode) codes.add(String(f.destCode).toUpperCase());
          var o = FA.getByCode(f.originCode);
          var d = FA.getByCode(f.destCode);
          if (o && d) {
            base.corridors.push({ lat1: o.lat, lon1: o.lon, lat2: d.lat, lon2: d.lon });
          }
        });
        base.discoveredCodes = Array.from(codes);
      }
      if (oldV1.originCode) base.originCode = String(oldV1.originCode).toUpperCase();
      if (oldV1.destCode) base.destCode = String(oldV1.destCode).toUpperCase();
      if (oldV1.settings && oldV1.settings.unit) base.settings.unit = oldV1.settings.unit;
      if (oldV1.settings && oldV1.settings.mapLayer && MAP_LAYERS[oldV1.settings.mapLayer]) {
        base.settings.mapLayer = oldV1.settings.mapLayer;
      }
    }

    return base;
  }

  function saveState() {
    state.discoveredCodes = Array.from(discoveredSet);
    if (state.corridors.length > 180) {
      state.corridors = state.corridors.slice(state.corridors.length - 180);
    }
    try {
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
    } catch (err) {
      // Depolama doluysa eski koridorları kısaltıp tekrar dene
      try {
        state.corridors = state.corridors.slice(-80);
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
      } catch (innerErr) {
        console.warn('Kayıt yazılamadı:', innerErr);
      }
    }
  }

  /* ------------------------------------------------------------------------
     DOM Yardımcıları & Biçimlendirme
     ------------------------------------------------------------------------ */

  var dom = {};

  function $(id) {
    if (!dom[id]) {
      dom[id] = document.getElementById(id);
    }
    return dom[id];
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + Math.floor(Math.max(0, n));
  }

  function padHeading(deg) {
    var d = Math.round(((deg % 360) + 360) % 360);
    if (d === 360) d = 0;
    return (d < 10 ? '00' : (d < 100 ? '0' : '')) + d + '°';
  }

  function formatDurationMinutes(mins) {
    var m = Math.max(0, Math.round(mins));
    var h = Math.floor(m / 60);
    var rem = m % 60;
    if (h === 0) return rem + ' dk';
    if (rem === 0) return h + ' sa';
    return h + 's ' + rem + 'dk';
  }

  function formatCountdown(ms) {
    var totalSec = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    if (h > 0) {
      return h + ':' + pad2(m) + ':' + pad2(s);
    }
    return pad2(m) + ':' + pad2(s);
  }

  function formatDistance(km) {
    var val = Math.max(0, Number(km) || 0);
    if (state.settings.unit === 'mi') {
      return Math.round(val * 0.621371).toLocaleString('tr-TR') + ' mil';
    }
    return Math.round(val).toLocaleString('tr-TR') + ' km';
  }

  function formatSpeed(kmh) {
    var val = Math.max(0, Number(kmh) || 0);
    if (state.settings.unit === 'mi') {
      return Math.round(val * 0.621371).toLocaleString('tr-TR') + ' mph';
    }
    return Math.round(val).toLocaleString('tr-TR') + ' km/sa';
  }

  function formatShortDate(isoOrMs) {
    var d = new Date(isoOrMs);
    if (isNaN(d.getTime())) return '--';
    return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function toDayKey(dateObj) {
    var y = dateObj.getFullYear();
    var m = pad2(dateObj.getMonth() + 1);
    var d = pad2(dateObj.getDate());
    return y + '-' + m + '-' + d;
  }

  function shortestAngleDelta(fromDeg, toDeg) {
    return ((toDeg - fromDeg + 540) % 360) - 180;
  }

  function updateSliderFill(el) {
    if (!el) return;
    var min = parseFloat(el.min) || 0;
    var max = parseFloat(el.max) || 100;
    var val = parseFloat(el.value) || 0;
    var pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    el.style.setProperty('--slider-pct', pct + '%');
  }

  function showToast(message, type) {
    var container = $('toast-container');
    if (!container) return;
    var toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' is-' + type : '');
    toast.textContent = message;
    container.appendChild(toast);

    while (container.children.length > 3) {
      container.removeChild(container.firstChild);
    }

    setTimeout(function () {
      toast.classList.add('is-leaving');
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 240);
    }, 2800);
  }

  function showLayerChip(text) {
    var chip = $('hud-layer-chip');
    if (!chip) return;
    chip.textContent = text;
    chip.hidden = false;
    chip.removeAttribute('aria-hidden');
    if (ui.layerChipTimer) clearTimeout(ui.layerChipTimer);
    ui.layerChipTimer = setTimeout(function () {
      chip.hidden = true;
      chip.setAttribute('aria-hidden', 'true');
    }, 1700);
  }

  function generateCallsign() {
    var num = 100 + Math.floor(Math.random() * 899);
    return 'FF-' + num;
  }

  function generateGate() {
    var letters = ['A', 'B', 'C', 'D'];
    var l = letters[Math.floor(Math.random() * letters.length)];
    return l + (1 + Math.floor(Math.random() * 28));
  }

  function getAirportSafe(code, fallbackCode) {
    return FA.getByCode(code) || FA.getByCode(fallbackCode) || FA.getAll()[0];
  }

  function getOriginAirport() {
    return getAirportSafe(state.originCode, state.homeCode || 'IST');
  }

  function getDestAirport() {
    var origin = getOriginAirport();
    var dest = FA.getByCode(state.destCode);
    if (!dest || dest.code === origin.code) {
      var res = FA.findByDuration(origin, state.targetMinutes || 45, {
        includeClosed: state.settings.showClosed,
        limit: 3
      });
      dest = (res.items && res.items[0]) ? res.items[0].airport : FA.getByCode('ESB') || FA.getAll()[1];
      if (dest && dest.code === origin.code) {
        dest = FA.getAll().find(function (a) { return a.code !== origin.code; }) || origin;
      }
      state.destCode = dest.code;
    }
    return dest;
  }

  function getHomeAirport() {
    return state.homeCode ? FA.getByCode(state.homeCode) : null;
  }

  function getFogHomeRadiusKm() {
    if (state.settings.fogRadius === 'region') return 1450;
    if (state.settings.fogRadius === 'country') return 680;
    return 280;
  }

  function isAirportDiscovered(airport) {
    if (!airport) return false;
    if (discoveredSet.has(airport.code)) return true;
    var home = getHomeAirport();
    if (!home) return false;
    if (airport.code === home.code) return true;
    if (state.settings.fogRadius === 'country' && home.countryCode && airport.countryCode === home.countryCode) {
      return true;
    }
    if (state.settings.fogRadius === 'region') {
      if (FA.haversineKm(home.lat, home.lon, airport.lat, airport.lon) <= getFogHomeRadiusKm()) {
        return true;
      }
    }
    return false;
  }

  function updateViewportHeight() {
    var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    document.documentElement.style.setProperty('--app-vh', Math.round(vh) + 'px');
    if (map && ui.mapMode === 'leaflet') {
      map.invalidateSize({ animate: false });
      scheduleFogDraw(true);
    } else if (ui.mapMode === 'fallback') {
      drawFallbackMap();
    }
  }

  /* ------------------------------------------------------------------------
     Kabin Ortam Sesi & Anons Zili (Web Audio API)
     ------------------------------------------------------------------------ */

  function ensureAudioContext() {
    if (!ui.audioCtx) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      ui.audioCtx = new Ctx();
    }
    if (ui.audioCtx.state === 'suspended') {
      ui.audioCtx.resume().catch(function () {});
    }
    return ui.audioCtx;
  }

  function stopAmbientAudio() {
    if (ui.ambientNodes) {
      try {
        if (ui.ambientNodes.source) ui.ambientNodes.source.stop();
        if (ui.ambientNodes.osc) ui.ambientNodes.osc.stop();
        if (ui.ambientNodes.lfo) ui.ambientNodes.lfo.stop();
        if (ui.ambientNodes.master) ui.ambientNodes.master.disconnect();
      } catch (err) {
        // Zaten durdurulmuş olabilir
      }
      ui.ambientNodes = null;
    }
  }

  function startAmbientAudio(mode) {
    stopAmbientAudio();
    if (!mode || mode === 'off') {
      syncAudioUI();
      return;
    }

    var ctx = ensureAudioContext();
    if (!ctx) {
      showToast('Bu cihaz ortam sesini desteklemiyor.', 'warn');
      return;
    }

    var bufferSize = ctx.sampleRate * 3;
    var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    var lastOut = 0;

    for (var i = 0; i < bufferSize; i += 1) {
      var white = Math.random() * 2 - 1;
      // Kahverengi/pembe karışımı yumuşak gürültü
      lastOut = (lastOut + 0.028 * white) / 1.028;
      data[i] = mode === 'rain' ? (white * 0.25 + lastOut * 1.9) : (lastOut * 3.1);
    }

    var source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    var filter = ctx.createBiquadFilter();
    var master = ctx.createGain();
    var volNorm = Math.max(0, Math.min(1, (state.volume || 45) / 100));
    master.gain.value = volNorm * 0.28;

    var nodes = { source: source, filter: filter, master: master, osc: null, lfo: null };

    if (mode === 'cabin') {
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      var osc = ctx.createOscillator();
      var oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 82;
      oscGain.gain.value = 0.08;
      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start();
      nodes.osc = osc;
    } else if (mode === 'rain') {
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 0.55;
      master.gain.value = volNorm * 0.22;
    } else if (mode === 'wind') {
      filter.type = 'bandpass';
      filter.frequency.value = 420;
      filter.Q.value = 2.0;
      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 210;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      nodes.lfo = lfo;
      master.gain.value = volNorm * 0.24;
    }

    source.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);
    source.start();

    ui.ambientNodes = nodes;
    syncAudioUI();
  }

  function setAmbientVolume(val) {
    state.volume = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    if (ui.ambientNodes && ui.ambientNodes.master && ui.audioCtx) {
      var scale = state.soundMode === 'cabin' ? 0.28 : (state.soundMode === 'wind' ? 0.24 : 0.22);
      ui.ambientNodes.master.gain.setTargetAtTime((state.volume / 100) * scale, ui.audioCtx.currentTime, 0.08);
    }
    saveState();
  }

  function playChime(type) {
    if (!state.settings.chime) return;
    var ctx = ensureAudioContext();
    if (!ctx) return;

    var seq = type === 'landing'
      ? [523.25, 659.25, 783.99]
      : (type === 'descent' ? [783.99, 587.33] : [659.25, 880.0]);
    var start = ctx.currentTime + 0.04;

    seq.forEach(function (freq, idx) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      var t0 = start + idx * 0.18;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
  }

  function syncAudioUI() {
    var active = state.soundMode && state.soundMode !== 'off';
    var quickBtn = $('btn-audio-quick');
    if (quickBtn) {
      quickBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    var slider = $('live-volume-slider');
    if (slider) {
      slider.value = String(state.volume);
      updateSliderFill(slider);
    }
    var presetWrap = $('live-sound-presets');
    if (presetWrap) {
      var btns = presetWrap.querySelectorAll('.chip[data-sound]');
      btns.forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.getAttribute('data-sound') === state.soundMode);
      });
    }
  }

  /* ------------------------------------------------------------------------
     Wake Lock & Bildirimler
     ------------------------------------------------------------------------ */

  function requestWakeLock() {
    if (!state.settings.wakeLock || !navigator.wakeLock || document.hidden) return;
    if (ui.wakeLockSentinel) return;
    navigator.wakeLock.request('screen')
      .then(function (sentinel) {
        ui.wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', function () {
          ui.wakeLockSentinel = null;
        });
      })
      .catch(function () {});
  }

  function releaseWakeLock() {
    if (ui.wakeLockSentinel) {
      ui.wakeLockSentinel.release().catch(function () {});
      ui.wakeLockSentinel = null;
    }
  }

  function syncNotificationButton() {
    var btn = $('btn-enable-notif');
    if (!btn) return;
    if (!('Notification' in window)) {
      btn.textContent = 'Desteklenmiyor';
      btn.disabled = true;
      return;
    }
    if (Notification.permission === 'granted') {
      btn.textContent = 'Açık';
      btn.disabled = true;
    } else if (Notification.permission === 'denied') {
      btn.textContent = 'Engellendi';
      btn.disabled = true;
    } else {
      btn.textContent = 'İzin Ver';
      btn.disabled = false;
    }
  }

  function sendLandingNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready
        .then(function (reg) {
          return reg.showNotification(title, {
            body: body,
            icon: './icon.svg',
            badge: './icon.svg',
            tag: 'focus-flight-landing'
          });
        })
        .catch(function () {});
    } else {
      try {
        new Notification(title, { body: body, icon: './icon.svg' });
      } catch (err) {}
    }
  }

  /* ------------------------------------------------------------------------
     Harita Motoru (Leaflet + 7 Ücretsiz Katman + Sis + Baş-Yukarı Takip)
     ------------------------------------------------------------------------ */

  var map = null;
  var tileLayerGroup = null;
  var airportMarkersLayer = null;
  var routeDoneLayer = null;
  var routeRemLayer = null;
  var originMarker = null;
  var destMarker = null;
  var planeMarker = null;
  var fogCloudPattern = null;
  var fogRafId = null;

  function splitAntimeridian(points) {
    if (!points || points.length < 2) return [points || []];
    var segments = [];
    var current = [points[0]];
    for (var i = 1; i < points.length; i += 1) {
      var prev = points[i - 1];
      var next = points[i];
      if (Math.abs(next[1] - prev[1]) > 180) {
        segments.push(current);
        current = [next];
      } else {
        current.push(next);
      }
    }
    if (current.length) segments.push(current);
    return segments;
  }

  function initMap() {
    if (typeof window.L === 'undefined') {
      activateFallbackMap();
      return;
    }

    try {
      map = L.map('map', {
        center: [39.5, 32.8],
        zoom: 5,
        minZoom: 2,
        maxZoom: 18,
        zoomControl: false,
        worldCopyJump: true,
        preferCanvas: false,
        attributionControl: true
      });

      tileLayerGroup = L.layerGroup().addTo(map);
      routeRemLayer = L.layerGroup().addTo(map);
      routeDoneLayer = L.layerGroup().addTo(map);
      airportMarkersLayer = L.layerGroup().addTo(map);

      applyMapLayer(state.settings.mapLayer, true);

      map.on('moveend zoomend resize', function () {
        refreshVisibleAirportMarkers();
        scheduleFogDraw(true);
      });

      map.on('move zoom', function () {
        scheduleFogDraw(false);
      });

      map.on('dragstart', function () {
        if (!ui.isAutoMoving && state.activeFlight && state.cameraMode !== 'free') {
          setCameraMode('free', true);
          showToast('Kamera serbest moda geçti. Uçağa dönmek için "Uçağa Dön" butonuna bas.', '');
        }
      });

      map.on('click', function (event) {
        if (!ui.pinMode) return;
        handleMapCoordinatePick(event.latlng.lat, event.latlng.lng);
      });

      document.body.classList.remove('using-fallback-map');
      ui.mapMode = 'leaflet';
      updateFogVisibility();
      refreshVisibleAirportMarkers();
      drawRouteOverlay();
    } catch (err) {
      console.warn('Leaflet başlatılamadı, yedek harita açılıyor:', err);
      activateFallbackMap();
    }
  }

  function activateFallbackMap() {
    ui.mapMode = 'fallback';
    document.body.classList.add('using-fallback-map');
    var fb = $('fallback-map');
    if (fb && !fb._ffBound) {
      fb._ffBound = true;
      fb.addEventListener('click', function (event) {
        if (!ui.pinMode) return;
        var rect = fb.getBoundingClientRect();
        var x = event.clientX - rect.left;
        var y = event.clientY - rect.top;
        var lon = (x / rect.width) * 360 - 180;
        var lat = 85 - (y / rect.height) * 170;
        handleMapCoordinatePick(lat, lon);
      });
    }
    drawFallbackMap();
  }

  function applyMapLayer(layerKey, silent) {
    var key = MAP_LAYERS[layerKey] ? layerKey : 'dark';
    var cfg = MAP_LAYERS[key];
    state.settings.mapLayer = key;

    var selectEl = $('setting-map-layer');
    if (selectEl) selectEl.value = key;

    if (map && tileLayerGroup) {
      var container = map.getContainer();
      MAP_LAYER_ORDER.forEach(function (k) {
        container.classList.remove(MAP_LAYERS[k].containerClass);
      });
      container.classList.add(cfg.containerClass);

      tileLayerGroup.clearLayers();
      cfg.urls.forEach(function (entry) {
        L.tileLayer(entry.url, entry.options).addTo(tileLayerGroup);
      });
    }

    if (!silent) {
      showLayerChip(cfg.name);
    }
    scheduleFogDraw(true);
    saveState();
  }

  function cycleMapLayer() {
    var idx = MAP_LAYER_ORDER.indexOf(state.settings.mapLayer);
    var nextKey = MAP_LAYER_ORDER[(idx + 1) % MAP_LAYER_ORDER.length];
    applyMapLayer(nextKey, false);
  }

  function createPlaneIcon(headingDeg) {
    var deg = Number(headingDeg) || 0;
    return L.divIcon({
      className: 'ff-plane-icon',
      iconSize: [46, 46],
      iconAnchor: [23, 23],
      html:
        '<div class="ff-plane-wrap" style="transform: rotate(' + deg + 'deg);">' +
          '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
            '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>' +
          '</svg>' +
        '</div>'
    });
  }

  function createEndpointIcon(code, isDest) {
    return L.divIcon({
      className: 'ff-endpoint-icon',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html:
        '<div class="ff-endpoint-wrap' + (isDest ? ' is-dest' : '') + '">' +
          '<span class="ff-endpoint-core"></span>' +
          '<span class="ff-endpoint-label">' + escapeHtml(code) + '</span>' +
        '</div>'
    });
  }

  function buildAirportPopupHtml(airport) {
    var origin = getOriginAirport();
    var dist = FA.haversineKm(origin.lat, origin.lon, airport.lat, airport.lon);
    var mins = FA.estimateFlightMinutes(dist);
    var discovered = isAirportDiscovered(airport);

    var badges = '';
    if (airport.closed) {
      badges += '<span class="ff-popup-badge">KAPALI' + (airport.closedYear ? ' ' + airport.closedYear : '') + '</span>';
    }
    if (state.settings.fogEnabled && !discovered) {
      badges += '<span class="ff-popup-badge">SİSLİ</span>';
    }

    var metaLine = airport.code === origin.code
      ? 'Mevcut kalkış noktası'
      : (formatDistance(dist) + ' • Ortalama ' + formatDurationMinutes(mins));

    return (
      '<div class="ff-popup-title">' +
        '<span class="ff-popup-code">' + escapeHtml(airport.code) + '</span>' +
        '<span>' + escapeHtml(airport.city) + '</span>' +
        badges +
      '</div>' +
      '<div class="ff-popup-sub">' + escapeHtml(airport.name) + ' • ' + escapeHtml(airport.country) + '</div>' +
      '<div class="ff-popup-meta">' + escapeHtml(metaLine) + '</div>' +
      '<div class="ff-popup-actions">' +
        '<button type="button" class="ff-popup-btn" data-popup-act="origin" data-code="' + escapeHtml(airport.code) + '">Kalkış Yap</button>' +
        '<button type="button" class="ff-popup-btn is-primary" data-popup-act="dest" data-code="' + escapeHtml(airport.code) + '">Varış Yap</button>' +
      '</div>'
    );
  }

  function refreshVisibleAirportMarkers() {
    if (!map || !airportMarkersLayer) return;
    airportMarkersLayer.clearLayers();

    var origin = getOriginAirport();
    var dest = getDestAirport();
    var always = new Set([origin.code, dest.code]);
    if (state.activeFlight) {
      always.add(state.activeFlight.originCode);
      always.add(state.activeFlight.destCode);
    }

    var b = map.getBounds();
    var list = FA.getInBounds(
      {
        south: b.getSouth() - 2,
        north: b.getNorth() + 2,
        west: b.getWest() - 4,
        east: b.getEast() + 4
      },
      {
        zoom: map.getZoom(),
        maxPoints: map.getZoom() >= 6 ? 210 : 145,
        includeClosed: state.settings.showClosed,
        alwaysIncludeCodes: always
      }
    );

    list.forEach(function (airport) {
      if (always.has(airport.code)) return;

      var classes = ['ff-airport-dot'];
      if (airport.closed) {
        classes.push('is-closed');
      } else if (isAirportDiscovered(airport)) {
        classes.push('is-discovered');
      } else if (state.settings.fogEnabled) {
        classes.push('is-fog');
      }

      var icon = L.divIcon({
        className: 'ff-airport-icon',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
        html: '<div class="' + classes.join(' ') + '"></div>'
      });

      var marker = L.marker([airport.lat, airport.lon], { icon: icon, riseOnHover: true });
      marker.bindPopup(function () {
        return buildAirportPopupHtml(airport);
      }, { closeButton: false, offset: [0, -6] });

      marker.on('popupopen', function (ev) {
        var el = ev.popup.getElement();
        if (!el) return;
        var btns = el.querySelectorAll('[data-popup-act]');
        btns.forEach(function (btn) {
          btn.onclick = function () {
            if (state.activeFlight) {
              showToast('Aktif uçuş sırasında rota değiştirilemez.', 'warn');
              map.closePopup();
              return;
            }
            var act = btn.getAttribute('data-popup-act');
            var code = btn.getAttribute('data-code');
            map.closePopup();
            if (act === 'origin') {
              selectOrigin(code, false);
            } else {
              selectDestination(code, true);
            }
          };
        });
      });

      marker.addTo(airportMarkersLayer);
    });
  }

  function updatePlaneVisual(lat, lon, headingDeg) {
    ui.currentHeading = headingDeg;
    if (!map) return;

    if (!planeMarker) {
      planeMarker = L.marker([lat, lon], {
        icon: createPlaneIcon(headingDeg),
        zIndexOffset: 900,
        interactive: false
      }).addTo(map);
    } else {
      planeMarker.setLatLng([lat, lon]);
      var el = planeMarker.getElement();
      var wrap = el ? el.querySelector('.ff-plane-wrap') : null;
      if (wrap) {
        wrap.style.transform = 'rotate(' + headingDeg + 'deg)';
      } else {
        planeMarker.setIcon(createPlaneIcon(headingDeg));
      }
    }

    updateMapHeadingTransform(headingDeg);
  }

  function updateMapHeadingTransform(headingDeg) {
    var rotator = $('map-rotator');
    var compass = $('hud-compass');
    var needle = $('hud-compass-needle');
    if (!rotator) return;

    var isHeading = Boolean(state.activeFlight && state.cameraMode === 'heading' && ui.mapMode === 'leaflet');
    if (isHeading) {
      var targetRot = -headingDeg;
      var delta = shortestAngleDelta(ui.cumulativeMapRot, targetRot);
      ui.cumulativeMapRot += delta;
      rotator.style.setProperty('--map-rot', ui.cumulativeMapRot.toFixed(2) + 'deg');
      rotator.style.setProperty('--label-counter-rot', (-ui.cumulativeMapRot).toFixed(2) + 'deg');
      if (compass) compass.hidden = false;
      if (needle) needle.style.transform = 'rotate(' + ui.cumulativeMapRot.toFixed(2) + 'deg)';
    } else {
      ui.cumulativeMapRot = 0;
      rotator.style.setProperty('--map-rot', '0deg');
      rotator.style.setProperty('--label-counter-rot', '0deg');
      if (compass) compass.hidden = true;
    }
  }

  function drawRouteOverlay() {
    if (ui.mapMode === 'fallback') {
      drawFallbackMap();
      return;
    }
    if (!map || !routeRemLayer || !routeDoneLayer) return;

    routeRemLayer.clearLayers();
    routeDoneLayer.clearLayers();

    var o;
    var d;
    var progress = 0;

    if (state.activeFlight) {
      o = FA.getByCode(state.activeFlight.originCode) || state.activeFlight.originSnapshot;
      d = FA.getByCode(state.activeFlight.destCode) || state.activeFlight.destSnapshot;
      var times = getFlightProgress(state.activeFlight);
      progress = times.fraction;
    } else {
      o = getOriginAirport();
      d = getDestAirport();
    }

    if (!o || !d) return;

    var fullPts = FA.sampleRoutePoints(o.lat, o.lon, d.lat, d.lon, 72);

    if (state.activeFlight && progress > 0) {
      var splitIdx = Math.max(1, Math.min(fullPts.length - 1, Math.round(progress * (fullPts.length - 1))));
      var donePts = fullPts.slice(0, splitIdx + 1);
      var remPts = fullPts.slice(splitIdx);

      splitAntimeridian(donePts).forEach(function (seg) {
        if (seg.length < 2) return;
        L.polyline(seg, {
          color: '#38bdf8',
          weight: 3.5,
          opacity: 0.96,
          interactive: false
        }).addTo(routeDoneLayer);
      });

      splitAntimeridian(remPts).forEach(function (seg) {
        if (seg.length < 2) return;
        L.polyline(seg, {
          color: '#cbd5e1',
          weight: 2.2,
          dashArray: '6, 8',
          opacity: 0.65,
          interactive: false
        }).addTo(routeRemLayer);
      });
    } else {
      splitAntimeridian(fullPts).forEach(function (seg) {
        if (seg.length < 2) return;
        L.polyline(seg, {
          color: '#38bdf8',
          weight: 2.6,
          dashArray: '7, 8',
          opacity: 0.85,
          interactive: false
        }).addTo(routeRemLayer);
      });
    }

    // Kalkış ve Varış işaretçileri
    if (originMarker) map.removeLayer(originMarker);
    if (destMarker) map.removeLayer(destMarker);

    originMarker = L.marker([o.lat, o.lon], {
      icon: createEndpointIcon(o.code, false),
      zIndexOffset: 600,
      interactive: false
    }).addTo(map);

    destMarker = L.marker([d.lat, d.lon], {
      icon: createEndpointIcon(d.code, true),
      zIndexOffset: 620,
      interactive: false
    }).addTo(map);

    var pos = FA.interpolateGreatCircle(o.lat, o.lon, d.lat, d.lon, state.activeFlight ? progress : 0);
    updatePlaneVisual(pos.lat, pos.lon, pos.heading);
    scheduleFogDraw(true);
  }

  function fitRouteBounds(animated) {
    if (ui.mapMode === 'fallback') {
      drawFallbackMap();
      return;
    }
    if (!map) return;

    var o = state.activeFlight
      ? (FA.getByCode(state.activeFlight.originCode) || state.activeFlight.originSnapshot)
      : getOriginAirport();
    var d = state.activeFlight
      ? (FA.getByCode(state.activeFlight.destCode) || state.activeFlight.destSnapshot)
      : getDestAirport();
    if (!o || !d) return;

    var pts = FA.sampleRoutePoints(o.lat, o.lon, d.lat, d.lon, 24);
    var isDesktop = window.innerWidth >= 900;
    var bounds = L.latLngBounds(pts);

    ui.isAutoMoving = true;
    map.fitBounds(bounds, {
      paddingTopLeft: isDesktop ? [440, 88] : [42, 82],
      paddingBottomRight: isDesktop ? [60, 60] : [42, ui.sheetState === 'expanded' ? 320 : 165],
      maxZoom: 8,
      animate: animated !== false
    });
    setTimeout(function () { ui.isAutoMoving = false; }, 350);
  }

  function centerOnPlane(zoomLevel, animate) {
    if (!map || !state.activeFlight) return;
    var o = FA.getByCode(state.activeFlight.originCode) || state.activeFlight.originSnapshot;
    var d = FA.getByCode(state.activeFlight.destCode) || state.activeFlight.destSnapshot;
    var times = getFlightProgress(state.activeFlight);
    var pos = FA.interpolateGreatCircle(o.lat, o.lon, d.lat, d.lon, times.fraction);

    ui.isAutoMoving = true;
    var targetZoom = typeof zoomLevel === 'number' ? zoomLevel : map.getZoom();
    map.setView([pos.lat, pos.lon], targetZoom, {
      animate: animate !== false,
      duration: 0.45
    });
    setTimeout(function () { ui.isAutoMoving = false; }, 220);
  }

  function setCameraMode(mode, silent) {
    var nextMode = (mode === 'free' || mode === 'north' || mode === 'heading') ? mode : 'north';
    state.cameraMode = nextMode;
    if (nextMode !== 'free') {
      state.lastFollowMode = nextMode;
    }

    var rotator = $('map-rotator');
    var shouldRotate = Boolean(state.activeFlight && nextMode === 'heading' && ui.mapMode === 'leaflet');
    if (rotator) {
      var wasRotate = rotator.classList.contains('is-heading-mode');
      rotator.classList.toggle('is-heading-mode', shouldRotate);
      if (wasRotate !== shouldRotate && map) {
        map.invalidateSize({ animate: false });
      }
    }

    updateMapHeadingTransform(ui.currentHeading);
    syncCameraControlsUI();

    if (state.activeFlight && map) {
      if (nextMode === 'free') {
        // olduğu yerde kalsın
      } else if (state.cameraZoom === 'fit' && nextMode === 'north') {
        fitRouteBounds(true);
      } else {
        var z = ZOOM_PRESETS[state.cameraZoom];
        centerOnPlane(typeof z === 'number' ? z : 6, true);
      }
    }

    scheduleFogDraw(true);
    if (!silent) saveState();
  }

  function setCameraZoomPreset(preset) {
    if (!ZOOM_PRESETS[preset]) return;
    state.cameraZoom = preset;
    syncCameraControlsUI();

    if (state.activeFlight && map) {
      if (preset === 'fit') {
        if (state.cameraMode === 'heading') {
          setCameraMode('north', true);
        }
        fitRouteBounds(true);
      } else {
        if (state.cameraMode === 'free') {
          setCameraMode(state.lastFollowMode || 'north', true);
        }
        centerOnPlane(ZOOM_PRESETS[preset], true);
      }
    }
    saveState();
  }

  function syncCameraControlsUI() {
    var modeWrap = $('camera-mode-group');
    if (modeWrap) {
      modeWrap.querySelectorAll('.seg-btn[data-camera-mode]').forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.getAttribute('data-camera-mode') === state.cameraMode);
      });
    }
    var zoomWrap = $('camera-zoom-group');
    if (zoomWrap) {
      zoomWrap.querySelectorAll('.chip[data-zoom-preset]').forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.getAttribute('data-zoom-preset') === state.cameraZoom);
      });
    }
  }

  /* ------------------------------------------------------------------------
     Sisli Harita Motoru (Fog of War — Bulut Maskesi)
     ------------------------------------------------------------------------ */

  function buildCloudPattern(ctx, cloudTint) {
    var tile = document.createElement('canvas');
    tile.width = 256;
    tile.height = 256;
    var tctx = tile.getContext('2d');
    if (!tctx) return null;

    var puffs = [
      [36, 48, 74], [128, 32, 68], [212, 82, 80],
      [68, 148, 86], [176, 168, 76], [28, 224, 64],
      [142, 232, 70], [228, 210, 62]
    ];
    puffs.forEach(function (p) {
      var g = tctx.createRadialGradient(p[0], p[1], 4, p[0], p[1], p[2]);
      g.addColorStop(0, cloudTint);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      tctx.fillStyle = g;
      tctx.beginPath();
      tctx.arc(p[0], p[1], p[2], 0, Math.PI * 2);
      tctx.fill();
    });
    return ctx.createPattern(tile, 'repeat');
  }

  function updateFogVisibility() {
    var canvas = $('fog-canvas');
    var toggleBtn = $('btn-fog-toggle');
    var switchEl = $('setting-fog-enabled');
    var enabled = Boolean(state.settings.fogEnabled);

    if (canvas) canvas.classList.toggle('is-hidden', !enabled);
    if (toggleBtn) toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (switchEl) switchEl.checked = enabled;

    if (enabled) scheduleFogDraw(true);
  }

  function scheduleFogDraw(force) {
    if (!state.settings.fogEnabled || ui.mapMode !== 'leaflet' || !map) return;
    var now = performance.now();
    if (!force && now - ui.lastFogDrawTime < 28) {
      if (!fogRafId) {
        fogRafId = requestAnimationFrame(function () {
          fogRafId = null;
          drawFogCanvas();
        });
      }
      return;
    }
    if (fogRafId) cancelAnimationFrame(fogRafId);
    fogRafId = requestAnimationFrame(function () {
      fogRafId = null;
      drawFogCanvas();
    });
  }

  function kmToPixels(km, lat, zoom) {
    var cosLat = Math.max(0.22, Math.abs(Math.cos(lat * Math.PI / 180)));
    var metersPerPx = 40075016.686 * cosLat / Math.pow(2, zoom + 8);
    var px = (km * 1000) / Math.max(metersPerPx, 1);
    return Math.max(22, Math.min(980, px));
  }

  function punchClearCircle(ctx, w, h, lat, lon, radiusKm, zoom, softStop) {
    var offsets = [-360, 0, 360];
    var r = kmToPixels(radiusKm, lat, zoom);
    var stop = typeof softStop === 'number' ? softStop : 0.42;

    for (var i = 0; i < offsets.length; i += 1) {
      var pt = map.latLngToContainerPoint([lat, lon + offsets[i]]);
      if (pt.x + r < -40 || pt.x - r > w + 40 || pt.y + r < -40 || pt.y - r > h + 40) continue;
      var grad = ctx.createRadialGradient(pt.x, pt.y, r * stop, pt.x, pt.y, r);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFogCanvas() {
    var canvas = $('fog-canvas');
    if (!canvas || !map || !state.settings.fogEnabled) return;
    ui.lastFogDrawTime = performance.now();

    var rect = canvas.getBoundingClientRect();
    var cssW = Math.round(canvas.clientWidth || rect.width);
    var cssH = Math.round(canvas.clientHeight || rect.height);
    if (!cssW || !cssH) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 1.35);
    var targetW = Math.round(cssW * dpr);
    var targetH = Math.round(cssH * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      fogCloudPattern = null;
    }

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    var layerCfg = MAP_LAYERS[state.settings.mapLayer] || MAP_LAYERS.dark;
    ctx.fillStyle = layerCfg.fogColor;
    ctx.fillRect(0, 0, cssW, cssH);

    // Hafif bulut dokusu
    var tintKey = layerCfg.cloudTint;
    if (!fogCloudPattern || fogCloudPattern._tint !== tintKey) {
      var pat = buildCloudPattern(ctx, tintKey);
      if (pat) {
        pat._tint = tintKey;
        fogCloudPattern = pat;
      }
    }
    if (fogCloudPattern) {
      ctx.fillStyle = fogCloudPattern;
      ctx.fillRect(0, 0, cssW, cssH);
    }

    // Açılmış alanları sisten temizle
    ctx.globalCompositeOperation = 'destination-out';
    var zoom = map.getZoom();

    var home = getHomeAirport();
    if (home) {
      punchClearCircle(ctx, cssW, cssH, home.lat, home.lon, getFogHomeRadiusKm(), zoom, 0.36);
    }

    // Ziyaret edilmiş meydanlar
    discoveredSet.forEach(function (code) {
      var a = FA.getByCode(code);
      if (!a) return;
      if (home && a.code === home.code) return;
      punchClearCircle(ctx, cssW, cssH, a.lat, a.lon, 250, zoom, 0.34);
    });

    // Geçmiş uçuş koridorları
    var corridors = state.corridors || [];
    for (var c = 0; c < corridors.length; c += 1) {
      var cor = corridors[c];
      var dist = FA.haversineKm(cor.lat1, cor.lon1, cor.lat2, cor.lon2);
      var steps = Math.max(3, Math.min(10, Math.ceil(dist / 500)));
      for (var s = 0; s <= steps; s += 1) {
        var p = FA.interpolateGreatCircle(cor.lat1, cor.lon1, cor.lat2, cor.lon2, s / steps);
        punchClearCircle(ctx, cssW, cssH, p.lat, p.lon, 185, zoom, 0.25);
      }
    }

    // Aktif uçuşta ilerlenen mesafeyi canlı aç
    if (state.activeFlight) {
      var fo = FA.getByCode(state.activeFlight.originCode) || state.activeFlight.originSnapshot;
      var fd = FA.getByCode(state.activeFlight.destCode) || state.activeFlight.destSnapshot;
      if (fo && fd) {
        var progress = getFlightProgress(state.activeFlight).fraction;
        var liveSteps = Math.max(2, Math.min(12, Math.ceil(progress * 12)));
        for (var ls = 0; ls <= liveSteps; ls += 1) {
          var lf = (ls / liveSteps) * progress;
          var lp = FA.interpolateGreatCircle(fo.lat, fo.lon, fd.lat, fd.lon, lf);
          punchClearCircle(ctx, cssW, cssH, lp.lat, lp.lon, 210, zoom, 0.32);
        }
      }
    } else {
      // Seçili varış noktası için hafif hedef penceresi (amber işaretçi görünsün)
      var dest = getDestAirport();
      if (dest) {
        punchClearCircle(ctx, cssW, cssH, dest.lat, dest.lon, 110, zoom, 0.15);
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     Yedek Canvas Harita (Leaflet yüklenemezse çevrimdışı çalışır)
     ------------------------------------------------------------------------ */

  function drawFallbackMap() {
    var canvas = $('fallback-map');
    if (!canvas) return;
    var w = window.innerWidth;
    var h = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, 0, w, h);

    function project(lat, lon) {
      return [((lon + 180) / 360) * w, ((85 - lat) / 170) * h];
    }

    // Enlem/boylam ızgarası
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (var lon = -150; lon <= 150; lon += 30) {
      var x = project(0, lon)[0];
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (var lat = -60; lat <= 60; lat += 30) {
      var y = project(lat, 0)[1];
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Havalimanları (hızlı örnekleme)
    var all = FA.getAll();
    var step = Math.max(1, Math.floor(all.length / 450));
    for (var i = 0; i < all.length; i += step) {
      var a = all[i];
      if (!state.settings.showClosed && a.closed) continue;
      var pt = project(a.lat, a.lon);
      ctx.fillStyle = a.closed ? 'rgba(167,139,250,0.6)' : (isAirportDiscovered(a) ? 'rgba(16,185,129,0.85)' : 'rgba(148,163,184,0.35)');
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], a.type === 'large_airport' ? 2.6 : 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rota çizgisi
    var o = state.activeFlight
      ? (FA.getByCode(state.activeFlight.originCode) || state.activeFlight.originSnapshot)
      : getOriginAirport();
    var d = state.activeFlight
      ? (FA.getByCode(state.activeFlight.destCode) || state.activeFlight.destSnapshot)
      : getDestAirport();
    if (!o || !d) return;

    var pts = FA.sampleRoutePoints(o.lat, o.lon, d.lat, d.lon, 48);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    pts.forEach(function (p, idx) {
      var xy = project(p[0], p[1]);
      if (idx === 0 || Math.abs(p[1] - pts[idx - 1][1]) > 180) ctx.moveTo(xy[0], xy[1]);
      else ctx.lineTo(xy[0], xy[1]);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    var po = project(o.lat, o.lon);
    var pd = project(d.lat, d.lon);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(po[0], po[1], 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.arc(pd[0], pd[1], 5.5, 0, Math.PI * 2); ctx.fill();

    if (state.activeFlight) {
      var frac = getFlightProgress(state.activeFlight).fraction;
      var pos = FA.interpolateGreatCircle(o.lat, o.lon, d.lat, d.lon, frac);
      var pp = project(pos.lat, pos.lon);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(pp[0], pp[1], 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  /* ------------------------------------------------------------------------
     Rota Seçimi, Süreye Göre Hedef Bulma & Planlama Ekranı
     ------------------------------------------------------------------------ */

  function setPlanMode(mode) {
    state.planMode = mode === 'route' ? 'route' : 'duration';
    var wrap = $('plan-mode-switch');
    if (wrap) {
      wrap.querySelectorAll('.seg-btn[data-plan-mode]').forEach(function (btn) {
        var sel = btn.getAttribute('data-plan-mode') === state.planMode;
        btn.classList.toggle('is-selected', sel);
        btn.setAttribute('aria-selected', sel ? 'true' : 'false');
      });
    }
    var durPanel = $('panel-mode-duration');
    var routePanel = $('panel-mode-route');
    if (durPanel) durPanel.hidden = state.planMode !== 'duration';
    if (routePanel) routePanel.hidden = state.planMode !== 'route';

    if (state.planMode === 'duration') {
      renderDurationMatches();
    }
    saveState();
  }

  function selectOrigin(code, fitMap) {
    var airport = FA.getByCode(code);
    if (!airport) return;
    state.originCode = airport.code;

    if (state.destCode === state.originCode) {
      var alt = FA.findByDuration(airport, state.targetMinutes || 45, {
        includeClosed: state.settings.showClosed,
        limit: 4
      });
      if (alt.items && alt.items.length) {
        state.destCode = alt.items[0].airport.code;
      }
    }

    updatePlanUI();
    drawRouteOverlay();
    refreshVisibleAirportMarkers();
    if (fitMap !== false) fitRouteBounds(true);
    saveState();
  }

  function selectDestination(code, switchToRouteMode) {
    var airport = FA.getByCode(code);
    if (!airport) return;
    var origin = getOriginAirport();
    if (airport.code === origin.code) {
      showToast('Kalkış ve varış aynı havalimanı olamaz.', 'warn');
      return;
    }

    state.destCode = airport.code;
    if (switchToRouteMode) {
      setPlanMode('route');
    }
    updatePlanUI();
    drawRouteOverlay();
    refreshVisibleAirportMarkers();
    fitRouteBounds(true);
    saveState();
  }

  function swapRoute() {
    var prevO = state.originCode;
    state.originCode = state.destCode;
    state.destCode = prevO;
    updatePlanUI();
    drawRouteOverlay();
    fitRouteBounds(true);
    saveState();
  }

  function updatePlanUI() {
    var origin = getOriginAirport();
    var dest = getDestAirport();
    var distKm = FA.haversineKm(origin.lat, origin.lon, dest.lat, dest.lon);
    var realMins = FA.estimateFlightMinutes(distKm);
    var heading = FA.bearingDeg(origin.lat, origin.lon, dest.lat, dest.lon);

    $('origin-code').textContent = origin.code;
    $('origin-city').textContent = origin.city;
    $('dest-code').textContent = dest.code;
    $('dest-city').textContent = dest.city;

    $('meta-distance').textContent = formatDistance(distKm);
    $('meta-real-time').textContent = formatDurationMinutes(realMins);
    $('meta-heading').textContent = padHeading(heading);
    $('locked-duration-display').textContent = formatDurationMinutes(realMins);

    // Rozetler (Kapalı / Keşfedilmemiş)
    var badgesEl = $('selected-route-badges');
    if (badgesEl) {
      var html = '';
      if (dest.closed) {
        html += '<span class="status-tag status-tag-closed">KAPALI MEYDAN' + (dest.closedYear ? ' (' + dest.closedYear + ')' : '') + '</span>';
      }
      if (state.settings.fogEnabled && !isAirportDiscovered(dest)) {
        html += '<span class="status-tag status-tag-fog">YENİ KEŞİF</span>';
      } else if (discoveredSet.has(dest.code)) {
        html += '<span class="status-tag status-tag-open">KEŞFEDİLDİ</span>';
      }
      badgesEl.innerHTML = html;
      badgesEl.hidden = !html;
    }

    // Süre seçici readout & slider
    var target = state.targetMinutes || 45;
    $('duration-target-display').textContent = formatDurationMinutes(target);
    var slider = $('duration-target-slider');
    if (slider) {
      slider.value = String(Math.max(20, Math.min(720, target)));
      updateSliderFill(slider);
    }
    $('duration-presets').querySelectorAll('.chip[data-minutes]').forEach(function (chip) {
      chip.classList.toggle('is-selected', Number(chip.getAttribute('data-minutes')) === Number(target));
    });

    // Odak etiketi & koltuk
    $('seat-display').textContent = state.seat;
    $('tag-selector').querySelectorAll('.chip[data-tag]').forEach(function (chip) {
      chip.classList.toggle('is-selected', chip.getAttribute('data-tag') === state.tag);
    });

    // Ana buton etiketi
    $('btn-start-flight-label').textContent = 'Biniş Kartı • ' + formatDurationMinutes(realMins);

    renderDurationMatches();
    updateMiniBar();
  }

  function renderDurationMatches() {
    var listEl = $('duration-dest-list');
    var countEl = $('duration-match-count');
    if (!listEl) return;

    var origin = getOriginAirport();
    var dest = getDestAirport();
    var target = state.targetMinutes || 45;

    var fogBtn = $('btn-filter-only-fog');
    var closedBtn = $('btn-filter-closed');
    if (fogBtn) fogBtn.setAttribute('aria-pressed', state.finderOnlyFog ? 'true' : 'false');
    if (closedBtn) closedBtn.setAttribute('aria-pressed', state.finderOnlyClosed ? 'true' : 'false');

    var res = FA.findByDuration(origin, target, {
      includeClosed: state.settings.showClosed,
      onlyClosed: state.finderOnlyClosed,
      undiscoveredOnly: state.finderOnlyFog,
      isDiscoveredFn: isAirportDiscovered,
      limit: 30
    });

    if (countEl) {
      countEl.textContent = res.items.length + ' meydan';
    }

    if (!res.items.length) {
      listEl.innerHTML = '<p class="empty-hint">Bu filtrelerle uygun havalimanı bulunamadı. Filtreleri gevşetebilir veya süreyi değiştirebilirsin.</p>';
      return;
    }

    var html = '';
    res.items.forEach(function (entry) {
      var a = entry.airport;
      var selClass = a.code === dest.code ? ' is-selected' : '';
      var tags = '';
      if (a.closed) tags += ' • Kapalı';
      else if (state.settings.fogEnabled && !isAirportDiscovered(a)) tags += ' • Sisli';

      html +=
        '<button type="button" class="dest-item' + selClass + '" data-pick-dest="' + escapeHtml(a.code) + '" role="option" aria-selected="' + (a.code === dest.code ? 'true' : 'false') + '">' +
          '<span class="dest-item-code">' + escapeHtml(a.code) + '</span>' +
          '<span class="dest-item-info">' +
            '<strong>' + escapeHtml(a.city) + '</strong>' +
            '<span>' + escapeHtml(a.name) + ' • ' + escapeHtml(a.country) + escapeHtml(tags) + '</span>' +
          '</span>' +
          '<span class="dest-item-meta">' +
            '<strong>' + escapeHtml(formatDurationMinutes(entry.minutes)) + '</strong>' +
            '<span>' + escapeHtml(formatDistance(entry.distanceKm)) + '</span>' +
          '</span>' +
        '</button>';
    });
    listEl.innerHTML = html;

    listEl.querySelectorAll('[data-pick-dest]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-pick-dest');
        state.destCode = code;
        updatePlanUI();
        drawRouteOverlay();
        fitRouteBounds(true);
        saveState();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Haritadan Nokta Seçim Modu (Pin Mode)
     ------------------------------------------------------------------------ */

  function enterPinMode(target) {
    if (state.activeFlight) {
      showToast('Uçuş devam ederken yeni rota seçilemez.', 'warn');
      return;
    }
    ui.pinMode = true;
    ui.pinTarget = target === 'origin' ? 'origin' : 'dest';
    syncPinBanner();
    setSheetState('collapsed');
  }

  function exitPinMode() {
    ui.pinMode = false;
    syncPinBanner();
  }

  function syncPinBanner() {
    var banner = $('pin-banner');
    var btn = $('btn-pin-mode');
    if (btn) btn.setAttribute('aria-pressed', ui.pinMode ? 'true' : 'false');
    if (!banner) return;
    banner.hidden = !ui.pinMode;
    if (ui.pinMode) {
      $('pin-banner-title').textContent = ui.pinTarget === 'origin' ? 'Kalkış meydanı seç' : 'Varış meydanı seç';
      $('pin-banner-desc').textContent = 'Haritada dokunduğun noktaya en yakın havalimanı seçilir.';
      $('btn-pin-target-toggle').textContent = ui.pinTarget === 'origin' ? 'Varışa Geç' : 'Kalkışa Geç';
    }
  }

  function handleMapCoordinatePick(lat, lon) {
    var nearest = FA.findNearest(lat, lon, { includeClosed: state.settings.showClosed });
    if (!nearest || !nearest.airport) return;
    var airport = nearest.airport;
    exitPinMode();

    if (ui.pinTarget === 'origin') {
      selectOrigin(airport.code, true);
      showToast('Kalkış seçildi: ' + airport.code + ' — ' + airport.city, 'success');
    } else {
      selectDestination(airport.code, true);
      showToast('Varış seçildi: ' + airport.code + ' — ' + airport.city, 'success');
    }
    setSheetState('expanded');
  }

  /* ------------------------------------------------------------------------
     GPS Konum Bulma
     ------------------------------------------------------------------------ */

  function findMyLocation(callback) {
    if (!navigator.geolocation) {
      showToast('Tarayıcı konum erişimini desteklemiyor.', 'warn');
      return;
    }
    showToast('Konumun alınıyor...', '');
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        var lat = pos.coords.latitude;
        var lon = pos.coords.longitude;
        var nearest = FA.findNearest(lat, lon, { includeClosed: false });
        if (map && ui.mapMode === 'leaflet') {
          if (ui.gpsMarker) map.removeLayer(ui.gpsMarker);
          ui.gpsMarker = L.marker([lat, lon], {
            icon: L.divIcon({
              className: 'ff-gps-icon',
              iconSize: [14, 14],
              iconAnchor: [7, 7],
              html: '<div class="ff-gps-dot"></div>'
            }),
            interactive: false
          }).addTo(map);
        }
        if (nearest && nearest.airport) {
          if (typeof callback === 'function') {
            callback(nearest.airport);
          } else {
            selectOrigin(nearest.airport.code, true);
            showToast('En yakın havalimanı: ' + nearest.airport.code + ' — ' + nearest.airport.city, 'success');
          }
        }
      },
      function () {
        showToast('Konum alınamadı. İzin ayarlarını kontrol edip listeden seçebilirsin.', 'warn');
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 }
    );
  }

  /* ------------------------------------------------------------------------
     İlk Açılış Ekranı & Havalimanı Arama Modalları
     ------------------------------------------------------------------------ */

  function openOnboarding(allowCancel) {
    ui.onboardingAllowCancel = Boolean(allowCancel);
    var scr = $('onboarding-screen');
    if (!scr) return;
    scr.hidden = false;
    $('btn-onboarding-cancel').hidden = !ui.onboardingAllowCancel;
    updateDbNote();
    renderOnboardingList();
    setTimeout(function () {
      var input = $('onboarding-search-input');
      if (input) input.focus();
    }, 120);
  }

  function closeOnboarding() {
    var scr = $('onboarding-screen');
    if (scr) scr.hidden = true;
  }

  function updateDbNote() {
    var stats = FA.getStats();
    var note = $('onboarding-db-note');
    if (note) {
      note.textContent = stats.total.toLocaleString('tr-TR') + ' havalimanı hazır (' + stats.closed.toLocaleString('tr-TR') + ' kapalı).';
    }
    var dbText = $('db-status-text');
    if (dbText) {
      var srcName = stats.source === 'builtin'
        ? 'Yerel başlangıç paketi'
        : (stats.source === 'ourairports' ? 'Küresel OurAirports veritabanı' : 'Özel dosya');
      dbText.textContent = srcName + ' • ' + stats.total.toLocaleString('tr-TR') + ' meydan (' + stats.closed.toLocaleString('tr-TR') + ' kapalı)';
    }
  }

  function renderOnboardingList() {
    var listEl = $('onboarding-airport-list');
    var input = $('onboarding-search-input');
    if (!listEl) return;

    var q = input ? input.value : '';
    var results = FA.search(q, {
      region: ui.onboardingRegion,
      includeClosed: true,
      limit: 65,
      onboarding: !q.trim()
    });

    if (!results.length) {
      listEl.innerHTML = '<p class="empty-hint">Aramana uygun havalimanı bulunamadı.</p>';
      return;
    }

    var html = '';
    results.forEach(function (a) {
      var isCurrent = state.homeCode === a.code;
      var tagHtml = a.closed
        ? '<span class="airport-item-tag">KAPALI</span>'
        : '';
      html +=
        '<button type="button" class="airport-item' + (isCurrent ? ' is-current' : '') + (a.closed ? ' is-closed' : '') + '" data-home-code="' + escapeHtml(a.code) + '">' +
          '<span class="airport-item-code">' + escapeHtml(a.code) + '</span>' +
          '<span class="airport-item-info">' +
            '<strong>' + escapeHtml(a.city) + ' — ' + escapeHtml(a.country) + '</strong>' +
            '<span>' + escapeHtml(a.name) + '</span>' +
          '</span>' +
          '<span class="airport-item-right">' +
            '<span class="airport-item-dist">' + escapeHtml(a.icao || '') + '</span>' +
            tagHtml +
          '</span>' +
        '</button>';
    });
    listEl.innerHTML = html;

    listEl.querySelectorAll('[data-home-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        commitHomeAirport(btn.getAttribute('data-home-code'));
      });
    });
  }

  function commitHomeAirport(code) {
    var airport = FA.getByCode(code);
    if (!airport) return;
    state.homeCode = airport.code;
    state.originCode = airport.code;
    discoveredSet.add(airport.code);

    var suggestion = FA.findByDuration(airport, state.targetMinutes || 45, {
      includeClosed: state.settings.showClosed,
      limit: 6
    });
    if (suggestion.items && suggestion.items.length) {
      state.destCode = suggestion.items[0].airport.code;
    }

    saveState();
    closeOnboarding();
    updatePlanUI();
    renderStatsView();
    refreshVisibleAirportMarkers();
    drawRouteOverlay();
    fitRouteBounds(true);
    scheduleFogDraw(true);
    showToast('Başlangıç noktası: ' + airport.code + ' — ' + airport.city, 'success');
  }

  function openAirportModal(target) {
    if (state.activeFlight) {
      showToast('Aktif uçuş sırasında havalimanı değiştirilemez.', 'warn');
      return;
    }
    ui.airportModalTarget = target === 'origin' ? 'origin' : 'dest';
    $('airport-modal-title').textContent = ui.airportModalTarget === 'origin' ? 'Kalkış Havalimanı Seç' : 'Varış Havalimanı Seç';
    $('airport-modal-subtitle').textContent = 'Şehir, ülke, havalimanı adı veya kod ile ara';
    var input = $('airport-search-input');
    if (input) input.value = '';
    $('modal-airport').hidden = false;
    renderAirportModalList();
    setTimeout(function () {
      if (input) input.focus();
    }, 90);
  }

  function renderAirportModalList() {
    var listEl = $('airport-list');
    var input = $('airport-search-input');
    if (!listEl) return;

    var q = input ? input.value : '';
    var results = FA.search(q, {
      region: ui.airportRegion,
      includeClosed: state.settings.showClosed || ui.airportRegion === 'CLOSED',
      limit: 75
    });

    var origin = getOriginAirport();
    var currentCode = ui.airportModalTarget === 'origin' ? state.originCode : state.destCode;

    if (!results.length) {
      listEl.innerHTML = '<p class="empty-hint">Sonuç bulunamadı. Farklı bir kelime deneyebilir veya tüm dünya veritabanını indirebilirsin.</p>';
      return;
    }

    var html = '';
    results.forEach(function (a) {
      var dist = FA.haversineKm(origin.lat, origin.lon, a.lat, a.lon);
      var mins = FA.estimateFlightMinutes(dist);
      var distText = ui.airportModalTarget === 'origin' || a.code === origin.code
        ? (a.icao || '')
        : formatDurationMinutes(mins);
      var tagHtml = '';
      if (a.closed) tagHtml = '<span class="airport-item-tag">KAPALI</span>';
      else if (discoveredSet.has(a.code)) tagHtml = '<span class="airport-item-tag is-open">AÇIK</span>';

      html +=
        '<button type="button" class="airport-item' + (a.code === currentCode ? ' is-current' : '') + (a.closed ? ' is-closed' : '') + '" data-select-code="' + escapeHtml(a.code) + '">' +
          '<span class="airport-item-code">' + escapeHtml(a.code) + '</span>' +
          '<span class="airport-item-info">' +
            '<strong>' + escapeHtml(a.city) + ' — ' + escapeHtml(a.country) + '</strong>' +
            '<span>' + escapeHtml(a.name) + '</span>' +
          '</span>' +
          '<span class="airport-item-right">' +
            '<span class="airport-item-dist">' + escapeHtml(distText) + '</span>' +
            tagHtml +
          '</span>' +
        '</button>';
    });
    listEl.innerHTML = html;

    listEl.querySelectorAll('[data-select-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-select-code');
        closeModal('modal-airport');
        if (ui.airportModalTarget === 'origin') {
          selectOrigin(code, true);
        } else {
          selectDestination(code, true);
        }
      });
    });
  }

  function closeModal(id) {
    var m = $(id);
    if (m) m.hidden = true;
  }

  /* ------------------------------------------------------------------------
     Biniş Kartı & Canlı Uçuş Yaşam Döngüsü
     ------------------------------------------------------------------------ */

  function openBoardingPass() {
    var origin = getOriginAirport();
    var dest = getDestAirport();
    if (origin.code === dest.code) {
      showToast('Farklı bir varış havalimanı seçmelisin.', 'warn');
      return;
    }

    var distKm = FA.haversineKm(origin.lat, origin.lon, dest.lat, dest.lon);
    var realMins = FA.estimateFlightMinutes(distKm);
    var callsign = generateCallsign();
    var gate = generateGate();
    var isNew = !isAirportDiscovered(dest);

    ui.lastCallsign = callsign;
    ui.lastGate = gate;
    ui.pendingTakeoff = {
      origin: origin,
      dest: dest,
      distKm: distKm,
      durationMinutes: realMins,
      callsign: callsign,
      gate: gate,
      seat: state.seat,
      tag: state.tag,
      isNew: isNew
    };

    $('bp-callsign').textContent = callsign;
    $('bp-origin-code').textContent = origin.code;
    $('bp-origin-city').textContent = origin.city;
    $('bp-dest-code').textContent = dest.code;
    $('bp-dest-city').textContent = dest.city;
    $('bp-date').textContent = formatShortDate(Date.now());
    $('bp-duration').textContent = formatDurationMinutes(realMins);
    $('bp-seat').textContent = state.seat;
    $('bp-gate').textContent = gate;
    $('bp-distance').textContent = formatDistance(distKm);
    $('bp-tag').textContent = state.tag;

    var newBadge = $('bp-new-badge');
    var closedBadge = $('bp-closed-badge');
    var badgesWrap = $('bp-special-badges');
    if (newBadge) newBadge.hidden = !isNew;
    if (closedBadge) closedBadge.hidden = !dest.closed;
    if (badgesWrap) badgesWrap.hidden = !isNew && !dest.closed;

    $('modal-boarding').hidden = false;
  }

  function confirmTakeoff() {
    var plan = ui.pendingTakeoff;
    if (!plan) return;
    closeModal('modal-boarding');

    var now = Date.now();
    state.activeFlight = {
      id: 'fl-' + now,
      callsign: plan.callsign,
      gate: plan.gate,
      seat: plan.seat,
      tag: plan.tag,
      originCode: plan.origin.code,
      destCode: plan.dest.code,
      originSnapshot: {
        code: plan.origin.code,
        city: plan.origin.city,
        country: plan.origin.country,
        countryCode: plan.origin.countryCode,
        region: plan.origin.region,
        lat: plan.origin.lat,
        lon: plan.origin.lon,
        closed: plan.origin.closed
      },
      destSnapshot: {
        code: plan.dest.code,
        city: plan.dest.city,
        country: plan.dest.country,
        countryCode: plan.dest.countryCode,
        region: plan.dest.region,
        lat: plan.dest.lat,
        lon: plan.dest.lon,
        closed: plan.dest.closed
      },
      distanceKm: plan.distKm,
      durationMinutes: plan.durationMinutes,
      durationMs: plan.durationMinutes * 60000,
      startedAt: now,
      pausedAt: null,
      pausedTotalMs: 0,
      isNewDiscovery: plan.isNew
    };

    ui.lastPhase = 'TAKSİ';
    state.cameraMode = state.settings.cameraMode || 'north';
    if (state.cameraMode !== 'free') state.lastFollowMode = state.cameraMode;
    discoveredSet.add(plan.origin.code);

    playChime('takeoff');
    requestWakeLock();
    if (state.soundMode !== 'off') startAmbientAudio(state.soundMode);

    switchTab('plan');
    renderActiveView();
    setCameraMode(state.cameraMode, true);
    drawRouteOverlay();
    startFlightTicker();
    saveState();
    showToast('İyi uçuşlar! ' + plan.callsign + ' havalandı.', 'success');
  }

  function getFlightProgress(flight) {
    if (!flight) {
      return { elapsedMs: 0, remainingMs: 0, fraction: 0 };
    }
    var now = flight.pausedAt ? flight.pausedAt : Date.now();
    var elapsedMs = Math.max(0, now - flight.startedAt - (flight.pausedTotalMs || 0));
    var total = Math.max(1000, flight.durationMs || 60000);
    var fraction = Math.min(1, elapsedMs / total);
    var remainingMs = Math.max(0, total - elapsedMs);
    return { elapsedMs: elapsedMs, remainingMs: remainingMs, fraction: fraction };
  }

  function startFlightTicker() {
    stopFlightTicker();
    if (!state.activeFlight) return;
    tickFlight();
    ui.tickInterval = setInterval(tickFlight, 1000);
  }

  function stopFlightTicker() {
    if (ui.tickInterval) {
      clearInterval(ui.tickInterval);
      ui.tickInterval = null;
    }
  }

  function getFlightPhase(fraction, isPaused) {
    if (isPaused) return 'DURAKLATILDI';
    if (fraction < 0.08) return 'TIRMANIŞ';
    if (fraction > 0.88) return 'ALÇALMA';
    return 'SEYİR';
  }

  function tickFlight() {
    var f = state.activeFlight;
    if (!f) {
      stopFlightTicker();
      return;
    }

    var times = getFlightProgress(f);
    var isPaused = Boolean(f.pausedAt);
    var phase = getFlightPhase(times.fraction, isPaused);

    if (phase === 'ALÇALMA' && ui.lastPhase === 'SEYİR') {
      playChime('descent');
      showToast('Alçalma başladı. İniş yaklaşıyor.', '');
    }
    ui.lastPhase = phase;

    var o = FA.getByCode(f.originCode) || f.originSnapshot;
    var d = FA.getByCode(f.destCode) || f.destSnapshot;
    var pos = FA.interpolateGreatCircle(o.lat, o.lon, d.lat, d.lon, times.fraction);
    var pct = Math.round(times.fraction * 100);

    // Süre & HUD
    var countdown = formatCountdown(times.remainingMs);
    $('live-timer').textContent = countdown;
    $('live-phase').textContent = phase;
    $('live-phase').classList.toggle('is-paused', isPaused);

    var hudPill = $('hud-status-pill');
    hudPill.classList.toggle('is-flying', !isPaused);
    hudPill.classList.toggle('is-paused', isPaused);
    $('hud-status-text').textContent = isPaused ? 'DURAKLATILDI' : 'UÇUŞTA';
    $('hud-callsign').textContent = f.callsign;
    $('hud-callsign').hidden = false;

    document.title = countdown + ' • ' + f.originCode + '→' + f.destCode;

    // ETA
    var etaDate = new Date(Date.now() + times.remainingMs);
    $('live-eta').textContent = isPaused ? '--:--' : (pad2(etaDate.getHours()) + ':' + pad2(etaDate.getMinutes()));

    // İlerleme çubuğu
    $('live-progress-fill').style.width = (times.fraction * 100).toFixed(2) + '%';
    $('live-progress-plane').style.left = (times.fraction * 100).toFixed(2) + '%';
    $('live-elapsed').textContent = Math.floor(times.elapsedMs / 60000) + ' dk geçti';
    $('live-percent').textContent = pct + '%';

    // Telemetri (gerçekçi tırmanma/seyir/alçalma irtifası & hız eğrisi)
    var remKm = Math.max(0, f.distanceKm * (1 - times.fraction));
    var altCurve = Math.sin(times.fraction * Math.PI);
    var cruiseFt = f.distanceKm < 600 ? 28000 : 37000;
    var altFt = Math.round((cruiseFt * Math.min(1, altCurve * 2.4)) / 100) * 100;
    var cruiseKmh = f.distanceKm < 600 ? 740 : 865;
    var speedKmh = isPaused ? 0 : Math.round(320 + (cruiseKmh - 320) * Math.min(1, altCurve * 2.6));

    $('tel-dist-rem').textContent = formatDistance(remKm);
    $('tel-altitude').textContent = altFt.toLocaleString('tr-TR') + ' ft';
    $('tel-speed').textContent = formatSpeed(speedKmh);
    $('tel-heading').textContent = padHeading(pos.heading);

    // Harita & uçak konumu
    drawRouteOverlay();
    if (!isPaused && ui.mapMode === 'leaflet' && map && (state.cameraMode === 'north' || state.cameraMode === 'heading')) {
      if (state.cameraZoom !== 'fit' || state.cameraMode === 'heading') {
        ui.isAutoMoving = true;
        map.panTo([pos.lat, pos.lon], { animate: true, duration: 0.65, easeLinearity: 0.5 });
        setTimeout(function () { ui.isAutoMoving = false; }, 220);
      }
    }

    updateMiniBar();

    if (times.fraction >= 1 && !isPaused) {
      completeFlight('completed');
    }
  }

  function togglePauseFlight() {
    var f = state.activeFlight;
    if (!f) return;
    if (f.pausedAt) {
      f.pausedTotalMs = (f.pausedTotalMs || 0) + (Date.now() - f.pausedAt);
      f.pausedAt = null;
      $('pause-btn-label').textContent = 'Duraklat';
      requestWakeLock();
    } else {
      f.pausedAt = Date.now();
      $('pause-btn-label').textContent = 'Devam Et';
      releaseWakeLock();
    }
    tickFlight();
    saveState();
  }

  function openAbortModal() {
    var f = state.activeFlight;
    if (!f) return;
    if (!f.pausedAt) {
      f.pausedAt = Date.now();
      $('pause-btn-label').textContent = 'Devam Et';
      saveState();
    }
    $('modal-abort').hidden = false;
  }

  function completeFlight(status) {
    var f = state.activeFlight;
    if (!f) return;
    stopFlightTicker();
    releaseWakeLock();

    var times = getFlightProgress(f);
    var isEarly = status === 'early';
    var actualMinutes = isEarly
      ? Math.max(1, Math.round(times.elapsedMs / 60000))
      : f.durationMinutes;
    var actualDistKm = isEarly
      ? Math.round(f.distanceKm * times.fraction)
      : Math.round(f.distanceKm);

    var o = FA.getByCode(f.originCode) || f.originSnapshot;
    var d = FA.getByCode(f.destCode) || f.destSnapshot;
    var wasNew = !isAirportDiscovered(d);

    var record = {
      id: f.id,
      callsign: f.callsign,
      originCode: f.originCode,
      originCity: o.city,
      destCode: f.destCode,
      destCity: d.city,
      destCountry: d.country,
      destCountryCode: d.countryCode || '',
      destRegion: d.region || 'EU',
      destClosed: Boolean(d.closed),
      tag: f.tag,
      seat: f.seat,
      plannedMinutes: f.durationMinutes,
      durationMinutes: actualMinutes,
      distanceKm: actualDistKm,
      status: isEarly ? 'early' : 'completed',
      startedAt: new Date(f.startedAt).toISOString(),
      completedAt: new Date().toISOString(),
      note: ''
    };

    state.flights.unshift(record);
    discoveredSet.add(o.code);
    discoveredSet.add(d.code);
    state.corridors.push({ lat1: o.lat, lon1: o.lon, lat2: d.lat, lon2: d.lon });

    // Vardığın havalimanı sonraki yolculuğun kalkış noktası olur
    state.originCode = d.code;
    state.activeFlight = null;
    state.pendingArrival = record.id;

    // Harita dönüşünü normale al
    setCameraMode('north', true);
    document.title = 'Focus Flight — Odak Uçuşu';

    var hudPill = $('hud-status-pill');
    hudPill.classList.remove('is-flying', 'is-paused');
    $('hud-status-text').textContent = 'HAZIR';
    $('hud-callsign').hidden = true;

    playChime('landing');
    if (!isEarly) {
      sendLandingNotification('Güvenli İniş: ' + d.code, f.originCode + ' → ' + d.code + ' uçuşu tamamlandı (' + formatDurationMinutes(actualMinutes) + ').');
    }

    // İniş & mühür modalı
    $('arrival-stamp-code').textContent = d.code;
    $('arrival-stamp-date').textContent = formatShortDate(Date.now());
    $('arrival-title').textContent = isEarly ? 'Erken İniş Kaydedildi' : 'Tebrikler, Güvenli İniş!';
    $('arrival-route-text').textContent = f.originCode + ' → ' + d.code + ' (' + d.city + ')';
    $('arrival-duration').textContent = formatDurationMinutes(actualMinutes);
    $('arrival-distance').textContent = formatDistance(actualDistKm);
    $('arrival-tag').textContent = f.tag;
    $('arrival-note').value = '';
    var unlockEl = $('arrival-unlock-text');
    if (unlockEl) {
      unlockEl.hidden = !wasNew;
      unlockEl.textContent = d.city + ' çevresi ve rota sisten temizlendi!';
    }
    $('modal-arrival').hidden = false;

    // Sonraki varış önerisi (mevcut konumla aynı olmasın)
    var nextDest = FA.findByDuration(d, state.targetMinutes || 45, {
      includeClosed: state.settings.showClosed,
      undiscoveredOnly: true,
      isDiscoveredFn: isAirportDiscovered,
      limit: 3
    });
    if (nextDest.items && nextDest.items.length) {
      state.destCode = nextDest.items[0].airport.code;
    }

    saveState();
    renderActiveView();
    renderStatsView();
    refreshVisibleAirportMarkers();
    drawRouteOverlay();
    fitRouteBounds(true);
  }

  function discardActiveFlight() {
    stopFlightTicker();
    releaseWakeLock();
    state.activeFlight = null;
    setCameraMode('north', true);
    document.title = 'Focus Flight — Odak Uçuşu';

    var hudPill = $('hud-status-pill');
    hudPill.classList.remove('is-flying', 'is-paused');
    $('hud-status-text').textContent = 'HAZIR';
    $('hud-callsign').hidden = true;

    saveState();
    renderActiveView();
    drawRouteOverlay();
    fitRouteBounds(true);
    showToast('Uçuş iptal edildi.', '');
  }

  /* ------------------------------------------------------------------------
     Görünüm, Sekmeler & Alt Panel
     ------------------------------------------------------------------------ */

  function switchTab(tabName) {
    var next = (tabName === 'log' || tabName === 'settings') ? tabName : 'plan';
    ui.activeTab = next;

    $('tab-bar').querySelectorAll('.tab-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-tab') === next;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (next !== 'plan' && ui.pinMode) exitPinMode();
    if (ui.sheetState === 'collapsed') setSheetState('expanded');

    renderActiveView();
    if (next === 'log') renderStatsView();
    if (next === 'settings') syncSettingsUI();
  }

  function renderActiveView() {
    var showInflight = ui.activeTab === 'plan' && Boolean(state.activeFlight);
    var showPlan = ui.activeTab === 'plan' && !state.activeFlight;
    var showLog = ui.activeTab === 'log';
    var showSettings = ui.activeTab === 'settings';

    $('view-plan').hidden = !showPlan;
    $('view-inflight').hidden = !showInflight;
    $('view-log').hidden = !showLog;
    $('view-settings').hidden = !showSettings;

    // Sabit alt kalkış butonu sadece Plan sekmesinde (uçuş yokken) görünür
    $('sheet-sticky-cta').hidden = !showPlan;

    if (showInflight) {
      var f = state.activeFlight;
      var o = FA.getByCode(f.originCode) || f.originSnapshot;
      var d = FA.getByCode(f.destCode) || f.destSnapshot;
      $('live-callsign').textContent = f.callsign;
      $('live-seat').textContent = f.seat;
      $('live-tag').textContent = f.tag;
      $('live-origin-code').textContent = o.code;
      $('live-origin-city').textContent = o.city;
      $('live-dest-code').textContent = d.code;
      $('live-dest-city').textContent = d.city;
      $('pause-btn-label').textContent = f.pausedAt ? 'Devam Et' : 'Duraklat';
      syncCameraControlsUI();
      syncAudioUI();
    } else {
      updatePlanUI();
    }

    updateMiniBar();
  }

  function setSheetState(nextState) {
    ui.sheetState = nextState === 'collapsed' ? 'collapsed' : 'expanded';
    var sheet = $('bottom-sheet');
    var handle = $('sheet-handle');
    if (sheet) sheet.setAttribute('data-sheet-state', ui.sheetState);
    if (handle) handle.setAttribute('aria-expanded', ui.sheetState === 'expanded' ? 'true' : 'false');
    updateMiniBar();
  }

  function updateMiniBar() {
    var titleEl = $('mini-title');
    var subEl = $('mini-sub');
    var btnEl = $('btn-mini-action');
    if (!titleEl || !subEl || !btnEl) return;

    if (state.activeFlight) {
      var f = state.activeFlight;
      var times = getFlightProgress(f);
      titleEl.textContent = formatCountdown(times.remainingMs) + ' • ' + f.originCode + ' → ' + f.destCode;
      subEl.textContent = getFlightPhase(times.fraction, Boolean(f.pausedAt)) + ' • %' + Math.round(times.fraction * 100);
      btnEl.textContent = 'Panel';
    } else {
      var o = getOriginAirport();
      var d = getDestAirport();
      var dist = FA.haversineKm(o.lat, o.lon, d.lat, d.lon);
      var mins = FA.estimateFlightMinutes(dist);
      titleEl.textContent = o.code + ' → ' + d.code;
      subEl.textContent = formatDurationMinutes(mins) + ' • ' + formatDistance(dist);
      btnEl.textContent = 'Aç';
    }
  }

  /* ------------------------------------------------------------------------
     Pasaport, Gelişmiş İstatistikler, Grafikler & Isı Haritası
     ------------------------------------------------------------------------ */

  function computeStreaks(flights) {
    if (!flights.length) return { current: 0, best: 0 };
    var daysSet = new Set();
    flights.forEach(function (f) {
      var d = new Date(f.completedAt || f.startedAt);
      if (!isNaN(d.getTime())) daysSet.add(toDayKey(d));
    });

    var sortedDays = Array.from(daysSet).sort();
    var best = 0;
    var run = 0;
    var prevDate = null;

    sortedDays.forEach(function (key) {
      var parts = key.split('-');
      var curDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (prevDate) {
        var diffDays = Math.round((curDate - prevDate) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prevDate = curDate;
    });

    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var todayKey = toDayKey(today);
    var yesterday = new Date(today.getTime() - 86400000);
    var yesterdayKey = toDayKey(yesterday);

    var current = 0;
    var cursor = daysSet.has(todayKey) ? today : (daysSet.has(yesterdayKey) ? yesterday : null);
    while (cursor && daysSet.has(toDayKey(cursor))) {
      current += 1;
      cursor = new Date(cursor.getTime() - 86400000);
    }

    return { current: current, best: best };
  }

  function renderStatsView() {
    var flights = state.flights || [];
    var totalFlights = flights.length;
    var totalMinutes = 0;
    var totalDistKm = 0;
    var completedCount = 0;
    var tagMap = {};
    var routeCountMap = {};
    var hourCountMap = {};
    var visitedMap = {};
    var closedVisitedSet = new Set();
    var visitedCountries = new Set();
    var visitedContinents = new Set();
    var longestFlight = null;
    var farthestFlight = null;

    flights.forEach(function (f) {
      var mins = Number(f.durationMinutes) || 0;
      var km = Number(f.distanceKm) || 0;
      totalMinutes += mins;
      totalDistKm += km;
      if (f.status !== 'early') completedCount += 1;

      var t = f.tag || 'Derin Çalışma';
      tagMap[t] = (tagMap[t] || 0) + mins;

      var rKey = f.originCode + ' → ' + f.destCode;
      routeCountMap[rKey] = (routeCountMap[rKey] || 0) + 1;

      var dt = new Date(f.startedAt || f.completedAt);
      if (!isNaN(dt.getTime())) {
        var h = dt.getHours();
        hourCountMap[h] = (hourCountMap[h] || 0) + 1;
      }

      if (!longestFlight || mins > Number(longestFlight.durationMinutes || 0)) longestFlight = f;
      if (!farthestFlight || km > Number(farthestFlight.distanceKm || 0)) farthestFlight = f;

      var destObj = FA.getByCode(f.destCode);
      var cc = f.destCountryCode || (destObj ? destObj.countryCode : '');
      var reg = f.destRegion || (destObj ? destObj.region : 'EU');
      var continent = reg === 'TR' ? 'EU' : reg;
      if (cc) visitedCountries.add(cc);
      if (continent) visitedContinents.add(continent);

      var isClosed = Boolean(f.destClosed || (destObj && destObj.closed));
      if (isClosed) closedVisitedSet.add(f.destCode);

      if (!visitedMap[f.destCode]) {
        visitedMap[f.destCode] = {
          code: f.destCode,
          city: f.destCity || (destObj ? destObj.city : f.destCode),
          count: 0,
          closed: isClosed,
          lastDate: f.completedAt || f.startedAt
        };
      }
      visitedMap[f.destCode].count += 1;
    });

    // Başlangıç havalimanı da keşif ülkelerine dahil edilsin
    discoveredSet.forEach(function (code) {
      var a = FA.getByCode(code);
      if (!a) return;
      if (a.countryCode) visitedCountries.add(a.countryCode);
      visitedContinents.add(a.region === 'TR' ? 'EU' : a.region);
    });

    var streaks = computeStreaks(flights);
    var avgMin = totalFlights ? Math.round(totalMinutes / totalFlights) : 0;
    var completionPct = totalFlights ? Math.round((completedCount / totalFlights) * 100) : 0;

    $('stat-flights').textContent = totalFlights.toLocaleString('tr-TR');
    $('stat-hours').textContent = formatDurationMinutes(totalMinutes);
    $('stat-distance').textContent = formatDistance(totalDistKm);
    $('stat-streak').textContent = streaks.current + ' gün';
    $('stat-best-streak').textContent = streaks.best + ' gün';
    $('stat-avg-min').textContent = formatDurationMinutes(avgMin);
    $('stat-completion').textContent = '%' + completionPct;
    $('stat-closed-visited').textContent = String(closedVisitedSet.size);

    // Dünya keşif oranları
    var dbStats = FA.getStats();
    var unlockedCount = discoveredSet.size;
    var totalAirports = Math.max(1, dbStats.total);
    var totalCountries = Math.max(1, dbStats.countries || 1);
    var airportPct = (unlockedCount / totalAirports) * 100;
    var countryPct = (visitedCountries.size / totalCountries) * 100;
    var regionPct = (visitedContinents.size / 6) * 100;

    $('explore-percent-badge').textContent = airportPct < 0.1 && unlockedCount > 0 ? '<%0.1' : ('%' + Math.round(airportPct));
    $('explore-airports-text').textContent = unlockedCount.toLocaleString('tr-TR') + ' / ' + totalAirports.toLocaleString('tr-TR');
    $('explore-airports-bar').style.width = (unlockedCount > 0 ? Math.max(2, Math.min(100, airportPct)) : 0) + '%';
    $('explore-countries-text').textContent = visitedCountries.size + ' / ' + totalCountries;
    $('explore-countries-bar').style.width = (visitedCountries.size > 0 ? Math.max(2, Math.min(100, countryPct)) : 0) + '%';
    $('explore-regions-text').textContent = Math.min(6, visitedContinents.size) + ' / 6';
    $('explore-regions-bar').style.width = Math.min(100, regionPct) + '%';

    // Rekorlar
    $('rec-longest-flight').textContent = longestFlight
      ? formatDurationMinutes(longestFlight.durationMinutes) + ' (' + longestFlight.originCode + '→' + longestFlight.destCode + ')'
      : '--';
    $('rec-farthest-route').textContent = farthestFlight
      ? formatDistance(farthestFlight.distanceKm) + ' (' + farthestFlight.destCode + ')'
      : '--';

    var topRoute = null;
    Object.keys(routeCountMap).forEach(function (rk) {
      if (!topRoute || routeCountMap[rk] > routeCountMap[topRoute]) topRoute = rk;
    });
    $('rec-top-route').textContent = topRoute ? (topRoute + ' (' + routeCountMap[topRoute] + '×)') : '--';

    var favHour = null;
    Object.keys(hourCountMap).forEach(function (hk) {
      if (favHour === null || hourCountMap[hk] > hourCountMap[favHour]) favHour = hk;
    });
    $('rec-fav-hour').textContent = favHour !== null ? (pad2(Number(favHour)) + ':00') : '--';

    renderActivityChart(flights);
    renderTagBreakdown(tagMap, totalMinutes);
    renderHeatmap(flights);
    renderStamps(visitedMap);
    renderHistoryList(flights);
  }

  function renderActivityChart(flights) {
    var wrap = $('activity-bar-chart');
    if (!wrap) return;

    var dayTotals = {};
    flights.forEach(function (f) {
      var d = new Date(f.completedAt || f.startedAt);
      if (isNaN(d.getTime())) return;
      var key = toDayKey(d);
      dayTotals[key] = (dayTotals[key] || 0) + (Number(f.durationMinutes) || 0);
    });

    var columns = [];
    var now = new Date();
    now.setHours(0, 0, 0, 0);

    if (ui.chartPeriod === '4w') {
      for (var w = 3; w >= 0; w -= 1) {
        var sum = 0;
        for (var i = 0; i < 7; i += 1) {
          var dObj = new Date(now.getTime() - (w * 7 + i) * 86400000);
          sum += dayTotals[toDayKey(dObj)] || 0;
        }
        columns.push({ label: w === 0 ? 'Bu Hf' : (w + ' Hf Ö.'), value: sum });
      }
    } else {
      var dayNames = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
      for (var d = 6; d >= 0; d -= 1) {
        var dt = new Date(now.getTime() - d * 86400000);
        columns.push({ label: dayNames[dt.getDay()], value: dayTotals[toDayKey(dt)] || 0 });
      }
    }

    var maxVal = Math.max(30, Math.max.apply(null, columns.map(function (c) { return c.value; })));
    var html = '';
    columns.forEach(function (col) {
      var pct = Math.round((col.value / maxVal) * 100);
      var lblVal = col.value >= 60 ? (Math.round((col.value / 60) * 10) / 10 + 's') : (col.value + '');
      html +=
        '<div class="bar-col">' +
          '<span class="bar-val">' + (col.value > 0 ? escapeHtml(lblVal) : '') + '</span>' +
          '<div class="bar-track"><div class="bar-fill" style="height:' + (col.value > 0 ? Math.max(4, pct) : 0) + '%"></div></div>' +
          '<span class="bar-label">' + escapeHtml(col.label) + '</span>' +
        '</div>';
    });
    wrap.innerHTML = html;
  }

  function renderTagBreakdown(tagMap, totalMinutes) {
    var wrap = $('tag-breakdown-list');
    if (!wrap) return;
    var keys = Object.keys(tagMap).sort(function (a, b) {
      return tagMap[b] - tagMap[a];
    });
    if (!keys.length || totalMinutes <= 0) {
      wrap.innerHTML = '<p class="empty-hint">İlk uçuşundan sonra etiket dağılımı burada oluşacak.</p>';
      return;
    }

    var html = '';
    keys.forEach(function (tag) {
      var mins = tagMap[tag];
      var pct = Math.round((mins / totalMinutes) * 100);
      html +=
        '<div class="breakdown-row">' +
          '<div class="breakdown-top">' +
            '<span>' + escapeHtml(tag) + '</span>' +
            '<strong>' + escapeHtml(formatDurationMinutes(mins)) + ' • %' + pct + '</strong>' +
          '</div>' +
          '<div class="breakdown-rail"><div class="breakdown-fill" style="width:' + Math.max(2, pct) + '%"></div></div>' +
        '</div>';
    });
    wrap.innerHTML = html;
  }

  function renderHeatmap(flights) {
    var wrap = $('activity-heatmap');
    if (!wrap) return;

    var totals = {};
    flights.forEach(function (f) {
      var d = new Date(f.completedAt || f.startedAt);
      if (isNaN(d.getTime())) return;
      var k = toDayKey(d);
      totals[k] = (totals[k] || 0) + (Number(f.durationMinutes) || 0);
    });

    var end = new Date();
    end.setHours(0, 0, 0, 0);
    var totalCells = 12 * 7;
    var html = '';

    for (var i = totalCells - 1; i >= 0; i -= 1) {
      var dt = new Date(end.getTime() - i * 86400000);
      var key = toDayKey(dt);
      var mins = totals[key] || 0;
      var level = 0;
      if (mins >= 120) level = 4;
      else if (mins >= 60) level = 3;
      else if (mins >= 30) level = 2;
      else if (mins > 0) level = 1;

      html += '<span class="hm-cell" data-level="' + level + '" title="' + escapeHtml(formatShortDate(dt) + ': ' + formatDurationMinutes(mins)) + '"></span>';
    }
    wrap.innerHTML = html;
  }

  function renderStamps(visitedMap) {
    var wrap = $('passport-stamps');
    var countEl = $('stamp-count');
    if (!wrap) return;

    var items = Object.keys(visitedMap).map(function (k) { return visitedMap[k]; });
    items.sort(function (a, b) { return b.count - a.count; });
    if (countEl) countEl.textContent = String(items.length);

    if (!items.length) {
      wrap.innerHTML = '<p class="empty-hint">İlk uçuşunu tamamladığında pasaport mühürlerin burada belirecek.</p>';
      return;
    }

    var tilts = [-3, 2, -1.5, 3, -2.5, 1.5];
    var html = '';
    items.forEach(function (item, idx) {
      var rot = tilts[idx % tilts.length];
      html +=
        '<div class="stamp-card' + (item.closed ? ' is-closed' : '') + '" style="--stamp-rot:' + rot + 'deg">' +
          '<strong>' + escapeHtml(item.code) + '</strong>' +
          '<span>' + escapeHtml(item.city) + '</span>' +
          '<small>' + item.count + '× giriş</small>' +
        '</div>';
    });
    wrap.innerHTML = html;
  }

  function renderHistoryList(flights) {
    var wrap = $('flight-history-list');
    if (!wrap) return;

    var filter = ui.historyFilter || 'ALL';
    var filtered = flights.filter(function (f) {
      if (filter === 'ALL') return true;
      return f.status === filter;
    });

    if (!filtered.length) {
      wrap.innerHTML = '<p class="empty-hint">Bu filtreye uygun uçuş kaydı bulunamadı.</p>';
      return;
    }

    var html = '';
    filtered.slice(0, 120).forEach(function (f) {
      var isEarly = f.status === 'early';
      html +=
        '<article class="history-item">' +
          '<div class="history-item-top">' +
            '<span class="history-route">' + escapeHtml(f.originCode) + ' → ' + escapeHtml(f.destCode) + ' • ' + escapeHtml(f.callsign || 'FF') + '</span>' +
            '<span class="history-status' + (isEarly ? ' is-early' : '') + '">' + (isEarly ? 'ERKEN İNİŞ' : 'TAMAMLANDI') + '</span>' +
          '</div>' +
          '<div class="history-meta">' +
            '<span>' + escapeHtml(formatShortDate(f.completedAt || f.startedAt)) + '</span>' +
            '<span>' + escapeHtml(formatDurationMinutes(f.durationMinutes)) + '</span>' +
            '<span>' + escapeHtml(formatDistance(f.distanceKm)) + '</span>' +
            '<span>' + escapeHtml(f.tag || '') + '</span>' +
          '</div>' +
          (f.note ? '<div class="history-note">' + escapeHtml(f.note) + '</div>' : '') +
        '</article>';
    });
    wrap.innerHTML = html;
  }

  /* ------------------------------------------------------------------------
     Dışa / İçe Aktarma & Ayarlar
     ------------------------------------------------------------------------ */

  function exportLogs() {
    var payload = {
      app: 'Focus Flight',
      version: 2,
      exportedAt: new Date().toISOString(),
      homeCode: state.homeCode,
      discoveredCodes: Array.from(discoveredSet),
      corridors: state.corridors,
      flights: state.flights,
      settings: state.settings
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'focus-flight-yedek-' + toDayKey(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Yedek dosyası indirildi.', 'success');
  }

  function importLogs(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data = safeParseJson(reader.result);
      if (!data || !Array.isArray(data.flights)) {
        showToast('Geçersiz yedek dosyası.', 'error');
        return;
      }
      var existingIds = new Set(state.flights.map(function (f) { return f.id; }));
      var added = 0;
      data.flights.forEach(function (f) {
        if (f && f.id && !existingIds.has(f.id)) {
          state.flights.push(f);
          existingIds.add(f.id);
          added += 1;
        }
      });
      state.flights.sort(function (a, b) {
        return new Date(b.completedAt || b.startedAt) - new Date(a.completedAt || a.startedAt);
      });
      if (Array.isArray(data.discoveredCodes)) {
        data.discoveredCodes.forEach(function (c) { discoveredSet.add(String(c).toUpperCase()); });
      }
      if (Array.isArray(data.corridors) && data.corridors.length) {
        state.corridors = state.corridors.concat(data.corridors).slice(-180);
      }
      saveState();
      renderStatsView();
      refreshVisibleAirportMarkers();
      scheduleFogDraw(true);
      showToast(added + ' uçuş kaydı içe aktarıldı.', 'success');
    };
    reader.readAsText(file);
  }

  function syncSettingsUI() {
    var unitWrap = $('unit-toggle');
    if (unitWrap) {
      unitWrap.querySelectorAll('.seg-btn[data-unit]').forEach(function (btn) {
        btn.classList.toggle('is-selected', btn.getAttribute('data-unit') === state.settings.unit);
      });
    }
    $('setting-map-layer').value = state.settings.mapLayer;
    $('setting-camera-mode').value = state.settings.cameraMode;
    $('setting-fog-enabled').checked = Boolean(state.settings.fogEnabled);
    $('setting-fog-radius').value = state.settings.fogRadius;
    $('setting-show-closed').checked = Boolean(state.settings.showClosed);
    $('setting-chime').checked = Boolean(state.settings.chime);
    $('setting-wakelock').checked = Boolean(state.settings.wakeLock);
    updateDbNote();
    syncNotificationButton();

    var installRow = $('row-install-pwa');
    var isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    if (installRow) {
      if (isStandalone || window.navigator.standalone === true) {
        $('install-hint').textContent = 'Ana ekrandan uygulama olarak çalışıyor';
        $('btn-install-pwa').textContent = 'Kurulu';
        $('btn-install-pwa').disabled = true;
      } else if (ui.deferredInstallPrompt) {
        $('install-hint').textContent = 'Tek dokunuşla cihazına yükle';
        $('btn-install-pwa').textContent = 'Yükle';
        $('btn-install-pwa').disabled = false;
      } else {
        $('install-hint').textContent = 'Safari/Chrome menüsünden "Ana Ekrana Ekle"';
        $('btn-install-pwa').textContent = 'Nasıl?';
        $('btn-install-pwa').disabled = false;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Alt Panel Sürükleme & Dokunma Desteği
     ------------------------------------------------------------------------ */

  function bindSheetHandle() {
    var handle = $('sheet-handle');
    if (!handle) return;
    var startY = 0;
    var moved = false;

    handle.addEventListener('pointerdown', function (ev) {
      startY = ev.clientY;
      moved = false;
    });

    handle.addEventListener('pointermove', function (ev) {
      if (!startY) return;
      if (Math.abs(ev.clientY - startY) > 14) moved = true;
    });

    handle.addEventListener('pointerup', function (ev) {
      if (!startY) return;
      var dy = ev.clientY - startY;
      startY = 0;
      if (moved) {
        if (dy > 32) setSheetState('collapsed');
        else if (dy < -32) setSheetState('expanded');
      } else {
        setSheetState(ui.sheetState === 'expanded' ? 'collapsed' : 'expanded');
      }
    });

    handle.addEventListener('pointercancel', function () {
      startY = 0;
    });

    $('mini-bar-expand').addEventListener('click', function () { setSheetState('expanded'); });
    $('btn-mini-action').addEventListener('click', function () { setSheetState('expanded'); });
  }

  /* ------------------------------------------------------------------------
     Olay Bağlantıları
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Viewport / iOS Safari dinamik boyut düzeltmesi
    window.addEventListener('resize', updateViewportHeight);
    window.addEventListener('orientationchange', function () {
      setTimeout(updateViewportHeight, 180);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateViewportHeight);
    }

    // Üst HUD kontrolleri
    $('btn-pin-mode').addEventListener('click', function () {
      if (ui.pinMode) exitPinMode();
      else enterPinMode('dest');
    });
    $('btn-pin-target-toggle').addEventListener('click', function () {
      ui.pinTarget = ui.pinTarget === 'origin' ? 'dest' : 'origin';
      syncPinBanner();
    });
    $('btn-pin-cancel').addEventListener('click', exitPinMode);
    $('btn-gps').addEventListener('click', function () { findMyLocation(); });
    $('btn-map-style').addEventListener('click', cycleMapLayer);
    $('btn-audio-quick').addEventListener('click', function () {
      if (state.soundMode === 'off') {
        state.soundMode = 'cabin';
        startAmbientAudio('cabin');
        showToast('Kabin ortam sesi açıldı.', '');
      } else {
        state.soundMode = 'off';
        startAmbientAudio('off');
        showToast('Ortam sesi kapatıldı.', '');
      }
      saveState();
    });

    // Yüzen harita araçları
    $('btn-fit-route').addEventListener('click', function () { fitRouteBounds(true); });
    $('btn-fog-toggle').addEventListener('click', function () {
      state.settings.fogEnabled = !state.settings.fogEnabled;
      updateFogVisibility();
      refreshVisibleAirportMarkers();
      saveState();
      showToast(state.settings.fogEnabled ? 'Keşif sisi açıldı.' : 'Keşif sisi gizlendi.', '');
    });

    // Alt sekme çubuğu
    $('tab-bar').querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    bindSheetHandle();

    // Rota seçimi & planlama kontrolleri
    $('btn-select-origin').addEventListener('click', function () { openAirportModal('origin'); });
    $('btn-select-dest').addEventListener('click', function () { openAirportModal('dest'); });
    $('btn-swap-route').addEventListener('click', swapRoute);
    $('btn-route-change-origin').addEventListener('click', function () { openAirportModal('origin'); });
    $('btn-route-change-dest').addEventListener('click', function () { openAirportModal('dest'); });
    $('btn-route-pick-map').addEventListener('click', function () { enterPinMode('dest'); });

    $('plan-mode-switch').querySelectorAll('.seg-btn[data-plan-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setPlanMode(btn.getAttribute('data-plan-mode'));
      });
    });

    $('duration-presets').querySelectorAll('.chip[data-minutes]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.targetMinutes = Number(chip.getAttribute('data-minutes'));
        updatePlanUI();
        saveState();
      });
    });

    var durSlider = $('duration-target-slider');
    durSlider.addEventListener('input', function () {
      state.targetMinutes = Number(durSlider.value);
      updateSliderFill(durSlider);
      $('duration-target-display').textContent = formatDurationMinutes(state.targetMinutes);
      $('duration-presets').querySelectorAll('.chip[data-minutes]').forEach(function (chip) {
        chip.classList.toggle('is-selected', Number(chip.getAttribute('data-minutes')) === state.targetMinutes);
      });
      renderDurationMatches();
    });
    durSlider.addEventListener('change', saveState);

    $('btn-filter-only-fog').addEventListener('click', function () {
      state.finderOnlyFog = !state.finderOnlyFog;
      renderDurationMatches();
      saveState();
    });
    $('btn-filter-closed').addEventListener('click', function () {
      state.finderOnlyClosed = !state.finderOnlyClosed;
      renderDurationMatches();
      saveState();
    });

    $('btn-cycle-seat').addEventListener('click', function () {
      var idx = SEATS.indexOf(state.seat);
      state.seat = SEATS[(idx + 1) % SEATS.length];
      $('seat-display').textContent = state.seat;
      saveState();
    });

    $('tag-selector').querySelectorAll('.chip[data-tag]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.tag = chip.getAttribute('data-tag');
        updatePlanUI();
        saveState();
      });
    });

    // Uçuş başlatma & biniş kartı
    $('btn-start-flight').addEventListener('click', openBoardingPass);
    $('btn-confirm-takeoff').addEventListener('click', confirmTakeoff);

    // Canlı uçuş kontrolleri
    $('camera-mode-group').querySelectorAll('.seg-btn[data-camera-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setCameraMode(btn.getAttribute('data-camera-mode'), false);
      });
    });
    $('camera-zoom-group').querySelectorAll('.chip[data-zoom-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setCameraZoomPreset(btn.getAttribute('data-zoom-preset'));
      });
    });
    $('btn-recenter-plane').addEventListener('click', function () {
      if (state.cameraMode === 'free') {
        setCameraMode(state.lastFollowMode || 'north', false);
      } else {
        var z = ZOOM_PRESETS[state.cameraZoom];
        centerOnPlane(typeof z === 'number' ? z : 6, true);
      }
    });

    $('live-sound-presets').querySelectorAll('.chip[data-sound]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.soundMode = btn.getAttribute('data-sound');
        startAmbientAudio(state.soundMode);
        saveState();
      });
    });
    var volSlider = $('live-volume-slider');
    volSlider.addEventListener('input', function () {
      updateSliderFill(volSlider);
      setAmbientVolume(volSlider.value);
    });

    $('btn-pause-flight').addEventListener('click', togglePauseFlight);
    $('btn-cycle-map-live').addEventListener('click', cycleMapLayer);
    $('btn-abort-flight').addEventListener('click', openAbortModal);

    // Abort & Arrival modalları
    $('btn-abort-resume').addEventListener('click', function () {
      closeModal('modal-abort');
      if (state.activeFlight && state.activeFlight.pausedAt) {
        togglePauseFlight();
      }
    });
    $('btn-abort-save').addEventListener('click', function () {
      closeModal('modal-abort');
      completeFlight('early');
    });
    $('btn-abort-discard').addEventListener('click', function () {
      closeModal('modal-abort');
      discardActiveFlight();
    });
    $('btn-arrival-close').addEventListener('click', function () {
      var noteVal = $('arrival-note').value.trim();
      if (state.pendingArrival && noteVal) {
        var match = state.flights.find(function (f) { return f.id === state.pendingArrival; });
        if (match) match.note = noteVal;
      }
      state.pendingArrival = null;
      saveState();
      closeModal('modal-arrival');
      switchTab('plan');
      renderStatsView();
    });

    // Pasaport alt sekmeleri & geçmiş
    $('log-subtabs').querySelectorAll('.seg-btn[data-log-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.activeLogTab = btn.getAttribute('data-log-tab');
        $('log-subtabs').querySelectorAll('.seg-btn').forEach(function (b) {
          var sel = b === btn;
          b.classList.toggle('is-selected', sel);
          b.setAttribute('aria-selected', sel ? 'true' : 'false');
        });
        $('log-panel-stats').hidden = ui.activeLogTab !== 'stats';
        $('log-panel-stamps').hidden = ui.activeLogTab !== 'stamps';
        $('log-panel-history').hidden = ui.activeLogTab !== 'history';
      });
    });

    $('chart-period-toggle').querySelectorAll('.seg-btn[data-period]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.chartPeriod = btn.getAttribute('data-period');
        $('chart-period-toggle').querySelectorAll('.seg-btn').forEach(function (b) {
          b.classList.toggle('is-selected', b === btn);
        });
        renderActivityChart(state.flights);
      });
    });

    $('history-filter-select').addEventListener('change', function (ev) {
      ui.historyFilter = ev.target.value;
      renderHistoryList(state.flights);
    });
    $('btn-export-log').addEventListener('click', exportLogs);
    $('btn-import-log').addEventListener('click', function () { $('import-file-input').click(); });
    $('import-file-input').addEventListener('change', function (ev) {
      if (ev.target.files && ev.target.files[0]) importLogs(ev.target.files[0]);
      ev.target.value = '';
    });
    $('btn-clear-log').addEventListener('click', function () {
      if (!state.flights.length) return;
      if (!window.confirm('Tüm uçuş geçmişi ve mühürler silinsin mi? (Bu işlem geri alınamaz)')) return;
      state.flights = [];
      state.corridors = [];
      discoveredSet = new Set(state.homeCode ? [state.homeCode] : []);
      saveState();
      renderStatsView();
      refreshVisibleAirportMarkers();
      scheduleFogDraw(true);
      showToast('Uçuş geçmişi temizlendi.', 'warn');
    });

    // İlk açılış (Onboarding) kontrolleri
    $('onboarding-search-input').addEventListener('input', renderOnboardingList);
    $('onboarding-filters').querySelectorAll('.chip[data-region]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        ui.onboardingRegion = chip.getAttribute('data-region');
        $('onboarding-filters').querySelectorAll('.chip').forEach(function (c) {
          c.classList.toggle('is-selected', c === chip);
        });
        renderOnboardingList();
      });
    });
    $('btn-onboarding-gps').addEventListener('click', function () {
      findMyLocation(function (airport) {
        commitHomeAirport(airport.code);
      });
    });
    $('btn-onboarding-cancel').addEventListener('click', closeOnboarding);

    // Havalimanı arama modalı kontrolleri
    $('airport-search-input').addEventListener('input', renderAirportModalList);
    $('airport-region-filters').querySelectorAll('.chip[data-region]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        ui.airportRegion = chip.getAttribute('data-region');
        $('airport-region-filters').querySelectorAll('.chip').forEach(function (c) {
          c.classList.toggle('is-selected', c === chip);
        });
        renderAirportModalList();
      });
    });
    $('btn-modal-gps').addEventListener('click', function () {
      closeModal('modal-airport');
      findMyLocation(function (airport) {
        if (ui.airportModalTarget === 'origin') selectOrigin(airport.code, true);
        else selectDestination(airport.code, true);
        showToast('En yakın meydan: ' + airport.code + ' — ' + airport.city, 'success');
      });
    });
    $('btn-modal-pin').addEventListener('click', function () {
      closeModal('modal-airport');
      enterPinMode(ui.airportModalTarget);
    });

    // Modal kapatma düğmeleri & dışarı dokunma
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });
    ['modal-airport', 'modal-boarding', 'modal-abort'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('click', function (ev) {
          if (ev.target === el) closeModal(id);
        });
      }
    });

    // Ayarlar
    $('unit-toggle').querySelectorAll('.seg-btn[data-unit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.settings.unit = btn.getAttribute('data-unit');
        syncSettingsUI();
        updatePlanUI();
        renderStatsView();
        saveState();
      });
    });
    $('setting-map-layer').addEventListener('change', function (ev) {
      applyMapLayer(ev.target.value, false);
    });
    $('setting-camera-mode').addEventListener('change', function (ev) {
      state.settings.cameraMode = ev.target.value;
      if (state.activeFlight) setCameraMode(state.settings.cameraMode, false);
      saveState();
    });
    $('setting-fog-enabled').addEventListener('change', function (ev) {
      state.settings.fogEnabled = Boolean(ev.target.checked);
      updateFogVisibility();
      refreshVisibleAirportMarkers();
      updatePlanUI();
      saveState();
    });
    $('setting-fog-radius').addEventListener('change', function (ev) {
      state.settings.fogRadius = ev.target.value;
      refreshVisibleAirportMarkers();
      scheduleFogDraw(true);
      saveState();
    });
    $('setting-show-closed').addEventListener('change', function (ev) {
      state.settings.showClosed = Boolean(ev.target.checked);
      refreshVisibleAirportMarkers();
      renderDurationMatches();
      saveState();
    });
    $('setting-chime').addEventListener('change', function (ev) {
      state.settings.chime = Boolean(ev.target.checked);
      saveState();
    });
    $('setting-wakelock').addEventListener('change', function (ev) {
      state.settings.wakeLock = Boolean(ev.target.checked);
      if (state.settings.wakeLock && state.activeFlight && !state.activeFlight.pausedAt) requestWakeLock();
      else releaseWakeLock();
      saveState();
    });

    // Küresel havalimanı veritabanı indirme / dosya yükleme
    $('btn-load-full-db').addEventListener('click', function () {
      var btn = $('btn-load-full-db');
      btn.disabled = true;
      btn.textContent = 'İndiriliyor...';
      FA.downloadFullDatabase(function (msg) {
        $('db-status-text').textContent = msg;
      })
        .then(function (stats) {
          btn.disabled = false;
          btn.textContent = 'Güncelle';
          updateDbNote();
          refreshVisibleAirportMarkers();
          updatePlanUI();
          renderStatsView();
          showToast(stats.total.toLocaleString('tr-TR') + ' havalimanı indirildi (kapalılar dahil)!', 'success');
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = 'Tekrar Dene';
          updateDbNote();
          showToast(err && err.message ? err.message : 'Veritabanı indirilemedi.', 'error');
        });
    });

    $('btn-import-airport-db').addEventListener('click', function () {
      $('airport-db-file-input').click();
    });
    $('airport-db-file-input').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        FA.importFromText(String(reader.result || ''), file.name)
          .then(function (stats) {
            updateDbNote();
            refreshVisibleAirportMarkers();
            updatePlanUI();
            renderStatsView();
            showToast(stats.total.toLocaleString('tr-TR') + ' havalimanı yüklendi!', 'success');
          })
          .catch(function (err) {
            showToast(err && err.message ? err.message : 'Dosya okunamadı.', 'error');
          });
      };
      reader.readAsText(file);
    });

    $('btn-enable-notif').addEventListener('click', function () {
      if (!('Notification' in window)) return;
      Notification.requestPermission().then(function (perm) {
        syncNotificationButton();
        if (perm === 'granted') showToast('İniş bildirimleri açıldı.', 'success');
        else showToast('Bildirim izni verilmedi.', 'warn');
      });
    });

    $('btn-change-home').addEventListener('click', function () {
      if (state.activeFlight) {
        showToast('Aktif uçuş varken başlangıç noktası değiştirilemez.', 'warn');
        return;
      }
      openOnboarding(true);
    });

    $('btn-install-pwa').addEventListener('click', function () {
      if (ui.deferredInstallPrompt) {
        ui.deferredInstallPrompt.prompt();
        ui.deferredInstallPrompt.userChoice.then(function () {
          ui.deferredInstallPrompt = null;
          syncSettingsUI();
        });
      } else {
        showToast('Tarayıcı paylaş / menü düğmesinden "Ana Ekrana Ekle" seçeneğini kullanabilirsin.', '');
      }
    });

    $('btn-reset-cache').addEventListener('click', function () {
      showToast('Önbellek temizleniyor...', '');
      var jobs = [];
      if ('caches' in window) {
        jobs.push(caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) {
            return k.indexOf('focus-flight-') === 0 ? caches.delete(k) : Promise.resolve(false);
          }));
        }));
      }
      if ('serviceWorker' in navigator) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { return r.unregister(); }));
        }));
      }
      Promise.allSettled(jobs).then(function () {
        window.location.reload();
      });
    });

    // Global olaylar
    window.addEventListener('ff:airports-updated', function () {
      updateDbNote();
      refreshVisibleAirportMarkers();
      updatePlanUI();
      renderStatsView();
    });

    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      ui.deferredInstallPrompt = ev;
      syncSettingsUI();
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.activeFlight) {
        tickFlight();
        if (!state.activeFlight.pausedAt) requestWakeLock();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Başlatma (Bootstrap)
     ------------------------------------------------------------------------ */

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  function applyShortcutParams() {
    var params = new URLSearchParams(window.location.search);
    var tab = params.get('tab');
    var action = params.get('action');
    if (tab === 'log' || tab === 'settings') {
      switchTab(tab);
    } else if (action === 'new') {
      switchTab('plan');
      setSheetState('expanded');
    }
  }

  function init() {
    updateViewportHeight();
    bindEvents();
    initMap();
    syncSettingsUI();
    syncAudioUI();
    setPlanMode(state.planMode);
    renderActiveView();
    renderStatsView();
    applyShortcutParams();
    registerServiceWorker();

    // IndexedDB havalimanları hazır olunca arayüzü tazele
    FA.ready.then(function () {
      updateDbNote();
      refreshVisibleAirportMarkers();
      updatePlanUI();
      drawRouteOverlay();
      if (state.homeCode) {
        discoveredSet.add(state.homeCode);
        if (!state.activeFlight) fitRouteBounds(false);
      }
      scheduleFogDraw(true);
    });

    // İlk kez açılıyorsa başlangıç havalimanını sor
    if (!state.homeCode) {
      openOnboarding(false);
    } else if (state.activeFlight) {
      discoveredSet.add(state.activeFlight.originCode);
      setCameraMode(state.cameraMode || 'north', true);
      startFlightTicker();
      if (!state.activeFlight.pausedAt) requestWakeLock();
    } else {
      fitRouteBounds(false);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
