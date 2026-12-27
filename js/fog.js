import {getByCode, sampleRoutePoints} from './airports.js';

const radii = {airport:190, country:680, region:1450};
const ns = 'http://www.w3.org/2000/svg';

// SVG maskesinde sadece görünür delikler ve güzergâhlar için düğüm tut.
function syncShapes(group, tag, shapes) {
  while (group.childElementCount > shapes.length) group.lastElementChild.remove();
  shapes.forEach((attributes,i) => {
    const node = group.children[i] || group.appendChild(document.createElementNS(ns,tag));
    for (const [key,value] of Object.entries(attributes)) {
      if (node.getAttribute(key) !== String(value)) node.setAttribute(key,value);
    }
  });
}

export function createFog(map, svg, stage, snapshot) {
  const circles = svg.querySelector('#fog-holes');
  const routes = svg.querySelector('#fog-routes');
  const tint = svg.querySelector('#fog-tint');
  const lines = new WeakMap();
  let queued = false, last = -Infinity;
  function hide() {
    svg.toggleAttribute('hidden',true);
  }
  function draw() {
    queued = false;
    last = performance.now();
    const {state,view,plane,project} = snapshot();
    if (!state.settings.fogEnabled) return hide();
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const toPixels = (lat,km) => km * 1000 * 2**map.getZoom() /
      (156543.03392 * Math.cos(lat*Math.PI/180));
    const holes = [];
    function addHole(a,km,min=0) {
      if (!a) return false;
      const [x,y] = project(a.lat,a.lon);
      const r = Math.max(min,toPixels(a.lat,km));
      if (x < -r || y < -r || x > w+r || y > h+r || r < 3) return false;
      if (Math.hypot(Math.max(x,w-x),Math.max(y,h-y)) <= r/4) return true;
      holes.push({cx:x.toFixed(1), cy:y.toFixed(1), r:r.toFixed(1)});
      return false;
    }
    const home = getByCode(state.homeAirportCode);
    // Açık alan ekranın tümünü kapsıyorsa çizime gerek yok.
    if (addHole(plane,260,66) || addHole(home,radii[state.settings.fogRadius] || 190,46)
        || (view==='picker' && addHole(home,state.dialMinutes*500/60*1.18))) return hide();
    for (const code of state.discoveredCodes) {
      if (addHole(getByCode(code),200,30)) return hide();
    }
    const visible = [];
    const viewBounds = map.getBounds().pad(.18);
    for (const record of state.history.slice(0,50)) {
      if (!lines.has(record)) {
        const a = getByCode(record.originCode), b = getByCode(record.destCode);
        if (!a || !b) continue;
        const path = sampleRoutePoints(a.lat,a.lon,b.lat,b.lon,24);
        lines.set(record,{path, box:window.L.latLngBounds(path), lat:(a.lat+b.lat)/2});
      }
      const {path,box,lat} = lines.get(record);
      if (!viewBounds.intersects(box) && Math.abs(map.getCenter().lng)<180) continue;
      const d = path.map(([lat,lon],i) => {
        const [x,y] = project(lat,lon);
        return (i ? 'L':'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      }).join('');
      visible.push({d,'stroke-width':Math.max(16,Math.min(68,toPixels(lat,120)))});
    }
    syncShapes(circles,'circle',holes);
    syncShapes(routes,'path',visible);
    tint.setAttribute('fill-opacity',view === 'picker' ? '.42' : '.62');
    svg.toggleAttribute('hidden',false);
  }
  return function schedule(force=false) {
    if (queued || (!force && performance.now()-last < 150)) return;
    queued = true;
    requestAnimationFrame(draw);
  };
}
