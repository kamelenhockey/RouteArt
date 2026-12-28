/* Route in een link: alleen de knikpunten gaan mee. Daartussen loopt de route de kortste weg, zodat de ontvanger precies dezelfde lijn terugkrijgt. */
const RouteLink = (() => {
'use strict';
const VERSION = 1, AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function writer() {
  const b = [], w = { b, u(v) { v = Math.round(v); if (!(v >= 0) || v > 9e15) throw new Error('getal'); while (v > 127) { b.push(v % 128 + 128); v = Math.floor(v / 128); } b.push(v); }, z(v) { v = Math.round(v); w.u(v < 0 ? -2 * v - 1 : 2 * v); }, s(t) { const q = new TextEncoder().encode(t); w.u(q.length); for (const c of q) b.push(c); } }; return w;
}
function reader(b) {
  let p = 0; const r = { u() { let v = 0, m = 1, c; do { if (p >= b.length) throw new Error('kort'); c = b[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; }, z() { const v = r.u(); return v % 2 ? -(v + 1) / 2 : v / 2; }, s(max) { const n = r.u(); if (n > max * 4 || p + n > b.length) throw new Error('tekst'); const t = new TextDecoder().decode(Uint8Array.from(b.slice(p, p + n))); p += n; return t.slice(0, max); } }; return r;
}
const text = b => { const c = b.reduce((s, v) => (s * 31 + v) % 4093, 7), q = b.concat([c >> 6 & 63 | 64, c & 63 | 64]); let o = ''; for (let i = 0; i < q.length; i += 3) { const v = q[i] << 16 | (q[i + 1] || 0) << 8 | (q[i + 2] || 0), k = Math.min(3, q.length - i); for (let j = 0; j <= k; j++) o += AB[v >> 18 - 6 * j & 63]; } return o + 'x'; };
function bytes(t) { if (!/^[A-Za-z0-9_-]{8,9000}x$/.test(t)) throw new Error('teken'); t = t.slice(0, -1); const b = []; for (let i = 0; i < t.length; i += 4) { let v = 0, k = Math.min(4, t.length - i); for (let j = 0; j < 4; j++) v = v << 6 | (j < k ? AB.indexOf(t[i + j]) : 0); for (let j = 0; j < k - 1; j++) b.push(v >> 16 - 8 * j & 255); } const d = b.pop(), c = b.pop(), s = b.reduce((s, v) => (s * 31 + v) % 4093, 7); if ((s >> 6 & 63 | 64) !== c || (s & 63 | 64) !== d) throw new Error('afgebroken'); return b; }

/* Buren per knoop, alleen wat een voetganger volgens de gekozen instelling mag */
function graph(net, bike) {
  const key = bike ? 'linkB' : 'linkA'; if (net[key]) return net[key]; const n = net.n, deg = new Int32Array(n + 1), ok = s => !(net.segF[s] & 32) || bike;
  for (let s = 0; s < net.segA.length; s++) if (ok(s)) { if (net.segF[s] & 1) deg[net.segA[s] + 1]++; if (net.segF[s] & 2) deg[net.segB[s] + 1]++; }
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i]; const at = deg.slice(), to = new Int32Array(deg[n]), len = new Float64Array(deg[n]);
  for (let s = 0; s < net.segA.length; s++) if (ok(s)) { const a = net.segA[s], b = net.segB[s]; if (net.segF[s] & 1) { to[at[a]] = b; len[at[a]++] = net.segL[s]; } if (net.segF[s] & 2) { to[at[b]] = a; len[at[b]++] = net.segL[s]; } }
  return net[key] = { off: deg, to, len };
}
/* Kortste paden vanaf een knoop tot een bepaalde afstand, of tot een doel */
function reach(G, from, max, goal) {
  const D = new Map([[from, 0]]), P = new Map(), done = new Set(), H = [[0, from]];
  const up = i => { while (i) { const p = i - 1 >> 1; if (H[p][0] < H[i][0] || H[p][0] === H[i][0] && H[p][1] <= H[i][1]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } }, down = () => { let i = 0; for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < H.length && (H[c][0] < H[m][0] || H[c][0] === H[m][0] && H[c][1] < H[m][1])) m = c; if (m === i) return; [H[m], H[i]] = [H[i], H[m]]; i = m; } };
  while (H.length) { const [d, v] = H[0], e = H.pop(); if (H.length) { H[0] = e; down(); } if (done.has(v)) continue; done.add(v); if (v === goal) break; for (let k = G.off[v]; k < G.off[v + 1]; k++) { const w = G.to[k], q = d + G.len[k]; if (q > max) continue; const o = D.get(w); if (o === undefined || q < o - 1e-9) { D.set(w, q); P.set(w, v); H.push([q, w]); up(H.length - 1); } } }
  return { D, P, done };
}
function shorten(net, bike, N) {
  const G = graph(net, bike), keep = [0], seen = new Map(), pos = v => Math.round(net.lat[v] * 1e6) * 1e8 + Math.round(net.lon[v] * 1e6); let i = 0;
  for (let v = 0; v < net.n; v++) if (G.off[v + 1] > G.off[v]) seen.set(pos(v), (seen.get(pos(v)) || 0) + 1);
  while (i < N.length - 1) {
    let far = i + 1, c = 0; const cum = [0]; for (let j = i + 1; j < N.length && c < 1800; j++) { c += Math.hypot(net.X[N[j]] - net.X[N[j - 1]], net.Y[N[j]] - net.Y[N[j - 1]]); cum.push(c); }
    const R = reach(G, N[i], c + 1); for (let j = i + 1; j < i + cum.length; j++) { if (R.P.get(N[j]) !== N[j - 1] || N[j] === N[i]) break; far = j; } // zolang het kortste pad onze route is
    if (far < N.length - 1) { let j = far; while (j > i + 1 && seen.get(pos(N[j])) > 1) j--; if (seen.get(pos(N[j])) === 1) far = j; } keep.push(far); i = far;
  }
  return keep.map(k => N[k]);
}
function encode(rec, net) {
  const w = writer(), sh = rec.shape, lib = !sh.text && !!sh.id && sh.id !== 'schets', ix = new Map(); net.ids.forEach((v, i) => ix.set(v, i)); const ids = rec.route.ids.slice(), st = rec.start, z0 = ids[0] === 0, z1 = ids[ids.length - 1] === 0; if (z0) ids.shift(); if (z1) ids.pop();
  const N = ids.map(i => ix.get(i)); if (N.includes(undefined)) throw new Error('knoop'); const la = i => Math.round(net.lat[i] * 1e6), lo = i => Math.round(net.lon[i] * 1e6);
  w.b.push(VERSION); w.u((rec.mode === 'loop' ? 1 : 0) | (rec.prefs.bike ? 2 : 0) | (rec.area ? 4 : 0) | (st ? 8 : 0) | (sh.text ? 16 : lib ? 0 : 32) | (rec.free ? 64 : 0) | (z0 ? 128 : 0) | (z1 ? 256 : 0));
  if (rec.area) { w.s(rec.area.name); w.z(rec.area.la * 1e4); w.z(rec.area.lo * 1e4); }
  w.u(rec.km * 10); w.u(rec.balance * 100); w.s(rec.name); w.s(sh.text || (lib ? sh.id : sh.name || 'Schets'));
  if (!sh.text && !lib) { const m = Math.max(1, Math.ceil(sh.pts.length / 90)), P = sh.pts.filter((_, i) => i % m === 0 || i === sh.pts.length - 1); w.u(P.length); let a = 0, b = 0; for (const [x, y] of P) { const u = Math.round(x * 2), v = Math.round(y * 2); w.z(u - a); w.z(v - b); a = u; b = v; } }
  const pl = rec.route.pl; w.z(pl.lat * 1e6); w.z(pl.lon * 1e6); w.z(pl.rot * 1e4); w.u(pl.scale * 1000); w.u(rec.route.length);
  if (st) { const A = ix.get(st.a), B = ix.get(st.b); w.z(la(A) - Math.round(pl.lat * 1e6)); w.z(lo(A) - Math.round(pl.lon * 1e6)); w.z(la(B) - la(A)); w.z(lo(B) - lo(A)); w.u(st.t * 65535); }
  const K = shorten(net, !!rec.prefs.bike, N); w.u(K.length); let a = Math.round(pl.lat * 1e6), b = Math.round(pl.lon * 1e6); for (const k of K) { w.z(la(k) - a); w.z(lo(k) - b); a = la(k); b = lo(k); }
  return text(w.b);
}
function decode(t) {
  const r = reader(bytes(t)); if (r.u() !== VERSION) throw new Error('versie'); const f = r.u(), o = { mode: f & 1 ? 'loop' : 'ab', bike: !!(f & 2), free: !!(f & 64), z0: !!(f & 128), z1: !!(f & 256) };
  if (f & 4) o.area = { name: r.s(60), la: r.z() / 1e4, lo: r.z() / 1e4 }; o.km = r.u() / 10; o.balance = r.u() / 100; o.name = r.s(60); const id = r.s(40); if (f & 16) o.text = id; else if (!(f & 32)) o.id = id;
  else { o.title = id; o.pts = []; const n = r.u(); if (n < 2 || n > 400) throw new Error('schets'); let a = 0, b = 0; for (let i = 0; i < n; i++) { a += r.z(); b += r.z(); o.pts.push([a / 2, b / 2]); } }
  const la = r.z(), lo = r.z(); o.pl = { lat: la / 1e6, lon: lo / 1e6, rot: r.z() / 1e4, scale: r.u() / 1000 }; o.length = r.u();
  if (f & 8) { const a = la + r.z(), b = lo + r.z(), c = a + r.z(), d = b + r.z(); o.start = { a: [a, b], b: [c, d], t: r.u() / 65535 }; }
  const n = r.u(); if (n < 1 || n > 3000) throw new Error('punten'); o.way = []; let a = la, b = lo; for (let i = 0; i < n; i++) { a += r.z(); b += r.z(); o.way.push([a, b]); }
  if (!(o.km >= 1 && o.km <= 20) || Math.abs(o.pl.lat) > 90 || Math.abs(o.pl.lon) > 180) throw new Error('waarde'); return o;
}
/* Zet de knikpunten op de eigen kaart en loop ze af. Geeft een bewaarde-route-record, of null als het niet past. */
function rebuild(o, net, sh) {
  if (!sh) return null;
  const G = graph(net, o.bike), cell = 1e-4, grid = new Map(); for (let i = 0; i < net.n; i++) { if (G.off[i + 1] === G.off[i]) continue; const k = Math.floor(net.lat[i] / cell) * 1e6 + Math.floor(net.lon[i] / cell); const q = grid.get(k); if (q) q.push(i); else grid.set(k, [i]); }
  const near = ([a, b]) => { const la = a / 1e6, lo = b / 1e6, r = Math.floor(la / cell), c = Math.floor(lo / cell); const L = []; for (let i = -1; i < 2; i++) for (let j = -2; j < 3; j++) for (const v of grid.get((r + i) * 1e6 + c + j) || []) { const d = Math.hypot((net.lat[v] - la) * net.ky, (net.lon[v] - lo) * net.kx); if (d < 12) L.push([d, v]); } L.sort((p, q) => p[0] - q[0]); return L.filter(q => q[0] < L[0][0] + 0.06).map(q => q[1]); };
  const W = o.way.map(near); if (W.some(q => !q.length)) return null; const long = N => { let c = 0; for (let i = 1; i < N.length; i++) c += Math.hypot(net.X[N[i]] - net.X[N[i - 1]], net.Y[N[i]] - net.Y[N[i - 1]]); return c; };
  const walk = first => { const N = [first]; for (let i = 1; i < W.length; i++) { const from = N[N.length - 1]; let b = null; for (const g of W[i]) { if (g === from) { b = [0, null]; break; } const R = reach(G, from, 6000, g); if (R.done.has(g) && (!b || R.D.get(g) < b[0])) { const p = [g]; while (p[0] !== from) p.unshift(R.P.get(p[0])); b = [R.D.get(g), p]; } } if (!b) return null; if (b[1]) N.push(...b[1].slice(1)); } return N; };
  let N = null; for (const f of W[0]) { const q = walk(f); if (q && (!N || Math.abs(long(q) - o.length) < Math.abs(long(N) - o.length))) N = q; } if (!N) return null;
  const ids = N.map(i => net.ids[i]); let start = null; if (o.start) { const A = near(o.start.a), B = near(o.start.b); let a = -1, b = -1; for (const p of A) for (const q of B) for (let k = G.off[p]; k < G.off[p + 1]; k++) if (G.to[k] === q) { a = p; b = q; } if (a < 0) for (const p of A) for (const q of B) for (let k = G.off[q]; k < G.off[q + 1]; k++) if (G.to[k] === p) { a = p; b = q; } if (a < 0) return null; start = { a: net.ids[a], b: net.ids[b], t: o.start.t }; } if (o.z0) ids.unshift(0); if (o.z1) ids.push(0);
  return { area: o.area, name: o.name, created: new Date().toISOString(), done: false, map: '', shape: sh, mode: o.mode, km: o.km, balance: o.balance, free: o.free, prefs: { avoidRepeat: true, bike: o.bike }, pin: null, start, via: [], route: { ids, pl: o.pl, length: o.length, err: 0, score: 0 }, thumb: N.filter((_, i) => i % Math.max(1, Math.ceil(N.length / 110)) === 0 || i === N.length - 1).map(i => [Math.round(net.X[i]), Math.round(net.Y[i])]) };
}
return { encode, decode, rebuild };
})();
if (typeof module !== 'undefined') module.exports = RouteLink;
