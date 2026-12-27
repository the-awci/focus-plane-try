// Natural Earth • EPSG:3857. Her yakınlaştırma düzeyinde özgün koordinatlardan SVG çizilir.
const L = window.L;
const svgNS = 'http://www.w3.org/2000/svg';
const chunkSize = 128; // 64 nokta, her nokta iki tamsayı

function boundsOf(xy, begin, end) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = begin; i < end; i += 2) {
    left = Math.min(left, xy[i]);
    top = Math.min(top, xy[i+1]);
    right = Math.max(right, xy[i]);
    bottom = Math.max(bottom, xy[i+1]);
  }
  return {left, top, right, bottom};
}

// scripts/labels.py koordinat farklarını 5 bitlik gruplar halinde paketler.
function indexPath([count, encoded]) {
  const xy = new Int32Array(count*2);
  let cursor = 0;
  for (let i = 0; i < xy.length; i++) {
    let value = 0, shift = 0, digit;
    do {
      digit = encoded.charCodeAt(cursor++) - 63;
      value |= (digit & 31) << shift;
      shift += 5;
    } while (digit >= 32);
    const delta = (value >>> 1) ^ -(value & 1);
    xy[i] = delta + (i < 2 ? 0 : xy[i-2]);
  }
  const chunks = [];
  if (xy.length > chunkSize) {
    for (let i = 0; i < xy.length; i += chunkSize) {
      chunks.push(boundsOf(xy, i, Math.min(xy.length, i+chunkSize)));
    }
  }
  const box = boundsOf(xy, 0, xy.length);
  box.xy = xy;
  box.chunks = chunks;
  return box;
}

// Özellikle telefonlarda ilk açılıştaki uzun dizileri işlerken arayüze zaman bırak.
async function indexData(data) {
  let start = performance.now();
  for (const key of ['land','lakes','borders']) {
    const paths = data[key];
    for (let i = 0; i < paths.length; i++) {
      paths[i] = indexPath(paths[i]);
      if (i%128 === 0 && performance.now()-start > 10) {
        await new Promise(resolve => setTimeout(resolve,0));
        start = performance.now();
      }
    }
  }
}

function outside(box, view) {
  return box.left > view.right || box.right < view.left ||
         box.top > view.bottom || box.bottom < view.top;
}

// Görünmeyen bir yay tamamen tek kenarın dışındadır. Uçlarını korumak
// kıyısı ekran dışında kalan bir kıtanın içinin de doğru dolmasını sağlar.
function project({xy, chunks}, view) {
  const points = [];
  let lastX = Infinity, lastY = Infinity;
  function append(i) {
    const x = (xy[i]-view.left)*view.scale, y = (xy[i+1]-view.top)*view.scale;
    if (i+2 < xy.length && Math.abs(x-lastX) < .36 && Math.abs(y-lastY) < .36) return;
    points.push(L.point(x,y));
    lastX = x;
    lastY = y;
  }
  for (let i = 0; i < xy.length; i += chunkSize) {
    const end = Math.min(xy.length, i+chunkSize);
    if (chunks.length && outside(chunks[i/chunkSize], view)) {
      append(i);
      if (end > i+2) append(end-2);
    } else {
      for (let j = i; j < end; j += 2) append(j);
    }
  }
  return points;
}

function vertex(p) {
  return Math.round(p.x*10)/10 + ' ' + Math.round(p.y*10)/10;
}

function polygons(points, view, fills, shores) {
  const clipped = L.PolyUtil.clipPolygon(points, view.clip);
  if (clipped.length < 3) return;
  const ring = L.LineUtil.simplify(clipped, .45);
  if (ring.length < 3) return;
  const vertices = ring.map(vertex);
  fills.push('M' + vertices.join('L') + 'Z');
  // Kırpma kenarları ile ±180° boylamının iki yanındaki yapay dikişler kıyı değildir.
  let penDown = false;
  for (let i = 0; i < ring.length; i++) {
    const j = (i+1) % ring.length;
    const a = ring[i], b = ring[j];
    if ((a.x === b.x && (a.x <= 0 || a.x >= view.width || a.x === view.west || a.x === view.east)) ||
        (a.y === b.y && (a.y <= 0 || a.y >= view.height))) {
      penDown = false;
      continue;
    }
    if (!penDown) shores.push('M' + vertices[i]);
    shores.push('L' + vertices[j]);
    penDown = true;
  }
}

function lines(points, view, borders) {
  const path = L.LineUtil.simplify(points, .45);
  let previous;
  for (let i = 1; i < path.length; i++) {
    const segment = L.LineUtil.clipSegment(path[i-1], path[i], view.clip);
    if (!segment) continue;
    const [a,b] = segment;
    if (a !== previous) borders.push('M' + vertex(a));
    borders.push('L' + vertex(b));
    previous = b;
  }
}

function pathsFor(data, box, world) {
  const {units} = data;
  const scale = world / units;
  const {x:width, y:height} = box.getSize();
  const clip = L.bounds([0,0], [width,height]);
  const paths = {land:[], lakes:[], coast:[], borders:[]};
  // Tarih değiştirme çizgisini geçen rotalarda komşu dünya kopyalarını da çiz.
  for (let k = Math.floor(box.min.x/world); k < Math.ceil(box.max.x/world); k++) {
    const left = (box.min.x - k*world)/scale;
    const view = {
      left, top:box.min.y/scale, right:left+width/scale, bottom:box.max.y/scale,
      west:-left*scale, east:(units-left)*scale, width, height, scale, clip
    };
    for (const layer of ['land','lakes','borders']) {
      for (const path of data[layer]) {
        if (outside(path, view) ||
            Math.max(path.right-path.left, path.bottom-path.top)*scale < 1.25) continue;
        const points = project(path, view);
        if (layer === 'borders') lines(points, view, paths.borders);
        else polygons(points, view, paths[layer], paths.coast);
      }
    }
  }
  return paths;
}

export async function setupBasemap(map) {
  const detail = document.getElementById('map-sources');
  document.addEventListener('pointerdown', e => {
    if (detail.open && !detail.contains(e.target)) detail.open = false;
  });
  const response = await fetch(new URL('../data/geography.json', import.meta.url));
  if (!response.ok) throw new Error('Yerel vektör haritası yüklenemedi.');
  const data = await response.json();
  await indexData(data);

  const pane = map.createPane('geography');
  pane.style.zIndex = '210';
  pane.style.pointerEvents = 'none';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  const layers = {};
  for (const name of ['land','lakes','coast','borders']) {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('class', 'atlas-' + name);
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    layers[name] = svg.appendChild(path);
  }

  let overlay, safe, zoom, frame, zooming = false;
  function draw() {
    frame = 0;
    if (zooming) return;
    const screen = map.getPixelBounds();
    const z = map.getZoom();
    if (z === zoom && safe?.contains(screen)) return;
    zoom = z;
    // Takip sırasında tek SVG kayar. Yeni geometri yalnızca tampon tükenince gerekir.
    const size = screen.getSize();
    const pad = L.point(Math.max(160,size.x*.32), Math.max(160,size.y*.32)).ceil();
    safe = L.bounds(screen.min.subtract(pad.multiplyBy(.6)), screen.max.add(pad.multiplyBy(.6)));
    const box = L.bounds(screen.min.subtract(pad), screen.max.add(pad));
    const world = map.options.crs.scale(z);
    box.min.y = Math.max(0, box.min.y);
    box.max.y = Math.min(world, box.max.y);
    if (box.max.y <= box.min.y) {
      svg.style.visibility = 'hidden';
      return;
    }
    svg.style.visibility = '';
    const paths = pathsFor(data, box, world);
    for (const name of Object.keys(layers)) layers[name].setAttribute('d', paths[name].join(''));
    const {x:w, y:h} = box.getSize();
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    const bounds = L.latLngBounds(map.unproject(box.min, z), map.unproject(box.max, z));
    if (overlay) overlay.setBounds(bounds);
    else overlay = L.svgOverlay(svg, bounds, {pane:'geography', interactive:false}).addTo(map);
  }
  function schedule() {
    if (!frame && !zooming) frame = requestAnimationFrame(draw);
  }
  map.on('move resize', schedule);
  map.on('zoomstart', () => { zooming = true; });
  map.on('zoomend', () => { zooming = false; schedule(); });
  draw();
}
