/* RouteArt rekenkern. Draait ongewijzigd in de pagina, in de Web Worker en in de tests. */
const RouteEngine = (() => {
'use strict';

/* ------------------------------------------------------------------ 1. Kaartgegevens inlezen */

const KEEP_WAY = ['highway','foot','access','motorroad','sidewalk','sidewalk:both','sidewalk:left','sidewalk:right',
  'oneway','oneway:foot','foot:forward','foot:backward','foot:conditional','access:conditional','service','indoor',
  'conveying','bicycle','maxspeed','tunnel','area','name','natural','waterway','leisure','landuse','railway'];
const KEEP_NODE = ['barrier','access','foot','locked','opening_hours','highway','crossing'];

function pickTags(tags, keep) {
  if (!tags || typeof tags !== 'object') return null;
  let out = null;
  for (const k of keep) {
    if (Object.prototype.hasOwnProperty.call(tags, k)) {
      const v = tags[k];
      if (typeof v === 'string' || typeof v === 'number') { if (!out) out = {}; out[k] = String(v); }
    }
  }
  return out;
}

/* Ruwe Overpass-JSON -> intern kaartformaat. Gooit een Error met Nederlandse uitleg als het bestand niet deugt. */
function parseOverpass(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('Dit is geen Overpass-bestand: het buitenste object ontbreekt.');
  if (!Array.isArray(json.elements)) throw new Error('De lijst ‘elements’ ontbreekt. Exporteer de ruwe Overpass-JSON.');
  if (typeof json.remark === 'string' && /error|timed out|out of memory/i.test(json.remark)) throw new Error('Overpass meldde zelf een fout in dit bestand. Haal de gegevens opnieuw op.');
  const idIndex = new Map(), ids = [], lat = [], lon = [], nodeTags = new Map();
  let badNodes = 0;
  for (const e of json.elements) {
    if (!e || e.type !== 'node') continue;
    if (!Number.isSafeInteger(e.id) || typeof e.lat !== 'number' || typeof e.lon !== 'number' ||
        !(Math.abs(e.lat) <= 85) || !(Math.abs(e.lon) <= 180)) { badNodes++; continue; }
    const tags = pickTags(e.tags, KEEP_NODE);
    if (idIndex.has(e.id)) { if (tags) nodeTags.set(idIndex.get(e.id), tags); continue; }
    idIndex.set(e.id, ids.length);
    if (tags) nodeTags.set(ids.length, tags);
    ids.push(e.id); lat.push(e.lat); lon.push(e.lon);
  }
  if (ids.length < 2) throw new Error('Er staan geen knopen met coördinaten in het bestand.');
  const ways = [], seen = new Set();
  let roads = 0, missing = 0;
  for (const e of json.elements) {
    if (!e || e.type !== 'way') continue;
    if (!Array.isArray(e.nodes)) { if (e.tags && e.tags.highway) throw new Error('Een weg mist zijn knopenlijst. Gebruik ‘out body’, zoals in de query.'); continue; }
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const tags = pickTags(e.tags, KEEP_WAY);
    if (!tags) continue;
    const refs = new Int32Array(e.nodes.length);
    for (let i = 0; i < refs.length; i++) { const k = idIndex.get(e.nodes[i]); if (k === undefined) { refs[i] = -1; missing++; } else refs[i] = k; }
    if (tags.highway) roads++;
    ways.push({ id: e.id, refs, tags });
  }
  if (!roads) throw new Error('Er staan geen wegen (highway) in het bestand.');
  let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
  for (let i = 0; i < ids.length; i++) { la0 = Math.min(la0, lat[i]); la1 = Math.max(la1, lat[i]); lo0 = Math.min(lo0, lon[i]); lo1 = Math.max(lo1, lon[i]); }
  if (la1 - la0 > 1 || lo1 - lo0 > 1.6) throw new Error('Het gebied is te groot. Kies een uitsnede van hooguit zo’n 100 km.');
  const date = json.osm3s && typeof json.osm3s.timestamp_osm_base === 'string' ? json.osm3s.timestamp_osm_base : null;
  return { ids: Float64Array.from(ids), lat: Float64Array.from(lat), lon: Float64Array.from(lon), nodeTags, ways,
    bbox: [la0, lo0, la1, lo1], date, badNodes, missing };
}

/* ------------------------------------------------------------------ 2. Voetgangersprofiel */

const YES = new Set(['yes', 'designated', 'permissive', 'official']);
const PATHS = new Set(['footway', 'pedestrian', 'path', 'steps']);
const STREETS = new Set(['living_street', 'residential', 'unclassified', 'tertiary', 'tertiary_link', 'secondary', 'secondary_link',
  'primary', 'primary_link', 'service', 'track', 'cycleway', 'road']);
const BIG = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link']);
const CLOSED_COND = /(^|;)\s*(no|private|customers|destination|permit|delivery)\s*@/;

function sidewalkState(t) {
  const both = t['sidewalk:both'], l = both || t['sidewalk:left'], r = both || t['sidewalk:right'], s = t.sidewalk;
  if (s === 'both' || s === 'left' || s === 'right' || s === 'yes' || s === 'shared' || l === 'yes' || r === 'yes') return 'yes';
  if (s === 'separate' || l === 'separate' || r === 'separate') return 'separate';
  if (s === 'no' || s === 'none' || l === 'no' || r === 'no') return 'no';
  return null;
}

/* Geeft null bij verboden of onzeker, anders de eigenschappen voor een voetganger. */
function walkAccess(t) {
  const h = t.highway;
  if (!PATHS.has(h) && !STREETS.has(h)) return null;
  if (t.motorroad === 'yes') return null;
  if (t.indoor && t.indoor !== 'no') return null;
  if (t.conveying && t.conveying !== 'no') return null;
  if (t.foot !== undefined && !YES.has(t.foot)) return null;
  const explicit = YES.has(t.foot); let bike = false;
  if (t['foot:conditional'] && CLOSED_COND.test(t['foot:conditional'])) return null;
  if (!explicit && t['access:conditional'] && CLOSED_COND.test(t['access:conditional'])) return null;
  if (!explicit) {
    if (t.access !== undefined && !YES.has(t.access)) return null;
    const side = sidewalkState(t), speed = parseFloat(t.maxspeed) || 0;
    // Een fietspad zonder stoep en zonder verbod: mag volgens artikel 4 RVV als een voetpad ontbreekt. Alleen als de gebruiker dat wil.
    if (h === 'cycleway' && side !== 'yes') { if (side !== null) return null; bike = true; }
    if (h === 'path' && t.bicycle === 'designated') bike = true;
    if (h === 'service' && /^(driveway|parking_aisle|drive-through|emergency_access)$/.test(t.service || '')) return null;
    if (STREETS.has(h) && side === 'separate') return null;
    if ((h.startsWith('primary') || h.startsWith('secondary')) && side !== 'yes') return null;
    if (h.startsWith('tertiary') && side === 'no') return null;
    if (speed >= 60 && side !== 'yes' && STREETS.has(h)) return null;
    if (h === 'road') return null;
  }
  let fwd = true, bwd = true;
  const ow = t['oneway:foot'];
  if (ow === 'yes' || ow === '1' || ow === 'true') bwd = false;
  else if (ow === '-1' || ow === 'reverse') fwd = false;
  else if (ow === undefined && (h === 'footway' || h === 'steps')) {
    if (t.oneway === 'yes' || t.oneway === '1') bwd = false; else if (t.oneway === '-1') fwd = false;
  }
  if (t['foot:forward'] !== undefined && !YES.has(t['foot:forward'])) fwd = false;
  if (t['foot:backward'] !== undefined && !YES.has(t['foot:backward'])) bwd = false;
  if (!fwd && !bwd) return null;
  return { fwd, bwd, footOnly: PATHS.has(h) && t.bicycle !== 'designated', steps: h === 'steps', bike };
}

const OPEN_BARRIERS = new Set(['bollard', 'kerb', 'cycle_barrier', 'block', 'height_restrictor', 'planter', 'kissing_gate', 'stile',
  'entrance', 'cattle_grid', 'motorcycle_barrier', 'log', 'rope']);
function nodeBlocked(t) {
  if (!t) return false;
  if (t.foot !== undefined) { if (!YES.has(t.foot)) return true; }
  else if (t.access !== undefined && !YES.has(t.access) && t.access !== 'foot') return true;
  if (t.locked === 'yes') return true;
  if (t.highway === 'elevator' || t.crossing === 'no') return true;
  if (t.barrier !== undefined && t.barrier !== 'no') {
    if (t.opening_hours && t.opening_hours !== '24/7') return true;
    const explicit = YES.has(t.foot) || YES.has(t.access) || t.access === 'foot';
    if (!OPEN_BARRIERS.has(t.barrier) && !explicit) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ 3. Netwerk */

const segKey = (a, b) => a < b ? a * 67108864 + b : b * 67108864 + a;

function buildNetwork(raw) {
  const n = raw.ids.length, [la0, lo0, la1, lo1] = raw.bbox;
  const latC = (la0 + la1) / 2, lonC = (lo0 + lo1) / 2, rad = Math.PI / 180;
  // Lokale kromtestralen van de WGS84-ellipsoïde: meters zonder merkbare vertekening op stadsschaal.
  const a = 6378137, e2 = 0.00669437999014, s2 = Math.sin(latC * rad) ** 2, w = Math.sqrt(1 - e2 * s2);
  const kx = a / w * Math.cos(latC * rad) * rad, ky = a * (1 - e2) / (w * w * w) * rad;
  const X = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = (raw.lon[i] - lonC) * kx; Y[i] = (raw.lat[i] - latC) * ky; }
  const blocked = new Uint8Array(n), crossing = new Uint8Array(n), bigNode = new Uint8Array(n);
  let crossTags = 0;
  for (const [i, t] of raw.nodeTags) {
    if (nodeBlocked(t)) blocked[i] = 1;
    if (t.highway === 'crossing' || t.highway === 'traffic_signals' || (t.crossing && t.crossing !== 'no')) { crossing[i] = 1; }
  }
  const eps = 1e-9, inside = i => raw.lat[i] >= la0 - eps && raw.lat[i] <= la1 + eps && raw.lon[i] >= lo0 - eps && raw.lon[i] <= lo1 + eps;
  const A = [], B = [], L = [], F = [], W = [], map = new Map();
  let stepCount = 0;
  raw.ways.forEach((way, wi) => {
    const t = way.tags;
    if (!t.highway) return;
    const big = BIG.has(t.highway);
    if (big) for (const r of way.refs) if (r >= 0) bigNode[r] = 1;
    const acc = walkAccess(t);
    if (!acc) return;
    for (let i = 1; i < way.refs.length; i++) {
      const p = way.refs[i - 1], q = way.refs[i];
      if (p < 0 || q < 0 || p === q || blocked[p] || blocked[q] || !inside(p) || !inside(q)) continue;
      const lo = p < q, key = segKey(p, q);
      // bits: 1 laag->hoog, 2 hoog->laag, 4 voetpad, 8 trap, 16 grote weg, 32 fietspad zonder stoep
      const f = ((lo ? acc.fwd : acc.bwd) ? 1 : 0) | ((lo ? acc.bwd : acc.fwd) ? 2 : 0) | (acc.footOnly ? 4 : 0) | (acc.steps ? 8 : 0) | (big ? 16 : 0) | (acc.bike ? 32 : 0);
      const ex = map.get(key);
      if (ex !== undefined) { F[ex] = ((F[ex] | f) & 7) | (F[ex] & f & 56); continue; }
      const len = Math.hypot(X[p] - X[q], Y[p] - Y[q]);
      if (!(len > 0)) continue;
      map.set(key, A.length);
      A.push(lo ? p : q); B.push(lo ? q : p); L.push(len); F.push(f); W.push(wi);
      if (acc.steps) stepCount++;
    }
  });
  if (!A.length) throw new Error('Er is geen enkel toegankelijk voetpad of straatdeel gevonden.');
  for (let i = 0; i < n; i++) if (crossing[i] && bigNode[i]) { crossing[i] = 2; crossTags++; }
  const net = { n, X, Y, lat: raw.lat, lon: raw.lon, ids: raw.ids, segA: Int32Array.from(A), segB: Int32Array.from(B), segL: Float64Array.from(L),
    segF: Uint8Array.from(F), segW: Int32Array.from(W), segMap: map, crossing, kx, ky, latC, lonC, bbox: raw.bbox,
    minX: (lo0 - lonC) * kx, maxX: (lo1 - lonC) * kx, minY: (la0 - latC) * ky, maxY: (la1 - latC) * ky,
    has: { steps: stepCount > 0, crossings: crossTags > 0, footOnly: F.some(f => f & 4), bike: F.some(f => f & 32) } };
  let total = 0; L.forEach((l, i) => { if (!(F[i] & 32)) total += l; });
  net.totalLength = total;
  buildSegIndex(net);
  return net;
}

function buildSegIndex(net) {
  const cell = 80, nx = Math.max(1, Math.ceil((net.maxX - net.minX) / cell) + 1), ny = Math.max(1, Math.ceil((net.maxY - net.minY) / cell) + 1);
  const m = net.segA.length, cnt = new Int32Array(nx * ny + 1), visit = fn => {
    for (let s = 0; s < m; s++) {
      const a = net.segA[s], b = net.segB[s];
      const x0 = Math.floor((Math.min(net.X[a], net.X[b]) - net.minX) / cell), x1 = Math.floor((Math.max(net.X[a], net.X[b]) - net.minX) / cell);
      const y0 = Math.floor((Math.min(net.Y[a], net.Y[b]) - net.minY) / cell), y1 = Math.floor((Math.max(net.Y[a], net.Y[b]) - net.minY) / cell);
      for (let y = Math.max(0, y0); y <= Math.min(ny - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(nx - 1, x1); x++) fn(y * nx + x, s);
    }
  };
  visit(c => { cnt[c + 1]++; });
  for (let i = 0; i < nx * ny; i++) cnt[i + 1] += cnt[i];
  const list = new Int32Array(cnt[nx * ny]), pos = cnt.slice();
  visit((c, s) => { list[pos[c]++] = s; });
  net.segIndex = { cell, nx, ny, start: cnt, list };
}

function segAllowed(f, prefs) {
  if ((f & 32) && !(prefs && prefs.bike)) return false;
  if (prefs && prefs.noSteps && (f & 8)) return false;
  if (prefs && prefs.footOnly && !(f & 4)) return false;
  return true;
}

/* Samenhangende delen binnen de gekozen voorkeuren. */
function components(net, prefs) {
  const key = (prefs && prefs.noSteps ? 1 : 0) | (prefs && prefs.footOnly ? 2 : 0) | (prefs && prefs.bike ? 4 : 0);
  net.compCache = net.compCache || {};
  if (net.compCache[key]) return net.compCache[key];
  const p = new Int32Array(net.n); for (let i = 0; i < net.n; i++) p[i] = i;
  const find = i => { while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; };
  for (let s = 0; s < net.segA.length; s++) if (segAllowed(net.segF[s], prefs)) { const a = find(net.segA[s]), b = find(net.segB[s]); if (a !== b) p[a] = b; }
  const len = new Float64Array(net.n), root = new Int32Array(net.n).fill(-1);
  for (let s = 0; s < net.segA.length; s++) if (segAllowed(net.segF[s], prefs)) { const r = find(net.segA[s]); len[r] += net.segL[s]; root[net.segA[s]] = r; root[net.segB[s]] = r; }
  return (net.compCache[key] = { root, len });
}

/* Dichtstbijzijnde punt op een toegestaan segment. minLen: negeer losse stukjes korter dan dit. */
function snap(net, x, y, prefs, minLen, maxDist) {
  const { cell, nx, ny, start, list } = net.segIndex, comp = components(net, prefs);
  const cx = Math.floor((x - net.minX) / cell), cy = Math.floor((y - net.minY) / cell);
  let best = null, bd = maxDist || 1e9;
  const maxRing = Math.min(Math.max(nx, ny), Math.ceil(bd / cell) + 1);
  for (let r = 0; r <= maxRing; r++) {
    if (best && bd < (r - 1) * cell) break;
    for (let gy = cy - r; gy <= cy + r; gy++) for (let gx = cx - r; gx <= cx + r; gx++) {
      if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== r || gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
      const c = gy * nx + gx;
      for (let k = start[c]; k < start[c + 1]; k++) {
        const s = list[k];
        if (!segAllowed(net.segF[s], prefs)) continue;
        if (minLen && comp.len[comp.root[net.segA[s]]] < minLen) continue;
        const a = net.segA[s], b = net.segB[s], ax = net.X[a], ay = net.Y[a], dx = net.X[b] - ax, dy = net.Y[b] - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
        if (d < bd) { bd = d; best = { seg: s, a, b, t, x: ax + t * dx, y: ay + t * dy, dist: d }; }
      }
    }
  }
  if (!best) return null;
  if (best.t * net.segL[best.seg] < 1) best.t = 0; else if ((1 - best.t) * net.segL[best.seg] < 1) best.t = 1;
  const { a, b, t } = best;
  best.x = net.X[a] + t * (net.X[b] - net.X[a]); best.y = net.Y[a] + t * (net.Y[b] - net.Y[a]);
  best.lat = net.lat[a] + t * (net.lat[b] - net.lat[a]); best.lon = net.lon[a] + t * (net.lon[b] - net.lon[a]);
  best.way = net.segW[best.seg];
  return best;
}

/* Groen: raster van parken en bos. rings: ringen van [x, y] in meters, met gaten volgens de even-onevenregel. */
function insideRings(rings, x, y) { let c = false; for (const R of rings) for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > y) !== (R[j][1] > y) && x < (R[j][0] - R[i][0]) * (y - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c; return c; }
function markGreen(net, areas) {
  const cell = 8, nx = Math.ceil((net.maxX - net.minX) / cell) + 1, ny = Math.ceil((net.maxY - net.minY) / cell) + 1, g = new Uint8Array(nx * ny); let any = 0;
  for (const rings of areas) {
    let y0 = Infinity, y1 = -Infinity; for (const R of rings) for (const p of R) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    for (let r = Math.max(0, Math.ceil((y0 - net.minY) / cell - 0.5)); r < ny; r++) {
      const y = net.minY + (r + 0.5) * cell; if (y > y1) break; const X = [];
      for (const R of rings) for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > y) !== (R[j][1] > y)) X.push((R[j][0] - R[i][0]) * (y - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]);
      X.sort((a, b) => a - b);
      for (let k = 0; k + 1 < X.length; k += 2) for (let c = Math.max(0, Math.ceil((X[k] - net.minX) / cell - 0.5)), e = Math.min(nx - 1, Math.floor((X[k + 1] - net.minX) / cell - 0.5)); c <= e; c++) { g[r * nx + c] = 1; any++; }
    }
  }
  net.green = any ? { g, nx, ny, cell } : null; net.has.green = any > 0; return net;
}
function isGreen(net, x, y) { const q = net.green; if (!q) return 0; const c = Math.floor((x - net.minX) / q.cell), r = Math.floor((y - net.minY) / q.cell); return c >= 0 && r >= 0 && c < q.nx && r < q.ny ? q.g[r * q.nx + c] : 0; }

/* Plekken waar je echt ín een park bent: knopen op afstand van de rand, goed verspreid. Leeg als er te weinig pad ligt. */
function parkStops(net, rings) {
  const comp = components(net, {}); let main = 0; for (let i = 0; i < net.n; i++) if (comp.len[i] > main) main = comp.len[i];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const R of rings) for (const [x, y] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const seen = new Map(); let len = 0;
  for (let s = 0; s < net.segA.length; s++) {
    if (net.segF[s] & 32) continue; const a = net.segA[s], b = net.segB[s], mx = (net.X[a] + net.X[b]) / 2, my = (net.Y[a] + net.Y[b]) / 2;
    if (mx < x0 || mx > x1 || my < y0 || my > y1 || comp.len[comp.root[a]] !== main || !insideRings(rings, mx, my)) continue;
    len += net.segL[s];
    for (const i of [a, b]) if (!seen.has(i)) { if (!insideRings(rings, net.X[i], net.Y[i])) { seen.set(i, -1); continue; } let d = Infinity; for (const R of rings) for (let k = 1; k < R.length; k++) { const [ax, ay] = R[k - 1], dx = R[k][0] - ax, dy = R[k][1] - ay, t = Math.max(0, Math.min(1, ((net.X[i] - ax) * dx + (net.Y[i] - ay) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(ax + t * dx - net.X[i], ay + t * dy - net.Y[i])); } seen.set(i, d); }
  }
  if (len < 250) return { nodes: [], length: len };
  let deep = 0; for (const d of seen.values()) deep = Math.max(deep, d);
  const min = Math.min(80, deep * 0.5), C = [...seen].filter(q => q[1] >= min).map(q => q[0]); if (!C.length) return { nodes: [], length: len };
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, D = new Map(C.map(i => [i, Infinity])), out = []; let nxt = C.reduce((a, b) => Math.hypot(net.X[a] - cx, net.Y[a] - cy) <= Math.hypot(net.X[b] - cx, net.Y[b] - cy) ? a : b);
  while (out.length < 14) { out.push(nxt); let m = 60, k = -1; for (const [i, d] of D) { const e = Math.min(d, Math.hypot(net.X[i] - net.X[nxt], net.Y[i] - net.Y[nxt])); D.set(i, e); if (e > m) { m = e; k = i; } } if (k < 0) break; nxt = k; }
  return { nodes: out, length: len, wish: Math.round(Math.min(650, len * 0.25, Math.hypot(x1 - x0, y1 - y0) * 0.6)) };
}
/* Komt de route echt langs elk tussenpunt? */
function passes(nodes, via) { if (!via || !via.length) return true; const s = new Set(nodes); return via.every(v => v.nodes.some(i => s.has(i))); }

/* ------------------------------------------------------------------ 4. Zoekgraaf: ketens tussen kruisingen, in stukjes */

function buildGraph(net, prefs, start, step, minComp, via) {
  const comp = components(net, prefs);
  const N = net.n + 1, ST = net.n; // ST = tijdelijke startknoop
  let startNode = -1, cutSeg = -1, onlyRoot = -1;
  if (start) {
    const s = net.segMap.get(segKey(start.a, start.b));
    if (s === undefined || !segAllowed(net.segF[s], prefs)) return { error: 'start' };
    onlyRoot = comp.root[start.a];
    if (start.t <= 0) startNode = start.a; else if (start.t >= 1) startNode = start.b; else { startNode = ST; cutSeg = s; }
  }
  if (via && via.length) { // alle tussenpunten moeten in hetzelfde aaneengesloten deel liggen
    const ok = r => via.every(v => v.nodes.some(i => comp.root[i] === r)); 
    if (start) { if (!ok(onlyRoot)) return { error: 'via' }; }
    else { for (const i of via[0].nodes) { const r = comp.root[i]; if (r >= 0 && ok(r) && (onlyRoot < 0 || comp.len[r] > comp.len[onlyRoot])) onlyRoot = r; } if (onlyRoot < 0) return { error: 'via' }; }
  }
  const stopNode = new Set(via ? via.flatMap(v => v.nodes) : []);
  const px = i => i === ST ? start.x : net.X[i], py = i => i === ST ? start.y : net.Y[i];
  const ea = [], eb = [], el = [], ef = [];
  let maxComp = 0; for (let i = 0; i < comp.len.length; i++) if (comp.len[i] > maxComp) maxComp = comp.len[i];
  const need = Math.min(minComp || 0, maxComp);
  for (let s = 0; s < net.segA.length; s++) {
    if (!segAllowed(net.segF[s], prefs)) continue;
    const r = comp.root[net.segA[s]];
    if (onlyRoot >= 0 ? r !== onlyRoot : comp.len[r] < need) continue;
    const a = net.segA[s], b = net.segB[s], f = net.segF[s];
    if (s === cutSeg) {
      const l1 = net.segL[s] * start.t;
      ea.push(a); eb.push(ST); el.push(l1); ef.push(f);
      // ST heeft de hoogste index; richting laag->hoog blijft a->ST, voor b draait de richting om.
      ea.push(b); eb.push(ST); el.push(net.segL[s] - l1); ef.push((f & ~3) | (f & 1 ? 2 : 0) | (f & 2 ? 1 : 0));
    } else { ea.push(a); eb.push(b); el.push(net.segL[s]); ef.push(f); }
  }
  const m = ea.length, deg = new Int32Array(N + 1);
  for (let e = 0; e < m; e++) { deg[ea[e] + 1]++; deg[eb[e] + 1]++; }
  const off = deg.slice(); for (let i = 0; i < N; i++) off[i + 1] += off[i];
  const adj = new Int32Array(2 * m), pos = off.slice();
  for (let e = 0; e < m; e++) { adj[pos[ea[e]]++] = e; adj[pos[eb[e]]++] = e; }
  const isJ = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const d = off[i + 1] - off[i];
    if (d && (d !== 2 || i === startNode || stopNode.has(i) || (ef[adj[off[i]]] & 3) !== 3 || (ef[adj[off[i] + 1]] & 3) !== 3)) isJ[i] = 1;
  }
  const sv = new Int32Array(N).fill(-1), vx = [], vy = [];
  const vert = i => { if (sv[i] < 0) { sv[i] = vx.length; vx.push(px(i)); vy.push(py(i)); } return sv[i]; };
  const chains = [], used = new Uint8Array(m);
  const pieceLen = [], head = [], ux = [], uy = [], extra = [], arcOk = [], pieceChain = [], piecePos = [];
  const trace = (from, e0) => {
    const nodes = [from], edges = []; let cur = from, e = e0;
    for (;;) {
      used[e] = 1; edges.push(e);
      const nx = ea[e] === cur ? eb[e] : ea[e];
      nodes.push(nx); cur = nx;
      if (isJ[cur]) break;
      const o = off[cur]; e = adj[o] === e ? adj[o + 1] : adj[o];
      if (used[e]) break;
    }
    let len = 0, fwd = true, bwd = true, xF = 0; const cum = [0];
    for (let i = 0; i < edges.length; i++) {
      const g = ef[edges[i]], up = nodes[i] < nodes[i + 1];
      if (!(g & (up ? 1 : 2))) fwd = false;
      if (!(g & (up ? 2 : 1))) bwd = false;
      len += el[edges[i]]; cum.push(len);
    }
    if (!fwd && !bwd) return;
    // Oversteek: half per kant als een pad (geen grote weg) een oversteekknoop op een grotere weg raakt.
    const cross = [];
    for (let i = 0; i < nodes.length; i++) if (nodes[i] !== ST && net.crossing[nodes[i]] === 2) {
      let c = 0;
      if (i > 0 && !(ef[edges[i - 1]] & 16)) c += 0.5;
      if (i < edges.length && !(ef[edges[i]] & 16)) c += 0.5;
      if (c) cross.push([cum[i], c]), xF += c;
    }
    const ci = chains.length, k = Math.max(1, Math.round(len / step)), first = pieceLen.length;
    chains.push({ nodes: Int32Array.from(nodes), cum: Float64Array.from(cum), len, first, k, cross: xF });
    let prev = vert(nodes[0]), seg = 0;
    for (let i = 1; i <= k; i++) {
      let v;
      if (i === k) v = vert(nodes[nodes.length - 1]);
      else {
        const d = len * i / k; while (cum[seg + 1] < d) seg++;
        const u = (d - cum[seg]) / (cum[seg + 1] - cum[seg]), p = nodes[seg], q = nodes[seg + 1];
        v = vx.length; vx.push(px(p) + u * (px(q) - px(p))); vy.push(py(p) + u * (py(q) - py(p)));
      }
      const dx = vx[v] - vx[prev], dy = vy[v] - vy[prev], h = Math.hypot(dx, dy) || 1;
      pieceLen.push(len / k); pieceChain.push(ci); piecePos.push(i - 1); extra.push(0);
      head.push(v, prev); ux.push(dx / h, -dx / h); uy.push(dy / h, -dy / h); arcOk.push(fwd ? 1 : 0, bwd ? 1 : 0);
      prev = v;
    }
    for (const [d, c] of cross) extra[first + Math.min(k - 1, Math.floor(d / len * k))] += c;
  };
  for (let i = 0; i < N; i++) if (isJ[i]) for (let o = off[i]; o < off[i + 1]; o++) if (!used[adj[o]]) trace(i, adj[o]);
  for (let e = 0; e < m; e++) if (!used[e]) { isJ[ea[e]] = 1; trace(ea[e], e); } // losse ring zonder kruising
  const V = vx.length, na = head.length, outOff = new Int32Array(V + 1);
  for (let k = 0; k < na; k++) if (arcOk[k]) outOff[head[k ^ 1] + 1]++;
  for (let i = 0; i < V; i++) outOff[i + 1] += outOff[i];
  const out = new Int32Array(outOff[V]), op = outOff.slice();
  for (let k = 0; k < na; k++) if (arcOk[k]) out[op[head[k ^ 1]]++] = k;
  const junction = new Uint8Array(V); for (let i = 0; i < N; i++) if (isJ[i] && sv[i] >= 0) junction[sv[i]] = 1;
  const plain = new Float64Array(pieceLen.length).fill(1); if (net.green) for (let p = 0; p < plain.length; p++) { const a = head[2 * p], b = head[2 * p + 1]; plain[p] = 1 - isGreen(net, (vx[a] + vx[b]) / 2, (vy[a] + vy[b]) / 2); }
  const G = { net, sv, plain, start, startNode, startV: startNode >= 0 ? sv[startNode] : -1, step, chains, V, na,
    vx: Float64Array.from(vx), vy: Float64Array.from(vy), head: Int32Array.from(head), pieceLen: Float64Array.from(pieceLen),
    ux: Float64Array.from(ux), uy: Float64Array.from(uy), extra: Float64Array.from(extra), pieceChain: Int32Array.from(pieceChain),
    piecePos: Int32Array.from(piecePos), arcOk: Uint8Array.from(arcOk), outOff, out, junction, compLen: onlyRoot >= 0 ? comp.len[onlyRoot] : maxComp };
  G.cost = [0, 1, 2, 3].map(() => new Float64Array(na).fill(Infinity));
  G.prev = [0, 1, 2, 3].map(() => new Int32Array(na));
  G.touched = [[], [], [], []];
  G.done = new Int32Array(na).fill(-1);
  G.pen = new Int32Array(na >> 1);
  G.stArc = new Int32Array(1 << 16); G.stPrev = new Int32Array(1 << 16); G.stLayer = new Int32Array(1 << 16);
  buildField(G);
  buildVertIndex(G);
  return G;
}

/* Afstandsveld per looprichting: hiermee worden duizenden posities snel gepeild. */
const CH = 8;
function buildField(G) {
  const net = G.net, w = net.maxX - net.minX, h = net.maxY - net.minY;
  const cell = Math.max(10, Math.sqrt(w * h / 320000)), nx = Math.ceil(w / cell) + 1, ny = Math.ceil(h / cell) + 1;
  const F = new Float32Array(nx * ny * CH).fill(1e6);
  for (let p = 0; p < G.pieceLen.length; p++) {
    const b = G.head[2 * p], a = G.head[2 * p + 1], x0 = G.vx[a], y0 = G.vy[a], dx = G.vx[b] - x0, dy = G.vy[b] - y0;
    let ang = Math.atan2(dy, dx); if (ang < 0) ang += Math.PI;
    const c = ang / Math.PI * CH, c0 = Math.floor(c) % CH, c1 = (c0 + 1) % CH, k = Math.max(1, Math.ceil(Math.hypot(dx, dy) / cell * 1.5));
    for (let i = 0; i <= k; i++) {
      const gx = Math.round((x0 + dx * i / k - net.minX) / cell), gy = Math.round((y0 + dy * i / k - net.minY) / cell);
      if (gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
      F[(c0 * ny + gy) * nx + gx] = 0; F[(c1 * ny + gy) * nx + gx] = 0;
    }
  }
  const d1 = cell, d2 = cell * 1.41421;
  for (let c = 0; c < CH; c++) {
    const o = c * nx * ny;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = o + y * nx + x; let v = F[i];
      if (x) v = Math.min(v, F[i - 1] + d1);
      if (y) { v = Math.min(v, F[i - nx] + d1); if (x) v = Math.min(v, F[i - nx - 1] + d2); if (x < nx - 1) v = Math.min(v, F[i - nx + 1] + d2); }
      F[i] = v;
    }
    for (let y = ny - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--) {
      const i = o + y * nx + x; let v = F[i];
      if (x < nx - 1) v = Math.min(v, F[i + 1] + d1);
      if (y < ny - 1) { v = Math.min(v, F[i + nx] + d1); if (x) v = Math.min(v, F[i + nx - 1] + d2); if (x < nx - 1) v = Math.min(v, F[i + nx + 1] + d2); }
      F[i] = v;
    }
  }
  G.field = { F, nx, ny, cell };
}

function buildVertIndex(G) {
  const net = G.net, cell = 100, nx = Math.ceil((net.maxX - net.minX) / cell) + 1, ny = Math.ceil((net.maxY - net.minY) / cell) + 1;
  const start = new Int32Array(nx * ny + 1), c = i => Math.max(0, Math.min(ny - 1, Math.floor((G.vy[i] - net.minY) / cell))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((G.vx[i] - net.minX) / cell)));
  for (let i = 0; i < G.V; i++) start[c(i) + 1]++;
  for (let i = 0; i < nx * ny; i++) start[i + 1] += start[i];
  const list = new Int32Array(G.V), p = start.slice(); for (let i = 0; i < G.V; i++) list[p[c(i)]++] = i;
  G.vi = { cell, nx, ny, start, list };
}
function vertsNear(G, x, y, r) {
  const { cell, nx, ny, start, list } = G.vi, net = G.net, out = [];
  const x0 = Math.max(0, Math.floor((x - r - net.minX) / cell)), x1 = Math.min(nx - 1, Math.floor((x + r - net.minX) / cell));
  const y0 = Math.max(0, Math.floor((y - r - net.minY) / cell)), y1 = Math.min(ny - 1, Math.floor((y + r - net.minY) / cell));
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) for (let k = start[gy * nx + gx]; k < start[gy * nx + gx + 1]; k++) {
    const v = list[k], d = Math.hypot(G.vx[v] - x, G.vy[v] - y); if (d <= r) out.push([d, v]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/* ------------------------------------------------------------------ 5. Schets voorbereiden */

const polyLen = P => { let l = 0; for (let i = 1; i < P.length; i++) l += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return l; };

function resample(P, n) {
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[cum.length - 1], out = []; let s = 0;
  for (let i = 0; i <= n; i++) {
    const d = L * i / n; while (s < P.length - 2 && cum[s + 1] < d) s++;
    const g = cum[s + 1] - cum[s], u = g > 0 ? Math.min(1, (d - cum[s]) / g) : 0;
    out.push([P[s][0] + u * (P[s + 1][0] - P[s][0]), P[s][1] + u * (P[s + 1][1] - P[s][1])]);
  }
  return out;
}

/* Invoer: schermpunten (y naar beneden). Uitvoer: vorm met booglengte 1, midden op 0,0 en y naar het noorden. */
function prepareSketch(points, closed) {
  let P = [];
  for (const p of points) if (Number.isFinite(p[0]) && Number.isFinite(p[1]) && (!P.length || Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]) > 1e-6)) P.push([p[0], -p[1]]);
  if (P.length < 2) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const diag = Math.hypot(x1 - x0, y1 - y0);
  if (!(diag > 0)) return null;
  if (closed && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) > 1e-6) P.push(P[0].slice());
  // Muisruis: kort voortschrijdend gemiddelde, met behoud van scherpe hoeken.
  const n = polyLen(P) / diag > 4.2 ? 480 : 240, R = resample(P, n), w = 4; // ingewikkelde vormen (woorden) fijner
  const at = i => closed ? R[((i % n) + n) % n] : R[Math.max(0, Math.min(n, i))];
  const turn = i => {
    if (!closed && (i < w || i > n - w)) return 0;
    const a = at(i - w), b = at(i), c = at(i + w);
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], m = Math.hypot(...u) * Math.hypot(...v);
    return m > 0 ? Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / m))) : 0;
  };
  const T = []; for (let i = 0; i <= n; i++) T.push(turn(i));
  const corner = i => { const t = T[i]; if (t < 0.7) return false; for (let k = -w; k <= w; k++) { const j = closed ? ((i + k) % n + n) % n : i + k; if (j >= 0 && j <= n && T[j] > t) return false; } return true; };
  const C = []; for (let i = 0; i <= n; i++) C.push(corner(i));
  const S = R.map((p, i) => {
    for (let k = -2; k <= 2; k++) { const j = closed ? ((i + k) % n + n) % n : i + k; if (j >= 0 && j <= n && C[j]) return p; }
    if (!closed && (i < 2 || i > n - 2)) return p;
    const q = [0, 0]; for (let k = -2; k <= 2; k++) { const a = at(i + k), g = [0.12, 0.23, 0.3, 0.23, 0.12][k + 2]; q[0] += a[0] * g; q[1] += a[1] * g; }
    return q;
  });
  if (closed) S[n] = S[0].slice();
  const L = polyLen(S), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const pts = S.map(p => [(p[0] - cx) / L, (p[1] - cy) / L]);
  // Deel van de streek dat over zichzelf terugloopt, zoals bij de dwarsstreep van een A. Die herhaling hoort bij de vorm.
  let self = 0; const lim = 0.0045 * 0.0045; for (let i = 0; i < n; i++) for (let j = 0; j < i - 3; j++) { if (closed && i - j > n - 4) continue; const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1]; if (dx * dx + dy * dy < lim) { self++; break; } }
  self = self / n < 0.02 ? 0 : self / n;
  return { self, pts, closed: !!closed, corners: C, turn: T, diag: diag / L, n, cx, cy, L };
}

function placeSketch(sk, pl) {
  const c = Math.cos(pl.rot) * pl.scale, s = Math.sin(pl.rot) * pl.scale;
  return sk.pts.map(p => [pl.x + p[0] * c - p[1] * s, pl.y + p[0] * s + p[1] * c]);
}

/* ------------------------------------------------------------------ 6. Vormscore */

const SCORE_ZERO = 0.10; // gemiddelde afwijking van 10% van de diagonaal = 0 punten

/* Gelijkmatig bemonsterde punten van schets en route, in volgorde gepaard. Binnen de volgorde mag een punt
   hooguit 8% van de lengte verschuiven, zodat één omweg niet de rest van de vergelijking bederft. */
function shapeError(route, placed, closed) {
  const n = placed.length > 300 ? 288 : 144, A0 = resample(placed, n), B0 = resample(route, n);
  let A = A0, B = B0;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of placed) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const diag = Math.hypot(x1 - x0, y1 - y0);
  if (closed) {
    let best = Infinity, bs = 0;
    for (let sh = 0; sh < n; sh++) { let c = 0; for (let i = 0; i < n; i += 3) { const p = A0[(i + sh) % n], q = B0[i]; c += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (c >= best) break; } if (c < best) { best = c; bs = sh; } }
    A = []; for (let i = 0; i <= n; i++) A.push(A0[(i + bs) % n]);
  }
  const win = Math.round(n * 0.08), W = 2 * win + 1, D = new Float64Array((n + 1) * W).fill(Infinity), M = new Uint8Array((n + 1) * W);
  const d = (i, j) => Math.hypot(A[i][0] - B[j][0], A[i][1] - B[j][1]);
  for (let i = 0; i <= n; i++) for (let k = 0; k < W; k++) {
    const j = i + k - win; if (j < 0 || j > n) continue;
    const c = d(i, j); if (!i && !j) { D[k] = c; continue; }
    let b = Infinity, m = 0;
    if (i && j && D[(i - 1) * W + k] < b) { b = D[(i - 1) * W + k]; m = 1; }
    if (i && k + 1 < W && D[(i - 1) * W + k + 1] < b) { b = D[(i - 1) * W + k + 1]; m = 2; }
    if (j && k > 0 && D[i * W + k - 1] < b) { b = D[i * W + k - 1]; m = 3; }
    D[i * W + k] = b + c; M[i * W + k] = m;
  }
  const sa = new Float64Array(n + 1), ca = new Float64Array(n + 1), sb = new Float64Array(n + 1), cb = new Float64Array(n + 1);
  for (let i = n, j = n; ;) {
    const c = d(i, j); sa[i] += c; ca[i]++; sb[j] += c; cb[j]++;
    const m = M[i * W + j - i + win]; if (!i && !j) break;
    if (m === 1) { i--; j--; } else if (m === 2) i--; else if (m === 3) j--; else break;
  }
  let e = 0, worst = 0; for (let i = 0; i <= n; i++) { const a = sa[i] / (ca[i] || 1); e += a + sb[i] / (cb[i] || 1); worst = Math.max(worst, a); }
  return { err: e / (2 * (n + 1)) / diag, worst: worst / diag, meters: e / (2 * (n + 1)) };
}
const scoreOf = err => Math.round(100 * Math.max(0, 1 - err / SCORE_ZERO));

/* ------------------------------------------------------------------ 7. Route langs de schets (dynamisch programmeren) */

function layersFor(sk, pl, step) {
  const c = Math.cos(pl.rot) * pl.scale, s = Math.sin(pl.rot) * pl.scale;
  const M = Math.max(24, Math.min(420, Math.round(pl.scale / step))), n = sk.n;
  // Hoeken krijgen een exact richtpunt: verdeel gelijkmatig tussen opeenvolgende hoeken.
  const stops = [0]; for (let i = 1; i < n; i++) if (sk.corners[i] && i - stops[stops.length - 1] > 2 && n - i > 2) stops.push(i); stops.push(n);
  const U = []; for (let k = 1; k < stops.length; k++) { const a = stops[k - 1], b = stops[k], q = Math.max(1, Math.round((b - a) / n * M)); for (let i = 0; i < q; i++) U.push(a + (b - a) * i / q); }
  U.push(n);
  const m = U.length - 1, X = new Float64Array(m + 1), Y = new Float64Array(m + 1), TX = new Float64Array(m + 1), TY = new Float64Array(m + 1), W = new Float64Array(m + 1).fill(1), fr = new Float64Array(m + 1);
  for (let i = 0; i <= m; i++) {
    const f = Math.floor(U[i]), u = U[i] - f, p = sk.pts[Math.min(n, f)], q = sk.pts[Math.min(n, f + 1)], x = p[0] + u * (q[0] - p[0]), y = p[1] + u * (q[1] - p[1]);
    X[i] = pl.x + x * c - y * s; Y[i] = pl.y + x * s + y * c; fr[i] = U[i] / n;
  }
  const span = Math.max(2, Math.round(m * 0.015));
  for (let i = 0; i <= n; i++) if (sk.corners[i]) {
    const w = 1 + Math.min(1.6, sk.turn[i]), at = i / n * m;
    for (let k = -span; k <= span; k++) { let j = Math.round(at) + k; if (sk.closed) j = ((j % m) + m) % m; if (j >= 0 && j <= m) W[j] = Math.max(W[j], 1 + (w - 1) * (1 - Math.abs(k) / (span + 1))); }
  }
  if (sk.closed) W[m] = W[0];
  for (let i = 0; i <= m; i++) {
    const a = i > 0 ? i - 1 : sk.closed ? m - 1 : 0, b = i < m ? i + 1 : sk.closed ? 1 : m;
    const dx = X[b] - X[a], dy = Y[b] - Y[a], h = Math.hypot(dx, dy) || 1; TX[i] = dx / h; TY[i] = dy / h;
  }
  return { X, Y, TX, TY, W, M: m, dl: pl.scale / m, fr };
}

function shiftLayers(S, k) {
  if (!k) return S;
  const M = S.M, r = (A, last) => { const B = new Float64Array(M + 1); for (let i = 0; i <= M; i++) B[i] = A[(i + k) % M]; return B; };
  return { X: r(S.X), Y: r(S.Y), TX: r(S.TX), TY: r(S.TY), W: r(S.W), fr: r(S.fr), M, dl: S.dl };
}

/* Heap op (kosten, boog) */
const hk = new Float64Array(1 << 20), hv = new Int32Array(1 << 20); let hn = 0;
function hpush(k, v) { let i = hn++; if (i >= hk.length) { hn--; return; } while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; }
let popK = 0;
function hpop() { const v = hv[0]; popK = hk[0]; const k = hk[--hn], x = hv[hn]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = x; return v; }

/* Zoekt het goedkoopste aaneengesloten pad dat de richtpunten in volgorde volgt.
   Toestand = (gerichte straatboog, voortgang langs de schets). Alleen bestaande bogen, dus nooit een sprong. */
function follow(G, S, o) {
  const { head, pieceLen, ux, uy, extra, vx, vy, outOff, out, junction, touched, done, pen } = G;
  const M = S.M, total = o.wrap ? M + o.wrap : M, dl = S.dl, R2 = o.R * o.R, is2 = 1 / (o.sigma * o.sigma), capD = R2 * is2;
  const eta = 0.55, lam = 0.06, mu = 0.10, beam = dl * o.beam, xw = o.crossW || 0, uturn = 14 * dl;
  const lay = o.wrap ? j => j >= M ? j - M : j : j => j;
  let ns = 0; done.fill(-1);
  for (let b = 0; b < 4; b++) { for (const a of touched[b]) G.cost[b][a] = Infinity; touched[b].length = 0; }
  const extR2 = o.ext ? o.ext * o.ext : 0, plain = G.plain, gw = o.greenW || 0, off = o.off || 0, away = o.away, aw = away ? 0.35 : 0;
  const relax = (c0, prevState, u, b, i, i0, turnCost) => {
    const w = head[b], L = pieceLen[b >> 1], x = vx[w], y = vy[w], pn = pen[b >> 1];
    const base = c0 + turnCost + (lam + gw * plain[b >> 1] + (away ? aw * away[b >> 1] : 0)) * L + xw * extra[b >> 1];
    let skip = 0;
    for (let k = i0; k < 4; k++) {
      const j = i + k; if (j > total) break;
      const q = lay(j), dx = x - S.X[q], dy = y - S.Y[q]; let d2 = dx * dx + dy * dy;
      const isExt = extR2 && (j === 0 || j === total);
      if (d2 > R2) { if (isExt && k === 0 && d2 <= extR2) d2 = R2; else { if (k) { skip += dl * capD; } continue; } }
      const z = d2 * is2, D = (z <= 9 ? z : 6 * Math.sqrt(z) - 9) * S.W[q];
      const dir = 1 - (ux[b] * S.TX[q] + uy[b] * S.TY[q]);
      let c = base + 0.5 * (L + k * dl) * D + skip + eta * L * dir + mu * Math.abs(L - k * dl);
      if (pn && o.penalties) { for (const p of o.penalties) if (p.piece === (b >> 1) && Math.abs(p.layer - (o.wrap ? lay(j) : j + off)) <= p.w) c += p.c * L; }
      const bi = j & 3;
      if (c < G.cost[bi][b]) { if (G.cost[bi][b] === Infinity) touched[bi].push(b); G.cost[bi][b] = c; G.prev[bi][b] = prevState; if (k === 0) hpush(c, b); }
      if (k) skip += dl * D;
    }
  };
  // Beginbogen
  hn = 0;
  if (o.startV >= 0) { for (let p = outOff[o.startV]; p < outOff[o.startV + 1]; p++) relax(0, -1, o.startV, out[p], 0, 0, 0); }
  else {
    let near = vertsNear(G, S.X[0], S.Y[0], o.R * 0.8); if (!near.length) return null; near = near.slice(0, 60);
    for (const [d, v] of near) for (let p = outOff[v]; p < outOff[v + 1]; p++) relax(d * d * is2 * dl, -1, v, out[p], 0, 0, 0);
  }
  let end = -1, endCost = Infinity;
  for (let i = 0; i <= total; i++) {
    const bi = i & 3, C = G.cost[bi], T = touched[bi];
    hn = 0; let mn = Infinity;
    for (let t = 0; t < T.length; t++) { const a = T[t]; hpush(C[a], a); if (C[a] < mn) mn = C[a]; }
    const ext = extR2 && (i === 0 || i === total), lim = ext ? Infinity : mn + beam;
    while (hn) {
      const a = hpop(), c = popK;
      if (done[a] === i || c > C[a]) continue;
      if (c > lim) break;
      done[a] = i;
      if (ns >= G.stArc.length) { for (const k of ['stArc', 'stPrev', 'stLayer']) { const z = new Int32Array(G[k].length * 2); z.set(G[k]); G[k] = z; } }
      const id = ns++, v = head[a]; G.stArc[id] = a; G.stPrev[id] = G.prev[bi][a]; G.stLayer[id] = i;
      if (i === total && (o.endV === undefined || o.endV < 0 || v === o.endV)) { end = id; endCost = c; break; }
      for (let p = outOff[v]; p < outOff[v + 1]; p++) {
        const b = out[p];
        if (b === (a ^ 1)) { if (junction[v]) relax(c, id, v, b, i, 0, uturn); }
        else relax(c, id, v, b, i, 0, 0);
      }
    }
    for (let t = 0; t < T.length; t++) C[T[t]] = Infinity;
    T.length = 0;
    if (end >= 0) break;
  }
  for (let b = 0; b < 4; b++) { for (const a of touched[b]) G.cost[b][a] = Infinity; touched[b].length = 0; }
  if (end < 0) return null;
  const arcs = [], layers = [];
  for (let s = end; s >= 0; s = G.stPrev[s]) { arcs.push(G.stArc[s]); layers.push(G.stLayer[s]); }
  arcs.reverse(); layers.reverse();
  return { arcs, layers, cost: endCost };
}

/* Kortste looproutes vanaf één knoop, voor de aanloop naar een vastgezette vorm. */
function shortestTree(G, from) {
  const dist = new Float64Array(G.V).fill(Infinity), via = new Int32Array(G.V).fill(-1); hn = 0; dist[from] = 0; hpush(0, from);
  while (hn) { const v = hpop(), d = popK; if (d > dist[v]) continue; for (let p = G.outOff[v]; p < G.outOff[v + 1]; p++) { const a = G.out[p], w = G.head[a], c = d + G.pieceLen[a >> 1]; if (c < dist[w]) { dist[w] = c; via[w] = a; hpush(c, w); } } }
  return { dist, via };
}

/* Bogenreeks -> echte OSM-knopen. Alleen hele ketens; begin en eind van een open route vallen op een bestaande knoop. */
function toNodes(G, arcs, closed) {
  let seq = arcs;
  const { chains, pieceChain, piecePos } = G;
  if (closed) {
    let r = -1;
    for (let i = 0; i < seq.length; i++) if (G.junction[G.head[seq[i] ^ 1]]) { r = i; break; }
    if (r < 0) return null;
    if (r) seq = seq.slice(r).concat(seq.slice(0, r));
  }
  const nodes = []; let i = 0;
  while (i < seq.length) {
    const p = seq[i] >> 1, dir = seq[i] & 1, ch = chains[pieceChain[p]], from = piecePos[p]; let to = from; i++;
    while (i < seq.length && (seq[i] & 1) === dir && pieceChain[seq[i] >> 1] === pieceChain[p] && piecePos[seq[i] >> 1] === to + (dir ? -1 : 1)) { to = piecePos[seq[i] >> 1]; i++; }
    let da = (dir ? from + 1 : from) / ch.k * ch.len, db = (dir ? to : to + 1) / ch.k * ch.len;
    const idx = d => { if (d <= 1e-6) return 0; if (d >= ch.len - 1e-6) return ch.nodes.length - 1; let b = 0; for (let k = 1; k < ch.nodes.length; k++) if (Math.abs(ch.cum[k] - d) < Math.abs(ch.cum[b] - d)) b = k; return b; };
    const a = idx(da), b = idx(db);
    if (dir ? a < b : a > b) continue;
    for (let k = a; dir ? k >= b : k <= b; dir ? k-- : k++) { const v = ch.nodes[k]; if (nodes[nodes.length - 1] !== v) nodes.push(v); }
  }
  return nodes.length > 1 ? nodes : null;
}

const nx = (net, start, i) => i === net.n ? start.x : net.X[i], ny = (net, start, i) => i === net.n ? start.y : net.Y[i];

/* Werkelijke meters, herhaalde meters (ongeacht richting) en oversteken, rechtstreeks uit de geometrie. */
function measure(net, nodes, start) {
  const seen = new Map(); let length = 0, repeat = 0, crossings = 0, green = 0;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i], l = Math.hypot(nx(net, start, a) - nx(net, start, b), ny(net, start, a) - ny(net, start, b)), k = segKey(a, b);
    length += l; if (net.green && isGreen(net, (nx(net, start, a) + nx(net, start, b)) / 2, (ny(net, start, a) + ny(net, start, b)) / 2)) green += l;
    if (seen.has(k)) repeat += l; else seen.set(k, 1);
  }
  for (let i = 1; i < nodes.length - 1; i++) if (nodes[i] < net.n && net.crossing[nodes[i]] === 2) {
    const s1 = net.segMap.get(segKey(nodes[i - 1], nodes[i])), s2 = net.segMap.get(segKey(nodes[i], nodes[i + 1]));
    if ((s1 === undefined || !(net.segF[s1] & 16)) && (s2 === undefined || !(net.segF[s2] & 16))) crossings++;
  }
  return { length, repeat, crossings, green };
}

/* Controle vóór export: elk paar punten moet een toegestaan, bestaand segment zijn. */
function validateRoute(net, route, prefs) {
  const N = route.nodes, st = route.start;
  if (!N || N.length < 2) return { ok: false, reason: 'De route is leeg.' };
  const stSeg = st ? net.segMap.get(segKey(st.a, st.b)) : undefined;
  let length = 0;
  for (let i = 0; i < N.length; i++) {
    const v = N[i];
    if (!(Number.isInteger(v) && v >= 0 && v <= net.n) || (v === net.n && (!st || stSeg === undefined))) return { ok: false, reason: 'Onbekend routepunt ' + i + '.' };
    if (!i) continue;
    const u = N[i - 1]; let s, fwd;
    if (u === net.n || v === net.n) {
      const o = u === net.n ? v : u; if (o !== st.a && o !== st.b) return { ok: false, reason: 'Het startpunt sluit niet aan.' };
      s = stSeg; const towardB = u === net.n ? o === st.b : o === st.a; const lowHigh = st.a < st.b ? towardB : !towardB; fwd = lowHigh;
    } else { s = net.segMap.get(segKey(u, v)); fwd = u < v; }
    if (s === undefined) return { ok: false, reason: 'Punt ' + i + ' hangt niet aan het wegennet.' };
    if (!(net.segF[s] & (fwd ? 1 : 2)) || !segAllowed(net.segF[s], prefs)) return { ok: false, reason: 'Een deel van de route is niet toegestaan.' };
    length += Math.hypot(nx(net, st, u) - nx(net, st, v), ny(net, st, u) - ny(net, st, v));
  }
  if (route.closed && N[0] !== N[N.length - 1]) return { ok: false, reason: 'Het rondje sluit niet.' };
  if (!(length > 0) || !Number.isFinite(length)) return { ok: false, reason: 'De lengte klopt niet.' };
  return { ok: true, length };
}

function routeLatLon(net, route) {
  return route.nodes.map(i => i === net.n ? [route.start.lat, route.start.lon] : [net.lat[i], net.lon[i]]);
}
function routeXY(net, route) { return route.nodes.map(i => [nx(net, route.start, i), ny(net, route.start, i)]); }

/* ------------------------------------------------------------------ 8. Zoeken over posities, schalen en hoeken */

function weights(job) {
  const t = Math.max(0, Math.min(1, job.balance === undefined ? 0.6 : job.balance));
  return { shape: 0.35 + 1.3 * t, dist: 1.65 - 1.35 * t, repeat: job.prefs && job.prefs.avoidRepeat ? 0.9 : 0.25, cross: job.prefs && job.prefs.avoidCrossings ? 0.05 : 0, green: job.prefs && job.prefs.preferGreen ? 1.3 : 0 };
}
function totalCost(r, job, w) {
  const rel = Math.abs(r.length - job.target) / job.target;
  const tilt = job.pin || job.freeRotation ? 0 : 0.10 * Math.abs(r.pl.rot) / 0.39; // rechtop heeft lichte voorkeur
  return tilt + (w.green ? w.green * (1 - (r.green || 0) / r.length) : 0) + w.shape * (0.8 * r.err + 0.2 * r.worst / 3) / 0.03 + w.dist * (rel / 0.06 + (rel > 0.1 ? (rel - 0.1) / 0.05 : 0)) + w.repeat * Math.max(0, r.repeat / r.length - (r.self || 0)) / 0.08 + w.cross * r.crossings;
}

function edgeSet(r) { const s = new Set(); for (let i = 1; i < r.nodes.length; i++) s.add(segKey(r.nodes[i - 1], r.nodes[i])); return s; }
function overlap(a, b) { let c = 0; for (const k of a) if (b.has(k)) c++; return c / Math.max(1, Math.min(a.size, b.size)); }

/* Ondergrens: kortste volgorde langs start en tussenpunten, hemelsbreed. */
function shortestTour(start, stops, closed) {
  if (!stops.length) return 0; const D = (A, B) => { let d = Infinity; for (const a of A) for (const b of B) d = Math.min(d, Math.hypot(a.x - b.x, a.y - b.y)); return d; };
  let best = Infinity; const go = (first, last, rest, sum) => { if (sum >= best) return; if (!rest.length) { best = Math.min(best, sum + (closed ? D(last, first) : 0)); return; } rest.forEach((s, i) => go(first, s, rest.filter((_, k) => k !== i), sum + D(last, s))); };
  if (start) go([start], [start], stops, 0); else stops.forEach((s, i) => go(s, s, stops.filter((_, k) => k !== i), 0));
  return best;
}

/* Generator: geeft tussenstanden terug en is daardoor op elk moment te stoppen. */
function* search(net, job, cache) {
  const closed = !!job.closed, prefs = job.prefs || {}, target = job.target, W = weights(job);
  const sk = prepareSketch(job.points, closed);
  if (!sk) { yield { type: 'fail', code: 'sketch' }; return; }
  const step = Math.max(12, Math.min(48, target / (sk.n > 240 ? 320 : 190))), via = job.via || [];
  const gkey = [prefs.bike ? 1 : 0, prefs.noSteps ? 1 : 0, prefs.footOnly ? 1 : 0, step.toFixed(1), job.start ? [job.start.a, job.start.b, job.start.t].join('_') : '-', Math.round(target), via.map(v => v.nodes.join('.')).join('_')].join('|');
  let G = cache && cache.get(gkey);
  if (!G) { G = buildGraph(net, prefs, job.start || null, step, target * 0.6, via); if (cache) { if (cache.size > 3) cache.clear(); if (!G.error) cache.set(gkey, G); } }
  if (G.error) { yield { type: 'fail', code: G.error }; return; }
  // Tussenpunten als knopen in de zoekgraaf; een park heeft er meer, de zoeker kiest per plaatsing de handigste.
  const stops = via.map(v => v.nodes.map(i => G.sv[i]).filter(v => v >= 0).map(v => ({ v, x: G.vx[v], y: G.vy[v] })));
  if (stops.some(s => !s.length)) { yield { type: 'fail', code: 'via' }; return; }
  const least = shortestTour(job.start || null, stops, closed);
  if (least > target * 1.12) { yield { type: 'fail', code: 'far', need: least * 1.45 }; return; }
  if (!G.V) { yield { type: 'fail', code: 'network' }; return; }
  const stat = { probed: 0, routed: 0 };
  yield { type: 'progress', phase: 'peilen', ...stat };

  const pin = job.pin || null, start = job.start || null;
  // Parken: welke stukken liggen erin, en hoeveel meter wil je er minstens doorheen?
  const parks = via.map((v, k) => {
    if (!v.rings) return null; const inS = new Uint8Array(net.segA.length); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const R of v.rings) for (const [x, y] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const has = (x, y) => x > x0 && x < x1 && y > y0 && y < y1 && insideRings(v.rings, x, y);
    for (let s = 0; s < inS.length; s++) if (has((net.X[net.segA[s]] + net.X[net.segB[s]]) / 2, (net.Y[net.segA[s]] + net.Y[net.segB[s]]) / 2)) inS[s] = 1;
    return { k, inS, wish: v.wish || 300, has };
  }).filter(Boolean);
  let away = null; if (parks.length) { away = new Float64Array(G.pieceLen.length).fill(1); for (let p = 0; p < away.length; p++) { const a = G.head[2 * p], b = G.head[2 * p + 1], x = (G.vx[a] + G.vx[b]) / 2, y = (G.vy[a] + G.vy[b]) / 2; if (parks.some(q => q.has(x, y))) away[p] = 0; } }
  // Zoeken rond een gekozen plaats: verder weg mag, maar alleen als de vorm er duidelijk beter past.
  const zone = job.zone || null, farZ = (x, y) => zone ? 0.012 * Math.max(0, Math.hypot(x - zone.x, y - zone.y) - zone.r) / 1000 : 0;
  const price = r => { let c = totalCost(r, job, W) + farZ(r.pl.x, r.pl.y) * 10; if (parks.length) { r.inPark = via.map(() => 0); for (const q of parks) { let m = 0; for (let i = 1; i < r.nodes.length; i++) { const s = net.segMap.get(segKey(r.nodes[i - 1], r.nodes[i])); if (s !== undefined && q.inS[s]) m += net.segL[s]; } r.inPark[q.k] = m; if (m > r.green) r.green = m; c += 0.9 * Math.max(0, 1 - m / q.wish); } } return c; };
  const deg = Math.PI / 180;
  const rots = []; const rotOK = r => pin || job.freeRotation || Math.abs(Math.atan2(Math.sin(r), Math.cos(r))) <= 22.5 * deg;
  if (pin) rots.push(pin.rot);
  else if (job.freeRotation) for (let d = 0; d < 360; d += 10) rots.push(d * deg);
  else for (let d = -20; d <= 20; d += 5) rots.push(d * deg);
  const detour = 1.16;
  let scaleBase = target / detour, tree = null;
  if (pin && start) {
    // Vastgezette vorm én vaste start: de aanloop (heen, en bij een rondje ook terug) gaat van de gevraagde afstand af.
    tree = shortestTree(G, G.startV);
    for (let i = 0; i < 4; i++) {
      const P = placeSketch(sk, { x: pin.x, y: pin.y, rot: pin.rot, scale: scaleBase }); let d = Infinity;
      if (closed) for (const p of P) d = Math.min(d, Math.hypot(p[0] - start.x, p[1] - start.y)); else d = Math.hypot(P[0][0] - start.x, P[0][1] - start.y);
      scaleBase = Math.max(target * 0.25, target - (d > 60 ? d * 1.3 * (closed ? 2 : 1) : 0)) / detour;
    }
  }
  const scales = (pin || (start && !closed) ? [0.74, 0.82, 0.9, 0.96, 1.02, 1.08, 1.16] : [0.86, 0.94, 1.02, 1.1]).map(f => f * scaleBase);

  /* Grof peilen met het afstandsveld */
  const { F, nx: gx, ny: gy, cell } = G.field, m = sk.n > 240 ? 128 : 64, base = resample(sk.pts, m).slice(0, m);
  const tang = base.map((p, i) => { const q = i + 1 < m ? base[i + 1] : (closed ? base[0] : p), o = i + 1 < m ? p : base[i - 1]; return Math.atan2(q[1] - o[1] || 0, q[0] - o[0] || 0); });
  const capF = 260, pool = []; let low = Infinity, bar = Infinity;
  const slack = target * 0.01;
  const fits = pl => { const c = Math.cos(pl.rot) * pl.scale, s = Math.sin(pl.rot) * pl.scale; for (const p of base) { const x = pl.x + p[0] * c - p[1] * s, y = pl.y + p[0] * s + p[1] * c; if (x < net.minX - slack || x > net.maxX + slack || y < net.minY - slack || y > net.maxY + slack) return false; } return true; };
  const probe = (rot, scale, places) => {
    const c = Math.cos(rot) * scale, s = Math.sin(rot) * scale, OX = new Float64Array(m), OY = new Float64Array(m), CO = new Int32Array(m), cap = Math.max(60, Math.min(capF, scale * sk.diag * 0.12));
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (let i = 0; i < m; i++) {
      OX[i] = (base[i][0] * c - base[i][1] * s) / cell; OY[i] = (base[i][0] * s + base[i][1] * c) / cell;
      let a = (tang[i] + rot) % Math.PI; if (a < 0) a += Math.PI; CO[i] = (Math.round(a / Math.PI * CH) % CH) * gx * gy;
      x0 = Math.min(x0, OX[i]); x1 = Math.max(x1, OX[i]); y0 = Math.min(y0, OY[i]); y1 = Math.max(y1, OY[i]);
    }
    const norm = 1 / (m * scale * sk.diag);
    for (const [px, py, tag] of places(x0 * cell, x1 * cell, y0 * cell, y1 * cell)) {
      const ix = (px - net.minX) / cell, iy = (py - net.minY) / cell;
      if (ix + x0 < 0 || ix + x1 >= gx - 1 || iy + y0 < 0 || iy + y1 >= gy - 1) continue;
      stat.probed++;
      let sum = 0, i = 0;
      // Eerst 16 verspreide punten; duidelijk kansloze plekken vallen meteen af.
      for (; i < m; i++) {
        if (i === 16 && sum * norm * (m / 16) > bar) break;
        const q = (i & 15) * (m / 16) + (i >> 4), v = F[CO[q] + Math.round(iy + OY[q]) * gx + Math.round(ix + OX[q])], d = v > cap ? cap : v; sum += d + d * d / 90;
      }
      if (i < m) continue;
      const c0 = sum * norm + farZ(px, py); if (c0 < low) { low = c0; if (!pin) bar = Math.max(0.03, low * 2.6); } else if (c0 > bar * 1.6) continue;
      pool.push({ x: px, y: py, rot, scale, c: c0, tag });
    }
  };
  let tooBig = false;
  if (pin) bar = Infinity;
  const grid = Math.max(50, Math.min(140, target / 60));
  const places = (x0, x1, y0, y1) => { const o = []; for (let y = net.minY - y0 + 1; y <= net.maxY - y1; y += grid) for (let x = net.minX - x0 + 1; x <= net.maxX - x1; x += grid) o.push([x, y, 0]); return o; };
  const shifts = closed ? Array.from({ length: 60 }, (_, i) => i * sk.n / 60) : [0], rr = [];
  if (job.freeRotation) for (let d = 0; d < 360; d += 8) rr.push(d * deg); else for (let d = -22; d <= 22; d += 4) rr.push(d * deg);
  // Peilt alle toegestane plekken en hoeken op één schaal, binnen de vaste keuzes.
  const every = Array.from({ length: closed ? 60 : 61 }, (_, i) => i * sk.n / 60), few = (L, n) => L.length <= n ? L : Array.from({ length: n }, (_, i) => L[Math.floor(i * L.length / n)]);
  const around = (A, list, sc) => { for (const r of rr) probe(r, sc, () => list.map(k => { const p = sk.pts[k], c = Math.cos(r) * sc, s = Math.sin(r) * sc; return [A.x - (p[0] * c - p[1] * s), A.y - (p[0] * s + p[1] * c), k]; })); };
  // Twee vaste plekken bepalen samen schaal en hoek: leg elk paar schetspunten er precies op.
  const between = (A, listA, B) => { for (const i of listA) for (const j of every) { if (i === j) continue; const p = sk.pts[i], q = sk.pts[j], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l < 0.03) continue; const sc = Math.hypot(B.x - A.x, B.y - A.y) / l, f = sc / scaleBase; if (f < 0.8 || f > 1.16) continue; const r = Math.atan2(Math.sin(Math.atan2(B.y - A.y, B.x - A.x) - Math.atan2(dy, dx)), Math.cos(Math.atan2(B.y - A.y, B.x - A.x) - Math.atan2(dy, dx))); if (!rotOK(r)) continue; const c = Math.cos(r) * sc, s = Math.sin(r) * sc; probe(r, sc, () => [[A.x - (p[0] * c - p[1] * s), A.y - (p[0] * s + p[1] * c), i]]); } };
  const survey = (sc, only) => {
    if (stops.length) bar = Infinity;
    if (pin) probe(pin.rot, sc, () => [[pin.x, pin.y, 0]]);
    else if (stops.length && !start) { for (const A of few(stops[0], 5)) around(A, every, sc); }
    else if (start) for (const r of rr) probe(r, sc, () => shifts.map(k => { const p = sk.pts[k], c = Math.cos(r) * sc, s = Math.sin(r) * sc; return [start.x - (p[0] * c - p[1] * s), start.y - (p[0] * s + p[1] * c), k]; }));
    else for (const r of only !== undefined ? [only] : rots) probe(r, sc, places);
  };
  const choosePicks = max => {
    // Afwijkende schaal kost iets, zodat de lengte al bij het peilen meetelt.
    for (const p of pool) p.c += W.dist * 0.012 * Math.abs(Math.log(p.scale / scaleBase)) / 0.1 + (pin || job.freeRotation ? 0 : 0.004 * Math.abs(p.rot) / (20 * deg));
    if (stops.length || W.green) for (const p of pool) {
      const c = Math.cos(p.rot) * p.scale, s = Math.sin(p.rot) * p.scale, P = base.map(q => [p.x + q[0] * c - q[1] * s, p.y + q[0] * s + q[1] * c]);
      for (const L of stops) { let d = Infinity; for (const a of L) for (const q of P) { const e = (a.x - q[0]) ** 2 + (a.y - q[1]) ** 2; if (e < d) d = e; } p.c += 0.25 * Math.sqrt(d) / (p.scale * sk.diag); }
      if (W.green && net.green) { let g = 0; for (const [x, y] of P) if (isGreen(net, x, y) || isGreen(net, x + 45, y) || isGreen(net, x - 45, y) || isGreen(net, x, y + 45) || isGreen(net, x, y - 45)) g++; p.c += 0.03 * (1 - g / m); }
    }
    pool.sort((a, b) => a.c - b.c);
    const out = [], sep = Math.max(120, target * 0.05);
    for (const p of pool) {
      if (out.length >= max) break;
      let ok = true;
      for (const q of out) if (Math.abs(Math.log(p.scale / q.scale)) < (pin ? 0.015 : 0.05) && Math.hypot(p.x - q.x, p.y - q.y) < sep && Math.abs(p.rot - q.rot) < 0.16) { ok = false; break; }
      if (ok) out.push(p);
    }
    return out;
  };
  if (pin) for (let f = 0.68; f < 1.28; f += 0.025) survey(scaleBase * f);
  else if (start || stops.length) {
    for (const sc of scales) survey(sc);
    const fixed = (start ? [[start]] : []).concat(stops);
    if (fixed.length > 1) for (const A of few(fixed[0], 3)) for (const L of fixed.slice(1)) for (const B of few(L, 4)) between(A, start && !closed ? [0] : every, B);
    yield { type: 'progress', phase: 'peilen', ...stat };
  }
  else { let k = 0; for (const r of rots) { for (const sc of scales) survey(sc, r); if (++k % 3 === 0) yield { type: 'progress', phase: 'peilen', ...stat }; } }
  let shrink = 1; const smaller = () => { shrink *= 0.9; tooBig = true; pool.length = 0; low = Infinity; bar = Infinity; survey(scaleBase * shrink * 0.8); };
  while (!pool.length && shrink > 0.12) smaller();
  if (!pool.length) { yield { type: 'fail', code: pin ? 'outside' : 'nofit', ...stat }; return; }
  const picks = choosePicks(job.quick ? 9 : pin ? 26 : 56);

  /* Volledige route voor één plaatsing */
  const evaluate = (pl, quick, wide = 1) => {
    let S = layersFor(sk, pl, step);
    const diag = pl.scale * sk.diag, o = { R: Math.max(70, Math.min(420, diag * 0.13)) * wide, sigma: Math.max(12, diag * 0.02), beam: (quick ? 22 : 40) * wide * wide, crossW: prefs.avoidCrossings ? 6 * step : 0.4 * step, greenW: prefs.preferGreen ? 0.4 : 0, away, startV: -1, endV: -1 };
    let shift = 0, lead = null;
    if (start && pin) {
      if (closed) { let bd = Infinity; for (let i = 0; i < S.M; i++) { const d = Math.hypot(S.X[i] - start.x, S.Y[i] - start.y); if (d < bd) { bd = d; shift = i; } } S = shiftLayers(S, shift); }
      let v = -1;
      if (Math.hypot(S.X[0] - start.x, S.Y[0] - start.y) < 45) v = G.startV;
      else for (const [, q] of vertsNear(G, S.X[0], S.Y[0], o.R)) if (G.junction[q] && Number.isFinite(tree.dist[q])) { v = q; break; }
      if (v < 0) return null;
      if (v !== G.startV) {
        const arcs = []; for (let q = v; q !== G.startV; q = G.head[tree.via[q] ^ 1]) arcs.push(tree.via[q]); arcs.reverse();
        if (closed && arcs.some(a => !G.arcOk[a ^ 1])) return null;
        lead = { nodes: toNodes(G, arcs, false), length: tree.dist[v] }; if (!lead.nodes) return null;
      }
      o.startV = v; if (closed) o.endV = v;
    } else if (start) {
      if (closed) { let bd = Infinity; for (let i = 0; i < S.M; i++) { const d = Math.hypot(S.X[i] - start.x, S.Y[i] - start.y); if (d < bd) { bd = d; shift = i; } } S = shiftLayers(S, shift); o.endV = G.startV; }
      o.startV = G.startV;
      const gap = Math.hypot(S.X[0] - start.x, S.Y[0] - start.y); if (gap > o.R * 0.5) o.ext = gap * 1.7 + 400;
    } else if (closed && stops.length) {
      let bd = Infinity; for (const L of stops) for (const a of L) for (let i = 0; i < S.M; i++) { const d = Math.hypot(S.X[i] - a.x, S.Y[i] - a.y); if (d < bd) { bd = d; shift = i; o.startV = o.endV = a.v; } }
      S = shiftLayers(S, shift);
    } else if (closed) {
      // Begin de naad waar het net de schets goed volgt en niet op een hoek.
      let bc = Infinity; for (let i = 0; i < S.M; i += 2) { const near = vertsNear(G, S.X[i], S.Y[i], 40)[0]; const c = (near ? near[0] : 60) + 60 * (S.W[i] - 1); if (c < bc) { bc = c; shift = i; } }
      S = shiftLayers(S, shift); o.wrap = Math.max(8, Math.round(S.M * 0.2));
    }
    // Met tussenpunten: knip de schets bij elk punt en eis dat elk stuk daar precies begint en eindigt.
    let legs = null;
    if (stops.length) {
      const L = []; for (const s of stops) { if (s.some(a => a.v === o.startV)) continue; let b = null; for (const a of s) for (let i = 0; i <= S.M; i++) { const d = Math.hypot(S.X[i] - a.x, S.Y[i] - a.y); if (!b || d < b.d) b = { l: i, v: a.v, d }; } L.push(b); }
      L.sort((a, b) => a.l - b.l); const P = [{ l: 0, v: o.startV }, ...L, { l: S.M, v: o.endV }]; legs = [];
      const gap = q => q.v < 0 ? 0 : Math.hypot(S.X[q.l] - G.vx[q.v], S.Y[q.l] - G.vy[q.v]);
      for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], M = b.l - a.l; if (a.v === b.v && a.v >= 0 && M < 4) continue; const g = Math.max(gap(a), gap(b)); let ext = g > o.R * 0.5 ? g * 1.7 + 400 : 0; if (M < 4 && a.v >= 0 && b.v >= 0) ext = Math.max(ext, Math.hypot(G.vx[a.v] - G.vx[b.v], G.vy[a.v] - G.vy[b.v]) * 1.7 + 300);
        legs.push({ S: { X: S.X.subarray(a.l), Y: S.Y.subarray(a.l), TX: S.TX.subarray(a.l), TY: S.TY.subarray(a.l), W: S.W.subarray(a.l), M, dl: S.dl }, o: { ...o, wrap: 0, startV: a.v, endV: b.v, ext, off: a.l } }); }
    }
    const chain = pens => { const arcs = [], layers = []; for (const g of legs) { g.o.penalties = pens; const r = follow(G, g.S, g.o); if (!r) return null; for (let i = 0; i < r.arcs.length; i++) { arcs.push(r.arcs[i]); layers.push(r.layers[i] + g.o.off); } } return arcs.length ? { arcs, layers } : null; };
    const run = pens => {
      stat.routed++;
      o.penalties = pens; if (pens) for (const p of pens) G.pen[p.piece] = 1;
      let r = legs ? chain(pens) : follow(G, S, o), arcs = null, layers = null;
      if (r && closed && !start && !legs) {
        const first = new Map(); for (let i = 0; i < r.arcs.length; i++) if (r.layers[i] <= o.wrap && !first.has(r.arcs[i])) first.set(r.arcs[i], i);
        for (let i = r.arcs.length - 1; i > 0 && !arcs; i--) if (r.layers[i] >= S.M) { const j = first.get(r.arcs[i]); if (j !== undefined && Math.abs(r.layers[i] - S.M - r.layers[j]) <= 4) { arcs = r.arcs.slice(j + 1, i + 1); layers = r.layers.slice(j + 1, i + 1).map(l => l >= S.M ? l - S.M : l); } }
        if (!arcs) { // geen gemeenschappelijke boog: dwing begin = eind af
          const mid = r.arcs.findIndex((a, i) => r.layers[i] >= 1 && G.junction[G.head[a]]);
          const v = mid >= 0 && r.layers[mid] <= o.wrap ? G.head[r.arcs[mid]] : -1;
          if (v >= 0) { const o2 = { ...o, wrap: 0, startV: v, endV: v, ext: o.R * 1.3 }; r = follow(G, S, o2); if (r) { arcs = r.arcs; layers = r.layers; } }
        }
      } else if (r) { arcs = r.arcs; layers = r.layers; }
      if (pens) for (const p of pens) G.pen[p.piece] = 0;
      if (!arcs || !arcs.length) return null;
      const core = toNodes(G, arcs, closed && !start); if (!core) return null;
      if (closed && core[0] !== core[core.length - 1]) return null;
      if (lead && lead.nodes[lead.nodes.length - 1] !== core[0]) return null;
      const nodes = !lead ? core : lead.nodes.concat(core.slice(1), closed ? lead.nodes.slice(0, -1).reverse() : []);
      const q = measure(net, nodes, start), xy = core.map(i => [nx(net, start, i), ny(net, start, i)]);
      if (!(q.length > 0)) return null;
      const e = shapeError(xy, placeSketch(sk, pl), closed);
      const res = { nodes, start, closed, self: sk.self, pl: { x: pl.x, y: pl.y, rot: pl.rot, scale: pl.scale }, ...q, ...e, arcs, layers, S, lead: lead ? lead.length : 0 };
      res.total = price(res);
      return res;
    };
    let best = run(null);
    for (let it = 0, cur = best; it < (quick ? 1 : 3) && cur && cur.repeat > Math.max(30, (0.01 + 1.15 * sk.self) * cur.length); it++) {
      const seen = new Map(), pens = (cur.pens || []).slice();
      for (let i = 0; i < cur.arcs.length; i++) {
        const p = cur.arcs[i] >> 1, l = cur.layers[i];
        if (seen.has(p)) {
          const a = seen.get(p), dv = k => { const v = G.head[cur.arcs[k]], q = Math.min(S.M, cur.layers[k]); return Math.hypot(G.vx[v] - S.X[q], G.vy[v] - S.Y[q]); };
          if (sk.self) { const la = Math.min(S.M, cur.layers[a]), li = Math.min(S.M, l); if (Math.hypot(S.X[la] - S.X[li], S.Y[la] - S.Y[li]) < o.sigma * 1.2) continue; }
          const worse = dv(a) > dv(i) ? a : i; pens.push({ piece: p, layer: cur.layers[worse], w: Math.max(4, S.M * 0.05), c: (prefs.avoidRepeat ? 5 : 2.2) * (it + 1) });
        } else seen.set(p, i);
      }
      const nxt = run(pens); if (!nxt) break; nxt.pens = pens; if (nxt.total < best.total) best = nxt; cur = nxt;
    }
    return best;
  };

  /* Kleine lusjes en uitstapjes weghalen als de uitkomst er niet slechter van wordt. Grote lussen (zoals in een acht) blijven altijd. */
  const snip = r => {
    if (r.lead) return r;
    for (let guard = 0; guard < 6; guard++) {
      const at = new Map(), N = r.nodes; let cum = 0, hit = null; const C = [0];
      for (let i = 1; i < N.length; i++) { cum += Math.hypot(nx(net, start, N[i]) - nx(net, start, N[i - 1]), ny(net, start, N[i]) - ny(net, start, N[i - 1])); C.push(cum); }
      for (let i = 0; i < N.length && !hit; i++) {
        if (at.has(N[i])) {
          const j = at.get(N[i]), l = C[i] - C[j];
          if (l > 0 && l < 0.05 * cum && !(j === 0 && i === N.length - 1)) {
            const nodes = N.slice(0, j).concat(N.slice(i)), q = measure(net, nodes, start), xy = nodes.map(k => [nx(net, start, k), ny(net, start, k)]);
            const c = { ...r, nodes, ...q, ...shapeError(xy, placeSketch(sk, r.pl), closed) }; c.total = price(c);
            if (c.total < r.total + 0.05 && passes(nodes, via)) { hit = c; break; }
          }
        }
        at.set(N[i], i);
      }
      if (!hit) return r; r = hit;
    }
    return r;
  };

  /* Gelijkvormige bijstelling: leg de schets zo goed mogelijk op de gevonden route (alleen draaien, schalen, schuiven). */
  const refit = (r, gain) => {
    const S = r.S, c = Math.cos(r.pl.rot) * r.pl.scale, s = Math.sin(r.pl.rot) * r.pl.scale; let n = 0, ax = 0, ay = 0, bx = 0, by = 0; const Q = [];
    for (let i = 0; i < r.arcs.length; i++) {
      const v = G.head[r.arcs[i]], q = Math.min(S.M, r.layers[i]), w = G.pieceLen[r.arcs[i] >> 1] * S.W[q], dx = S.X[q] - r.pl.x, dy = S.Y[q] - r.pl.y, det = c * c + s * s;
      const ux = (dx * c + dy * s) / det, uy = (-dx * s + dy * c) / det; Q.push([ux, uy, G.vx[v], G.vy[v], w]); n += w; ax += ux * w; ay += uy * w; bx += G.vx[v] * w; by += G.vy[v] * w;
    }
    ax /= n; ay /= n; bx /= n; by /= n;
    let anchor = null;
    if (start && !closed) { const p = sk.pts[0]; ax = p[0]; ay = p[1]; bx = start.x; by = start.y; anchor = 1; }
    let re = 0, im = 0, den = 0;
    for (const [px, py, x, y, w] of Q) { const u = px - ax, v = py - ay, X = x - bx, Y = y - by; re += w * (u * X + v * Y); im += w * (u * Y - v * X); den += w * (u * u + v * v); }
    let rot = Math.atan2(im, re), sc = Math.hypot(re, im) / den;
    if (!rotOK(rot)) rot = Math.max(-22.5 * deg, Math.min(22.5 * deg, rot));
    const own = r.lead * (closed ? 2 : 1), corr = Math.max(0.85, Math.min(1.18, Math.pow(Math.max(target * 0.2, target - own) / (r.length - own), gain)));
    sc = Math.max(scaleBase * (tooBig ? 0.1 : 0.62), Math.min(scaleBase * 1.35, sc * corr));
    if (pin) return { x: pin.x, y: pin.y, rot: pin.rot, scale: Math.max(scaleBase * 0.1, Math.min(scaleBase * 1.4, r.pl.scale * corr)) };
    const C = Math.cos(rot) * sc, Z = Math.sin(rot) * sc;
    return { x: bx - (ax * C - ay * Z), y: by - (ax * Z + ay * C), rot, scale: sc, anchor };
  };

  const t0 = Date.now(), maxMs = job.maxMs || 6500, late = f => Date.now() - t0 > maxMs * f;
  const found = []; let best = null;
  const slim = r => ({ nodes: r.nodes, start: r.start, closed: r.closed, pl: r.pl, length: r.length, repeat: r.repeat, crossings: r.crossings, green: r.green, inPark: r.inPark, err: r.err, worst: r.worst, meters: r.meters, lead: r.lead || 0, total: r.total, score: scoreOf(r.err) });
  const consider = r => {
    if (!r) return false;
    if (!validateRoute(net, r, prefs).ok || !passes(r.nodes, via)) return false;
    found.push(r);
    if (!best || r.total < best.total - 1e-9) { best = r; return true; }
    return false;
  };
  const report = (pl, improved, phase) => ({ type: improved ? 'best' : 'progress', phase, ...stat, probe: { x: pl.x, y: pl.y, rot: pl.rot, scale: pl.scale }, best: improved ? slim(best) : undefined });

  for (const p of picks) { if (late(best ? 0.5 : 0.8)) break; const r = evaluate(p, true), im = consider(r); yield report(p, im, 'routes'); }
  // Niets gevonden: probeer dezelfde plekken stapsgewijs kleiner. Het lengteverschil wordt daarna gewoon gemeld.
  // Obstakel (water, spoor) in de strook langs de schets? Sta een ruimere omweg toe. Bij vaste keuzes doen we dat ook als de vorm nog matig is.
  for (const wide of [1.9, 3.5]) {
    const off = best && Math.abs(best.length / target - 1) > 0.07;
    if (best && !(wide < 3 && (off || ((pin || start || stops.length) && best.err > 0.03))) || late(0.6)) continue;
    // Eerst de schalen die op de gevraagde afstand uitkomen.
    const near = off ? picks.slice().sort((a, b) => Math.abs(Math.log(a.scale / scaleBase)) - Math.abs(Math.log(b.scale / scaleBase))) : picks;
    let n = 0; for (const p of near) { if (n++ >= (pin ? 9 : 16) || late(0.75)) break; const r = evaluate(p, true, wide), im = consider(r); if (r) r.wide = wide; yield report(p, im, 'routes'); }
  }
  // Nog niets: peil opnieuw, stapsgewijs kleiner. Het lengteverschil wordt daarna gewoon gemeld.
  while (!best && shrink > 0.1 && !late(1.6)) {
    smaller(); if (!pool.length) continue;
    for (const p of choosePicks(8)) { if (best) break; const r = evaluate(p, true, 1.9), im = consider(r); if (r) r.wide = 1.9; yield report(p, im, 'routes'); }
  }
  /* Verfijnen: beste plekken bijstellen tot het niet meer beter wordt */
  const gain = 0.55 + 0.4 * (W.dist / 1.65);
  const seeds = []; for (const r of found.slice().sort((a, b) => a.total - b.total)) { if (seeds.length >= (job.quick ? 2 : pin ? 7 : 14)) break; if (seeds.every(q => Math.hypot(q.pl.x - r.pl.x, q.pl.y - r.pl.y) > 90 || Math.abs(q.pl.rot - r.pl.rot) > 0.1 || Math.abs(Math.log(q.pl.scale / r.pl.scale)) > 0.06)) seeds.push(r); }
  for (const s of seeds) {
    if (late(0.8)) break;
    let cur = s, top = s;
    for (let it = 0; it < (job.quick ? 3 : 6) && cur; it++) {
      const pl = refit(cur, gain); if (!fits(pl)) break;
      let w = cur.wide || s.wide || 1, r0 = evaluate(pl, false, w); if (!r0 && w === 1) { w = 1.9; r0 = evaluate(pl, false, w); }
      const r = r0 && snip(r0), im = consider(r); if (r) r.wide = w; yield report(pl, im, 'verfijnen');
      if (!r) break; if (r.total < top.total) top = r; else if (it > 1 && r.total > top.total * 1.02) break; cur = r;
    }
  }
  /* Kleine verschuivingen rond de besten */
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * 2 - 1; };
  const elite = []; for (const r of found.slice().sort((a, b) => a.total - b.total)) { if (elite.length >= 4) break; const s = edgeSet(r); if (elite.every(e => overlap(e.set, s) < 0.75)) elite.push({ r, set: s }); }
  for (let round = 0; round < (job.quick ? 0 : pin ? 14 : 24); round++) for (let k = 0; k < elite.length; k++) {
    if ((round > 10 && k > 1) || late(1)) continue;
    const e = elite[k], b = e.r, a = Math.max(0.25, 1 - round / 20), d = b.pl.scale * 0.018 * a;
    let pl = { x: b.pl.x + rnd() * d, y: b.pl.y + rnd() * d, rot: b.pl.rot + rnd() * 0.06 * a, scale: b.pl.scale * (1 + rnd() * 0.035 * a) * Math.pow(target / b.length, 0.5) };
    if (pin) pl = { x: pin.x, y: pin.y, rot: pin.rot, scale: pl.scale };
    else { if (!rotOK(pl.rot)) pl.rot = b.pl.rot; if (start && !closed) { const p = sk.pts[0], c = Math.cos(pl.rot) * pl.scale, s = Math.sin(pl.rot) * pl.scale; pl.x = start.x - (p[0] * c - p[1] * s); pl.y = start.y - (p[0] * s + p[1] * c); } }
    if (!fits(pl)) continue;
    const r0 = evaluate(pl, false, b.wide || 1), r = r0 && snip(r0), im = consider(r); if (r) r.wide = b.wide; if (r && r.total < e.r.total) e.r = r; yield report(pl, im, 'verfijnen');
  }
  if (!best) { yield { type: 'fail', code: stops.length ? 'vianofit' : start ? 'startnofit' : 'noroute', ...stat }; return; }
  yield { type: 'done', ...stat, results: choose(found, job, W).map(slim), tooBig };
}

/* Verras me: laat een reeks vormen kort meedoen op deze plek en afstand en werkt de best passende helemaal uit. */
function* surprise(net, job, shapes, cache) {
  let win = null, probed = 0, routed = 0, n = 0;
  for (const s of shapes) {
    yield { type: 'try', shape: s.id, probed, routed, phase: 'proberen', step: ++n / shapes.length }; let last = null, best = null;
    for (const m of search(net, { ...job, points: s.points, quick: true, maxMs: job.tryMs || 700 }, cache)) { last = m; if (m.type === 'best') best = m.best; if (m.probe) yield { type: 'progress', phase: 'proberen', probed: probed + m.probed, routed: routed + m.routed, probe: m.probe, step: n / shapes.length }; }
    probed += last.probed || 0; routed += last.routed || 0; const r = last.type === 'done' ? last.results[0] : best;
    if (r && (!win || r.total < win.total)) win = { total: r.total, s };
  }
  if (!win) { yield { type: 'fail', code: job.start ? 'startnofit' : 'noroute', probed, routed }; return; }
  yield { type: 'pick', shape: win.s.id, probed, routed, phase: 'routes' };
  for (const m of search(net, { ...job, points: win.s.points }, cache)) { if (m.probed !== undefined) { m.probed += probed; m.routed += routed; } yield m; }
}

/* Hooguit drie echt verschillende uitkomsten, met een label dat klopt met de getallen. */
function choose(found, job, W) {
  const list = found.slice().sort((a, b) => a.total - b.total), first = list[0], out = [first], sets = [edgeSet(first)];
  const decent = list.filter(r => r.total < first.total * 1.9 + 0.4 && r.err < Math.max(0.06, first.err * 1.8));
  const rel = r => Math.abs(r.length - job.target), add = cmp => {
    for (const r of decent.slice().sort(cmp)) { const s = edgeSet(r); if (sets.every(q => overlap(q, s) < 0.62)) { out.push(r); sets.push(s); return; } }
  };
  const lead = { shape: decent.every(r => first.err <= r.err + 0.002), dist: rel(first) < job.target * 0.01, rep: first.repeat < 0.01 * first.length };
  if (!lead.shape) add((a, b) => a.err - b.err);
  if (out.length < 3 && !lead.dist) add((a, b) => rel(a) - rel(b) + (a.total - b.total) * 0.02 * job.target);
  if (out.length < 3 && !lead.rep) add((a, b) => (a.repeat - b.repeat) + (a.total - b.total) * 0.02 * job.target);
  while (out.length < 3) { const n = out.length; add((a, b) => a.total - b.total); if (out.length === n) break; }
  return out;
}

function labels(results, target) {
  const lab = results.map(() => null), take = (i, t) => { if (i >= 0 && !lab[i]) { lab[i] = t; return true; } return false; };
  const lead = key => { let b = 0; for (let i = 1; i < results.length; i++) if (key(results[i]) < key(results[b])) b = i; return results.every((r, i) => i === b || key(r) > key(results[b])) ? b : -1; };
  const km = (Math.round(target / 100) / 10).toFixed(1).replace('.', ',').replace(',0', '');
  if (results.length === 1) return ['Beste gevonden'];
  take(lead(r => -r.score), 'Beste vorm');
  take(lead(r => Math.round(Math.abs(r.length - target) / 10)), 'Dichtst bij ' + km + ' km');
  take(lead(r => Math.round(r.repeat / 10)), 'Minste herhaling');
  return lab.map((l, i) => l || (i === 0 ? 'Beste balans' : 'Andere plek'));
}

/* ------------------------------------------------------------------ 9. GPX */

const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function toGPX(net, route, name) {
  const pts = routeLatLon(net, route);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="RouteArt" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n' +
    '  <metadata>\n    <name>' + xmlEsc(name) + '</name>\n    <copyright author="OpenStreetMap contributors">\n      <license>https://www.openstreetmap.org/copyright</license>\n    </copyright>\n  </metadata>\n' +
    '  <trk>\n    <name>' + xmlEsc(name) + '</name>\n    <trkseg>\n' + pts.map(p => '      <trkpt lat="' + p[0].toFixed(7) + '" lon="' + p[1].toFixed(7) + '"/>').join('\n') + '\n    </trkseg>\n  </trk>\n</gpx>\n';
}

return { surprise, markGreen, isGreen, insideRings, parkStops, passes, parseOverpass, buildNetwork, buildGraph, walkAccess, nodeBlocked, components, snap, prepareSketch, placeSketch, resample, polyLen, shapeError, scoreOf,
  SCORE_ZERO, follow, search, labels, measure, validateRoute, routeXY, routeLatLon, toGPX, segKey, segAllowed, BIG };
})();
if (typeof module !== 'undefined') module.exports = RouteEngine;
