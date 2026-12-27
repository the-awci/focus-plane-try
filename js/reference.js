// Etiketler dönen haritanın dışında, uçakla aynı ekran koordinatlarında yerleşir.
const edge = 5;
const directions = [[0,-1], [0,1], [1,0], [-1,0], [1,-1], [-1,-1], [1,1], [-1,1]];

function box(x, y, w, h = w) {
  return {left:x-w/2, top:y-h/2, right:x+w/2, bottom:y+h/2};
}

function overlaps(a, b) {
  return a.left < b.right+edge && a.right > b.left-edge &&
         a.top < b.bottom+edge && a.bottom > b.top-edge;
}

function position(node, x, y) {
  const value = 'translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)';
  if (node.style.transform !== value) node.style.transform = value;
  if (node.style.visibility) node.style.visibility = '';
}

function hide(node) {
  if (!node.style.visibility) node.style.visibility = 'hidden';
}

export function referenceLayer(map, rig, dom) {
  const stage = dom['map-stage'];
  const layer = document.getElementById('map-labels');
  const controls = document.querySelectorAll(
    '.inflight-hud, #inflight-sheet, #hud-compass, .picker-header, .picker-bottom, ' +
    '.home-location, .home-actions, .home-quick-tools, .home-cta-wrap, #backup-card');
  const names = new Map();
  let mode, origin, plane, airports = [], places, pending, enabled = false;
  let w, h, obstacles = [], zooming = false, frame, measure = true;
  let lastAnchor, lastPlane;

  function element(tag, cls) {
    const node = document.createElement(tag);
    node.className = cls;
    hide(node);
    return layer.appendChild(node);
  }

  function readSizes() {
    const rect = stage.getBoundingClientRect();
    w = rect.width;
    h = rect.height;
    obstacles = [];
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) obstacles.push({
        left:r.left-rect.left, top:r.top-rect.top, right:r.right-rect.left, bottom:r.bottom-rect.top
      });
    }
    // Boyutlar yalnızca içerik veya ekran düzeni değiştiğinde toplu okunur.
    for (const list of [airports, names.values()]) {
      for (const item of list) {
        item.w = item.node.offsetWidth;
        item.h = item.node.offsetHeight;
      }
    }
    measure = false;
  }

  function layout() {
    if (zooming) return;
    if (measure) readSizes();
    const taken = obstacles.slice();
    if (plane) taken.push(box(plane[0],plane[1],70));
    if (origin) {
      const [x,y] = rig.project(origin.lat,origin.lon);
      taken.push(box(x,y,mode === 'home' ? 56 : 24));
    }
    function fits(b) {
      return b.left >= edge && b.top >= edge && b.right <= w-edge &&
             b.bottom <= h-edge && !taken.some(other => overlaps(b, other));
    }
    function tryAt(item, x, y) {
      const b = box(x,y,item.w,item.h);
      if (!fits(b)) return false;
      position(item.node,b.left,b.top);
      taken.push(b);
      return true;
    }

    function place(item, x, y, choices) {
      for (const [dx,dy,gap] of choices) {
        if (tryAt(item, x+dx*(item.w/2+gap), y+dy*(item.h/2+gap))) return true;
      }
      // Dar ekranda uçak, kod ile ekran kenarı arasından geçebilir.
      // Son iki konum doğrudan uçağın koruma alanına göre hesaplanır.
      if (item.core && plane && Math.hypot(x-plane[0],y-plane[1]) < 74) {
        const cx = Math.max(edge+item.w/2,Math.min(x,w-edge-item.w/2));
        const dy = 42+item.h/2;
        if (tryAt(item,cx,plane[1]-dy) || tryAt(item,cx,plane[1]+dy)) return true;
      }
      hide(item.node);
      return false;
    }

    // Gerçek meydan noktaları, seçili kod ve diğer kodlar yer adlarından öncelikli.
    for (const item of airports) {
      const {lat,lon} = item.airport;
      [item.x,item.y] = rig.project(lat,lon);
      if (!item.core) continue;
      const b = box(item.x,item.y,20);
      if (fits(b)) {
        position(item.core,item.x-6,item.y-6);
        taken.push(b);
      } else hide(item.core);
    }
    for (const item of airports) {
      const {x,y} = item;
      if (x < -2 || x > w+2 || y < -2 || y > h+2) {
        hide(item.node);
        continue;
      }
      place(item, x, y, mode === 'picker' ? pickerOffsets : flightOffsets);
    }
    if (names.size) {
      for (const [x,y] of rig.dotPositions()) taken.push(box(x,y,10));
      let count = 0;
      const displayed = new Map();
      for (const item of names.values()) {
        const [x,y] = rig.project(item.lat, item.lon);
        const same = displayed.get(item.name);
        if (count >= 95 || x < 0 || x > w || y < 0 || y > h ||
            (same && Math.hypot(x-same[0],y-same[1]) < 100)) {
          hide(item.node);
          continue;
        }
        if (place(item, x, y, nameOffsets)) {
          displayed.set(item.name,[x,y]);
          count++;
        }
      }
    }
    layer.style.visibility = '';
    lastAnchor = rig.project(map.getCenter().lat, map.getCenter().lng);
    lastPlane = plane;
  }

  const flightOffsets = [16,43].flatMap(gap => directions.map(([dx,dy]) => [dx,dy,gap]));
  const pickerOffsets = directions.map(([dx,dy]) => [dx,dy,8]);
  const nameOffsets = [[0,0,0], [1,0,5], [-1,0,5], [0,1,5], [0,-1,5],
    ...directions.map(([dx,dy]) => [dx,dy,13])];

  function schedule() {
    if (!frame && !zooming) frame = requestAnimationFrame(() => {
      frame = 0;
      layout();
    });
  }

  function track(x,y) {
    plane = [x,y];
    if (zooming) return;
    const center = map.getCenter();
    const anchor = rig.project(center.lat,center.lng);
    // Sabit kamerada çok küçük hareketler için yerleşimi tekrar hesaplama.
    if (!measure && !frame && lastPlane && lastAnchor &&
        Math.hypot(x-lastPlane[0],y-lastPlane[1]) < .35 &&
        Math.hypot(anchor[0]-lastAnchor[0],anchor[1]-lastAnchor[1]) < .35) return;
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    layout();
  }

  function refresh() {
    const view = map.getBounds().pad(.2);
    const center = map.getCenter().lng;
    const zoom = map.getZoom();
    const keep = new Set();
    if (enabled && places) {
      for (const row of places) {
        const [name,lat,lon,minZoom,country] = row;
        if (zoom < minZoom || (country && zoom > 7)) continue;
        if (lat < view.getSouth() || lat > view.getNorth()) continue;
        const lng = lon + 360*Math.round((center-lon)/360);
        if (lng < view.getWest() || lng > view.getEast()) continue;
        keep.add(row);
        if (!names.has(row)) {
          const node = element('span',country ? 'place country' : 'place city');
          node.textContent = name;
          names.set(row,{lat,lon:lng,name,node});
          measure = true;
        } else names.get(row).lon = lng;
        if (keep.size >= 240) break;
      }
    }
    for (const [row,item] of names) {
      if (keep.has(row)) continue;
      item.node.remove();
      names.delete(row);
    }
    schedule();
  }

  function reset(view, home) {
    for (const item of airports) {
      item.core?.remove();
      item.node.remove();
    }
    airports = [];
    mode = view;
    origin = home;
    plane = lastPlane = null;
    measure = true;
    schedule();
  }

  function showPicker(home, list, selected, choose) {
    reset('picker',home);
    for (const airport of list) {
      const active = airport.code === selected;
      const node = element('button','ff-picker-pill' + (active ? ' is-selected' : ''));
      node.type = 'button';
      node.setAttribute('aria-pressed',String(active));
      node.append(dom['live-plane'].querySelector('svg').cloneNode(true),airport.code);
      node.addEventListener('click', () => choose(airport.code));
      const item = {airport,node};
      if (active) airports.unshift(item);
      else airports.push(item);
    }
  }

  function showFlight(a,b) {
    reset('inflight');
    for (const airport of [a,b]) {
      const core = element('span','ff-endpoint-core' + (airport === b ? ' is-dest' : ''));
      const node = element('span','ff-endpoint-label');
      node.textContent = airport.code;
      airports.push({airport,core,node});
    }
  }

  async function toggle(value) {
    enabled = value;
    if (value && !places) {
      pending ??= fetch(new URL('../data/labels.json', import.meta.url))
        .then(r => {
          if (!r.ok) throw new Error('Yer adları yüklenemedi.');
          return r.json();
        }).finally(() => { pending = null; });
      places = (await pending).places;
    }
    refresh();
  }

  const resize = new ResizeObserver(() => {
    measure = true;
    schedule();
  });
  resize.observe(stage);
  for (const el of controls) resize.observe(el);
  map.on('move', schedule);
  map.on('zoomstart', () => {
    zooming = true;
    layer.style.visibility = 'hidden';
  });
  map.on('zoomend', () => {
    zooming = false;
    refresh();
  });
  return {toggle,refresh,track,showHome:home => reset('home',home),showPicker,showFlight};
}
