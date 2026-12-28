/* Route volgen: afslagen bepalen, positie op de route bijhouden en Nederlandse aanwijzingen maken. Puur rekenwerk, los van het scherm. */
const RouteNav = (() => {
'use strict';
const DEG = 180 / Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = a => { while (a > 180) a -= 360; while (a <= -180) a += 360; return a; };
const bearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * DEG + 360) % 360; // 0 = noord, met de klok mee

function lengths(xy) { const c = [0]; for (let i = 1; i < xy.length; i++) c.push(c[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1])); return c; }
function at(R, d) { const c = R.cum, n = c.length - 1; d = clamp(d, 0, c[n]); let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= d) lo = m; else hi = m; } const u = (d - c[lo]) / ((c[hi] - c[lo]) || 1), a = R.xy[lo], b = R.xy[hi]; return [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), lo]; }

/* Aantal straten en paden per knoop, ook wegen waar je zelf niet loopt: daar zie je onderweg immers ook een kruising. */
function streets(net, raw) {
  if (net.navDeg) return net.navDeg; const nb = new Map(), add = (a, b) => { let s = nb.get(a); if (!s) nb.set(a, s = new Set()); s.add(b); };
  for (const w of raw.ways) if (w.tags.highway && !/^(construction|proposed|corridor|elevator|platform)$/.test(w.tags.highway)) for (let i = 1; i < w.refs.length; i++) { const a = w.refs[i - 1], b = w.refs[i]; if (a >= 0 && b >= 0 && a !== b) { add(a, b); add(b, a); } }
  return (net.navDeg = nb);
}
const KIND = { footway: 'het voetpad', path: 'het pad', cycleway: 'het fietspad', steps: 'de trap', pedestrian: 'het voetgangersgebied', track: 'het pad', service: 'de zijweg' };

/* route: {nodes, closed, start}, xy: punten in meters */
function plan(E, net, raw, route, xy) {
  const R = { xy, cum: lengths(xy), closed: !!route.closed }, N = route.nodes, n = N.length, nb = streets(net, raw), L = R.L = R.cum[n - 1];
  const wayAt = i => { i = clamp(i, 0, n - 2); let a = N[i], b = N[i + 1]; if (a === net.n || b === net.n) { a = route.start.a; b = route.start.b; } const s = net.segMap.get(E.segKey(a, b)); return s === undefined ? null : raw.ways[net.segW[s]].tags; };
  const label = d => { const t = wayAt(at(R, d)[2]); return !t ? '' : t.name || KIND[t.highway] || ''; };
  const raws = [];
  for (let i = 1; i < n - 1; i++) {
    const d = R.cum[i], w = Math.min(18, d, L - d); if (w < 3) continue; const p = xy[i], inn = bearing(at(R, d - w), p), out = bearing(p, at(R, d + w)), a = norm(out - inn), deg = N[i] === net.n ? 2 : (nb.get(N[i]) || new Set()).size;
    const back = N[i - 1] === N[i + 1];
    if (back) { raws.push({ i, d, a: 180 }); continue; }
    if (deg < 3) continue;
    if (Math.abs(a) >= 38) { raws.push({ i, d, a }); continue; }
    // Splitsing: ligt een andere tak rechter vooruit dan die van ons?
    for (const q of nb.get(N[i])) { if (q === N[i - 1] || q === N[i + 1]) continue; const o = norm(bearing(p, [net.X[q], net.Y[q]]) - inn); if (Math.abs(o) < Math.abs(a) - 8 && Math.abs(o) < 35 && Math.abs(a) > 14) { raws.push({ i, d, a, fork: true }); break; } }
  }
  const cues = [];
  for (let k = 0; k < raws.length;) {
    let e = k; while (e + 1 < raws.length && raws[e + 1].d - raws[e].d <= 22 && raws[e + 1].d - raws[k].d <= 42 && Math.abs(raws[e].a) < 170 && Math.abs(raws[e + 1].a) < 170) e++;
    const s = raws[k], t = raws[e]; let a = s.a;
    if (e > k) { const w0 = Math.min(20, s.d), w1 = Math.min(20, L - t.d); a = norm(bearing(at(R, t.d), at(R, t.d + w1)) - bearing(at(R, s.d - w0), at(R, s.d))); }
    const c = { d: s.d, end: t.d, a, name: label(Math.min(L, t.d + 14)), was: label(Math.max(0, s.d - 14)) };
    if (e > k && Math.abs(a) < 32) { // links-rechts vlak achter elkaar: alleen noemen als je echt opzij gaat
      const p = at(R, s.d - Math.min(20, s.d)), q = at(R, s.d), r = at(R, t.d + Math.min(12, L - t.d)), h = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = ((r[0] - q[0]) * (q[1] - p[1]) - (r[1] - q[1]) * (q[0] - p[0])) / h;
      if (Math.abs(side) >= 9) { c.kind = 'jog'; c.a = side > 0 ? 45 : -45; cues.push(c); }
    } else if (Math.abs(a) >= 150) { c.kind = 'uturn'; cues.push(c); }
    else if (Math.abs(a) >= 32 || s.fork) { c.kind = Math.abs(a) >= 110 ? 'sharp' : Math.abs(a) >= 45 ? 'turn' : 'keep'; if (!(c.kind === 'keep' && !s.fork && e === k && Math.abs(a) < 38)) cues.push(c); }
    k = e + 1;
  }
  cues.push({ d: L, end: L, a: 0, kind: 'finish', name: '', was: '' });
  R.cues = cues; return R;
}
function rotate(R, base) { // rondje: begin waar je staat
  if (!R.closed || base < 1 || base > R.L - 1) return R; const p = at(R, base), i = p[2], q = [p[0], p[1]], xy = [q].concat(R.xy.slice(i + 1), R.xy.slice(1, i + 1), [q.slice()]);
  const cues = R.cues.filter(c => c.kind !== 'finish').map(c => { const d = (c.d - base + R.L) % R.L; return { ...c, d, end: d + (c.end - c.d) }; }).filter(c => c.d > 4 && c.d < R.L - 4).sort((a, b) => a.d - b.d);
  const out = { xy, cum: lengths(xy), closed: true, base }; out.L = out.cum[out.cum.length - 1]; cues.push({ d: out.L, end: out.L, a: 0, kind: 'finish', name: '', was: '' }); out.cues = cues; return out;
}
function nearest(R, x, y, lo, hi, cost) {
  const c = R.cum; let b = null; let i = Math.max(1, at(R, Math.max(0, lo))[2] + 1);
  for (; i < c.length && c[i - 1] <= hi; i++) { const p = R.xy[i - 1], q = R.xy[i], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy; if (!l2) continue; const t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / l2, 0, 1), d = c[i - 1] + t * (c[i] - c[i - 1]); if (d < lo - 1 || d > hi + 1) continue; const X = p[0] + t * dx, Y = p[1] + t * dy, e = Math.hypot(X - x, Y - y), v = e + (cost ? cost(d, dx, dy) : 0); if (!b || v < b.v) b = { v, dist: e, d, x: X, y: Y }; }
  return b;
}

/* ---- Tekst ---- */
const side = a => a > 0 ? 'rechts' : 'links';
function action(c) { return c.kind === 'finish' ? 'einde van je route' : c.kind === 'uturn' ? 'omkeren' : c.kind === 'jog' ? 'even ' + side(c.a) + ' en dan ' + side(-c.a) : c.kind === 'sharp' ? 'scherp ' + side(c.a) : c.kind === 'keep' ? side(c.a) + ' aanhouden' : side(c.a) + 'af'; }
const place = c => c.name && c.kind !== 'uturn' && c.kind !== 'finish' && c.name !== c.was ? c.name : '';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const near10 = m => Math.max(10, Math.round(m / 10) * 10);
const metres = m => m >= 950 ? (Math.round(m / 100) / 10).toFixed(1).replace('.', ',').replace(',0', '') + ' kilometer' : (m > 200 ? Math.round(m / 50) * 50 : near10(m)) + ' meter';

/* ---- Volgen ---- */
function follow(R0) {
  let R = R0, mode = 'wait', p = 0, last = null, v = 2.7, bad = 0, badT = 0, good = 0, idx = 0, said = 0, weak = 0, begin = 0, face = null, mark = null, tOn = null, tEnd = null; const bins = new Set(); let total = Math.max(1, Math.ceil(R0.L / 10));
  const S = { get R() { return R; }, get mode() { return mode; }, get p() { return p; }, get coverage() { return Math.min(1, bins.size / total); }, get begin() { return begin; } };
  const startAt = d => { if (R0.closed) { begin = d; R = rotate(R0, d); p = 0; } else p = d; mode = 'on'; idx = 0; said = 0; while (idx < R.cues.length - 1 && R.cues[idx].d <= p + 3) idx++; };
  S.resume = (d, base, cov, when) => { if (Number.isFinite(when)) tOn = when; if (R0.closed && base) { begin = base; R = rotate(R0, base); } p = d; mode = 'on'; idx = 0; while (idx < R.cues.length - 1 && R.cues[idx].d <= p + 3) idx++; for (const b of cov || []) bins.add(b); };
  S.bins = () => [...bins];
  S.update = f => { // f: {x, y, acc, t (s), speed?}
    const say = [], dt = last ? clamp(f.t - last.t, 0, 30) : 0, acc = Number.isFinite(f.acc) ? f.acc : 15;
    if (last && dt > 0.3) { const s = Number.isFinite(f.speed) && f.speed >= 0 ? f.speed : Math.hypot(f.x - last.x, f.y - last.y) / dt; if (s < 9) v += (s - v) * Math.min(1, dt / 8); }
    if (!mark) mark = f; else if (Math.hypot(f.x - mark.x, f.y - mark.y) > Math.max(9, acc * 0.7)) { face = bearing([mark.x, mark.y], [f.x, f.y]); mark = f; }
    last = f; let ev = null, tgt = null; const out = {};
    if (mode === 'done') return { mode, p: R.L, left: 0, say, ev, v };
    if (acc > 65) weak++; else weak = 0;
    if (mode === 'wait') {
      const b = R0.closed ? nearest(R0, f.x, f.y, 0, R0.L) : nearest(R0, f.x, f.y, 0, Math.min(60, R0.L)), any = nearest(R0, f.x, f.y, 0, R0.L), lim = Math.max(25, Math.min(45, acc + 8)); tgt = b;
      if (acc <= 65 && (b.dist <= lim || (!R0.closed && any.dist <= 15 && any.d < R0.L * 0.6))) { startAt(b.dist <= lim ? b.d : any.d); ev = 'start'; tOn = f.t; const c = R.cues[idx]; say.push('Daar gaan we. ' + metres(R.L - p) + ' te gaan.' + (c.kind !== 'finish' && c.d - p > 25 ? ' Over ' + metres(c.d - p) + ' ' + action(c) + (place(c) ? ', ' + place(c) : '') + '.' : '')); if (c.d - p <= 110) said = 1; tgt = null; }
    }
    // Loop je tegen de richting van een stuk in, dan ben je waarschijnlijk al op de terugweg over dezelfde straat.
    const against = (dx, dy) => face === null || v < 0.8 ? 0 : Math.max(0, Math.abs(norm(Math.atan2(dx, dy) * DEG - face)) - 100) / 80 * 18;
    // Een tijd geen positie gehad (scherm op slot, tunnel): zoek ruim vooruit langs de route waar je nu bent.
    const away = tOn === null ? 0 : f.t - tOn; let back = false;
    if (mode === 'on' && away > 12 && acc <= 65) {
      const exp = p + v * away, b = nearest(R, f.x, f.y, p - 35, p + away * 6.5 + acc + 60, d => Math.min(30, 0.04 * Math.abs(d - exp))), lim = Math.max(27, Math.min(48, acc * 1.1 + 10));
      if (b && b.dist <= lim) { const p0 = p; p = Math.max(p0, b.d); out.gapM = p - p0; out.gapS = away; if (away < 5400 && out.gapM / away < 7.5) for (let q = Math.floor(p0 / 10); q <= Math.floor(p / 10); q++) bins.add(q); idx = 0; said = 0; while (idx < R.cues.length - 1 && R.cues[idx].d <= p + 3) idx++; bad = 0; back = true; tgt = b; tOn = f.t; ev = 'gap'; if (away > 25) { const c = R.cues[idx]; say.push('We gaan verder.' + (c.d - p <= 150 && c.kind !== 'finish' ? ' Over ' + metres(c.d - p) + ' ' + action(c) + '.' : '')); if (c.d - p <= 150) said = 1; } }
    }
    if (mode === 'on' || mode === 'off') {
      const ahead = Math.max(70, dt * Math.max(5, v * 2) + acc + 45), exp = p + v * dt, b = nearest(R, f.x, f.y, p - 35, p + ahead, (d, dx, dy) => 0.15 * Math.abs(d - exp) + against(dx, dy)), lim = Math.max(27, Math.min(48, acc * 1.1 + 10));
      if (mode === 'on' && !back) {
        if (b && b.dist <= lim) { p = Math.max(p - 6, b.d); bad = 0; tgt = b; tOn = f.t; }
        else if (acc <= 65) { if (!bad) badT = f.t; bad++; if (bad >= 3 && f.t - badT >= 4) { mode = 'off'; good = 0; ev = 'off'; } }
      }
      if (mode === 'off') {
        tgt = nearest(R, f.x, f.y, Math.max(0, p - 150), R.L, (d, dx, dy) => 0.03 * Math.abs(d - p) + against(dx, dy) * 0.5); if (tgt && tgt.dist <= Math.max(16, Math.min(28, acc + 5))) good++; else good = 0;
        if (good >= 2) { const skip = tgt.d - p; p = tgt.d; mode = 'on'; tOn = f.t; bad = 0; ev = 'back'; idx = 0; said = 0; while (idx < R.cues.length - 1 && R.cues[idx].d <= p + 3) idx++; const c = R.cues[idx]; say.push('Je bent weer op de route.' + (c.d - p <= 120 && c.kind !== 'finish' ? ' Over ' + metres(c.d - p) + ' ' + action(c) + '.' : '')); if (c.d - p <= 110) said = 1; out.skipped = skip; }
        else if (ev === 'off' || (out.remind = f.t - (S.t0 || 0) > 25)) { S.t0 = f.t; const br = bearing([f.x, f.y], [tgt.x, tgt.y]); out.toRoute = br; say.push((ev === 'off' ? 'Je bent van de route af. ' : '') + 'De route ligt ' + metres(tgt.dist) + ' ' + where(face === null ? null : norm(br - face), br) + '.'); }
      }
      if (mode === 'on') {
        for (let b2 = Math.floor((tgt ? tgt.d : p) / 10), k = 0; k < 2; k++) if (b2 - k >= 0) bins.add(b2 - k);
        while (idx < R.cues.length - 1 && p > Math.max(R.cues[idx].d + 4, R.cues[idx].end - 2)) { idx++; said = said === 3 ? 1 : 0; }
        const c = R.cues[idx], gap = c.d - p, nx = R.cues[idx + 1];
        if (c.kind === 'finish') { if (gap > 16) tEnd = null; else if (tEnd === null) tEnd = f.t; if (gap <= 3 || gap <= 16 && f.t - tEnd >= 7) { mode = 'done'; ev = 'done'; say.push('Klaar! Je tekening is af.'); } else if (gap <= 110 && gap > 30 && !said) { said = 1; say.push('Nog ' + metres(gap) + '.'); } }
        else {
          const early = clamp(v * 22, 45, 90), now = clamp(v * 5 + 6, 14, 26), both = nx && nx.kind !== 'finish' && nx.d - c.end < 42;
          if (gap <= now && said < 2) { say.push(cap(action(c)) + (place(c) ? ', ' + place(c) : '') + (both ? ', en dan meteen ' + action(nx) : '') + '.'); said = both ? 3 : 2; }
          else if (gap <= early && gap > now + 12 && said < 1) { say.push('Over ' + metres(gap) + ' ' + action(c) + (place(c) ? ', ' + place(c) : '') + '.'); said = 1; }
        }
      }
    }
    const c = R.cues[idx];
    return Object.assign(out, { mode, ev, say, p, left: R.L - p, v, weak: weak >= 5, cue: mode === 'on' ? c : null, gap: c ? c.d - p : 0, then: mode === 'on' && R.cues[idx + 1] && R.cues[idx + 1].kind !== 'finish' ? R.cues[idx + 1] : null, target: tgt, course: mode === 'on' ? bearing(at(R, p), at(R, Math.min(R.L, p + 22))) : null });
  };
  return S;
}
const where = (a, b) => a === null ? wind(b) : Math.abs(a) < 35 ? 'recht voor je' : Math.abs(a) > 145 ? 'recht achter je' : (a > 0 ? 'rechts ' : 'links ') + (Math.abs(a) < 65 ? 'voor je' : Math.abs(a) > 115 ? 'achter je' : 'van je');
function wind(b) { return ['naar het noorden', 'naar het noordoosten', 'naar het oosten', 'naar het zuidoosten', 'naar het zuiden', 'naar het zuidwesten', 'naar het westen', 'naar het noordwesten'][Math.round(b / 45) % 8]; }

/* Nagebootste loper, voor de proefloop en voor de tests. */
function runner(R, o) {
  o = o || {}; let d = o.from || 0, t = 0, ex = 0, ey = 0, seed = o.seed || 5; const g = () => { let s = 0; for (let i = 0; i < 6; i++) { seed = (seed * 48271) % 2147483647; s += seed / 2147483647; } return (s - 3) * 1.41; }, noise = o.noise === undefined ? 3.5 : o.noise;
  return { get d() { return d; }, step(dt) { t += dt; d += (o.speed || 2.8) * dt; ex += (-ex * 0.15 + g() * noise * 0.5) * Math.min(1, dt); ey += (-ey * 0.15 + g() * noise * 0.5) * Math.min(1, dt); let q = at(R, R.closed ? ((d % R.L) + R.L) % R.L : Math.min(d, R.L)); if (o.detour) q = o.detour(d, q) || q; return { x: q[0] + ex, y: q[1] + ey, acc: o.acc || 6, t, speed: o.speed || 2.8 }; } };
}
return { plan, rotate, follow, runner, nearest, at, bearing, norm, action, place, metres, cap, wind };
})();
if (typeof module !== 'undefined') module.exports = RouteNav;
