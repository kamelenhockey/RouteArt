const fs = require('fs'), assert = require('assert');
const { E, SH, net, run, svg } = require('./try.js');
let ok = 0; const t = (name, f) => { try { const r = f(); ok++; console.log('OK  ', name, r === undefined ? '' : r); } catch (e) { console.log('FOUT', name, '\n     ', e.message); process.exitCode = 1; } };
const noNaN = r => assert(!/NaN|null|Infinity/.test(JSON.stringify({ n: r.nodes, l: r.length, e: r.err, r: r.repeat, p: r.pl })));
// kunstkaart: meters -> graden rond Groningen
const mk = (pts, ways) => { const la = 53.22, lo = 6.56, kx = 111320 * Math.cos(la * Math.PI / 180) , ky = 111290; return { version: 0.6, elements: [...pts.map(([id, x, y, tags]) => ({ type: 'node', id, lat: la + y / ky, lon: lo + x / kx, tags })), ...ways.map(([id, nodes, tags]) => ({ type: 'way', id, nodes, tags }))] }; };
const N = j => E.buildNetwork(E.parseOverpass(j));
const sq = extra => mk([[1, 0, 0], [2, 100, 0], [3, 100, 100], [4, 0, 100]], [[10, [1, 2, 3, 4, 1], { highway: 'residential' }], [11, [1, 3], { highway: 'footway', foot: 'no' }], ...(extra || [])]);
const search = (n, job) => { let last; for (const m of E.search(n, job, new Map())) last = m; return last; };
const idx = (n, ids) => ids.map(i => n.ids.indexOf(i));
t('vierkant 400 m, tweemaal = 800 m met 400 m herhaling, diagonaal verboden', () => {
  const n = N(sq()); assert.equal(n.segA.length, 4);
  const one = E.measure(n, idx(n, [1, 2, 3, 4, 1])), two = E.measure(n, idx(n, [1, 2, 3, 4, 1, 2, 3, 4, 1])), back = E.measure(n, idx(n, [1, 2, 3, 4, 1, 4, 3, 2, 1]));
  assert(Math.abs(one.length - 400) < 1.5 && one.repeat === 0); assert(Math.abs(two.length - 800) < 3 && Math.abs(two.repeat - 400) < 1.5); assert(Math.abs(back.repeat - 400) < 1.5);
  assert(!E.validateRoute(n, { nodes: idx(n, [1, 3, 4, 1]), closed: true }, {}).ok);
  const r = search(n, { points: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], closed: true, target: 400, prefs: {} });
  assert.equal(r.type, 'done', JSON.stringify(r)); const b = r.results[0]; noNaN(b); assert(Math.abs(b.length - 400) < 2 && b.repeat === 0, b.length); assert(b.score > 88, b.score);
  return `zoeker: ${b.length.toFixed(1)} m, score ${b.score}`;
});
t('visuele kruising zonder gedeelde knoop geeft geen afslag', () => {
  const n = N(mk([[1, -100, 0], [2, 100, 0], [3, 0, -100], [4, 0, 100]], [[1, [1, 2], { highway: 'footway' }], [2, [3, 4], { highway: 'footway', bridge: 'yes', layer: '1' }]]));
  const c = E.components(n, {}); assert.notEqual(c.root[0], c.root[2]);
  const G = E.buildGraph(n, {}, null, 20, 0); for (let a = 0; a < G.na; a++) { const h = G.head[a]; for (let p = G.outOff[h]; p < G.outOff[h + 1]; p++) assert.equal(G.pieceChain[G.out[p] >> 1], G.pieceChain[a >> 1]); }
  const r = search(n, { points: [[0, 5], [5, 5], [5, 0]], closed: false, target: 200, prefs: {} });
  if (r.type === 'done') for (const q of r.results) { assert(E.validateRoute(n, q, {}).ok); assert.equal(new Set(q.nodes.map(i => c.root[i])).size, 1); }
});
t('ontbrekende tussenknoop onderbreekt het segment', () => { const j = mk([[1, 0, 0], [2, 50, 0], [3, 100, 0], [4, 150, 0]], [[1, [1, 2, 99, 3, 4], { highway: 'path' }]]); assert.equal(N(j).segA.length, 2); });
t('voetgangersprofiel', () => {
  const a = (h, o) => !!E.walkAccess({ highway: h, ...o });
  for (const h of ['motorway', 'trunk', 'construction', 'proposed', 'busway', 'corridor', 'platform']) assert(!a(h), h);
  assert(E.walkAccess({ highway: 'cycleway' }).bike && !E.walkAccess({ highway: 'cycleway', foot: 'yes' }).bike && !a('cycleway', { sidewalk: 'no' }) && !a('cycleway', { foot: 'no' }) && E.walkAccess({ highway: 'path', bicycle: 'designated' }).bike);
  assert(a('cycleway', { foot: 'yes' }) && !a('cycleway', { foot: 'use_sidepath' }) && !a('footway', { access: 'private' }) && a('service', { access: 'private', foot: 'yes' }) && !a('residential', { foot: 'no' }) && a('path') && a('steps') && a('residential', { oneway: 'yes' }));
  assert(!a('tertiary', { sidewalk: 'separate' }) && !a('secondary') && a('secondary', { sidewalk: 'both' }) && !a('path', { 'access:conditional': 'no @ (2026 May 01 - 2026 June 27)' }));
  assert(!E.walkAccess({ highway: 'footway', 'oneway:foot': 'yes' }).bwd && E.walkAccess({ highway: 'residential', oneway: 'yes' }).bwd && E.walkAccess({ highway: 'pedestrian', oneway: 'yes' }).bwd);
  assert(E.nodeBlocked({ barrier: 'gate', access: 'private' }) && E.nodeBlocked({ barrier: 'gate' }) && !E.nodeBlocked({ barrier: 'bollard' }) && !E.nodeBlocked({ barrier: 'gate', foot: 'yes' }));
});
t('looprichting wordt gerespecteerd', () => { const j = sq(); j.elements.find(e => e.id === 10).tags = { highway: 'footway', 'oneway:foot': 'yes' }; const n = N(j); assert(E.validateRoute(n, { nodes: idx(n, [1, 2, 3, 4, 1]), closed: true }, {}).ok); assert(!E.validateRoute(n, { nodes: idx(n, [1, 4, 3, 2, 1]), closed: true }, {}).ok);
  const r = search(n, { points: [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]].map(p => p), closed: true, target: 400, prefs: {} }); assert(r.type === 'done' && r.results.every(q => E.validateRoute(n, q, {}).ok)); });
t('beschadigde bestanden worden geweigerd', () => { for (const j of [null, [], {}, { elements: [] }, { elements: [{ type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'x' } }] }, { elements: [{ type: 'node', id: 1, lat: 'a', lon: 2 }] }, { elements: [{ type: 'node', id: 1, lat: 53, lon: 6 }, { type: 'node', id: 2, lat: 53.1, lon: 6 }, { type: 'way', id: 1, tags: { highway: 'path' } }] }]) assert.throws(() => N(j), /[a-z]{4}/); });
const items = [], show = (r, job, label) => { const b = r.results[0]; items.push([b, E.prepareSketch(job.points, job.closed), `${label} ${(b.length / 1000).toFixed(2)} km ${b.score} rep ${Math.round(b.repeat)}`]); return `${(b.length / 1000).toFixed(2)} km, score ${b.score}, dubbel ${Math.round(b.repeat)} m, ${r.ms} ms, ${r.probed}/${r.routed}`; };
const good = (r, job) => { assert.equal(r.type, 'done', JSON.stringify({ ...r })); for (const q of r.results) { noNaN(q); const v = E.validateRoute(net, q, job.prefs); assert(v.ok, v.reason); assert(Math.abs(v.length - q.length) < 0.01); if (job.closed) assert.equal(q.nodes[0], q.nodes[q.nodes.length - 1]); } };
// zelfbedachte, asymmetrische 'handgetekende' vormen met trilling
let sd = 3; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 - 0.5;
const jit = (K, closed) => { const o = []; for (let i = 0; i < K.length - (closed ? 0 : 1); i++) { const a = K[i], b = K[(i + 1) % K.length]; for (let k = 0; k < 14; k++) o.push([a[0] + (b[0] - a[0]) * k / 14 + rnd() * 1.6, a[1] + (b[1] - a[1]) * k / 14 + rnd() * 1.6]); } return o; };
const boot = jit([[10, 60], [90, 60], [75, 85], [25, 85]], true), zeil = jit([[8, 70], [48, 70], [48, 6], [88, 62], [50, 62], [50, 70], [94, 70], [76, 90], [24, 90]], true), kat = jit([[20, 95], [20, 40], [14, 12], [32, 26], [52, 26], [70, 10], [66, 42], [70, 60], [92, 40], [96, 48], [74, 76], [70, 95]], true), rho = jit([[10, 90], [10, 10], [55, 10], [62, 30], [50, 48], [12, 50], [60, 90]], false);
const acht = []; for (let i = 0; i <= 80; i++) { const a = i / 80 * 2 * Math.PI; acht.push([50 + 26 * Math.sin(2 * a), 50 + 46 * Math.sin(a + Math.PI / 2)]); }
for (const [nm, pts, closed, T] of [['zeilboot', zeil, true, 5000], ['zeilboot', zeil, true, 8000], ['kat', kat, true, 8000], ['letter R (open)', rho, false, 6000], ['acht', acht, true, 6000]])
  t('onbekende vorm ' + nm + ' ' + T, () => { const job = { points: pts, closed, target: T, prefs: { avoidRepeat: true } }, r = run(job); good(r, job); return show(r, job, nm); });
t('acht houdt beide lussen', () => { const [b] = items[items.length - 1], xy = E.routeXY(net, b), ys = xy.map(p => p[1]), mid = (Math.min(...ys) + Math.max(...ys)) / 2; const area = f => { let s = 0; for (let i = 1; i < xy.length; i++) if (f((xy[i][1] + xy[i - 1][1]) / 2)) s += (xy[i][0] - b.pl.x) * (xy[i][1] - xy[i - 1][1]) - (xy[i][1] - b.pl.y) * (xy[i][0] - xy[i - 1][0]); return s / 2; }; const u = area(y => y > b.pl.y), d = area(y => y < b.pl.y); assert(u * d < 0 && Math.min(Math.abs(u), Math.abs(d)) > 1e5, u + ' ' + d); return `${Math.round(u)} / ${Math.round(d)} m²`; });
const st = E.snap(net, 130, 60, {}, 3000), st2 = E.snap(net, -1500, 900, {}, 3000);
t('vaste start, rondje', () => { for (const s of [st, st2]) { const job = { points: SH[1].pts, closed: true, target: 5000, prefs: { avoidRepeat: true }, start: s }, r = run(job); good(r, job); for (const q of r.results) { const p = E.routeXY(net, q)[0]; assert(Math.hypot(p[0] - s.x, p[1] - s.y) < 1e-6); } show(r, job, 'start vast'); console.log('      ', s.t.toFixed(2), r.results.map(q => q.score + '/' + (q.length / 1000).toFixed(2)).join(' '), r.ms + ' ms'); } });
t('vaste start, open lijn', () => { const job = { points: rho, closed: false, target: 6000, prefs: { avoidRepeat: true }, start: st }, r = run(job); good(r, job); for (const q of r.results) { const p = E.routeXY(net, q)[0]; assert(Math.hypot(p[0] - st.x, p[1] - st.y) < 1e-6); } return show(r, job, 'open vast'); });
t('vastgezette vorm blijft exact staan', () => { const pin = { x: 400, y: -300, rot: 0.4 }, job = { points: zeil, closed: true, target: 6000, prefs: { avoidRepeat: true }, pin }, r = run(job); good(r, job); for (const q of r.results) assert(q.pl.x === 400 && q.pl.y === -300 && q.pl.rot === 0.4); return show(r, job, 'vastgezet'); });
t('vastgezet + verre vaste start', () => { const pin = { x: 400, y: -300, rot: 0 }, job = { points: SH[0].pts, closed: true, target: 7000, prefs: { avoidRepeat: true }, pin, start: E.snap(net, -1200, 500, {}, 3000) }, r = run(job); good(r, job); return show(r, job, 'aanloop'); });
t('alleen voetpaden / geen trappen', () => { const job = { points: SH[0].pts, closed: true, target: 3000, prefs: { footOnly: true, noSteps: true } }, r = run(job); if (r.type !== 'done') return r.code; good(r, job); for (const q of r.results) for (let i = 1; i < q.nodes.length; i++) { const f = net.segF[net.segMap.get(E.segKey(q.nodes[i - 1], q.nodes[i]))]; assert((f & 4) && !(f & 8)); } return show(r, job, 'voetpad'); });
t('schuif verandert de uitkomst', () => { const o = [0, 1].map(b => { const job = { points: kat, closed: true, target: 4000, balance: b, prefs: { avoidRepeat: true } }, r = run(job); good(r, job); return r.results[0]; }); assert(Math.abs(o[0].length - 4000) <= Math.abs(o[1].length - 4000) + 5 && o[1].err <= o[0].err + 0.002, JSON.stringify(o.map(q => [q.length, q.err]))); return o.map(q => `${(q.length / 1000).toFixed(2)}/${q.score}`).join(' tegen '); });
t('stip en te korte lijn', () => { assert.equal(E.prepareSketch([[5, 5]], true), null); assert.equal(E.prepareSketch([[5, 5], [5, 5]], true), null); assert.equal(run({ points: [[5, 5]], closed: true, target: 3000 }).type, 'fail'); });
t('GPX teruglezen', () => { const job = { points: kat, closed: true, target: 8000, prefs: {} }, r = run(job), q = r.results[0], x = E.toGPX(net, q, 'Test <&> "é"'); const pts = [...x.matchAll(/lat="([\d.]+)" lon="([\d.]+)"/g)].map(m => [+m[1], +m[2]]); assert.equal(pts.length, q.nodes.length); assert.deepEqual(pts[0], pts[pts.length - 1]); let L = 0; const R = 6371008.8, d = Math.PI / 180; for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c, e] = pts[i]; const h = Math.sin((c - a) * d / 2) ** 2 + Math.cos(a * d) * Math.cos(c * d) * Math.sin((e - b) * d / 2) ** 2; L += 2 * R * Math.asin(Math.sqrt(h)); } assert(Math.abs(L / q.length - 1) < 0.01); assert(!/<time|<ele/.test(x)); return `afwijking ${((L / q.length - 1) * 100).toFixed(2)}%`; });
svg(items, '/home/claude/data/test.png').then(() => console.log(ok, 'geslaagd'));
