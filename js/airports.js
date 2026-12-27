// [kod, ICAO/kimlik, şehir, ad, ülke, kıta, enlem, boylam, boyut sırası, diğer adlar]
const byCode = new Map();
const airports = [];
const countries = new Set();
const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('tr', {type:'region'}) : null;

function normalize(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export async function load() {
  const res = await fetch(new URL('../data/airports.json', import.meta.url));
  if (!res.ok) throw new Error('Havalimanları yüklenemedi.');
  for (const [code, icao, city, name, countryCode, continent, lat, lon, rank, aliases] of await res.json()) {
    const country = names?.of(countryCode) || countryCode;
    const region = countryCode === 'TR' ? 'TR' : continent;
    const terms = normalize([code,icao,city,name,country,countryCode,aliases].join(' '));
    const a = { code, icao, city, name, countryCode, country, region, lat, lon, rank, terms };
    countries.add(countryCode);
    airports.push(a);
    byCode.set(code, a);
    if (icao) byCode.set(icao, a);
  }
  if (getByCode('ONQ')?.icao !== 'LTAS') throw new Error('Havalimanı paketi eksik.');
}

export const getAll = () => airports;
export const getStats = () => ({total:airports.length, countries:countries.size});
export const getByCode = code => byCode.get(code);

export function search(query, {region, limit}) {
  const q = normalize(query);
  const words = q.split(' ');
  const results = airports.filter(a => (!region || region === 'ALL' || a.region === region)
    && words.every(w => a.terms.includes(w)));
  if (q) {
    const upper = q.toUpperCase();
    const score = a => a.code === upper || a.icao === upper ? 0 :
      normalize(a.city).startsWith(q) ? 1 : a.code.startsWith(upper) ? 2 : 3;
    results.sort((a,b) => score(a) - score(b));
  } else if (region === 'ALL') {
    const first = ['IST','SAW','ESB','ADB','AYT','ONQ','COV','TZX','GZT','DLM'];
    const score = a => first.includes(a.code) ? first.indexOf(a.code) : 10;
    results.sort((a,b) => score(a) - score(b));
  }
  return results.slice(0, limit);
}

export function findNearest(lat, lon) {
  let best = null;
  for (const airport of airports) {
    const distanceKm = haversineKm(lat, lon, airport.lat, airport.lon);
    if (!best || distanceKm < best.distanceKm) best = {airport, distanceKm};
  }
  return best;
}
const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineKm(lat1, lon1, lat2, lon2) {
  var dLat = (lat2 - lat1) * DEG_TO_RAD;
  var dLon = (lon2 - lon1) * DEG_TO_RAD;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

export function bearingDeg(lat1, lon1, lat2, lon2) {
  var p1 = lat1 * DEG_TO_RAD;
  var p2 = lat2 * DEG_TO_RAD;
  var dL = (lon2 - lon1) * DEG_TO_RAD;
  var y = Math.sin(dL) * Math.cos(p2);
  var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
  var deg = Math.atan2(y, x) * RAD_TO_DEG;
  return (deg + 360) % 360;
}

export function interpolateGreatCircle(lat1, lon1, lat2, lon2, fraction) {
  var t = Math.max(0, Math.min(1, fraction));
  var p1 = lat1 * DEG_TO_RAD;
  var l1 = lon1 * DEG_TO_RAD;
  var p2 = lat2 * DEG_TO_RAD;
  var l2 = lon2 * DEG_TO_RAD;

  var distRad = haversineKm(lat1, lon1, lat2, lon2) / EARTH_RADIUS_KM;
  if (distRad < 1e-6) {
    return { lat: lat1, lon: lon1, heading: bearingDeg(lat1, lon1, lat2, lon2) };
  }

  var sinD = Math.sin(distRad);
  var A = Math.sin((1 - t) * distRad) / sinD;
  var B = Math.sin(t * distRad) / sinD;

  var x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
  var y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
  var z = A * Math.sin(p1) + B * Math.sin(p2);

  var lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * RAD_TO_DEG;
  var lon = Math.atan2(y, x) * RAD_TO_DEG;
  var heading = t < 0.99999999
    ? bearingDeg(lat, lon, lat2, lon2)
    : (bearingDeg(lat2, lon2, lat1, lon1) + 180) % 360;

  return { lat: lat, lon: lon, heading: heading };
}

export function sampleRoutePoints(lat1, lon1, lat2, lon2, segments) {
  var count = Math.max(12, segments || 64);
  var pts = [];
  for (var i = 0; i <= count; i += 1) {
    var p = interpolateGreatCircle(lat1, lon1, lat2, lon2, i / count);
    if (pts.length) p.lon += 360 * Math.round((pts[i-1][1] - p.lon) / 360);
    pts.push([p.lat, p.lon]);
  }
  return pts;
}

