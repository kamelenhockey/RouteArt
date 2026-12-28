(() => {
'use strict';
const E = RouteEngine, $ = id => document.getElementById(id), INK = '#162226', PAPER = '#F5F3EC', RED = '#EF4823';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const nl = (v, d) => v.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });
const kmTxt = m => nl(m / 1000, 2), mTxt = m => nl(Math.round(m), 0) + ' m';
const say = t => { $('live').textContent = t; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ================================================================== Toestand */
const S = { shape: null, hist: [], hi: -1, mode: 'loop', km: 5, balance: 0.6, prefs: { avoidRepeat: true, avoidCrossings: false, noSteps: false, footOnly: false, preferGreen: false, bike: false }, free: false,
  pin: null, start: null, via: [], rev: 1, status: 'done', results: [], sel: 0, job: null, stats: null };
let map = null, net = null; // map: {raw, net, embedded, source}

function openMap(raw, extra) {
  const n = E.buildNetwork(raw), m = { raw, net: n, ...extra }, A = m.areas = [];
  // Vlakken op de achtergrond: ingesloten, of uit het geïmporteerde bestand als ze erin zitten. Soort: 0 water, 1 park, 2 bos, 3 spoor, 4 overig groen.
  if (m.bg) m.bg.forEach(s => A.push({ kind: s.kind, name: '', rings: s.rings.map(R => { const o = []; for (let i = 0; i < R.length; i += 2) o.push([(R[i + 1] - n.lonC) * n.kx, (R[i] - n.latC) * n.ky]); return o; }) }));
  for (const [name, i] of m.parkNames || []) A[i].name = name;
  for (const w of raw.ways) { const t = w.tags; if (t.highway || w.refs.length < 4 || w.refs[0] !== w.refs[w.refs.length - 1] || w.refs.includes(-1)) continue; const k = t.natural === 'water' ? 0 : t.leisure === 'park' ? 1 : t.landuse === 'forest' || t.natural === 'wood' ? 2 : -1; if (k >= 0) A.push({ kind: k, name: k ? t.name || '' : '', rings: [Array.from(w.refs, r => [n.X[r], n.Y[r]])] }); }
  E.markGreen(n, A.filter(a => a.kind === 1 || a.kind === 2).map(a => a.rings));
  return m;
}

/* Parken waar je echt doorheen kunt lopen: genoeg toegankelijk pad binnen de grenzen. */
function findParks(m) {
  if (m.parks) return m.parks; const by = new Map(); for (const a of m.areas) if (a.name) by.set(a.name, (by.get(a.name) || []).concat(a.rings));
  m.parks = []; for (const [name, rings] of by) { const s = E.parkStops(m.net, rings); if (s.nodes.length) m.parks.push({ name, rings, nodes: s.nodes, wish: s.wish }); }
  return m.parks.sort((a, b) => a.name.localeCompare(b.name, 'nl'));
}

/* ================================================================== Kaart tekenen */
const base = $('base'), over = $('over'), stage = $('stage'), bctx = base.getContext('2d'), octx = over.getContext('2d');
let W = 800, H = 600, dpr = 1;
const view = { x: 0, y: 0, z: 0.2 };
const sx = x => (x - view.x) * view.z + W / 2, sy = y => H / 2 - (y - view.y) * view.z;
const wx = px => (px - W / 2) / view.z + view.x, wy = py => view.y - (py - H / 2) / view.z;

const CLASS = { motorway: 0, motorway_link: 0, trunk: 0, trunk_link: 0, primary: 1, primary_link: 1, secondary: 1, secondary_link: 1, tertiary: 2, tertiary_link: 2, busway: 4,
  residential: 3, unclassified: 3, living_street: 3, pedestrian: 3, road: 3, service: 4, footway: 5, path: 5, cycleway: 5, steps: 5, track: 5, bridleway: 5 };
const STYLE = [ // kleur, breedte bij z=0.3, zichtbaar vanaf z
  ['#9FA5A2', 2.7, 0], ['#A9AEAA', 2.3, 0], ['#B7BAB4', 1.8, 0], ['#C6C7BF', 1.15, 0], ['#D3D2C9', 0.8, 0.16], ['#CFCEC4', 0.7, 0.1]];
const BGCOL = ['#CDDADB', '#E3E6D3', '#DDE2CC'];

function prepareDrawing(m) {
  const n = m.net, X = n.X, Y = n.Y, T = 1200, tiles = new Map();
  const add = (key, k, pts, close) => {
    let t = tiles.get(key); if (!t) tiles.set(key, t = { p: [], x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 });
    const P = t.p[k] || (t.p[k] = new Path2D()); let pen = false;
    for (const q of pts) { if (!q) { pen = false; continue; } const [x, y] = q; if (pen) P.lineTo(x, -y); else P.moveTo(x, -y); pen = true; if (x < t.x0) t.x0 = x; if (x > t.x1) t.x1 = x; if (y < t.y0) t.y0 = y; if (y > t.y1) t.y1 = y; }
    if (close) P.closePath();
  };
  const names = new Map(), areas = m.areas;
  for (const w of m.raw.ways) {
    const t = w.tags, pts = Array.from(w.refs, r => r < 0 ? null : [X[r], Y[r]]), f = pts.find(Boolean); if (!f) continue;
    if (!t.highway) continue;
    const c = CLASS[t.highway]; if (c === undefined) continue;
    add(Math.floor(f[0] / T) + '_' + Math.floor(f[1] / T), t.tunnel === 'yes' && c < 3 ? 6 : c, pts, false);
    if (t.name && c <= 3 && !pts.includes(null)) { const e = names.get(t.name); const l = E.polyLen(pts); if (e) { e.c = Math.min(e.c, c); e.len += l; e.parts.push(pts); } else names.set(t.name, { name: t.name, c, len: l, parts: [pts] }); }
  }
  m.fill = [0, 1, 2].map(k => { const L = []; for (const a of areas) if ((a.kind === 4 ? 1 : a.kind) === k) { const P = new Path2D(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const r of a.rings) { r.forEach(([x, y], i) => { if (i) P.lineTo(x, -y); else P.moveTo(x, -y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); P.closePath(); } L.push({ P, x0, x1, y0, y1 }); } return L; });
  m.rail = new Path2D(); for (const a of areas) if (a.kind === 3) for (const r of a.rings) r.forEach(([x, y], i) => i ? m.rail.lineTo(x, -y) : m.rail.moveTo(x, -y));
  m.tiles = [...tiles.values()];
  // Straatnamen: losse wegdelen met dezelfde naam aaneenrijgen, zodat een naam langs de hele straat past
  m.names = [...names.values()].map(e => {
    const parts = e.parts.slice(), chains = [], same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 0.01;
    while (parts.length) { let c = parts.pop(), go = true; while (go) { go = false; for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (same(p[0], c[c.length - 1])) c = c.concat(p.slice(1)); else if (same(p[p.length - 1], c[0])) c = p.concat(c.slice(1)); else if (same(p[p.length - 1], c[c.length - 1])) c = c.concat(p.slice().reverse().slice(1)); else if (same(p[0], c[0])) c = p.slice().reverse().concat(c.slice(1)); else continue; parts.splice(i, 1); go = true; break; } } chains.push(c); }
    return { name: e.name, c: e.c, len: e.len, chains: chains.map(c => { const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of c) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { c, cum, x0, x1, y0, y1 }; }).sort((a, b) => b.cum[b.cum.length - 1] - a.cum[a.cum.length - 1]) };
  }).sort((a, b) => a.c - b.c || b.len - a.len);
  m.placesXY = (m.places || []).map(p => ({ name: p[0].toLocaleUpperCase('nl-NL'), x: (p[2] - n.lonC) * n.kx, y: (p[1] - n.latC) * n.ky, r: p[3] })).sort((a, b) => a.r - b.r);
}

/* Tekent de kaart op willekeurig formaat; ook de poster gebruikt deze functie. */
function drawMap(ctx, m, v, w, h, k, whole, turn) {
  turn = turn || 0;
  const n = m.net, z = v.z, X = x => (x - v.x) * z + w / 2, Y = y => h / 2 - (y - v.y) * z;
  const vx0 = v.x - w / 2 / z, vx1 = v.x + w / 2 / z, vy0 = v.y - h / 2 / z, vy1 = v.y + h / 2 / z, vis = t => t.x1 >= vx0 && t.x0 <= vx1 && t.y1 >= vy0 && t.y0 <= vy1;
  ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  ctx.save();
  const x0 = X(n.minX), x1 = X(n.maxX), y0 = Y(n.maxY), y1 = Y(n.minY);
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
  ctx.setTransform(k * z, 0, 0, k * z, k * (w / 2 - v.x * z), k * (h / 2 + v.y * z));
  for (const kd of [1, 2, 0]) { ctx.fillStyle = BGCOL[kd]; for (const a of m.fill[kd]) if (vis(a) && (a.x1 - a.x0 + a.y1 - a.y0) * z > 2.5) ctx.fill(a.P, 'evenodd'); }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  const grow = clamp(Math.pow(z / 0.3, 0.62), 0.62, 5.5);
  ctx.strokeStyle = '#B4B8B3'; ctx.lineWidth = 0.9 / z; ctx.setLineDash([5 / z, 3 / z]); ctx.stroke(m.rail); ctx.setLineDash([]);
  for (const c of [6, 5, 4, 3, 2, 1, 0]) {
    const st = STYLE[c === 6 ? 2 : c]; if (z < st[2]) continue;
    ctx.strokeStyle = st[0]; ctx.lineWidth = st[1] * grow / z; if (c === 6) { ctx.globalAlpha = 0.45; }
    for (const t of m.tiles) if (t.p[c] && vis(t)) ctx.stroke(t.p[c]);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.strokeStyle = INK; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.strokeRect(x0 - 4, y0 - 4, x1 - x0 + 8, y1 - y0 + 8); ctx.globalAlpha = 1;
  // Namen, belangrijkste eerst; wat overlapt valt weg
  const boxes = [], free = B => { for (const b of B) { if (whole && (b[0] < 14 || b[0] > w - 14 || b[1] < 12 || b[1] > h - 12)) return false; if (b[0] < x0 + 6 || b[0] > x1 - 6 || b[1] < y0 + 6 || b[1] > y1 - 6) return false; for (const q of boxes) if (Math.abs(b[0] - q[0]) < b[2] + q[2] && Math.abs(b[1] - q[1]) < b[2] + q[2]) return false; } return true; };
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const font = '"Segoe UI",system-ui,-apple-system,Arial,sans-serif';
  if (z > 0.1 && z < 1.6) {
    ctx.font = '600 ' + (z < 0.2 ? 9.5 : 11) + 'px ' + font; if ('letterSpacing' in ctx) ctx.letterSpacing = '1.6px';
    for (const p of m.placesXY) {
      if (p.r === 2 && z < 0.3) continue; const px = X(p.x), py = Y(p.y); if (px < 0 || px > w || py < 0 || py > h) continue;
      const tw = ctx.measureText(p.name).width, B = []; for (let d = -tw / 2; d <= tw / 2; d += 9) B.push([px + d, py, 9]);
      if (!free(B)) continue; boxes.push(...B); ctx.save(); ctx.translate(px, py); ctx.rotate(-turn); ctx.strokeStyle = 'rgba(245,243,236,.8)'; ctx.lineWidth = 3; ctx.strokeText(p.name, 0, 0); ctx.fillStyle = '#98A09C'; ctx.fillText(p.name, 0, 0); ctx.restore();
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  const maxC = z < 0.17 ? 1 : z < 0.42 ? 2 : 3, fs = z < 0.3 ? 10 : z < 0.8 ? 11 : 12.5; let count = 0;
  ctx.font = '500 ' + fs + 'px ' + font;
  for (const e of m.names) {
    if (e.c > maxC || count > 90) break;
    if (e.len * z < 60) continue; let tw = 0;
    for (const ch of e.chains) {
      if (!vis(ch) || ch.cum[ch.cum.length - 1] * z < 50) continue; if (!tw) tw = ctx.measureText(e.name).width;
      const L = ch.cum[ch.cum.length - 1], need = (tw + 10) / z; if (need > L) break;
      const at = d => { let lo = 0, hi = ch.cum.length - 1; while (hi - lo > 1) { const q = (lo + hi) >> 1; if (ch.cum[q] <= d) lo = q; else hi = q; } const u = (d - ch.cum[lo]) / ((ch.cum[hi] - ch.cum[lo]) || 1); return [ch.c[lo][0] + u * (ch.c[hi][0] - ch.c[lo][0]), ch.c[lo][1] + u * (ch.c[hi][1] - ch.c[lo][1]), lo]; };
      let last = -1e9; const stepS = Math.max(need * 0.35, L / 40);
      const order = []; for (let s = 0; s + need <= L; s += stepS) order.push(s); order.sort((a, b) => Math.abs(a + need / 2 - L / 2) - Math.abs(b + need / 2 - L / 2));
      for (const s of order) {
        if (Math.abs(s - last) * z < 480 && last > -1e8) continue;
        const a = at(s), b = at(s + need), mx = X((a[0] + b[0]) / 2), my = Y((a[1] + b[1]) / 2); if (mx < 20 || mx > w - 20 || my < 12 || my > h - 12) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy); if (D < need * 0.96) continue;
        let bend = 0; for (let i = a[2] + 1; i <= b[2]; i++) bend = Math.max(bend, Math.abs((ch.c[i][0] - a[0]) * dy - (ch.c[i][1] - a[1]) * dx) / D * z); if (bend > 3.5) continue;
        let ang = Math.atan2(-dy, dx); if (Math.cos(ang + turn) < 0) ang += Math.PI;
        const B = []; for (let d = -tw / 2; d <= tw / 2; d += fs) B.push([mx + Math.cos(ang) * d, my + Math.sin(ang) * d, fs * 0.62]);
        if (!free(B)) continue; boxes.push(...B); last = s; count++;
        ctx.save(); ctx.translate(mx, my); ctx.rotate(ang); ctx.strokeStyle = 'rgba(245,243,236,.92)'; ctx.lineWidth = 3.5; ctx.strokeText(e.name, 0, 0); ctx.fillStyle = e.c < 2 ? '#59625F' : '#747C78'; ctx.fillText(e.name, 0, 0); ctx.restore();
      }
      if (count > 90) break;
    }
  }
}

/* Basislaag met ruime rand: tijdens slepen schuift het beeld mee, daarna wordt het scherp hertekend. */
let MARGIN = 0.22, turnNow = 0; let drawn = null, baseTimer = 0;
function renderBase() {
  clearTimeout(baseTimer); baseTimer = 0; const mw = Math.round(W * (1 + 2 * MARGIN)), mh = Math.round(H * (1 + 2 * MARGIN));
  if (base.width !== Math.round(mw * dpr) || base.height !== Math.round(mh * dpr)) { base.width = Math.round(mw * dpr); base.height = Math.round(mh * dpr); base.style.width = mw + 'px'; base.style.height = mh + 'px'; }
  drawMap(bctx, map, view, mw, mh, dpr, false, turnNow); drawn = { x: view.x, y: view.y, z: view.z, w: mw, h: mh, turn: turnNow }; placeBase();
}
function placeBase() { const k = view.z / drawn.z; base.style.transform = 'translate(' + (W / 2 + (drawn.x - view.x) * view.z - drawn.w / 2 * k) + 'px,' + (H / 2 - (drawn.y - view.y) * view.z - drawn.h / 2 * k) + 'px) scale(' + k + ')'; }
let lastHard = 0;
function viewChanged() {
  const n = net, px = 0.15; view.x = clamp(view.x, n.minX - px * (n.maxX - n.minX), n.maxX + px * (n.maxX - n.minX)); view.y = clamp(view.y, n.minY - px * (n.maxY - n.minY), n.maxY + px * (n.maxY - n.minY));
  if (!drawn) { renderBase(); } else {
    const k = view.z / drawn.z, out = Math.abs(drawn.x - view.x) * view.z > W * MARGIN || Math.abs(drawn.y - view.y) * view.z > H * MARGIN || k > 1.9 || k < 0.72 || Math.cos(drawn.turn - turnNow) < 0.25, now = performance.now();
    if (out && now - lastHard > 90) { renderBase(); lastHard = performance.now(); } else { placeBase(); clearTimeout(baseTimer); baseTimer = setTimeout(renderBase, 130); }
  }
  scaleBar(); dirty();
}
function scaleBar() { const target = 110 / view.z, p = Math.pow(10, Math.floor(Math.log10(target))), s = [5, 2, 1].find(q => q * p <= target) * p; $('scale').firstElementChild.textContent = s >= 1000 ? nl(s / 1000, 0) + ' km' : nl(s, 0) + ' m'; $('scale').lastElementChild.style.width = s * view.z + 'px'; }
const minZ = () => Math.min(W / (net.maxX - net.minX), H / (net.maxY - net.minY)) * 0.75;
function zoomAt(px, py, f) { const a = wx(px), b = wy(py); view.z = clamp(view.z * f, minZ(), 5); view.x = a - (px - W / 2) / view.z; view.y = b + (py - H / 2) / view.z; viewChanged(); }

let fly = null, userMoved = false;
function pads() { const sh = $('sheet'), st = stage.getBoundingClientRect(), small = innerWidth <= 760; let b = 30; if (!sh.hidden) b = st.bottom - sh.getBoundingClientRect().top + 14; return { t: small ? 50 : 30, r: small ? 50 : 62, l: 24, b: Math.min(b, H * 0.7) }; }
function fitTo(b, animate) {
  const p = pads(), w = Math.max(60, W - p.l - p.r), h = Math.max(60, H - p.t - p.b), z = clamp(Math.min(w / Math.max(80, b.x1 - b.x0), h / Math.max(80, b.y1 - b.y0)), minZ(), 2.2);
  const to = { z, x: (b.x0 + b.x1) / 2 - ((p.l + w / 2) - W / 2) / z, y: (b.y0 + b.y1) / 2 + ((p.t + h / 2) - H / 2) / z };
  if (!animate || calm.matches) { fly = null; Object.assign(view, to); viewChanged(); return; }
  fly = { a: { ...view }, b: to, t0: performance.now(), ms: 750 }; dirty();
}
const bounds = P => { const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; for (const [x, y] of P) { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); } return b; };
const cityBox = () => S.zone ? { x0: S.zone.x - 1500 - S.km * 130, x1: S.zone.x + 1500 + S.km * 130, y0: S.zone.y - 1500 - S.km * 130, y1: S.zone.y + 1500 + S.km * 130 } : ({ x0: net.minX, x1: net.maxX, y0: net.minY, y1: net.maxY });

/* ================================================================== Route-, schets- en animatielaag */
let run = null, myPos = null; const WEB = !!window.routeArtWeb;
let comparing = false, probes = [], reveal = null, play = null, hover = null, intro = false, queued = false, gizmo = false;
const cur = () => S.results[S.sel] || null;
const outdated = () => S.status === 'stale' || (S.status === 'searching' && !S.first); // hoort bij een vorige opdracht
function dirty() { if (!queued) { queued = true; requestAnimationFrame(frame); } }

function dress(r, job) { // rekenresultaat -> tekenbaar resultaat
  const xy = E.routeXY(net, r), cum = [0], P = new Path2D(); xy.forEach(([x, y], i) => { if (i) { cum.push(cum[i - 1] + Math.hypot(x - xy[i - 1][0], y - xy[i - 1][1])); P.lineTo(x, -y); } else P.moveTo(x, -y); });
  return { ...r, xy, cum, path: P, box: bounds(xy), sketch: placeRaw(job.points, job.closed, r.pl), job };
}
/* De oorspronkelijke, onbewerkte schetspunten op exact de gevonden schaal, positie en hoek. */
function placeRaw(points, closed, pl) {
  const k = E.prepareSketch(points, closed); if (!k) return []; const c = Math.cos(pl.rot) * pl.scale / k.L, s = Math.sin(pl.rot) * pl.scale / k.L;
  const out = points.map(p => { const x = p[0] - k.cx, y = -p[1] - k.cy; return [pl.x + x * c - y * s, pl.y + x * s + y * c]; }); if (closed) out.push(out[0].slice()); return out;
}
function pointAt(r, d) { let lo = 0, hi = r.cum.length - 1; d = clamp(d, 0, r.cum[hi]); while (hi - lo > 1) { const q = (lo + hi) >> 1; if (r.cum[q] <= d) lo = q; else hi = q; } const u = (d - r.cum[lo]) / ((r.cum[hi] - r.cum[lo]) || 1), a = r.xy[lo], b = r.xy[hi]; return { i: lo, x: a[0] + u * (b[0] - a[0]), y: a[1] + u * (b[1] - a[1]) }; }
function partial(r, d) { const P = new Path2D(), e = pointAt(r, d); P.moveTo(r.xy[0][0], -r.xy[0][1]); for (let i = 1; i <= e.i; i++) P.lineTo(r.xy[i][0], -r.xy[i][1]); P.lineTo(e.x, -e.y); return { P, e }; }
const world = (ctx, v, w, h, k) => ctx.setTransform(k * v.z, 0, 0, k * v.z, k * (w / 2 - v.x * v.z), k * (h / 2 + v.y * v.z));
const routeW = z => clamp(3.4 + 5 * Math.pow(z, 0.75), 4.2, 9);
function strokeRoute(ctx, P, z, alpha, scale) { const w = routeW(z) * (scale || 1); ctx.lineJoin = ctx.lineCap = 'round'; ctx.globalAlpha = alpha; ctx.strokeStyle = '#FFFEFA'; ctx.lineWidth = (w + 4) / z; ctx.stroke(P); ctx.strokeStyle = RED; ctx.lineWidth = w / z; ctx.stroke(P); ctx.globalAlpha = 1; }
function linePath(ctx, P) { ctx.beginPath(); P.forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))); }
function dot(x, y, r, fill, ring) { octx.beginPath(); octx.arc(sx(x), sy(y), r, 0, 7); octx.fillStyle = ring; octx.fill(); octx.beginPath(); octx.arc(sx(x), sy(y), r - 2.5, 0, 7); octx.fillStyle = fill; octx.fill(); }

function frame(now) {
  queued = false; let again = false;
  if (fly) { const t = Math.min(1, (now - fly.t0) / fly.ms), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; view.z = Math.exp(Math.log(fly.a.z) + (Math.log(fly.b.z) - Math.log(fly.a.z)) * e); const g = Math.abs(fly.b.z - fly.a.z) < 1e-6 ? e : (1 / fly.a.z - 1 / view.z) / (1 / fly.a.z - 1 / fly.b.z); view.x = fly.a.x + (fly.b.x - fly.a.x) * g; view.y = fly.a.y + (fly.b.y - fly.a.y) * g; if (t >= 1) { Object.assign(view, fly.b); fly = null; } viewChanged(); again = true; }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, W, H);
  if (run) { if (!run.pocket && (drawRun(now) || again)) dirty(); return; }
  const r = cur(), stale = outdated(), busy = S.status === 'searching';
  for (const v of S.via) if (v.rings) { octx.beginPath(); for (const R of v.rings) { R.forEach(([x, y], i) => i ? octx.lineTo(sx(x), sy(y)) : octx.moveTo(sx(x), sy(y))); octx.closePath(); } octx.fillStyle = 'rgba(86,115,52,.14)'; octx.fill('evenodd'); octx.strokeStyle = '#567334'; octx.lineWidth = 2; octx.stroke(); }
  // Onderzochte plekken: elke omtrek is een echt doorgerekende variant
  if (probes.length) {
    probes = probes.filter(p => now - p.t < (busy ? 650 : 250)); octx.lineJoin = 'round';
    for (const p of probes) { octx.globalAlpha = 0.5 * (1 - (now - p.t) / 650); octx.strokeStyle = INK; octx.lineWidth = 1.3; linePath(octx, p.P); octx.stroke(); }
    octx.globalAlpha = 1; again = again || probes.length > 0;
  }
  if (r) {
    let d = -1;
    if (play) { if (!play.paused) { play.d += (now - play.t) / 1000 * play.v; if (play.d >= r.length) { play.d = r.length; endPlay(true); } } if (play) { play.t = now; d = play.d; if (!play.paused) again = true; $('playTxt').textContent = kmTxt(d) + ' / ' + kmTxt(r.length) + ' km'; } }
    else if (reveal) { const t = (now - reveal.t0) / reveal.ms; if (t >= 1) { reveal = intro ? { ...reveal, t0: now, loop: true, ms: 26000 } : null; d = reveal ? 0 : -1; } else d = r.length * (reveal.loop ? t : 1 - Math.pow(1 - t, 1.6)); if (reveal) again = true; }
    world(octx, view, W, H, dpr);
    const half = d >= 0 && !(reveal && reveal.loop);
    if (half) { strokeRoute(octx, r.path, view.z, 0.3); const q = partial(r, d); strokeRoute(octx, q.P, view.z, 1); }
    else strokeRoute(octx, r.path, view.z, stale ? 0.32 : 1, busy ? 0.8 : 1);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!busy && !stale) { dot(r.xy[0][0], r.xy[0][1], 7.5, INK, '#FFFEFA'); if (!r.closed) { const e = r.xy[r.xy.length - 1]; octx.fillStyle = '#FFFEFA'; octx.fillRect(sx(e[0]) - 7, sy(e[1]) - 7, 14, 14); octx.fillStyle = INK; octx.fillRect(sx(e[0]) - 4.5, sy(e[1]) - 4.5, 9, 9); } }
    if (d >= 0) { const e = pointAt(r, d); dot(e.x, e.y, 8, reveal && reveal.loop ? INK : RED, reveal && reveal.loop ? '#FFFEFA' : INK); }
    if (comparing && r.sketch.length) {
      octx.lineJoin = octx.lineCap = 'round'; linePath(octx, r.sketch); octx.strokeStyle = 'rgba(255,254,250,.9)'; octx.lineWidth = 6; octx.stroke();
      octx.setLineDash([9, 8]); octx.strokeStyle = INK; octx.lineWidth = 3.2; octx.stroke(); octx.setLineDash([]);
    }
  }
  for (const v of S.via) if (!v.rings) stopMark(v, 1);
  if (gizmo && S.pin && S.shape) drawGizmo();
  if (myPos) drawMe(myPos, null);
  const st = S.start;
  const mark = (p, c) => { if (p.click && Math.hypot(p.click[0] - p.x, p.click[1] - p.y) > 0.5) { octx.beginPath(); octx.moveTo(sx(p.click[0]), sy(p.click[1])); octx.lineTo(sx(p.x), sy(p.y)); octx.strokeStyle = INK; octx.lineWidth = 2; octx.setLineDash([4, 4]); octx.stroke(); octx.setLineDash([]); octx.beginPath(); octx.arc(sx(p.click[0]), sy(p.click[1]), 3, 0, 7); octx.fillStyle = INK; octx.fill(); } const x = sx(p.x), y = sy(p.y); octx.beginPath(); octx.moveTo(x, y); octx.lineTo(x - 9, y - 15); octx.arc(x, y - 20, 10.3, Math.PI * 0.84, Math.PI * 0.16); octx.closePath(); octx.fillStyle = c; octx.strokeStyle = '#FFFEFA'; octx.lineWidth = 2.5; octx.stroke(); octx.fill(); octx.beginPath(); octx.arc(x, y - 20, 3.6, 0, 7); octx.fillStyle = '#FFFEFA'; octx.fill(); };
  if (st) mark(st, INK);
  if (picking === 'start' && hover) mark(hover, 'rgba(22,34,38,.6)'); if (picking === 'via' && hover) stopMark(hover, 0.6);
  if (again) dirty();
}

function stopMark(v, alpha) { const x = sx(v.x), y = sy(v.y); octx.globalAlpha = alpha; octx.beginPath(); octx.arc(x, y, 10.5, 0, 7); octx.fillStyle = '#FFFEFA'; octx.fill(); octx.lineWidth = 3; octx.strokeStyle = INK; octx.stroke(); octx.beginPath(); octx.arc(x, y, 3.6, 0, 7); octx.fillStyle = INK; octx.fill(); octx.globalAlpha = 1; }

/* ================================================================== Vorm vastzetten, slepen, draaien */
const defScale = () => { const r = cur(); return r && r.pl ? r.pl.scale * (S.km * 1000 / r.job.target) : S.km * 1000 / 1.16; };
function gizmoGeo() { const P = placeRaw(S.shape.pts, S.mode === 'loop', { ...S.pin, scale: defScale() }), b = bounds(P), x0 = sx(b.x0), x1 = sx(b.x1), y0 = sy(b.y1), y1 = sy(b.y0), ry = y0 - 30 < 24 ? Math.min(H - 24, y1 + 30) : y0 - 30; return { P, x0, x1, y0, y1, cx: sx(S.pin.x), cy: sy(S.pin.y), rx: clamp((x0 + x1) / 2, 24, W - 70), ry }; }
function drawGizmo() {
  const g = gizmoGeo(); octx.lineJoin = 'round'; linePath(octx, g.P); octx.strokeStyle = 'rgba(255,254,250,.85)'; octx.lineWidth = 5; octx.stroke(); octx.strokeStyle = INK; octx.lineWidth = 2; octx.setLineDash([7, 6]); octx.stroke();
  octx.globalAlpha = 0.45; octx.lineWidth = 1; octx.setLineDash([3, 4]); octx.strokeRect(g.x0 - 8, g.y0 - 8, g.x1 - g.x0 + 16, g.y1 - g.y0 + 16); octx.setLineDash([]); octx.globalAlpha = 1;
  const knob = (x, y) => { octx.beginPath(); octx.arc(x, y, 14, 0, 7); octx.fillStyle = '#FFFEFA'; octx.fill(); octx.strokeStyle = INK; octx.lineWidth = 1.5; octx.stroke(); octx.beginPath(); };
  knob(g.rx, g.ry); octx.arc(g.rx, g.ry, 6, 0.6, 5.4); octx.stroke(); octx.beginPath(); octx.moveTo(g.rx + 7, g.ry - 8); octx.lineTo(g.rx + 5, g.ry - 3); octx.lineTo(g.rx, g.ry - 5); octx.stroke();
  knob(g.cx, g.cy); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { octx.moveTo(g.cx, g.cy); octx.lineTo(g.cx + a * 8, g.cy + b * 8); } octx.stroke();
}
function setPin(p, quiet) { S.pin = p; if (!quiet) changed(); syncControls(); dirty(); }

/* ================================================================== Aanwijzer op de kaart */
let picking = false, viaDirty = false; const pts = new Map(); let drag = null, pinch = null;
const spin = $('spin'), local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - spin.offsetLeft, e.clientY - r.top - spin.offsetTop]; };
const snapAt = (px, py) => { const x = wx(px), y = wy(py), s = E.snap(net, x, y, S.prefs, Math.min(1500, S.km * 400), 260); if (s) s.click = [x, y]; return s; };
over.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button > 1) return; stopIntro(); stage.focus({ preventScroll: true }); over.setPointerCapture(e.pointerId); if (run) lookAround(); const p = local(e); pts.set(e.pointerId, p); fly = null;
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; drag = null; return; }
  drag = { kind: 'pan', p0: p, last: p, moved: false };
  if (gizmo && S.pin && !picking) { const g = gizmoGeo(); if (Math.hypot(p[0] - g.rx, p[1] - g.ry) < 24) drag = { ...drag, kind: 'rot', a0: Math.atan2(p[1] - g.cy, p[0] - g.cx), r0: S.pin.rot }; else if ((p[0] > g.x0 - 8 && p[0] < g.x1 + 8 && p[1] > g.y0 - 8 && p[1] < g.y1 + 8) || Math.hypot(p[0] - g.cx, p[1] - g.cy) < 26) drag = { ...drag, kind: 'move', c0: [S.pin.x, S.pin.y] }; }
  cursor(p);
});
function cursor(p) { let c = picking ? 'pick' : ''; if (drag && drag.kind === 'pan' && drag.moved) c = 'drag'; else if (gizmo && S.pin && !picking) { const g = gizmoGeo(); if (Math.hypot(p[0] - g.rx, p[1] - g.ry) < 24) c = 'rot'; else if (p[0] > g.x0 - 8 && p[0] < g.x1 + 8 && p[1] > g.y0 - 8 && p[1] < g.y1 + 8) c = 'move'; } over.className = c; }
over.addEventListener('pointermove', e => {
  const p = local(e);
  if (!pts.has(e.pointerId)) { if (picking === 'via') { hover = viaAt(...p); $('modeTxt').textContent = viaText(p, hover); dirty(); } else if (picking) { hover = snapAt(...p); $('modeTxt').textContent = hover ? pickText(hover) : 'Hier is geen bereikbaar pad. Prik dichter bij een straat.'; dirty(); } cursor(p); return; }
  pts.set(e.pointerId, p);
  if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; view.x -= (m[0] - pinch.m[0]) / view.z; view.y += (m[1] - pinch.m[1]) / view.z; userMoved = true; zoomAt(m[0], m[1], d / (pinch.d || 1)); pinch = { d, m }; return; }
  if (!drag) return;
  if (!drag.moved && Math.hypot(p[0] - drag.p0[0], p[1] - drag.p0[1]) < 5) return; drag.moved = true;
  if (drag.kind === 'pan') { view.x -= (p[0] - drag.last[0]) / view.z; view.y += (p[1] - drag.last[1]) / view.z; userMoved = true; viewChanged(); }
  else if (drag.kind === 'move') setPin({ ...S.pin, x: drag.c0[0] + (p[0] - drag.p0[0]) / view.z, y: drag.c0[1] - (p[1] - drag.p0[1]) / view.z });
  else { const g = gizmoGeo(); let r = drag.r0 - (Math.atan2(p[1] - g.cy, p[0] - g.cx) - drag.a0); r = Math.atan2(Math.sin(r), Math.cos(r)); setPin({ ...S.pin, rot: r }); }
  drag.last = p; cursor(p); dirty();
});
const up = e => {
  const p = pts.get(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
  if (drag && e.type === 'pointerup' && !drag.moved && picking === 'via' && p) { const old = nearVia(p); if (old) dropVia(old); else { const v = viaAt(...p); if (v) addVia(v); else $('modeTxt').textContent = 'Hier is geen bereikbaar pad. Prik dichter bij een straat.'; } }
  else if (drag && e.type === 'pointerup' && !drag.moved && picking && p) { const s = snapAt(...p); if (s) { S.start = s; setPicking(false); changed(); syncControls(); say('Start gekozen. ' + pickText(s)); } else $('modeTxt').textContent = 'Hier is geen bereikbaar pad. Prik dichter bij een straat.'; }
  if (pts.size === 1) { const q = [...pts.values()][0]; drag = { kind: 'pan', p0: q, last: q, moved: true }; } else if (!pts.size) drag = null;
  if (p) cursor(p); dirty();
};
over.addEventListener('pointerup', up); over.addEventListener('pointercancel', up);
over.addEventListener('pointerleave', () => { hover = null; dirty(); });
stage.addEventListener('wheel', e => { if (e.target !== over) return; e.preventDefault(); stopIntro(); fly = null; userMoved = true; const p = local(e); zoomAt(p[0], p[1], Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 24 : 1), -240, 240) * (e.ctrlKey ? 0.008 : 0.0019))); }, { passive: false });
over.addEventListener('dblclick', e => { if (picking) return; const p = local(e); zoomAt(p[0], p[1], 1.7); });
/* Naamloos pad? Noem dan de dichtstbijzijnde straat met een naam. */
function nearStreet(x, y) { const m = map; if (!m.named) { m.named = []; for (const w of m.raw.ways) if (w.tags.name && CLASS[w.tags.highway] <= 3) for (const r of w.refs) if (r >= 0) m.named.push([net.X[r], net.Y[r], w.tags.name]); } let b = null, d = 200 * 200; for (const q of m.named) { const e = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (e < d) { d = e; b = q[2]; } } return b; }
const wayName = s => { const w = map.raw.ways[s.way]; if (w && w.tags.name) return w.tags.name; const n = nearStreet(s.x, s.y); return n ? 'Pad bij ' + n : 'Naamloos pad'; };
const pickText = s => 'Sluit aan op ' + wayName(s) + ', ' + mTxt(s.dist) + ' verderop.';
/* Tussenpunten: losse punten vallen op de dichtstbijzijnde bestaande knoop, een park biedt er meer om uit te kiezen. */
const MAXVIA = 5;
function viaAt(px, py) { const s = snapAt(px, py); if (!s) return null; const i = s.t < 0.5 ? s.a : s.b, w = map.raw.ways[s.way], park = findParks(map).find(q => E.insideRings(q.rings, net.X[i], net.Y[i])); return { name: !(w && w.tags.name) && park ? 'Punt in ' + park.name : wayName(s), nodes: [i], x: net.X[i], y: net.Y[i] }; }
const nearVia = p => S.via.find(v => !v.rings && Math.hypot(sx(v.x) - p[0], sy(v.y) - p[1]) < 18);
const viaText = (p, v) => nearVia(p) ? 'Klik om dit punt weg te halen.' : v ? 'Klik om langs ' + v.name + ' te lopen.' : 'Hier is geen bereikbaar pad. Prik dichter bij een straat.';
function viaChanged() { syncControls(); if (picking === 'via') { viaDirty = true; invalidate(); showMode(); } else changed(); dirty(); }
function addVia(v) { stopIntro(); if (S.via.some(q => q.name === v.name && !!q.rings === !!v.rings && q.nodes[0] === v.nodes[0])) return; if (S.via.length >= MAXVIA) { note('Je kunt hooguit ' + MAXVIA + ' tussenpunten kiezen. Haal er eerst een weg.'); return; } S.via = S.via.concat(v); say(v.name + ' toegevoegd.'); viaChanged(); }
function dropVia(v) { stopIntro(); S.via = S.via.filter(q => q !== v); say(v.name + ' weggehaald.'); viaChanged(); }
function setPicking(on) { const was = picking; picking = on; hover = null; $('pick').setAttribute('aria-pressed', on === 'start'); $('addVia').setAttribute('aria-pressed', on === 'via'); if (was === 'via' && on !== 'via' && viaDirty) { viaDirty = false; changed(); } showMode(); over.className = on ? 'pick' : ''; dirty(); }
function showMode() {
  const acts = $('modeActs'); acts.textContent = '';
  const b = (t, f) => { const x = document.createElement('button'); x.textContent = t; x.onclick = f; acts.append(x); };
  if (picking === 'start' && WEB) b('Mijn locatie', startHere);
  if (picking === 'via') { $('modeTxt').textContent = S.via.length ? 'Klik op nog een plek, of op een punt om het weg te halen.' : 'Klik op plekken waar je langs wilt lopen.'; b('Klaar', () => setPicking(false)); }
  else if (picking) { $('modeTxt').textContent = 'Klik op een straat of pad om je start te kiezen.'; b('Annuleren', () => setPicking(false)); }
  else if (gizmo) { $('modeTxt').textContent = 'Sleep de vorm, of draai hem met de ronde knop. De route rekent vanzelf opnieuw.'; b('Klaar', () => { gizmo = false; showMode(); dirty(); }); }
  $('mode').hidden = !(picking || gizmo);
}

/* ================================================================== Tekenvlak */
const pad = $('pad'), pctx = pad.getContext('2d'), PW = 320, PH = 200; let stroke = null, editing = false, grab = null;
function padScale() { const r = pad.getBoundingClientRect(), k = Math.min(3, window.devicePixelRatio || 1), w = Math.max(10, Math.round(r.width * k)), h = Math.max(10, Math.round(r.height * k)); if (pad.width !== w || pad.height !== h) { pad.width = w; pad.height = h; } const s = Math.min(w / PW, h / PH); return { s, ox: (w - PW * s) / 2, oy: (h - PH * s) / 2, k, r }; }
function toPad(e) { const { s, ox, oy, k, r } = padScale(); return [clamp(((e.clientX - r.left) * k - ox) / s, 2 - ox / s, PW - 2 + ox / s), clamp(((e.clientY - r.top) * k - oy) / s, 2, PH - 2)]; }
function flow(ctx, P) { ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length - 1; i++) ctx.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); const e = P[P.length - 1]; ctx.lineTo(e[0], e[1]); }
function handles(P) { // sleepbare punten: vereenvoudigde lijn, begin en eind altijd
  let eps = 3, out; do { const keep = new Set([0, P.length - 1]), st = [[0, P.length - 1]]; while (st.length) { const [a, b] = st.pop(); let m = 0, mi = -1; const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], L = Math.hypot(dx, dy); for (let i = a + 1; i < b; i++) { const d = L > 1e-6 ? Math.abs((P[i][0] - P[a][0]) * dy - (P[i][1] - P[a][1]) * dx) / L : Math.hypot(P[i][0] - P[a][0], P[i][1] - P[a][1]); if (d > m) { m = d; mi = i; } } if (m > eps) { keep.add(mi); st.push([a, mi], [mi, b]); } } out = [...keep].sort((a, b) => a - b); eps *= 1.4; } while (out.length > 22); return out;
}
const isLoopShape = P => Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.5;
function drawPad() {
  const { s, ox, oy } = padScale(); pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, pad.width, pad.height); pctx.setTransform(s, 0, 0, s, ox, oy); pctx.lineJoin = pctx.lineCap = 'round';
  const P = stroke || (S.shape && S.shape.pts); const u = 1 / Math.max(1, s / 2.2);
  if (!P || !P.length) { pctx.fillStyle = '#5B6567'; pctx.font = '13px "Segoe UI",system-ui,sans-serif'; pctx.textAlign = 'center'; pctx.fillText('Teken hier één doorlopende lijn', PW / 2, PH / 2 + 4); return; }
  if (S.mode === 'loop' && !isLoopShape(P) && P.length > 2) { pctx.beginPath(); pctx.moveTo(...P[P.length - 1]); pctx.lineTo(...P[0]); pctx.setLineDash([5, 5]); pctx.lineWidth = 2 * u; pctx.strokeStyle = '#7A8385'; pctx.stroke(); pctx.setLineDash([]); }
  if (P.length > 1) { flow(pctx, P); pctx.strokeStyle = INK; pctx.lineWidth = 3.6 * u; pctx.stroke(); }
  pctx.beginPath(); pctx.arc(P[0][0], P[0][1], 4.6 * u, 0, 7); pctx.fillStyle = RED; pctx.fill();
  if (editing && !stroke) for (const i of S.shape.h) { pctx.beginPath(); pctx.arc(P[i][0], P[i][1], 5 * u, 0, 7); pctx.fillStyle = grab && grab.i === i ? RED : '#FFFEFA'; pctx.fill(); pctx.strokeStyle = INK; pctx.lineWidth = 1.6 * u; pctx.stroke(); }
}
const padMsg = t => { $('padMsg').textContent = t || ''; $('padMsg').hidden = !t; };
pad.addEventListener('pointerdown', e => {
  if (stroke || grab || (e.pointerType === 'mouse' && e.button)) return; stopIntro(); e.preventDefault(); pad.setPointerCapture(e.pointerId); padMsg(''); const p = toPad(e);
  if (editing && S.shape) { const { s, k } = padScale(); let b = -1, bd = 22 * k / s; for (const i of S.shape.h) { const d = Math.hypot(S.shape.pts[i][0] - p[0], S.shape.pts[i][1] - p[1]); if (d < bd) { bd = d; b = i; } } if (b >= 0) { grab = { id: e.pointerId, i: b, from: S.shape.pts.map(q => q.slice()), h: S.shape.h, p, prev: S.shape, moved: false }; drawPad(); } return; }
  stroke = [p]; stroke.id = e.pointerId; drawPad();
});
pad.addEventListener('pointermove', e => {
  if (stroke && stroke.id === e.pointerId) { const L = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const q of L.length ? L : [e]) { const p = toPad(q), l = stroke[stroke.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.8) stroke.push(p); } drawPad(); }
  else if (grab && grab.id === e.pointerId) {
    const q = toPad(e), dx = q[0] - grab.p[0], dy = q[1] - grab.p[1], n = grab.from.length, loop = isLoopShape(grab.from), k = grab.h.indexOf(grab.i), P = grab.from.map(a => a.slice()); if (Math.hypot(dx, dy) > 1) grab.moved = true;
    const bend = (a, b, flip) => { if (a === b) return; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) { const w = Math.abs(i - a) / Math.abs(b - a); P[i][0] = grab.from[i][0] + dx * w; P[i][1] = grab.from[i][1] + dy * w; } };
    if (k > 0) bend(grab.h[k - 1], grab.i); if (k < grab.h.length - 1) bend(grab.h[k + 1], grab.i);
    if (loop && (grab.i === 0 || grab.i === n - 1)) { bend(grab.h[grab.h.length - 2], n - 1); bend(grab.h[1], 0); }
    S.shape = { id: 'schets', name: 'Schets', pts: P, h: grab.h }; drawPad();
  }
});
const padUp = e => {
  if (grab && grab.id === e.pointerId) { const g = grab, sh = S.shape; grab = null; S.shape = g.prev; if (g.moved && e.type === 'pointerup') setShape({ id: 'schets', name: 'Schets', pts: sh.pts }); drawPad(); return; }
  if (!stroke || stroke.id !== e.pointerId) return; const P = stroke; stroke = null;
  if (e.type === 'pointercancel') { drawPad(); return; }
  const b = bounds(P), L = E.polyLen(P);
  if (L < 45 || Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 24) { padMsg(L < 4 ? 'Een stip is geen route. Teken een doorlopende lijn.' : 'Deze lijn is te kort. Teken hem wat groter.'); drawPad(); return; }
  setShape({ id: 'schets', name: 'Schets', pts: P.map(p => [p[0], p[1]]) }); if (document.body.classList.contains('big')) setBig(false);
};
pad.addEventListener('pointerup', padUp); pad.addEventListener('pointercancel', padUp);
function setShape(sh, keepHist) {
  if (sh && sh.text && sh.loop !== (S.mode === 'loop')) { sh = textShape(sh.text); if (keepHist) S.hist[S.hi] = sh; }
  if (sh && !sh.h) sh.h = handles(sh.pts); S.shape = sh;
  if (!keepHist) { S.hist = S.hist.slice(0, S.hi + 1); S.hist.push(sh); if (S.hist.length > 60) S.hist.shift(); S.hi = S.hist.length - 1; }
  padMsg(''); drawPad(); syncControls(); if (sh) changed(true); else { invalidate(); clearResults(); note('Teken een vorm of kies een voorbeeld.'); }
}
const travel = d => { const i = S.hi + d; if (i < 0 || i >= S.hist.length) return; stopIntro(); S.hi = i; setShape(S.hist[i], true); };
const onPad = (P, w = PW, h = PH) => { const b = bounds(P), k = Math.min((w - 30) / Math.max(1, b.x1 - b.x0), (h - 26) / Math.max(1, b.y1 - b.y0)); return P.map(p => [w / 2 + (p[0] - (b.x0 + b.x1) / 2) * k, h / 2 + (p[1] - (b.y0 + b.y1) / 2) * k]); };
const example = id => { const q = RouteShapes.find(s => s.id === id); return { id, name: q.name, pts: onPad(q.pts) }; };
/* Letters en cijfers volgen de soort route: een gesloten omtrek voor een rondje, één streek voor A naar B. */
function textShape(t) { const loop = S.mode === 'loop', g = RouteShapes.text(t, loop); return g && { id: 'tekst', name: g.name, text: g.text, loop, need: textKm(g.pts), pts: onPad(g.pts) }; }
const textKm = P => Math.max(2.5, Math.ceil(E.polyLen(P) * 5.5 * 1.16 / 500) / 2); // vanaf hier is een teken zo'n 550 m hoog
function setBig(on) { document.body.classList.toggle('big', on); $('large').setAttribute('aria-pressed', on); $('large').setAttribute('aria-label', on ? 'Klein tekenen' : 'Groot tekenen'); requestAnimationFrame(drawPad); }

/* ================================================================== Rekenwerk aansturen */
const RUNNER = `
let net=null,cache=new Map(),cur=-1;const now=()=>performance.now();
onmessage=e=>{const m=e.data;if(m.type==='map'){net=m.net;cache=new Map();cur=-1;}else if(m.type==='stop')cur=-1;else if(m.type==='search'){cur=m.id;run(m.id,m.job);}};
async function run(id,job){try{const it=job.surprise?RouteEngine.surprise(net,job,job.surprise,cache):RouteEngine.search(net,job,cache);let last=now();for(;;){const s=it.next();if(s.done)break;postMessage(Object.assign({id},s.value));if(now()-last>20){await new Promise(r=>setTimeout(r,0));last=now();if(cur!==id)return;}}}catch(err){postMessage({id,type:'fail',code:'error',detail:String(err&&err.message||err)});}}`;
let worker = null, localRun = 0, useLocal = false;
function startWorker() {
  if (worker) { worker.terminate(); worker = null; } if (useLocal) return;
  try {
    const url = URL.createObjectURL(new Blob([$('engine').textContent, RUNNER], { type: 'text/javascript' })); worker = new Worker(url);
    worker.onmessage = e => onEngine(e.data); worker.onerror = e => { e.preventDefault(); fallback(); };
    worker.postMessage({ type: 'map', net }); setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch (err) { fallback(); }
}
function fallback() { useLocal = true; if (worker) worker.terminate(); worker = null; if (S.status === 'searching' && S.job) runLocal(S.rev, S.job); }
const localCache = { net: null, map: new Map() };
function runLocal(id, job) { // werkt ook als de browser workers blokkeert
  const token = ++localRun; if (localCache.net !== net) { localCache.net = net; localCache.map = new Map(); } const it = job.surprise ? E.surprise(net, job, job.surprise, localCache.map) : E.search(net, job, localCache.map);
  const go = () => { if (token !== localRun) return; const t = performance.now(); try { do { const s = it.next(); if (s.done) return; onEngine({ id, ...s.value }); } while (performance.now() - t < 14 && token === localRun); } catch (err) { onEngine({ id, type: 'fail', code: 'error' }); return; } setTimeout(go, 4); }; go();
}
let timer = 0;
/* Elke wijziging maakt de oude uitkomst meteen ongeldig; na een korte pauze start één nieuwe berekening. */
function invalidate() { S.rev++; clearTimeout(timer); if (worker) worker.postMessage({ type: 'stop' }); localRun++; probes = []; S.status = 'stale'; endPlay(); reveal = null; note(null); showWork(); renderSheet(); dirty(); }
function changed(fresh) { stopIntro(); invalidate(); if (fresh) S.fresh = true; if (picking === 'via') viaDirty = true; else if (S.shape) timer = setTimeout(search, 550); }
function clearResults() { S.results = []; S.sel = 0; S.status = 'empty'; endPlay(); renderSheet(); showWork(); dirty(); }
const PLAIN = ['cirkel', 'driehoek', 'vierkant', 'pijl', 'vink'], recent = [];
/* Verras me: een wisselende groep vormen strijdt om jouw plek en afstand. */
function surprise() {
  const pool = RouteShapes.filter(s => !PLAIN.includes(s.id) && !recent.includes(s.id)); for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  search(true, pool.slice(0, 12).map(s => ({ id: s.id, name: s.name, points: onPad(s.pts) })));
}
function search(explicit, guess) {
  if (picking === 'via') { viaDirty = false; setPicking(false); }
  clearTimeout(timer); if (!S.shape && !guess) { note('Teken eerst een vorm of kies een voorbeeld.'); return; } stopIntro(); invalidate();
  const sh = guess ? guess[0] : S.shape, job = { points: guess ? sh.points : sh.pts, surprise: guess || undefined, closed: S.mode === 'loop', target: Math.round(S.km * 1000), balance: S.balance, prefs: { ...S.prefs }, pin: S.pin ? { ...S.pin } : null, zone: S.zone && !S.pin && !S.start && !S.via.length ? { ...S.zone, r: Math.max(1300, S.km * 200 + 700) } : null, freeRotation: S.free, maxMs: 6500,
    start: S.start ? { a: S.start.a, b: S.start.b, t: S.start.t, x: S.start.x, y: S.start.y, lat: S.start.lat, lon: S.start.lon } : null, name: sh.name, shapeId: sh.id, text: sh.text, need: sh.need,
    via: S.via.map(v => ({ name: v.name, nodes: v.nodes, rings: v.rings, wish: v.wish })) };
  S.job = job; S.status = 'searching'; S.stats = { probed: 0, routed: 0 }; S.trying = guess ? sh.name : null; S.tryStep = 0; S.first = false; userMoved = false; S.jobSk = E.prepareSketch(job.points, job.closed); say('Zoeken gestart.');
  if ((explicit === true || S.fresh) && !S.pin && !S.start && !picking) fitTo(cityBox(), true); S.fresh = false;
  renderSheet(); showWork(); if (worker) worker.postMessage({ type: 'search', id: S.rev, job }); else runLocal(S.rev, job);
}
function onEngine(m) {
  if (m.id !== S.rev || S.status !== 'searching') return; // alleen de laatste opdracht telt
  if (m.probed !== undefined) S.stats = { probed: m.probed, routed: m.routed, phase: m.phase || S.stats.phase };
  if (m.type === 'try') { const g = S.job.surprise.find(q => q.id === m.shape); S.jobSk = E.prepareSketch(g.points, S.job.closed); S.trying = g.name; probes = []; }
  if (m.step) S.tryStep = m.step;
  if (m.type === 'pick') { const g = S.job.surprise.find(q => q.id === m.shape), ex = example(g.id); ex.h = handles(ex.pts); S.shape = ex; S.hist = S.hist.slice(0, S.hi + 1); S.hist.push(ex); S.hi = S.hist.length - 1; S.job = { ...S.job, surprise: undefined, points: ex.pts, name: ex.name, shapeId: ex.id, wasSurprise: true }; S.jobSk = E.prepareSketch(ex.pts, S.job.closed); S.trying = null; recent.push(ex.id); if (recent.length > 24) recent.shift(); editing = false; drawPad(); syncControls(); }
  if (m.probe && !calm.matches) { const sk = S.jobSk; probes.push({ t: performance.now(), P: E.placeSketch(sk, m.probe).filter((_, i) => i % 3 === 0) }); if (probes.length > 26) probes.shift(); }
  if (m.type === 'best') { if (!E.validateRoute(net, m.best, S.job.prefs).ok) return; S.results = [dress(m.best, S.job)]; S.sel = 0; S.first = true; renderSheet(); }
  else if (m.type === 'done') { const R = m.results.filter(r => E.validateRoute(net, r, S.job.prefs).ok); if (!R.length) return fail('noroute'); finish(R, m.tooBig, 'done'); }
  else if (m.type === 'fail') return fail(m.code, m.need);
  showWork(); dirty();
}
function finish(R, tooBig, status) {
  S.results = R.map(r => dress(r, S.job)); S.labels = status === 'stopped' ? ['Beste tot nu toe'] : E.labels(R, S.job.target); S.sel = 0; S.status = status; S.tooBig = tooBig; renderSheet(); showWork(); showResult(true); advise(); const r = cur(); say(r.job.name + ' gevonden, ' + kmTxt(r.length) + ' kilometer, vormscore ' + r.score + '.');
}
function stop() { if (S.status !== 'searching') { invalidate(); S.status = S.results.length ? 'stale' : 'empty'; renderSheet(); showWork(); return; } if (worker) worker.postMessage({ type: 'stop' }); localRun++; probes = [];
  if (S.first && cur()) finish([cur()], false, 'stopped'); else { clearResults(); note('Gestopt voordat er een geldige route was.', [['Zoek opnieuw', () => search(true)]]); } }
function showResult(animate) { const r = cur(); if (!r) return; const all = bounds(r.xy.concat(r.sketch)), p = pads(), inView = sx(all.x0) > 0 && sx(all.x1) < W && sy(all.y1) > 0 && sy(all.y0) < H - p.b * 0.6; if (!userMoved && !picking && !(gizmo && inView)) fitTo(all, true); if (animate && !calm.matches) reveal = { t0: performance.now() + (userMoved || gizmo ? 0 : 350), ms: 2300 }; dirty(); }
const noVia = ['Zoek zonder tussenpunten', () => { S.via = []; syncControls(); search(true); }];
function fail(code, need) {
  clearResults(); const A = [], longer = Math.min(20, Math.round(S.km * 15) / 10), far = code === 'far' ? Math.ceil(need / 500) / 2 : 0;
  if (far && far <= 20) A.push(['Zet de afstand op ' + nl(far, 1) + ' km', () => setKm(far, true)]);
  if (S.via.length) A.push(noVia);
  if (S.start && !far) A.push(['Zoek zonder startpunt', () => { S.start = null; syncControls(); search(true); }]);
  if (S.pin) A.push(['Laat de app een plek zoeken', () => { S.pin = null; gizmo = false; showMode(); syncControls(); search(true); }]);
  if (S.prefs.footOnly) A.push(['Zet ‘Alleen voetpaden’ uit', () => { S.prefs.footOnly = false; syncControls(); search(true); }]);
  if (!A.length && longer > S.km) A.push(['Probeer ' + nl(longer, 1) + ' km', () => setKm(longer, true)]);
  const T = { start: 'Je startpunt ligt met deze voorkeuren niet meer op een toegestaan pad.', outside: 'De vorm valt hier buiten de kaart. Sleep hem terug of kies een kortere afstand.', far: 'Deze punten liggen te ver uit elkaar voor ' + nl(S.km, 1) + ' km.' + (far <= 20 ? ' Reken op ongeveer ' + nl(far, 1) + ' km.' : ' Zelfs 20 km is te weinig.'), via: 'Met deze voorkeuren zijn niet al je punten over één aaneengesloten net bereikbaar.', vianofit: 'Er past geen aaneengesloten route bij de vorm die al je punten aandoet.', startnofit: 'Vanaf dit startpunt past geen aaneengesloten route bij de vorm.', sketch: 'Deze schets is te klein om te gebruiken.', error: 'De berekening liep vast. Probeer het opnieuw.' };
  note(T[code] || 'Er is geen aaneengesloten route gevonden die bij deze vorm past.', A); say($('noteTxt').textContent);
}
/* Eerlijk melden wat er mis is; instellingen veranderen alleen na een klik. */
function advise() {
  const r = cur(); if (!r || (S.status !== 'done' && S.status !== 'stopped')) return; const rel = r.length / r.job.target - 1, T = [], A = [];
  if (r.job.wasSurprise) { T.push('Verrassing: ' + r.job.name + ' past hier het best.'); A.push(['Nog een verrassing', surprise]); }
  if (Math.abs(rel) > 0.1) { T.push('Deze route is ' + nl(Math.abs(rel) * 100, 0) + '% ' + (rel > 0 ? 'langer' : 'korter') + ' dan gevraagd (' + (rel > 0 ? '+' : '−') + nl(Math.abs(r.length - r.job.target) / 1000, 2) + ' km).' + (S.tooBig ? ' Op de gevraagde afstand past de vorm niet binnen de kaart.' : '')); if (S.balance > 0.1) A.push(['Geef afstand voorrang', () => { S.balance = 0; syncControls(); search(); }]); }
  if (r.job.zone && map.area) { const d = Math.hypot(r.pl.x - r.job.zone.x, r.pl.y - r.job.zone.y); if (d > r.job.zone.r + 900) T.push('Deze plek ligt ' + nl(d / 1000, 1) + ' km van ' + map.area.name + '. Dichterbij past de vorm slechter.'); }
  if (r.lead > 60) T.push('Aanloop van je start naar de vorm: ' + mTxt(r.lead) + (r.closed ? ', heen en terug' : '') + '. Die telt niet mee in de vormscore.');
  if (r.job.via && r.inPark) { const miss = r.job.via.filter((v, i) => v.rings && r.inPark[i] < Math.min(150, v.wish * 0.5)); if (miss.length) T.push('De route raakt ' + miss.map(v => v.name).join(' en ') + ' maar kort.'); }
  const small = r.job.need && r.job.target < r.job.need * 900 && r.job.need <= 20; if (small) { T.push('De tekens worden klein. Vanaf ongeveer ' + nl(r.job.need, 1) + ' km zijn ze beter leesbaar.'); A.push(['Probeer ' + nl(r.job.need, 1) + ' km', () => setKm(r.job.need, true)]); }
  if (r.score < 65) {
    T.push(r.score < 45 ? 'De vorm lukt hier slecht.' : 'De vorm komt maar matig uit.');
    if (r.job.start) A.push(['Zoek zonder startpunt', () => { S.start = null; syncControls(); search(true); }]);
    if (!r.job.prefs.bike && !r.job.prefs.footOnly && net.has.bike) A.push(['Neem fietspaden mee', () => { S.prefs.bike = S.bikeSet = true; syncControls(); search(true); }]);
    if (r.job.pin) A.push(['Laat de app een plek zoeken', () => { S.pin = null; gizmo = false; showMode(); syncControls(); search(true); }]);
    if (r.job.via && r.job.via.length) A.push(noVia);
    if (r.job.prefs.footOnly) A.push(['Zet ‘Alleen voetpaden’ uit', () => { S.prefs.footOnly = false; syncControls(); search(true); }]);
    if (!small && !r.job.start && !r.job.pin && !r.job.prefs.footOnly && S.km < 14) { const k = Math.min(20, Math.max(S.km + 1.5, Math.round(S.km * 15) / 10)); T.push('Met meer kilometers passen details beter in het stratennet.'); A.push(['Probeer ' + nl(k, 1) + ' km', () => setKm(k, true)]); }
  }
  note(T.length ? T.join(' ') : null, A);
}
function note(t, acts) { $('note').hidden = !t; $('noteTxt').textContent = t || ''; const a = $('noteActs'); a.textContent = ''; for (const [l, f] of acts || []) { const b = document.createElement('button'); b.textContent = l; b.onclick = f; a.append(b); } }
function showWork() {
  const on = S.status === 'searching'; $('work').hidden = !on; $('stop').hidden = !on; $('surprise').hidden = on; $('go').textContent = on ? 'Opnieuw' : 'Zoek route'; if (!on) return; const q = S.stats;
  if (S.trying) { $('workTxt').textContent = 'Past hier een ' + S.trying.toLocaleLowerCase('nl-NL') + '?'; $('work').lastElementChild.style.setProperty('--p', clamp(S.tryStep || 0, 0.03, 0.98)); return; }
  $('workTxt').textContent = nl(q.probed, 0) + ' plekken gepeild, ' + nl(q.routed, 0) + ' routes doorgerekend'; $('work').lastElementChild.style.setProperty('--p', clamp(q.phase === 'verfijnen' ? 0.3 + (q.routed - 50) / 260 : q.routed / 190, 0.03, 0.98));
}

/* ================================================================== Uitslag */
function thumb(P, cls) { const b = bounds(P), k = 1; const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'), w = Math.max(b.x1 - b.x0, 1), h = Math.max(b.y1 - b.y0, 1), f = 88 / Math.max(w, h * 1.4) * k; s.setAttribute('viewBox', (-w * f / 2 - 4) + ' ' + (-h * f / 2 - 4) + ' ' + (w * f + 8) + ' ' + (h * f + 8)); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'M' + P.map(q => ((q[0] - (b.x0 + b.x1) / 2) * f).toFixed(1) + ' ' + (((b.y0 + b.y1) / 2 - q[1]) * f).toFixed(1)).join('L')); s.append(p); return s; }
const ready = () => (S.status === 'done' || S.status === 'stopped') && !!cur();
function renderSheet() {
  const r = cur(), sh = $('sheet'); sh.hidden = !r; $('alts').hidden = true; if (!r) return; const old = outdated(), busy = S.status === 'searching' && !old; sh.classList.toggle('old', old);
  $('title').textContent = r.job.name + (old ? ', verouderd' : busy ? ', beste tot nu toe' : S.labels && S.labels[S.sel] ? ', ' + S.labels[S.sel].toLocaleLowerCase('nl-NL') : '');
  $('km').textContent = kmTxt(r.length); const u = document.createElement('span'); u.textContent = 'km'; $('km').append(u);
  $('ask').textContent = nl(r.job.target / 1000, 1) + ' km'; $('score').textContent = r.score + ' / 100'; $('rep').textContent = mTxt(r.repeat); $('green').textContent = r.green >= 1000 ? kmTxt(r.green) + ' km' : mTxt(r.green || 0); document.querySelectorAll('.gr').forEach(e => { e.hidden = !net.green; }); renderVia();
  const alts = $('alts'); alts.textContent = '';
  if (S.results.length > 1 && !busy) { alts.hidden = false; S.results.forEach((q, i) => { const b = document.createElement('button'); b.setAttribute('aria-pressed', i === S.sel); const l = document.createElement('b'), t = document.createElement('span'); l.textContent = S.labels[i]; t.className = 'num sub'; t.textContent = kmTxt(q.length) + ' km, vorm ' + q.score; const u = document.createElement('span'); u.className = 'num sub d3'; u.textContent = mTxt(q.repeat) + ' dubbel'; b.append(thumb(q.xy), l, t, u); b.setAttribute('aria-label', S.labels[i] + ': ' + kmTxt(q.length) + ' kilometer, vormscore ' + q.score + ', ' + mTxt(q.repeat) + ' dubbel'); b.disabled = old; b.onclick = () => { stopIntro(); endPlay(); S.sel = i; userMoved = false; renderSheet(); showResult(true); advise(); }; alts.append(b); }); }
  const ok = ready(); $('gpx').disabled = !ok; $('poster').disabled = !ok; $('play').disabled = !ok; $('run').disabled = !ok; $('save').disabled = !ok; const kept = ok && !!findSaved(r); $('save').setAttribute('aria-pressed', kept); $('saveTxt').textContent = kept ? 'Bewaard' : 'Bewaar route'; $('compare').disabled = !r; $('gpx').title = ok ? '' : 'Beschikbaar zodra de route klaar is';
}

/* Vergelijken: alleen zolang de toets of knop is ingedrukt */
function compare(on) { on = on && !!cur(); if (on === comparing) return; comparing = on; if (on) { stopIntro(); if (reveal) reveal = null; } $('compare').classList.toggle('on', on); $('compare').setAttribute('aria-pressed', on); dirty(); }
{ const c = $('compare'); c.addEventListener('pointerdown', e => { if (e.button) return; try { c.setPointerCapture(e.pointerId); } catch (_) {} compare(true); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) c.addEventListener(t, () => compare(false)); c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(true); } }); c.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(false); } }); c.addEventListener('blur', () => compare(false)); }
addEventListener('blur', () => compare(false)); document.addEventListener('visibilitychange', () => { if (document.hidden) compare(false); });
const interactive = t => t && t.closest && t.closest('input,textarea,select,button,summary,a,label,[contenteditable],dialog');
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (document.body.classList.contains('big')) setBig(false); else if (picking) setPicking(false); else if (gizmo) { gizmo = false; showMode(); dirty(); } return; }
  const inText = e.target.closest && e.target.closest('input[type=text]');
  if ((e.ctrlKey || e.metaKey) && !inText) { const k = e.key.toLowerCase(); if (k === 'z' && !e.shiftKey) { e.preventDefault(); travel(-1); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); travel(1); } return; }
  if (e.altKey || e.ctrlKey || e.metaKey || interactive(e.target) || document.querySelector('dialog[open]')) return;
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat) compare(true); return; }
  const d = 90 / view.z, K = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
  if (K) { e.preventDefault(); stopIntro(); fly = null; userMoved = true; if (gizmo && S.pin && e.shiftKey) setPin({ ...S.pin, x: S.pin.x + K[0] / 3, y: S.pin.y + K[1] / 3 }); else { view.x += K[0]; view.y += K[1]; viewChanged(); } }
  else if (e.key === '+' || e.key === '=') { stopIntro(); userMoved = true; zoomAt(W / 2, H / 2, 1.35); } else if (e.key === '-') { stopIntro(); userMoved = true; zoomAt(W / 2, H / 2, 1 / 1.35); } else if (e.key === 'c' || e.key === 'C') $('center').click();
});
addEventListener('keyup', e => { if (e.key === ' ' && comparing) { e.preventDefault(); compare(false); } });
// Na een muisklik gaat de focus terug naar de kaart, zodat de spatiebalk weer vergelijkt
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button,input[type=range],input[type=checkbox],summary,label'); if (b && e.detail > 0 && !document.querySelector('dialog[open]')) setTimeout(() => { const a = document.activeElement; if (!document.querySelector('dialog[open]') && (!a || !a.matches('input[type=text]'))) stage.focus({ preventScroll: true }); }, 0); });

/* Afspelen */
function togglePlay() { const r = cur(); if (!ready()) return; stopIntro(); reveal = null; if (!play) play = { d: 0, t: performance.now(), v: r.length / clamp(r.length / 260, 14, 40), paused: false }; else { play.paused = !play.paused; play.t = performance.now(); } playIcon(); dirty(); }
function playIcon() { $('playI').setAttribute('d', play && !play.paused ? 'M7 4v12M13 4v12' : 'M6 4l10 6-10 6z'); $('play').setAttribute('aria-label', !play ? 'Speel route af' : play.paused ? 'Hervat afspelen' : 'Pauzeer afspelen'); if (!play) $('playTxt').textContent = 'Speel af'; }
function endPlay() { if (play) { play = null; } playIcon(); dirty(); }
function stopIntro() { if (intro) { intro = false; reveal = null; dirty(); } }

/* ================================================================== Export */
const save = async (blob, name) => { if (window.routeArtSave) return window.routeArtSave(blob, name);
  if (WEB && navigator.maxTouchPoints > 1 && navigator.canShare) { try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return true; } } catch (e) { if (e && e.name === 'AbortError') return true; } } const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); return true; };
const noSave = () => note('Bewaren is hier niet gelukt. In het bestand RouteArt.html werkt downloaden wel.');
const place = () => map.area ? map.area.name : map.embedded || (net.latC > 53.15 && net.latC < 53.27 && net.lonC > 6.45 && net.lonC < 6.7) ? 'Groningen' : 'Kaart';
const plainName = t => t.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '') || 'Route';
const fileName = (r, ext) => 'RouteArt-' + plainName(place()) + '-' + plainName(r.job.name) + '-' + (r.length / 1000).toFixed(2) + 'km.' + ext;
function gpx() {
  const r = cur(); if (!ready()) return null; const v = E.validateRoute(net, r, r.job.prefs);
  if (v.ok && !E.passes(r.nodes, r.job.via)) { v.ok = false; v.reason = 'niet alle tussenpunten zitten erin.'; }
  if (!v.ok || Math.abs(v.length - r.length) > 0.5) { note('Export geblokkeerd: ' + (v.reason || 'de lengte klopt niet.') + ' Zoek de route opnieuw.'); return null; }
  return { name: fileName(r, 'gpx'), text: E.toGPX(net, r, 'RouteArt ' + place() + ' ' + r.job.name + ' ' + kmTxt(r.length) + ' km') };
}
$('gpx').onclick = async () => { stopIntro(); const g = gpx(); if (!g) return; if (!await save(new Blob([g.text], { type: 'application/gpx+xml;charset=utf-8' }), g.name)) return noSave(); note('GPX bewaard. De kaart is een momentopname' + (map.raw.date ? ' van ' + dateTxt(map.raw.date) : '') + '. Controleer onderweg of paden open zijn en let op werkzaamheden.', [['Sluiten', () => note(null)]]); };
$('poster').onclick = () => {
  const r = cur(); if (!ready()) return; const w = 900, h = 1200, mh = 985, k = 3, c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d'), b = bounds(r.xy), z = Math.min((w - 170) / (b.x1 - b.x0), (mh - 190) / (b.y1 - b.y0)), v = { z, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  drawMap(x, map, v, w, mh, k, true); world(x, v, w, mh, k); strokeRoute(x, r.path, z, 1, 1.25); x.setTransform(k, 0, 0, k, 0, 0); x.fillStyle = PAPER; x.fillRect(0, mh, w, h - mh); x.fillStyle = INK; x.fillRect(48, mh, w - 96, 1.5);
  const f = '"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,Arial,sans-serif'; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.font = '700 76px ' + f; x.fillText(r.job.name, 46, mh + 92); x.textAlign = 'right'; x.fillText(kmTxt(r.length) + ' km', w - 46, mh + 92);
  x.font = '500 21px ' + f; x.textAlign = 'left'; x.fillText(place() === 'Kaart' ? 'Hardlooproute' : 'Hardlooproute door ' + place(), 50, mh + 132); x.textAlign = 'right'; x.fillText('Vormscore ' + r.score + ' van 100', w - 50, mh + 132); x.font = '400 13px ' + f; x.fillStyle = '#5B6567'; x.textAlign = 'left'; x.fillText('© OpenStreetMap contributors, ODbL, openstreetmap.org/copyright', 50, h - 34); x.textAlign = 'right'; x.fillText('Gemaakt met RouteArt', w - 50, h - 34);
  c.toBlob(async q => { if (!q || !await save(q, fileName(r, 'png'))) noSave(); }, 'image/png');
};

/* ================================================================== Mijn routes: lokaal in deze browser */
const KEY = 'routeart.routes.v1', MAXSAVED = 300; let saved = [], canStore = true;
const isNum = v => typeof v === 'number' && Number.isFinite(v), str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
/* Alles uit opslag of een back-up wordt eerst nagekeken; wat niet klopt valt weg. */
function cleanSaved(o) {
  try {
    const q = o.route, sh = o.shape, ids = q.ids, pl = q.pl; if (!Array.isArray(ids) || ids.length < 2 || ids.length > 30000 || !ids.every(Number.isSafeInteger)) return null;
    if (![pl.lat, pl.lon, pl.rot, pl.scale, q.length, q.err].every(isNum) || !Array.isArray(sh.pts) || sh.pts.length < 2 || sh.pts.length > 5000 || !sh.pts.every(p => Array.isArray(p) && isNum(p[0]) && isNum(p[1]))) return null;
    const pr = o.prefs || {}, st = o.start, thumbP = (Array.isArray(o.thumb) ? o.thumb : []).filter(p => Array.isArray(p) && isNum(p[0]) && isNum(p[1])).slice(0, 200).map(p => [p[0], p[1]]);
    return { area: cleanArea(o.area) || undefined, id: str(o.id, 40) || newId(), name: str(o.name, 60) || 'Route', created: isNaN(new Date(o.created)) ? new Date().toISOString() : o.created, done: o.done === true, map: str(o.map, 40),
      shape: { id: str(sh.id, 20), name: str(sh.name, 40) || 'Schets', text: RouteShapes.clean(str(sh.text, 5)) || undefined, loop: !!sh.loop, need: isNum(sh.need) ? sh.need : undefined, pts: sh.pts.map(p => [p[0], p[1]]) },
      mode: o.mode === 'ab' ? 'ab' : 'loop', km: isNum(o.km) ? clamp(o.km, 1, 20) : 5, balance: isNum(o.balance) ? clamp(o.balance, 0, 1) : 0.6, free: !!o.free,
      prefs: { avoidRepeat: !!pr.avoidRepeat, avoidCrossings: !!pr.avoidCrossings, noSteps: !!pr.noSteps, footOnly: !!pr.footOnly, preferGreen: !!pr.preferGreen, bike: !!pr.bike },
      pin: o.pin && [o.pin.lat, o.pin.lon, o.pin.rot].every(isNum) ? { lat: o.pin.lat, lon: o.pin.lon, rot: o.pin.rot } : null,
      start: st && [st.t, st.a, st.b].every(isNum) ? { a: st.a, b: st.b, t: clamp(st.t, 0, 1) } : null,
      via: (Array.isArray(o.via) ? o.via : []).slice(0, MAXVIA).map(v => ({ name: str(v.name, 80), park: !!v.park, ids: (Array.isArray(v.ids) ? v.ids : []).filter(Number.isSafeInteger).slice(0, 20) })),
      route: { ids, pl: { lat: pl.lat, lon: pl.lon, rot: pl.rot, scale: pl.scale }, length: q.length, err: clamp(q.err, 0, 1), worst: isNum(q.worst) ? q.worst : 0, meters: isNum(q.meters) ? q.meters : 0, lead: isNum(q.lead) ? q.lead : 0, score: isNum(q.score) ? clamp(Math.round(q.score), 0, 100) : 0, inPark: Array.isArray(q.inPark) && q.inPark.every(isNum) ? q.inPark : undefined },
      run: o.run && [o.run.m, o.run.s, o.run.cover].every(isNum) ? { m: o.run.m, s: o.run.s, cover: clamp(o.run.cover, 0, 1), ...Object.fromEntries(['mv', 'still', 'filled', 'up', 'down', 'range', 'margin'].filter(k => isNum(o.run[k]) && o.run[k] >= 0).map(k => [k, o.run[k]])), splits: Array.isArray(o.run.splits) && o.run.splits.every(isNum) ? o.run.splits.slice(0, 60) : undefined, date: isNaN(new Date(o.run.date)) ? null : o.run.date } : undefined,
      thumb: thumbP.length > 1 ? thumbP : [[0, 0], [1, 1]] };
  } catch (_) { return null; }
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function loadSaved() {
  if (!canStore && saved.length) return; let t = null; try { t = localStorage.getItem(KEY); } catch (_) { canStore = false; return; }
  if (!t) { saved = []; return; }
  try { saved = JSON.parse(t).map(cleanSaved).filter(Boolean); } catch (_) { try { localStorage.setItem(KEY + '.beschadigd', t); } catch (e) {} saved = []; }
}
function storeSaved() { try { localStorage.setItem(KEY, JSON.stringify(saved)); canStore = true; } catch (_) { canStore = false; } countSaved(); return canStore; }
const countSaved = () => { $('mineN').textContent = saved.length ? saved.length : ''; $('mine').setAttribute('aria-label', 'Mijn routes, ' + saved.length + ' bewaard'); };
const osmIds = r => r.nodes.map(i => i === net.n ? 0 : net.ids[i]); // 0 = het geprikte startpunt
function findSaved(r) { const k = osmIds(r), n = k.length; return saved.find(q => q.route.ids.length === n && q.route.ids.every((v, i) => v === k[i])); }
const toLL = p => ({ lat: net.latC + p.y / net.ky, lon: net.lonC + p.x / net.kx });
function makeRec(r, name) {
  const j = r.job, step = Math.max(1, Math.ceil(r.xy.length / 110));
  return cleanSaved({ area: map.area, id: newId(), name, created: new Date().toISOString(), done: false, map: map.raw.date || '', shape: { id: j.shapeId, name: j.name, text: j.text, loop: j.closed, need: j.need, pts: j.points.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]) },
    mode: j.closed ? 'loop' : 'ab', km: j.target / 1000, balance: j.balance, free: j.freeRotation, prefs: j.prefs, pin: j.pin ? { ...toLL(j.pin), rot: j.pin.rot } : null, start: j.start ? { a: net.ids[j.start.a], b: net.ids[j.start.b], t: j.start.t } : null,
    via: (j.via || []).map(v => ({ name: v.name, park: !!v.rings, ids: v.rings ? [] : v.nodes.map(i => net.ids[i]) })),
    route: { ids: osmIds(r), pl: { ...toLL(r.pl), rot: r.pl.rot, scale: r.pl.scale }, length: r.length, err: r.err, worst: r.worst, meters: r.meters, lead: r.lead || 0, score: r.score, inPark: r.inPark },
    thumb: r.xy.filter((_, i) => i % step === 0 || i === r.xy.length - 1).map(p => [Math.round(p[0]), Math.round(p[1])]) });
}
const freeName = r => { const nm = r.job.name + ' ' + kmTxt(r.length) + ' km'; let name = nm; for (let i = 2; saved.some(q => q.name === name); i++) name = nm + ' (' + i + ')'; return name; };
function saveRoute() {
  const r = cur(); if (!ready()) return; stopIntro(); loadSaved(); if (findSaved(r)) { renderSheet(); openSavedList(); return; } if (saved.length >= MAXSAVED) { note('Je hebt al ' + MAXSAVED + ' routes bewaard. Verwijder er eerst een.'); return; }
  const rec = makeRec(r, freeName(r));
  if (!rec) { note('Deze route kon niet worden bewaard.'); return; }
  saved.unshift(rec); const ok = storeSaved(); renderSheet();
  note(ok ? 'Bewaard als ‘' + rec.name + '’.' : 'Deze browser staat opslaan niet toe. De route blijft alleen staan tot je dit venster sluit. Bewaar een back-up of download de GPX.', [['Naam wijzigen', () => { note(null); openSavedList(rec.id); }], ['Mijn routes', () => { note(null); openSavedList(); }]]); say('Route bewaard.');
}
/* Een bewaarde route wordt opnieuw nagelopen op de huidige kaart; getallen komen weer uit de geometrie. */
function openSaved(rec, then) {
  const want = rec.area || (map.area ? HOME : null); if (WEB && want && !(rec.area ? sameArea(map.area, rec.area) : map.embedded)) { openArea(want, { quiet: true, then: () => openSaved(rec, then) }); return; } S.zone = null;
  if (!map.idIndex) { map.idIndex = new Map(); map.raw.ids.forEach((v, i) => map.idIndex.set(v, i)); } const ix = map.idIndex; stopIntro(); viaDirty = false; if (picking) setPicking(false); gizmo = false; invalidate(); clearResults(); showMode();
  roomy(); const fromLL = p => ({ x: (p.lon - net.lonC) * net.kx, y: (p.lat - net.latC) * net.ky, rot: p.rot }); let lost = 0;
  S.mode = rec.mode; S.km = Math.round(rec.km * 10) / 10; S.balance = rec.balance; S.prefs = { ...rec.prefs }; S.free = rec.free; S.pin = rec.pin ? fromLL(rec.pin) : null; S.start = null;
  if (rec.start) { let a = ix.get(rec.start.a), b = ix.get(rec.start.b), t = rec.start.t; if (a > b) { [a, b] = [b, a]; t = 1 - t; } const s = a !== undefined && b !== undefined ? net.segMap.get(E.segKey(a, b)) : undefined; if (s === undefined) lost++; else S.start = { seg: s, a, b, t, way: net.segW[s], dist: 0, x: net.X[a] + t * (net.X[b] - net.X[a]), y: net.Y[a] + t * (net.Y[b] - net.Y[a]), lat: net.lat[a] + t * (net.lat[b] - net.lat[a]), lon: net.lon[a] + t * (net.lon[b] - net.lon[a]) }; }
  S.via = []; for (const v of rec.via) { if (v.park) { const p = findParks(map).find(q => q.name === v.name); if (p) S.via.push({ name: p.name, nodes: p.nodes, rings: p.rings, wish: p.wish, x: 0, y: 0 }); else lost++; } else { const n = v.ids.map(i => ix.get(i)).filter(i => i !== undefined); if (n.length) S.via.push({ name: v.name, nodes: n, x: net.X[n[0]], y: net.Y[n[0]] }); else lost++; } }
  const sh = { ...rec.shape, pts: rec.shape.pts.map(p => p.slice()) }; sh.h = handles(sh.pts); S.shape = sh; S.hist = S.hist.slice(0, S.hi + 1); S.hist.push(sh); S.hi = S.hist.length - 1; padMsg(''); drawPad(); syncControls();
  const job = { points: sh.pts, closed: S.mode === 'loop', target: Math.round(S.km * 1000), balance: S.balance, prefs: { ...S.prefs }, pin: S.pin ? { ...S.pin } : null, freeRotation: S.free, maxMs: 6500, start: S.start ? { a: S.start.a, b: S.start.b, t: S.start.t, x: S.start.x, y: S.start.y, lat: S.start.lat, lon: S.start.lon } : null, name: sh.name, shapeId: sh.id, text: sh.text, need: sh.need, via: S.via.map(v => ({ name: v.name, nodes: v.nodes, rings: v.rings, wish: v.wish })) };
  const nodes = rec.route.ids.map(i => i === 0 ? net.n : ix.get(i)), r = { ...rec.route, nodes, start: job.start, closed: job.closed, pl: { ...fromLL(rec.route.pl), scale: rec.route.pl.scale } }; delete r.ids;
  let ok = !lost && nodes.every(i => i !== undefined); if (ok) { const v = E.validateRoute(net, r, job.prefs); ok = v.ok && E.passes(nodes, job.via); }
  if (!ok) { S.fresh = true; search(); note('Een deel van deze route bestaat niet op de huidige kaart. Ik zoek opnieuw met dezelfde instellingen.'); return; }
  Object.assign(r, E.measure(net, nodes, job.start)); if (!r.lead) { const sk = E.prepareSketch(job.points, job.closed); Object.assign(r, E.shapeError(E.routeXY(net, r), E.placeSketch(sk, r.pl), job.closed)); } r.score = E.scoreOf(r.err);
  S.job = job; S.results = [dress(r, job)]; S.labels = ['Bewaarde route']; S.sel = 0; S.status = 'done'; S.tooBig = false; userMoved = false; renderSheet(); showWork(); showResult(true); say(rec.name + ' geopend.'); if (then) then();
}
let undoDel = null;
function openSavedList(edit) { stopIntro(); if (edit === undefined || !saved.length) loadSaved(); if (edit === undefined) { adopt(); bookTab(false); } undoDel = null; savedMsg(null); renderSaved(edit); if (!$('dSaved').open) $('dSaved').showModal(); if (edit) { const i = $('savedList').querySelector('input[type=text]'); if (i) { i.focus(); i.select(); } } else $('dSaved').scrollTop = 0; }
function savedMsg(t, act) { const m = $('savedMsg'); m.textContent = ''; m.hidden = !t; if (!t) return; const s = document.createElement('span'); s.textContent = t; m.append(s); if (act) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = act[1]; m.append(b); } }
const icon = d => { const v = cross.cloneNode(true); v.firstChild.setAttribute('d', d); return v; };
function renderSaved(edit) {
  const L = $('savedList'); L.textContent = ''; $('backup').disabled = !saved.length && !runs.length;
  if (!saved.length) { const li = document.createElement('li'); li.style.display = 'block'; li.textContent = 'Nog niets bewaard. Zoek een route en klik op ‘Bewaar route’.'; L.append(li); return; }
  for (const q of saved) {
    const li = document.createElement('li'), th = document.createElement('button'), mid = document.createElement('div'), bt = document.createElement('div'), go = () => { $('dSaved').close(); openSaved(q); };
    th.className = 'open'; th.append(thumb(q.thumb)); th.setAttribute('aria-label', q.name + ' openen'); th.onclick = go;
    if (edit === q.id) { const i = document.createElement('input'); i.type = 'text'; i.maxLength = 60; i.value = q.name; i.setAttribute('aria-label', 'Nieuwe naam'); let end = false; const fin = keep => { if (end) return; end = true; const v = i.value.trim(); if (keep && v) { q.name = v; storeSaved(); } renderSaved(); }; i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } }); i.addEventListener('blur', () => fin(true)); mid.append(i); }
    else { const n = document.createElement('div'); n.className = 'nm'; n.textContent = q.name; mid.append(n); }
    const me = document.createElement('div'), ran = document.createElement('label'), cb = document.createElement('input'); me.className = 'sub num'; me.textContent = kmTxt(q.route.length) + ' km, vormscore ' + q.route.score + ', ' + new Date(q.created).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }); mid.append(me);
    ran.className = 'ran'; cb.type = 'checkbox'; cb.checked = q.done; cb.onchange = () => { q.done = cb.checked; storeSaved(); }; ran.append(cb, q.run && q.done ? 'Gelopen' + (q.run.date ? ' op ' + new Date(q.run.date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }) : '') + ', ' + kmTxt(q.run.m) + ' km in ' + clock(q.run.s) : 'Gelopen'); mid.append(ran); if (q.run && q.done) { const b = document.createElement('button'); b.className = 'lk'; b.textContent = 'Bekijk je loop'; b.setAttribute('aria-label', 'Bekijk je loop van ' + q.name); b.onclick = () => { const e = runs.find(r => r.date === q.run.date); showRun(e || { ...q.run, kind: 'route' }, q.name); }; mid.append(b); }
    bt.className = 'btns'; const o = document.createElement('button'), e = document.createElement('button'), d = document.createElement('button'); o.textContent = 'Open'; o.className = 'open2'; o.onclick = go;
    e.className = d.className = 'ic'; e.append(icon('M4 16l1-4 8.5-8.5 3 3L8 15z')); e.title = 'Naam wijzigen'; e.setAttribute('aria-label', q.name + ', naam wijzigen'); e.onclick = () => openSavedList(q.id);
    d.append(icon('M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11')); d.title = 'Verwijderen'; d.setAttribute('aria-label', q.name + ' verwijderen'); d.onclick = () => { const at = saved.indexOf(q); saved = saved.filter(z => z !== q); storeSaved(); renderSaved(); renderSheet(); savedMsg('‘' + q.name + '’ is verwijderd.', ['Ongedaan maken', () => { saved.splice(at, 0, q); storeSaved(); savedMsg(null); renderSaved(); renderSheet(); }]); };
    bt.append(o, e, d); li.append(th, mid, bt); L.append(li);
  }
}
$('save').onclick = saveRoute; $('mine').onclick = () => openSavedList();
$('backup').onclick = async () => { const d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); const ok = await save(new Blob([JSON.stringify({ app: 'RouteArt', v: 1, routes: saved, runs })], { type: 'application/json' }), 'RouteArt-back-up-' + day + '.json'); savedMsg(ok ? 'Back-up bewaard met ' + saved.length + (saved.length === 1 ? ' route' : ' routes') + (runs.length ? ' en ' + runs.length + (runs.length === 1 ? ' loop.' : ' loops.') : '.') : 'De back-up kon niet worden bewaard.'); };
$('restore').onclick = () => { $('backFile').value = ''; $('backFile').click(); };
$('backFile').onchange = async () => { const f = $('backFile').files[0]; if (!f) return; let R = null, Q = []; try { const j = JSON.parse(await f.text()); if (j && j.app === 'RouteArt' && Array.isArray(j.routes)) { R = j.routes.slice(0, MAXSAVED).map(cleanSaved).filter(Boolean); if (Array.isArray(j.runs)) Q = j.runs.slice(0, MAXRUNS).map(cleanRun).filter(Boolean); } } catch (_) {} if (!R || !R.length && !Q.length) { savedMsg('Dit is geen bruikbare RouteArt-back-up. Je lijst is niet veranderd.'); return; } const have = new Set(saved.map(q => q.id)), add = R.filter(q => !have.has(q.id)).slice(0, MAXSAVED - saved.length); saved = saved.concat(add); storeSaved(); const hadR = new Set(runs.map(q => q.date)), more = Q.filter(q => !hadR.has(q.date)); if (more.length) { runs = runs.concat(more).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, MAXRUNS); storeRuns(); } renderSaved(); renderSheet(); savedMsg(add.length + (add.length === 1 ? ' route' : ' routes') + (more.length ? ' en ' + more.length + (more.length === 1 ? ' loop' : ' loops') : '') + ' toegevoegd' + (R.length > add.length ? ', ' + (R.length - add.length) + ' stonden er al.' : '.')); };

/* ================================================================== Bediening */
const dateTxt = d => { const t = new Date(d); return isNaN(t) ? 'onbekende datum' : t.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
function setKm(v, now) { v = Math.round(clamp(v, 1, 20) * 10) / 10; const same = v === S.km; S.km = v; syncControls(); if (!same) { if (now) search(); else changed(); } }
function renderVia() {
  const L = $('viaList'), r = ready() ? cur() : null; L.textContent = ''; L.hidden = !S.via.length;
  S.via.forEach((v, i) => { const li = document.createElement('li'), t = document.createElement('span'), b = document.createElement('button'), n = r && r.job.via && r.inPark ? r.inPark[i] : 0; t.textContent = v.name; t.title = v.name; li.append(t); if (v.rings && n > 0) { const s = document.createElement('small'); s.className = 'num'; s.textContent = mTxt(n); li.append(s); } b.setAttribute('aria-label', v.name + ' weghalen'); b.append(cross.cloneNode(true)); b.onclick = () => dropVia(v); li.append(b); L.append(li); });
}
const cross = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); { cross.setAttribute('viewBox', '0 0 20 20'); cross.setAttribute('class', 'i'); cross.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M4 4l12 12M16 4L4 16'); cross.append(p); }
function fillParks() { const s = $('park'), P = findParks(map); s.textContent = ''; const o = (t, v) => { const e = document.createElement('option'); e.textContent = t; e.value = v; s.append(e); }; o(P.length ? 'Door een park…' : 'Geen parken in kaart', ''); P.forEach((p, i) => o(p.name, String(i))); s.disabled = !P.length; }
function syncControls() {
  if (document.activeElement !== $('kmIn')) $('kmIn').value = nl(S.km, 1); $('kmRange').value = S.km; $('kmRange').setAttribute('aria-valuetext', nl(S.km, 1) + ' kilometer');
  document.querySelectorAll('[data-km]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.km === S.km)); $('mLoop').setAttribute('aria-pressed', S.mode === 'loop'); $('mAB').setAttribute('aria-pressed', S.mode === 'ab'); $('bal').value = S.balance * 100;
  $('pAuto').setAttribute('aria-pressed', !S.pin); $('pPin').setAttribute('aria-pressed', !!S.pin); $('pinRow').hidden = !S.pin; if (S.pin) { const d = Math.round(-S.pin.rot * 180 / Math.PI); $('rot').value = d; $('rotOut').textContent = nl(d, 0).replace('-', '−') + '°'; }
  renderVia(); $('startTxt').textContent = S.start ? wayName(S.start) : 'Vrij'; $('startTxt').title = S.start ? pickText(S.start) : ''; $('unpick').hidden = !S.start; $('pick').textContent = S.start ? 'Wijzig' : phone.matches ? 'Kies op kaart' : 'Kies start';
  $('undo').disabled = S.hi <= 0; $('redo').disabled = S.hi >= S.hist.length - 1; $('clear').disabled = !S.shape; $('points').disabled = !S.shape; $('points').setAttribute('aria-pressed', editing);
  document.querySelectorAll('#examples button').forEach(b => b.setAttribute('aria-pressed', !!S.shape && S.shape.id === b.dataset.id));
  for (const [id, k, has, why] of [['oGreen', 'preferGreen', !!net.green, 'Deze kaart bevat geen parken of bos.'], ['oRep', 'avoidRepeat', true], ['oCross', 'avoidCrossings', net.has.crossings, 'Deze kaart bevat geen oversteekpunten bij grotere wegen.'], ['oSteps', 'noSteps', net.has.steps, 'Deze kaart bevat geen trappen.'], ['oBike', 'bike', net.has.bike, 'Deze kaart bevat geen fietspaden zonder stoep.'], ['oFoot', 'footOnly', net.has.footOnly, 'Deze kaart bevat geen afzonderlijke voetpaden.']]) {
    const i = $(id), l = i.closest('label'), n = l.querySelector('[data-note]'); if (n && !n.dataset.txt) n.dataset.txt = n.textContent || ' '; i.disabled = !has; if (!has) S.prefs[k] = false; i.checked = S.prefs[k]; l.classList.toggle('off', !has); if (n) { n.textContent = has ? n.dataset.txt : why; n.hidden = has && !n.dataset.txt.trim(); } }
  $('oFree').checked = S.free; tabInfo();
}
/* Wat er nu gekozen is, in het klein onder elke knop */
function tabInfo() {
  $('tbV').textContent = S.shape ? S.shape.name : 'Teken of kies'; $('tbA').textContent = nl(S.km, 1).replace(/,0$/, '') + ' km' + (S.mode === 'ab' ? ', A naar B' : ' rondje');
  const v = S.via.length, s = [S.start && 'Start gekozen', v && (v === 1 ? S.via[0].name : v + ' plekken')].filter(Boolean); $('tbS').textContent = s.length > 1 ? 'Start en ' + (v === 1 ? '1 plek' : v + ' plekken') : s[0] || (S.pin ? 'Plek vast' : 'Vrij');
  $('tbW').textContent = S.prefs.preferGreen ? 'Door groen' : [S.prefs.avoidRepeat, S.prefs.avoidCrossings, S.prefs.noSteps, S.prefs.footOnly, S.prefs.bike, S.free].filter(Boolean).length + ' aan';
}
for (const s of RouteShapes.slice(0, 5)) { const b = document.createElement('button'), v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); v.setAttribute('viewBox', '-4 -2 108 104'); v.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'M' + s.pts.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L') + 'Z'); v.append(p); b.append(v, s.name === 'Bliksemschicht' ? 'Bliksem' : s.name); b.dataset.id = s.id; b.title = s.name; b.setAttribute('aria-label', s.name); b.onclick = () => { stopIntro(); setShape(example(s.id)); }; $('examples').append(b); }
{ const b = document.createElement('button'), v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); v.setAttribute('viewBox', '0 0 100 100'); v.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'M50 18V82M18 50H82'); v.append(p); b.append(v, 'Meer'); b.id = 'more'; b.title = 'Meer vormen, letters en cijfers'; b.setAttribute('aria-label', b.title); b.onclick = openShapes; $('examples').append(b); }
function shapeSvg(P) { const b = bounds(P), w = b.x1 - b.x0, h = b.y1 - b.y0, m = Math.max(w, h) * 0.06, v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); v.setAttribute('viewBox', [b.x0 - m, b.y0 - m, w + 2 * m, h + 2 * m].map(q => q.toFixed(1)).join(' ')); v.setAttribute('aria-hidden', 'true'); p.setAttribute('vector-effect', 'non-scaling-stroke'); p.style.strokeWidth = '2'; p.setAttribute('d', 'M' + P.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L')); v.append(p); return v; }
function openShapes() {
  stopIntro(); const L = $('lib'), loop = S.mode === 'loop'; L.textContent = '';
  const sect = (t, abc) => { const h = document.createElement('h3'), g = document.createElement('div'); h.textContent = t; g.className = abc ? 'grid abc' : 'grid'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', t); L.append(h, g); return g; };
  const add = (g, P, label, name, make) => { const b = document.createElement('button'); b.append(shapeSvg(P)); if (label) b.append(label); b.setAttribute('aria-label', name); b.onclick = () => { $('dShapes').close(); setShape(make()); }; g.append(b); };
  for (const c of ['Dieren', 'Dingen', 'Symbolen']) { const g = sect(c); for (const s of RouteShapes) if (s.cat === c) add(g, s.pts, ({ bliksem: 'Bliksem', schoen: 'Schoen' })[s.id] || s.name, s.name, () => example(s.id)); }
  for (const [t, re] of [['Letters', /[A-Z]/], ['Cijfers', /[0-9]/]]) { const g = sect(t, true); for (const c of RouteShapes.chars.slice().sort()) if (re.test(c)) { const q = RouteShapes.text(c, loop); add(g, q.pts, '', q.name, () => textShape(c)); } }
  $('txtIn').value = S.shape && S.shape.text ? S.shape.text : ''; textPreview(); $('dShapes').showModal(); $('dShapes').scrollTop = 0;
}
function textPreview() {
  const t = RouteShapes.clean($('txtIn').value), g = t && RouteShapes.text(t, S.mode === 'loop'), bad = $('txtIn').value.replace(/\s/g, '').length > t.length; $('txtPrev').textContent = ''; if (g) $('txtPrev').append(shapeSvg(g.pts)); $('txtGo').disabled = !g;
  const need = g ? textKm(g.pts) : 0; $('txtHint').textContent = (bad ? 'Alleen letters en cijfers, hooguit 5. ' : '') + (!g ? 'Hooguit 5 tekens. Korte woorden worden het duidelijkst.' : need > 20 ? 'Dit is lang voor 20 km. Met minder tekens wordt het beter leesbaar.' : 'Goed leesbaar vanaf ongeveer ' + nl(need, 1) + ' km.' + (t.length > 1 && S.mode === 'loop' ? ' Bij een rondje loop je onder het woord door terug.' : ''));
}
const useText = () => { const g = textShape($('txtIn').value); if (!g) return; $('dShapes').close(); setShape(g); };
$('txtIn').addEventListener('input', textPreview); $('txtIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); useText(); } }); $('txtGo').onclick = useText;
$('undo').onclick = () => travel(-1); $('redo').onclick = () => travel(1); $('clear').onclick = () => { stopIntro(); setShape(null); };
$('points').onclick = () => { stopIntro(); editing = !editing; syncControls(); pad.style.cursor = editing ? 'grab' : ''; drawPad(); };
$('large').onclick = () => { stopIntro(); setBig(!document.body.classList.contains('big')); }; $('backdrop').onclick = () => setBig(false);
{ const i = $('kmIn'), commit = () => { const t = i.value.trim().replace(',', '.'), v = parseFloat(t); if (!/^\d+(\.\d*)?$/.test(t) || !Number.isFinite(v)) { i.value = nl(S.km, 1); note('Vul een afstand in van 1 tot 20 km, bijvoorbeeld 7,5.'); return; } if (v < 1 || v > 20) note('Kies een afstand van 1 tot 20 km.'); setKm(v); i.value = nl(S.km, 1); };
  i.addEventListener('change', commit); i.addEventListener('focus', () => { stopIntro(); i.select(); }); i.addEventListener('keydown', e => { if (e.key === 'Enter') { commit(); search(); stage.focus({ preventScroll: true }); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setKm(S.km + (e.key === 'ArrowUp' ? 0.1 : -0.1)); i.value = nl(S.km, 1); } }); }
$('kmRange').addEventListener('input', e => setKm(+e.target.value)); document.querySelectorAll('[data-km]').forEach(b => b.onclick = () => setKm(+b.dataset.km));
const setMode = m => { if (S.mode === m) return; S.mode = m; if (S.shape && S.shape.text) { const g = textShape(S.shape.text); g.h = handles(g.pts); S.shape = S.hist[S.hi] = g; } syncControls(); drawPad(); changed(); }; $('mLoop').onclick = () => setMode('loop'); $('mAB').onclick = () => setMode('ab');
$('bal').addEventListener('input', e => { S.balance = +e.target.value / 100; $('bal').setAttribute('aria-valuetext', 'vorm ' + e.target.value + ' procent'); changed(); });
$('pAuto').onclick = () => { stopIntro(); gizmo = false; showMode(); if (S.pin) { S.pin = null; syncControls(); changed(true); } };
$('pPin').onclick = () => { stopIntro(); if (!S.shape) { note('Teken eerst een vorm of kies een voorbeeld.'); return; } roomy(); if (picking) setPicking(false); const r = cur(); gizmo = true; if (!S.pin) { S.pin = r ? { x: r.pl.x, y: r.pl.y, rot: r.pl.rot } : { x: view.x, y: view.y, rot: 0 }; changed(); } showMode(); syncControls(); dirty(); };
$('rot').addEventListener('input', e => { if (S.pin) setPin({ ...S.pin, rot: -e.target.value * Math.PI / 180 }); });
$('pick').onclick = () => { stopIntro(); roomy(); setPicking(picking === 'start' ? false : 'start'); };
$('addVia').onclick = () => { stopIntro(); roomy(); if (gizmo) gizmo = false; setPicking(picking === 'via' ? false : 'via'); };
$('park').onchange = e => { const p = findParks(map)[+e.target.value]; if (e.target.value !== '' && p) addVia({ name: p.name, nodes: p.nodes, rings: p.rings, wish: p.wish, x: 0, y: 0 }); e.target.value = ''; stage.focus({ preventScroll: true }); }; $('unpick').onclick = () => { S.start = null; syncControls(); changed(); };
for (const [id, k] of [['oGreen', 'preferGreen'], ['oRep', 'avoidRepeat'], ['oCross', 'avoidCrossings'], ['oSteps', 'noSteps'], ['oFoot', 'footOnly'], ['oBike', 'bike']]) $(id).onchange = e => { if (k === 'bike') S.bikeSet = true; S.prefs[k] = e.target.checked; changed(); };
$('oFree').onchange = e => { S.free = e.target.checked; changed(); };
$('go').onclick = () => { roomy(); search(true); }; $('surprise').onclick = () => { roomy(); surprise(); }; $('stop').onclick = stop; $('play').onclick = togglePlay;
$('zin').onclick = () => { stopIntro(); userMoved = true; zoomAt(W / 2, H / 2, 1.5); }; $('zout').onclick = () => { stopIntro(); userMoved = true; zoomAt(W / 2, H / 2, 1 / 1.5); };
$('center').onclick = () => { stopIntro(); const r = cur(); userMoved = false; fitTo(r ? r.box : cityBox(), true); };
$('full').onclick = () => { stopIntro(); if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => note('Volledig scherm is hier niet toegestaan.')); };
document.addEventListener('fullscreenchange', () => { $('full').setAttribute('aria-label', document.fullscreenElement ? 'Volledig scherm verlaten' : 'Volledig scherm'); });
/* Telefoon: vier vaste knoppen onder de kaart, elk met een eigen paneel. Dezelfde knop nog eens sluit het. */
const phone = matchMedia('(max-width:760px)'), tabBtns = [...document.querySelectorAll('#tabs button')]; let tabOn = 'vorm';
const shutPanel = s => { $('panel').classList.toggle('shut', s); for (const b of tabBtns) b.setAttribute('aria-expanded', !s && b.dataset.tab === tabOn); }, roomy = () => { if (phone.matches) shutPanel(true); }; // kaart vrij tijdens zoeken en prikken
function openTab(t) { tabOn = t; document.querySelectorAll('#tools>.tab').forEach(e => e.classList.toggle('on', e.dataset.tab === t)); shutPanel(false); $('tools').scrollTop = 0; if (t === 'vorm') drawPad(); }
for (const b of tabBtns) b.onclick = () => { stopIntro(); const same = b.getAttribute('aria-expanded') === 'true'; if (same) shutPanel(true); else openTab(b.dataset.tab); };
{ const fit = () => { if (phone.matches) { $('prefs').open = true; openTab(tabOn); shutPanel(true); } else { $('panel').classList.remove('shut'); $('prefs').open = false; } }; fit(); phone.addEventListener('change', fit); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
$('scoreInfo').onclick = () => { stopIntro(); const r = cur(); $('dsNow').textContent = r ? 'Deze route: gemiddeld ' + mTxt(r.meters) + ' naast de schets, ' + nl(r.err * 100, 1) + '% van de diagonaal. Dat geeft ' + r.score + ' punten.' : ''; $('dScore').showModal(); };
$('infoBtn').onclick = () => { stopIntro(); renderInfo(); $('dInfo').showModal(); };
function renderInfo() {
  const n = net, b = n.bbox, km = (a, c) => nl(a / 1000, 1) + ' bij ' + nl(c / 1000, 1) + ' km', T = $('infoTab'); T.textContent = ''; const q = v => nl(v, 3);
  for (const [k, v] of [['Bron', map.source], ['Momentopname', map.raw.date ? dateTxt(map.raw.date) : 'Onbekend'], ['Gebied', q(b[0]) + ' tot ' + q(b[2]) + ' N, ' + q(b[1]) + ' tot ' + q(b[3]) + ' O'], ['Dekking', km(n.maxX - n.minX, n.maxY - n.minY) + ', het kader op de kaart'], ['Netwerk', nl(n.totalLength / 1000, 0) + ' km toegestaan voor voetgangers, ' + nl(n.segA.length, 0) + ' segmenten']]) { const r = T.insertRow(); r.insertCell().textContent = k; r.insertCell().textContent = v; }
  $('resetMap').hidden = map.embedded;
}
/* Kaart wisselen: eerst volledig controleren, dan pas vervangen */
const file = $('file'); $('openMap').onclick = $('openMap2').onclick = () => { stopIntro(); file.value = ''; file.click(); };
file.onchange = async () => { const f = file.files[0]; if (f) { let t; try { t = await f.text(); } catch (_) { t = null; } loadMapText(t, f.name); } };
function loadMapText(text, name) {
  let m; try { let j; try { j = JSON.parse(text); } catch (_) { throw new Error('Dit bestand is geen geldige JSON of is afgebroken.'); } m = openMap(E.parseOverpass(j), { embedded: false, source: 'Eigen bestand: ' + name }); if (m.net.totalLength < 1000) throw new Error('Er staat minder dan 1 km toegankelijk pad in dit bestand.'); prepareDrawing(m); }
  catch (err) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); note('Kaart niet geladen. ' + err.message + ' De huidige kaart blijft staan.', [['Ander bestand kiezen', () => file.click()], ['Sluiten', () => note(null)]]); say('Kaart niet geladen.'); return false; }
  document.querySelectorAll('dialog[open]').forEach(d => d.close()); useMap(m); return true;
}
$('resetMap').onclick = () => { $('dInfo').close(); useMap(embedded); };
function useMap(m, quiet) {
  stopIntro(); invalidate(); clearResults(); map = m; net = m.net; S.start = null; S.pin = null; S.via = []; viaDirty = false; gizmo = false; setPicking(false); showMode(); drawn = null; fillParks(); syncControls(); fitTo(cityBox(), false); renderBase(); startWorker(); showArea(m.embedded ? HOME.name : m.area ? m.area.name : 'Eigen kaart'); if (!m.area && !quiet) S.zone = null; if (quiet) return; if (S.shape) search(true); else note('Kaart geladen. Teken een vorm of kies een voorbeeld.');
}

/*AREA*/
/*RUNS*/
/*RUNUI*/
/*FREE*/
/* ================================================================== Start */
function resize() { if (run) { runSize(); return; } const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return; const w0 = W, h0 = H; W = r.width; H = r.height; dpr = Math.min(2.5, window.devicePixelRatio || 1); over.width = Math.round(W * dpr); over.height = Math.round(H * dpr); if (drawn) { drawn = null; const c = cur(); if (!userMoved && c && !fly && S.status !== 'searching') fitTo(c.box, false); else viewChanged(); } drawPad(); }
let embedded;
{ const raw = MapCodec.decode(MAP_DATA); embedded = openMap(raw, { embedded: true, source: 'OpenStreetMap via Overpass, ingesloten in dit bestand', bg: MapCodec.shapes(MAP_DATA.bg), places: MAP_DATA.places, parkNames: MAP_DATA.parks }); map = embedded; net = map.net; prepareDrawing(map); }
S.shape = example(DEMO.shape); S.shape.h = handles(S.shape.pts); S.hist = [S.shape]; S.hi = 0; S.km = DEMO.job.target / 1000;
{ const job = { ...DEMO.job, prefs: { ...S.prefs }, points: S.shape.pts, name: S.shape.name, shapeId: S.shape.id }; const ok = DEMO.results.every(r => { const v = E.validateRoute(net, r, job.prefs); return v.ok && Math.abs(v.length - r.length) < 0.5; });
  if (ok) { S.job = job; S.results = DEMO.results.map(r => dress(r, job)); S.labels = E.labels(DEMO.results, job.target); S.status = 'done'; } else S.status = 'empty'; }
loadSaved(); countSaved(); syncControls(); renderSheet(); resize(); if (cur()) fitTo(cur().box, false); else fitTo(cityBox(), false); renderBase();
if (cur() && !calm.matches) { intro = true; reveal = { t0: performance.now(), ms: 2700 }; } dirty();
new ResizeObserver(resize).observe(stage); new ResizeObserver(() => drawPad()).observe(pad);
for (const t of ['pointerdown', 'keydown']) addEventListener(t, stopIntro, true);
setTimeout(() => { fillParks(); startWorker(); if (!cur()) search(true); }, 60);
window.RouteArt = { S, view, E, cur, gpx, search, loadMapText, setShape, ready, addVia, findParks, openSaved, get saved() { return saved; }, get net() { return net; }, get map() { return map; }, get comparing() { return comparing; }, get play() { return play; }, get reveal() { return reveal; }, get local() { return useLocal; } };
})();
