import {getAll} from './airports.js';

const L = window.L;
const radians = Math.PI / 180;
export function camera(map, dom, onPlaneMove) {
  const stage = dom['map-stage'], rotator = dom['map-rotator'];
  let width, height, angle = 0, follow = false, shiftX = 0, shiftY = 0;
  let zooming = false, sheetHeight = 0;
  const plane = dom['live-plane'];
  const dots = new Map();
  const renderer = L.svg({padding:.2}).addTo(map);

  map.on('zoomstart', () => { zooming = true; });
  map.on('zoomend', () => { zooming = false; });

  // Gerçek ekranın ters yönde çevrilmiş sınırlayıcı dikdörtgeni.
  // 48 px boşluk alt piksel kaydırması için ayrılır.
  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    sheetHeight = dom['inflight-sheet'].offsetHeight;
    const c = Math.abs(Math.cos(angle*radians)), s = Math.abs(Math.sin(angle*radians));
    const margin = follow ? 100 : 0;
    rotator.style.width = Math.ceil(width*c + height*s) + margin + 'px';
    rotator.style.height = Math.ceil(width*s + height*c) + margin + 'px';
    map.invalidateSize({animate:false});
  }
  function translate(x,y) {
    shiftX = x; shiftY = y;
    dom.map.style.transform = x || y ? 'translate3d('+x+'px,'+y+'px,0)' : '';
  }
  function orient(degrees, tracking = false) {
    const delta = ((degrees-angle+540)%360+360)%360-180;
    const changeMode = tracking !== follow;
    if (!changeMode && Math.abs(delta) < .001 && (degrees || !angle)) return;
    angle = degrees;
    follow = tracking;
    rotator.style.transform = 'translate(-50%,-50%) rotate('+angle+'deg)';
    dom['hud-compass'].hidden = !tracking || Math.abs(angle%360) < 1;
    dom['hud-compass-needle'].style.transform = 'rotate('+angle+'deg)';
    if (changeMode || Math.abs(delta)>1 || !angle) {
      translate(0,0);
      resize();
    } else {
      // Yeniden boyutlandırmayı yalnızca tampon tükenmeden önce yap.
      const size = map.getSize();
      const c = Math.abs(Math.cos(angle*radians)), s = Math.abs(Math.sin(angle*radians));
      if (size.x-width*c-height*s < 86 || size.y-width*s-height*c < 86) resize();
    }
  }
  function point(lat,lon) {
    const p = map.project([lat,lon]).subtract(map.getPixelOrigin());
    return map.layerPointToContainerPoint(p).subtract(map.getSize().divideBy(2));
  }
  function project(lat,lon) {
    const p = point(lat,lon);
    const c = Math.cos(angle*radians), s = Math.sin(angle*radians);
    return [width/2 + c*(p.x+shiftX) - s*(p.y+shiftY),
            height/2 + s*(p.x+shiftX) + c*(p.y+shiftY)];
  }
  function center(prog, mode, zoom, jump) {
    if (zooming && !jump) return;
    orient(mode === 'heading' ? -prog.heading : 0, mode !== 'free');
    const offset = width < 900 ? Math.max(0, (sheetHeight - 54)/2) : 0;
    const right = width >= 900 ? Math.min(175, width*.16) : 0;
    const dx = offset*Math.sin(angle*radians) - right*Math.cos(angle*radians);
    const dy = offset*Math.cos(angle*radians) + right*Math.sin(angle*radians);
    if (jump) {
      translate(0,0);
      const target = map.unproject(map.project([prog.lat,prog.lon],zoom).add([dx,dy]),zoom);
      map.setView(target,zoom,{animate: Math.abs(zoom-map.getZoom())<=2, duration:.25});
      if (zooming) return;
    }
    const delta = point(prog.lat,prog.lon).add([dx,dy]);
    // Leaflet tamsayıya yuvarlar. Küçük hareketler CSS ile birleştirilir,
    // mantıksal kamera ancak 36 px'den sonra aynı karede eşitlenir.
    if (Math.max(Math.abs(delta.x),Math.abs(delta.y))>36) {
      const step = delta.round();
      map.panBy(step,{animate:false});
      delta.x -= step.x;
      delta.y -= step.y;
    }
    translate(-delta.x,-delta.y);
  }
  function movePlane(prog) {
    if (zooming) return;
    const [x,y] = project(prog.lat,prog.lon);
    plane.hidden = false;
    plane.style.transform = 'translate3d('+(x-23)+'px,'+(y-23)+'px,0) rotate('+(prog.heading+angle)+'deg)';
    onPlaneMove(x,y);
  }
  function* dotPositions() {
    for (const dot of dots.values()) {
      const {lat,lng} = dot.getLatLng();
      yield project(lat,lng);
    }
  }
  function airports(view,state,seen) {
    const keep = new Set();
    if (view !== 'picker') {
      const bounds = map.getBounds().pad(.12);
      const center = map.getCenter().lng;
      const fl = state.activeFlight;
      for (const a of getAll()) {
        if (a.code === state.homeAirportCode || a.code === fl?.originCode || a.code === fl?.destCode) continue;
        const lng = a.lon + Math.round((center-a.lon)/360)*360;
        if (a.lat < bounds.getSouth() || a.lat > bounds.getNorth() ||
            lng < bounds.getWest() || lng > bounds.getEast()) continue;
        const visited = seen.has(a.code);
        const color = visited ? '#f6b94c' : state.settings.fogEnabled ? '#b7c6df' : '#ffffff';
        const key = a.code+'|'+color+'|'+lng;
        keep.add(key);
        if (!dots.has(key)) {
          const dot = L.circleMarker([a.lat,lng],{renderer, radius:visited?5:3.7, color:'#0b1a31',
            fillColor:color, fillOpacity:visited ? .98 : .8, weight:1.4, interactive:false});
          dots.set(key,dot.addTo(map));
        }
        if (keep.size>=95) break;
      }
    }
    for (const [key,dot] of dots) if (!keep.has(key)) {
      dot.remove();
      dots.delete(key);
    }
  }
  resize();
  return {resize,orient,center,movePlane,airports,dotPositions,project};
}
