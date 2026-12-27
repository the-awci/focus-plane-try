import * as FA from './airports.js';
import {setupBasemap} from './basemap.js';
import {createImagery, normalizeMapMode} from './imagery.js';
import {camera} from './camera.js';
import {referenceLayer} from './reference.js';
import {createFog} from './fog.js';
import {backupReminder} from './backup.js';

  /* ------------------------------------------------------------------------
     Sabitler & Yapılandırma
     ------------------------------------------------------------------------ */

var STORAGE_KEY = 'focus-flight-state-v4';
var MIGRATE_FROM_KEY = 'focus-flight-state-v3';

var CRUISE_SPEED_KMH = 500;
var KM_TO_MI = 0.621371;
var DEFAULT_CRUISE_ALT_FT = 35000;

var ZOOM_PRESETS = {
  ultra: 14,
  close: 12,
  medium: 10,
  wide: 8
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
    backupSince: Date.now(),
    lastBackupAt: 0,
    remindAfter: 0,
    settings: {
      mapMode: 'auto',
      labelsEnabled: true,
      defaultCameraMode: 'north',
      unit: 'km',
      fogEnabled: true,
      fogRadius: 'airport',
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

// Kamera ve uçuş döngüsü
var liveCameraMode = 'north';
var liveZoomPreset = 'medium';
var sheetState = 'expanded';
let frameId, deadline, lastTimerSecond = -1, lastRouteTime = -Infinity;
let route = [], rig, reference, imagery, currentPlane;
let scheduleFogRender = () => {}, refreshBackup = () => {};
let decorationsTimer, resizeTimer;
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
var gpsMarker = null;

// Harita nesneleri
var map = null;
var homeOverlayGroup = null;
var pickerOverlayGroup = null;
var flightOverlayGroup = null;
var pickerRadiusCircle = null;
var flightTrailLine = null;
var flightRemLine = null;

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
    'map-stage', 'map-rotator', 'map', 'fog-overlay',
    'hud-compass', 'hud-compass-needle', 'live-plane',
    'home-ui', 'home-city', 'home-airport-name',
    'btn-open-log', 'btn-open-stats', 'btn-open-settings',
    'btn-home-fog', 'btn-open-picker',
    'picker-ui', 'btn-picker-back', 'picker-origin-code', 'picker-origin-city',
    'btn-picker-search', 'picker-cards',
    'picker-dial-value', 'picker-dial-sub', 'picker-dial-touch', 'picker-dial-svg',
    'btn-picker-book',
    'inflight-ui', 'hud-status-pill', 'hud-status-text', 'hud-callsign',
    'btn-inflight-fog', 'btn-inflight-audio',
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
    'bp-special-badges', 'bp-new-badge',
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
    'stat-best-streak', 'stat-avg-min', 'stat-completion',
    'explore-percent-badge', 'explore-airports-text', 'explore-airports-bar',
    'explore-countries-text', 'explore-countries-bar',
    'explore-regions-text', 'explore-regions-bar',
    'chart-period-toggle', 'activity-bar-chart',
    'rec-longest-flight', 'rec-farthest-route', 'rec-top-route', 'rec-fav-hour',
    'tag-breakdown-list', 'activity-heatmap',
    'modal-settings', 'setting-labels', 'setting-camera-mode', 'unit-toggle',
    'setting-fog-enabled', 'setting-fog-radius', 'db-status-text',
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
  if (Array.isArray(state.customTags)) {
    state.customTags = state.customTags.filter(t => t && typeof t.name === 'string' && t.name.trim())
      .map(t => ({ name:t.name, builtin:Boolean(t.builtin),
        color:/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#38bdf8' }));
  }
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
   Yerel kayıt ve eski sürümlerden geçiş
   ------------------------------------------------------------------------ */

function syncDiscoveredSet() {
  discoveredSet = new Set();
  function add(code) {
    const a = FA.getByCode(code);
    if (a) discoveredSet.add(a.code);
  }
  for (const code of state.discoveredCodes) add(code);
  add(state.homeAirportCode);
  for (const h of state.history) {
    add(h.originCode);
    add(h.destCode);
  }
  state.discoveredCodes = Array.from(discoveredSet);
}

function validSettings(source = {}) {
  const settings = createDefaultState().settings;
  for (const key of Object.keys(settings)) {
    if (typeof source?.[key] === typeof settings[key]) settings[key] = source[key];
  }
  settings.mapMode = normalizeMapMode(settings.mapMode);
  return settings;
}

function validHistory(list) {
  const keys = ['id','date','callsign','originCode','destCode','distanceKm','durationSec',
    'plannedSec','tag','seat','early','note'];
  return list.filter(h => h && typeof h === 'object').map(h =>
    Object.fromEntries(keys.filter(k => Object.hasOwn(h,k)).map(k => [k,h[k]])));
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
        state = base;
        for (const field of Object.keys(base)) {
          if (Object.hasOwn(parsed,field)) state[field] = parsed[field];
        }
        state.settings = validSettings(parsed.settings);
        if (!Array.isArray(state.history)) state.history = [];
        if (!Array.isArray(state.discoveredCodes)) state.discoveredCodes = [];
        if (!Array.isArray(state.customTags) || !state.customTags.length) {
          state.customTags = cloneDefaultTags();
        }
      }
    }
  } catch (err) {
    state = createDefaultState();
  }
  ensureTagsValid();
  if (state.activeFlight && (!FA.getByCode(state.activeFlight.originCode) ||
      !FA.getByCode(state.activeFlight.destCode))) {
    state.activeFlight = null;
    showToast('Bu uçuşun meydanı güncel listede yok. Geçmişin korundu.', 'warn');
  }
  state.homeAirportCode = FA.getByCode(state.homeAirportCode)?.code || null;
  state.homeLocked = Boolean(state.homeAirportCode);
  state.history = validHistory(state.history);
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
  const height = Math.round(window.visualViewport?.height || window.innerHeight);
  if (height > 200) document.documentElement.style.setProperty('--app-vh', height+'px');
  if (!rig) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    rig.resize();
    if (state.activeFlight && liveCameraMode !== 'free') centerCameraOnFlight(liveZoomPreset === 'fit');
    scheduleFogRender(true);
  },80);
}

function initMap() {
  const L = window.L;
  const home = getOriginAirport();
  map = L.map(dom.map, {
    center:home ? [home.lat,home.lon] : [39.5,31], zoom:home ? 5 : 6, minZoom:2, maxZoom:18,
    zoomSnap:.25, zoomDelta:.5, zoomControl:false, attributionControl:false,
    worldCopyJump:true, preferCanvas:false, fadeAnimation:false, zoomAnimation:true
  });
  homeOverlayGroup = L.layerGroup().addTo(map);
  pickerOverlayGroup = L.layerGroup().addTo(map);
  flightOverlayGroup = L.layerGroup().addTo(map);
  rig = camera(map, dom, (x,y) => reference.track(x,y));
  setupBasemap(map).catch(error => {
    console.error(error);
    showToast('Vektör haritası açılamadı. Ayarlardan önbelleği yenile.', 'error');
  });
  imagery = createImagery(map);
  reference = referenceLayer(map, rig, dom);
  toggleLabels();
  scheduleFogRender = createFog(map,dom['fog-overlay'],dom['map-stage'], () => ({
    state,view:currentView,plane:currentPlane,project:rig.project
  }));
  function decorations() {
    decorationsTimer = null;
    renderAirportDots();
    reference.refresh();
    scheduleFogRender(false);
  }
  map.on('moveend zoomend resize', () => {
    if (!decorationsTimer) decorationsTimer = setTimeout(decorations, 240);
    if (state.activeFlight?.paused) requestAnimationFrame(() => {
      if (currentPlane) rig.movePlane(currentPlane);
    });
  });
  map.on('move', () => {
    scheduleFogRender(false);
    if (state.activeFlight?.paused && currentPlane) rig.movePlane(currentPlane);
  });
  map.on('dragstart', () => {
    if (currentView !== 'inflight' || liveCameraMode === 'free') return;
    liveCameraMode = 'free';
    rig.orient(0);
    syncCameraControlButtons();
    showToast('Kamera serbest moda geçti','warn');
  });
  scheduleFogRender(true);
}

function toggleLabels() {
  $('flight-labels').setAttribute('aria-pressed',String(state.settings.labelsEnabled));
  dom['setting-labels'].checked = state.settings.labelsEnabled;
  reference.toggle(state.settings.labelsEnabled).catch(() => {
    state.settings.labelsEnabled = false;
    dom['setting-labels'].checked = false;
    $('flight-labels').setAttribute('aria-pressed','false');
    reference.toggle(false);
    saveState();
    showToast('Etiket dosyası açılamadı.', 'error');
  });
}

function renderAirportDots() {
  rig.airports(currentView,state,discoveredSet);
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
    route = [];
    dom['pause-overlay'].hidden = true;
    dom['live-plane'].hidden = true;
    currentPlane = null;
    rig.orient(0);
  }
  if (viewName === 'home') refreshBackup();

  if (homeOverlayGroup) homeOverlayGroup.clearLayers();
  if (pickerOverlayGroup) pickerOverlayGroup.clearLayers();
  if (flightOverlayGroup) flightOverlayGroup.clearLayers();
  pickerRadiusCircle = null;
  flightTrailLine = null;
  flightRemLine = null;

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
  reference.showHome(origin);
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

    map.setView([origin.lat, origin.lon], 5, { animate: true, duration: 0.6 });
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
  var limit = opts.limit || 18;
  var maxTolerance = Math.max(4, target * 0.28);
  var list = [];

  for (var i = 0; i < all.length; i += 1) {
    var a = all[i];
    if (!a || a.code === origin.code) continue;

    var distKm = FA.haversineKm(origin.lat, origin.lon, a.lat, a.lon);
    if (!distKm || distKm < 0.5) continue;
    var secs = estimateFlightSeconds(distKm);
    var mins = secs / 60;
    var diff = Math.abs(mins - target);
    if (diff > maxTolerance) continue;

    list.push({
      airport: a,
      distanceKm: distKm,
      seconds: secs,
      minutes: mins,
      diff: diff,
      sortScore: diff
    });
  }

  list.sort(function (x, y) { return x.sortScore - y.sortScore; });

  if (!list.length) {
    for (var j = 0; j < all.length; j += 1) {
      var b = all[j];
      if (!b || b.code === origin.code) continue;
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

  const planeSvg = dom['live-plane'].innerHTML;
  var html = [];

  for (var i = 0; i < pickerCandidates.length; i += 1) {
    var item = pickerCandidates[i];
    var a = item.airport;
    var selected = a.code === pickerSelectedCode;

    html.push(
      '<button type="button" class="picker-card' + (selected ? ' is-selected' : '') + '"' +
      ' data-dest-code="' + escapeHtml(a.code) + '" role="option" aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<div class="picker-card-top">' + planeSvg + '<span>' + escapeHtml(a.code) + '</span>' + '</div>' +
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

  const nearbyLon = a => a.lon + 360*Math.round((origin.lon-a.lon)/360);
  var selectedItem = findCandidate(pickerSelectedCode);
  if (selectedItem) {
    var linePts = FA.sampleRoutePoints(origin.lat, origin.lon, selectedItem.airport.lat, selectedItem.airport.lon, 30);
    window.L.polyline(linePts, {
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

  var visibleList = pickerCandidates.slice(0, 12);
  if (selectedItem && !visibleList.some(function (x) { return x.airport.code === selectedItem.airport.code; })) {
    visibleList.push(selectedItem);
  }

  const markers = visibleList.map(({airport}) => ({...airport, lon:nearbyLon(airport)}));
  reference.showPicker(origin, markers, pickerSelectedCode, code => selectPickerDestination(code, false));

  if (shouldFit) {
    var fitTarget = pickerRadiusCircle.getBounds();
    if (selectedItem) {
      fitTarget = fitTarget.extend([selectedItem.airport.lat, nearbyLon(selectedItem.airport)]);
    }
    // Seçili kodun haritada kartların altında kalmasını önle.
    const cardsHeight = dom['picker-cards'].parentElement.offsetHeight;
    const mapHeight = map.getSize().y;
    map.fitBounds(fitTarget, {
      paddingTopLeft: [24, Math.min(96, mapHeight*.2)],
      paddingBottomRight: [24, Math.min(cardsHeight+24, mapHeight*.65)],
      maxZoom: 13,
      animate: true,
      duration: 0.45
    });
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
  'M4 6H20V17H4Z M2 20H22',
  'M12 7Q7 4 3 5V18Q8 17 12 20Q16 17 21 18V5Q16 4 12 7V20',
  'M4 8H20V20H4Z M9 8V4H15V8 M4 12H20 M12 11V14',
  'M12 2Q12 12 2 12Q12 12 12 22Q12 12 22 12Q12 12 12 2Z'
].map(d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>');

var SELECTED_SEAT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 12 9.5 17.5 20 5.5"/></svg>';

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
  dom['bp-new-badge'].hidden = !isNew;
  dom['bp-special-badges'].hidden = !isNew;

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

  if (route.length) {
    const anchor = route[Math.round(fraction*(route.length-1))][1];
    pos.lon += 360*Math.round((anchor-pos.lon)/360);
  }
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
  if (currentView === 'inflight' && rig) {
    rig.resize();
    if (currentPlane && liveCameraMode !== 'free') centerCameraOnFlight(liveZoomPreset === 'fit');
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
    route = FA.sampleRoutePoints(o.lat,o.lon,d.lat,d.lon,Math.max(32,Math.ceil(fl.distanceKm/20)));
    reference.showFlight(o, {...d,lon:route.at(-1)[1]});

    flightRemLine = window.L.polyline([[o.lat, o.lon], [d.lat, d.lon]], {
      className: 'flight-route',
      color: '#38bdf8',
      weight: 2.5,
      dashArray: '6, 8',
      opacity: 0.72,
      interactive: false
    }).addTo(flightOverlayGroup);

    flightTrailLine = window.L.polyline([[o.lat, o.lon]], {
      className: 'flight-route',
      color: '#f59e0b',
      weight: 3,
      opacity: 0.95,
      interactive: false
    }).addTo(flightOverlayGroup);

  }

  lastTimerSecond = -1;
  lastRouteTime = -Infinity;
  centerCameraOnFlight(true);
  updateFlightUI(true);
}

function startFlightLoop() {
  stopFlightLoop();
  const fl = state.activeFlight;
  if (!fl || fl.paused) return;
  // Arka planda rAF askıya alınabilir. Süreyi kare sayısından türetmeyiz.
  const end = fl.startTimeMs + fl.durationSec*1000 + (fl.pausedAccumMs || 0);
  deadline = setTimeout(() => {
    if (state.activeFlight === fl && !fl.paused) updateFlightUI(true);
  }, Math.max(0,end-Date.now()+25));
  function tick() {
    if (state.activeFlight !== fl || fl.paused || document.hidden) return;
    updateFlightUI(false);
    if (state.activeFlight === fl) frameId = requestAnimationFrame(tick);
  }
  frameId = requestAnimationFrame(tick);
}

function stopFlightLoop() {
  cancelAnimationFrame(frameId);
  clearTimeout(deadline);
}

function updateRoute(prog,force) {
  const now = performance.now();
  if (!route.length || (!force && now-lastRouteTime < 120)) return;
  lastRouteTime = now;
  const i = Math.floor(prog.fraction*(route.length-1));
  const at = [prog.lat,prog.lon];
  flightTrailLine.setLatLngs([...route.slice(0,i+1),at]);
  flightRemLine.setLatLngs([at,...route.slice(i+1)]);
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

  currentPlane = prog;
  if (!fl.paused && liveCameraMode !== 'free' && liveZoomPreset !== 'fit') {
    centerCameraOnFlight(false,prog);
  }
  rig.movePlane(prog);
  updateRoute(prog, forceFull);
  scheduleFogRender(forceFull);

  if (!fl.paused && prog.fraction >= 1) {
    completeActiveFlight(false);
  }
}

function centerCameraOnFlight(forceZoom,prog = getActiveFlightProgress()) {
  if (!map || !state.activeFlight || !prog) return;
  if (liveZoomPreset === 'fit') {
    rig.orient(0);
    if (forceZoom) {
      const mobile = window.innerWidth < 900;
      const bottom = mobile ? dom['inflight-sheet'].offsetHeight+12 : 48;
      map.fitBounds(window.L.latLngBounds(route), {
        paddingTopLeft:[mobile ? 30 : 430,68],paddingBottomRight:[30,bottom],
        maxZoom:16,animate:true
      });
    }
  } else {
    rig.center(prog, liveCameraMode, ZOOM_PRESETS[liveZoomPreset] || 10, forceZoom);
  }
  if (forceZoom || state.activeFlight.paused) rig.movePlane(prog);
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
  startFlightLoop();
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
    if (opts.currentCode && opts.currentCode === a.code) cls += ' is-current';

    var rightHtml = '';
    if (opts.showDistance && origin && a.code !== origin.code) {
      var dKm = FA.haversineKm(origin.lat, origin.lon, a.lat, a.lon);
      var secs = estimateFlightSeconds(dKm);
      rightHtml += '<span class="airport-item-dist">' + escapeHtml(formatDuration(secs, true)) + ' • ' + escapeHtml(formatDistance(dKm)) + '</span>';
    }
    if (discoveredSet.has(a.code)) rightHtml += '<span class="airport-item-tag is-open">AÇIK</span>';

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
      var nearest = FA.findNearest(pos.coords.latitude, pos.coords.longitude);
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
      var rot = ((i * 7) % 9) - 4;
      stamps.push(
        '<div class="' + cls + '" style="--stamp-rot:' + rot + 'deg">' +
          '<strong>' + escapeHtml(a.code) + '</strong>' +
          '<span>' + escapeHtml(a.city) + '</span>' +
          '<small>' + escapeHtml(a.country) + '</small>' +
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
  var longestSec = 0;
  var farthestDist = 0;
  var routeCounts = {};
  var hourCounts = {};
  var tagSecs = Object.create(null);
  var daySet = new Set();
  var daySecs = {};

  for (var i = 0; i < list.length; i += 1) {
    var h = list[i];
    var sec = Number(h.durationSec) || 0;
    var dk = Number(h.distanceKm) || 0;
    totalSec += sec;
    totalDist += dk;
    if (!h.early) completedCount += 1;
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
  const n = FA.getStats().total.toLocaleString('tr-TR');
  const line = n+' tarifeli yolcu havalimanı · OurAirports';
  dom['db-status-text'].textContent = line;
  dom['onboarding-db-note'].textContent = line;
}

function syncMapMode() {
  $('setting-map-mode').value = state.settings.mapMode;
  $('btn-retry-imagery').disabled = state.settings.mapMode === 'vector';
  imagery.setMode(state.settings.mapMode);
}

function syncSettingsUI() {
  syncMapMode();
  dom['setting-labels'].checked = state.settings.labelsEnabled;
  refreshBackup();
  dom['setting-camera-mode'].value = state.settings.defaultCameraMode;
  dom['setting-fog-enabled'].checked = Boolean(state.settings.fogEnabled);
  dom['setting-fog-radius'].value = state.settings.fogRadius;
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
    ? 'Uçuşların, mühürlerin, etiketlerin ve ayarların silinecek. Devam edilsin mi?'
    : 'Uçuş geçmişin, mühürlerin ve kalkış noktan sıfırlanacak. Devam edilsin mi?';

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

  toggleLabels();
  setView('home');
  finalize();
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
      icon: './icons/icon-192.png'
    });
  } catch (err) {}
}

function exportHistoryJson() {
  const now = Date.now();
  const payload = {
    app: 'Odak Uçuşu', version: 5, exportedAt: new Date(now).toISOString(),
    homeAirportCode: state.homeAirportCode, discoveredCodes: state.discoveredCodes,
    history: state.history, customTags: state.customTags, settings: state.settings,
    selectedSeat: state.selectedSeat, selectedTag: state.selectedTag, dialMinutes: state.dialMinutes
  };
  var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'odak-ucusu-yedek.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url),30000);
  state.lastBackupAt = now;
  state.remindAfter = 0;
  saveState();
  refreshBackup();
  showToast('Yedek indirmesi başlatıldı', 'success');
}

function importHistoryFile(file) {
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var parsed = JSON.parse(String(reader.result || '{}'));
      if (Array.isArray(parsed.history) && parsed.history.every(h =>
          h && typeof h.originCode === 'string' && typeof h.destCode === 'string' &&
          Number.isFinite(Number(h.durationSec)) && Number.isFinite(Date.parse(h.date)))) {
        state.history = validHistory(parsed.history);
        if (parsed.settings) state.settings = validSettings(parsed.settings);
        if (typeof parsed.selectedTag === 'string') state.selectedTag = parsed.selectedTag;
        if (typeof parsed.selectedSeat === 'string') state.selectedSeat = parsed.selectedSeat;
        if (Number.isFinite(parsed.dialMinutes)) state.dialMinutes = Math.min(720,Math.max(5,parsed.dialMinutes));
        if (parsed.homeAirportCode && FA.getByCode(parsed.homeAirportCode)) {
          state.homeAirportCode = FA.getByCode(parsed.homeAirportCode).code;
          state.homeLocked = true;
        }
        if (Array.isArray(parsed.discoveredCodes)) {
          state.discoveredCodes = parsed.discoveredCodes;
        }
        if (Array.isArray(parsed.customTags) && parsed.customTags.length) {
          state.customTags = parsed.customTags;
        }
        ensureTagsValid();
        syncDiscoveredSet();
        saveState();
        syncMapMode();
        toggleLabels();
        setView('home');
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

  $('backup-settings-export').addEventListener('click',exportHistoryJson);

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
    else rig.orient(0);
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
  $('setting-map-mode').addEventListener('change', event => {
    state.settings.mapMode = normalizeMapMode(event.target.value);
    saveState();
    syncMapMode();
  });
  $('btn-retry-imagery').addEventListener('click', () => imagery.retry());
  $('flight-labels').addEventListener('click', () => {
    state.settings.labelsEnabled = !state.settings.labelsEnabled;
    toggleLabels();
    saveState();
  });
  dom['setting-labels'].addEventListener('change', function () {
    state.settings.labelsEnabled = dom['setting-labels'].checked;
    toggleLabels();
    saveState();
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
      showToast('Tarayıcı menüsünden yükle. iOS’ta Paylaş → Ana Ekrana Ekle seçeneğini kullan.', '');
    }
  });

  dom['btn-reset-cache'].addEventListener('click', async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (!reg) throw new Error();
      await reg.update();
      if (reg.waiting) {
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once:true});
        reg.waiting.postMessage('activate');
      } else if (reg.installing) {
        showToast('Güncelleme hazırlanıyor. Kurulumdan sonra uygulamayı yeniden aç.');
      } else {
        const channel = new MessageChannel();
        channel.port1.onmessage = e => e.data ? location.reload() : showToast('Yenileme başarısız. Eski paket korundu.', 'warn');
        reg.active.postMessage('refresh',[channel.port2]);
      }
    } catch { showToast('Bağlantı kurulamadı. Yerel paket korundu.','warn'); }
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

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (dom['install-hint']) dom['install-hint'].textContent = 'Yüklemeye hazır';
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frameId);
      return;
    }
    refreshBackup();
    if (state.activeFlight && !state.activeFlight.paused) {
      updateFlightUI(true);
      if (state.activeFlight) {
        requestWakeLock();
        startFlightLoop();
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

async function boot() {
  cacheDom();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'})
      .catch(() => showToast('Çevrimdışı kurulum başarısız.', 'warn'));
  }
  await FA.load();
  loadState();
  refreshBackup = backupReminder(() => state, saveState, exportHistoryJson);
  updateViewportHeight();
  initMap();
  bindEvents();
  syncSettingsUI();
  saveState();
  if (state.activeFlight) {
    setView('inflight');
    if (!state.activeFlight) return;
    startFlightLoop();
    if (state.activeFlight.paused) showPauseOverlay();
    else requestWakeLock();
  } else if (getOriginAirport()) {
    setView('home');
    const params = new URLSearchParams(location.search);
    if (params.get('action') === 'new') setView('picker');
    if (params.get('tab') === 'settings') openModal('modal-settings');
    if (params.get('tab') === 'log') openModal('modal-log');
  } else {
    state.homeLocked = false;
    dom['onboarding-screen'].hidden = false;
    refreshOnboardingList();
  }
}

boot().catch(error => {
  console.error(error);
  $('onboarding-screen').hidden = false;
  $('onboarding-db-note').textContent = 'Uygulama dosyaları yüklenemedi. İnternet bağlantısıyla yeniden aç.';
});
