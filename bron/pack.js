// Overpass-momentopname -> compacte, ingesloten kaart
const fs = require('fs'), assert = require('assert'), E = require('./engine.js'), C = require('./codec.js');
const BB = [53.195, 6.515, 53.245, 6.625];
const j = JSON.parse(fs.readFileSync('/home/claude/data/q1.json')), raw = E.parseOverpass(j);
class Out { constructor() { this.b = []; } u(v) { assert(Number.isSafeInteger(v) && v >= 0, v); while (v > 127) { this.b.push(v % 128 + 128); v = Math.floor(v / 128); } this.b.push(v); } z(v) { this.u(v < 0 ? -2 * v - 1 : 2 * v); } s() { return Buffer.from(this.b).toString('base64'); } }
// alleen tags die nodig zijn voor profiel, richting, oversteken, namen en tekenen
const WK = ['highway','foot','access','motorroad','sidewalk','sidewalk:both','sidewalk:left','sidewalk:right','oneway','oneway:foot','foot:forward','foot:backward','foot:conditional','access:conditional','service','indoor','conveying','bicycle','maxspeed','tunnel','area'];
const dict = () => { const m = new Map(), l = []; return { l, i: o => { const k = JSON.stringify(o); if (!m.has(k)) { m.set(k, l.length); l.push(o); } return m.get(k); } }; };
const ways = raw.ways.filter(w => w.tags.highway && !/^(proposed|elevator|corridor)$/.test(w.tags.highway)).sort((a, b) => a.refs[0] - b.refs[0]);
const order = new Map(), list = []; for (const w of ways) for (const r of w.refs) if (!order.has(r)) { order.set(r, list.length); list.push(r); }
const o = new Out(); o.u(list.length); let a = 0, b = 0, c = 0;
for (const r of list) { const la = Math.round(raw.lat[r] * 1e7), lo = Math.round(raw.lon[r] * 1e7); o.z(raw.ids[r] - a); o.z(la - b); o.z(lo - c); a = raw.ids[r]; b = la; c = lo; }
const nd = dict(), nt = []; for (const [r, t] of raw.nodeTags) if (order.has(r)) nt.push([order.get(r), nd.i(t)]); nt.sort((x, y) => x[0] - y[0]); o.u(nt.length); let k = 0; for (const [i, d] of nt) { o.u(i - k); o.u(d); k = i; }
const wd = dict(), names = dict(); o.u(ways.length); let id = 0, next = 0;
for (const w of ways) { o.z(w.id - id); id = w.id; const t = {}; for (const q of WK) if (w.tags[q] !== undefined) t[q] = w.tags[q]; o.u(wd.i(t)); o.u(w.tags.name ? names.i(w.tags.name) + 1 : 0); o.u(w.refs.length); for (const r of w.refs) { const i = order.get(r); if (i === next) { o.u(0); next++; } else o.u(next - i); } }
const D = { net: o.s(), nodeTags: nd.l, wayTags: wd.l, names: names.l, bbox: BB, date: raw.date };
// achtergrond: water, groen, spoor
const bg = JSON.parse(fs.readFileSync('/home/claude/data/q2.json')), kx = 111320 * Math.cos(53.22 * Math.PI / 180), ky = 111290;
const simp = (P, eps) => { const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]]; while (st.length) { const [i, q] = st.pop(); let m = 0, mi = -1; const [ax, ay] = P[i], dx = P[q][0] - ax, dy = P[q][1] - ay, L = Math.hypot(dx, dy); for (let k = i + 1; k < q; k++) { const d = L ? Math.abs((P[k][0] - ax) * dy - (P[k][1] - ay) * dx) / L : Math.hypot(P[k][0] - ax, P[k][1] - ay); if (d > m) { m = d; mi = k; } } if (m > eps) { keep[mi] = 1; st.push([i, mi], [mi, q]); } } return P.filter((_, i) => keep[i]); };
const toXY = g => g.filter(Boolean).map(p => [p.lon * kx, p.lat * ky]), area = P => { let s = 0; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length]; s += P[i][0] * q[1] - q[0] * P[i][1]; } return Math.abs(s / 2); };
const inBB = P => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return x1 > BB[1] * kx && x0 < BB[3] * kx && y1 > BB[0] * ky && y0 < BB[2] * ky; };
const kindOf = t => t.natural === 'water' || t.waterway === 'dock' ? 0 : t.leisure === 'park' || t.leisure === 'nature_reserve' ? 1 : t.landuse === 'cemetery' || t.landuse === 'recreation_ground' ? 4 : t.landuse === 'forest' || t.natural === 'wood' ? 2 : t.railway === 'rail' ? 3 : -1;
const joinRings = parts => { const out = [], ps = parts.map(p => p.slice()); const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05; while (ps.length) { let r = ps.pop(), go = true; while (go && !same(r[0], r[r.length - 1])) { go = false; for (let i = 0; i < ps.length; i++) { const p = ps[i], e = r[r.length - 1]; if (same(p[0], e)) { r = r.concat(p.slice(1)); } else if (same(p[p.length - 1], e)) { r = r.concat(p.slice().reverse().slice(1)); } else continue; ps.splice(i, 1); go = true; break; } } if (r.length > 3 && same(r[0], r[r.length - 1])) out.push(r); } return out; };
const items = [], places = []; let skipped = 0;
for (const e of bg.elements) { const t = e.tags || {}, kd = kindOf(t);
  if (e.type === 'node') { if (t.name && (t.place === 'quarter' || t.place === 'neighbourhood') && e.lat > BB[0] && e.lat < BB[2] && e.lon > BB[1] && e.lon < BB[3]) places.push([t.name, +e.lat.toFixed(5), +e.lon.toFixed(5), t.place === 'quarter' ? 1 : 2]); continue; }
  if (kd < 0) continue;
  let rings = e.type === 'way' ? [toXY(e.geometry || [])] : joinRings((e.members || []).filter(m => m.type === 'way' && m.geometry).map(m => toXY(m.geometry)));
  if (kd !== 3) { rings = rings.filter(r => r.length > 3); const A = rings.reduce((s, r) => Math.max(s, area(r)), 0); if (A < (kd === 0 ? 120 : 1200)) { skipped++; continue; } }
  rings = rings.filter(r => r.length > 1 && inBB(r)).map(r => simp(r, kd === 3 ? 1 : 1.1)).filter(r => r.length > (kd === 3 ? 1 : 3)); if (rings.length) items.push([kd, rings, (kd === 1 || kd === 2) && t.name || '']); }
items.sort((x, y) => x[0] - y[0]); const p = new Out(); p.u(items.length);
for (const [kd, rings] of items) { p.u(kd); p.u(rings.length); for (const R of rings) { p.u(R.length); let u = 0, v = 0; for (const [x, y] of R) { const la = Math.round(y / ky * 1e6), lo = Math.round(x / kx * 1e6); p.z(la - u); p.z(lo - v); u = la; v = lo; } } }
D.bg = p.s(); D.bgDate = bg.osm3s.timestamp_osm_base; D.places = places; D.parks = items.map((q, i) => [q[2], i]).filter(q => q[0]);
// controle: uitgepakte kaart = bron
const back = C.decode(D); assert.equal(back.ids.length, list.length); back.ways.forEach((w, i) => { assert.equal(w.id, ways[i].id); assert.equal(w.refs.length, ways[i].refs.length); w.refs.forEach((r, q) => { const s = ways[i].refs[q]; assert.equal(back.ids[r], raw.ids[s]); assert(Math.abs(back.lat[r] - raw.lat[s]) < 1e-9 && Math.abs(back.lon[r] - raw.lon[s]) < 1e-9); }); });
raw.bbox = BB; const n1 = E.buildNetwork(raw), n2 = E.buildNetwork(back); assert.equal(n1.segA.length, n2.segA.length); assert(Math.abs(n1.totalLength - n2.totalLength) < 1e-3);
assert.equal(C.shapes(D.bg).length, items.length);
fs.writeFileSync('/home/claude/data/map.json', JSON.stringify(D)); console.log('wegen', ways.length, 'knopen', list.length, 'vlakken', items.length, 'overgeslagen klein', skipped, 'wijknamen', places.length, 'net KB', D.net.length / 1024 | 0, 'bg KB', D.bg.length / 1024 | 0, 'totaal KB', fs.statSync('/home/claude/data/map.json').size / 1024 | 0, 'tagsets', wd.l.length, nd.l.length, D.date);
