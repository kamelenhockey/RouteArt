/* Loopverslag: afstand, tijd, tempo per kilometer en hoogte uit losse gps-punten. Puur rekenwerk, los van het scherm. */
const RunLog = (() => {
'use strict';
const num = v => typeof v === 'number' && Number.isFinite(v), GAP = 12, CHUNK = 120;
function create(old) {
  const S = { fl: 0, rm: 0, am: 8, m: 0, mv: 0, still: 0, filled: 0, filledS: 0, t0: 0, tl: 0, splits: [], alt: [] };
  if (old && ['fl', 'rm', 'am', 'm', 'mv', 'still', 'filled', 'filledS', 't0', 'tl'].every(k => num(old[k]) && old[k] >= 0) && Array.isArray(old.splits) && old.splits.every(num) && Array.isArray(old.alt) && old.alt.every(q => Array.isArray(q) && q.length === 3 && q.every(num))) Object.assign(S, old, { splits: old.splits.slice(), alt: old.alt.map(q => q.slice()) });
  let sp = null, k = null, run = null, slowT = 0, slowG = 0, bucket = null, shown = S.m;
  // Kalmanfilter met vaste snelheid: haalt het zenuwachtige springen van gps uit de lijn, anders loop je op papier te ver
  const smooth = (f, dt) => {
    let r = Math.max(3, (f.acc || 8) * 0.5) ** 2; if (k) { const e = Math.hypot(f.x - k.x - k.vx * dt, f.y - k.y - k.vy * dt) / Math.max(6, (f.acc || 8) * 0.9); if (e > 1) r *= e * e * e; } // een sprong telt nauwelijks mee
    if (!k) { k = { x: f.x, y: f.y, vx: 0, vy: 0, a: r, b: 0, c: 9 }; return 0; }
    const q = 0.55, a = k.a + 2 * dt * k.b + dt * dt * k.c + q * dt ** 4 / 4, b = k.b + dt * k.c + q * dt ** 3 / 2, c = k.c + q * dt * dt, g = a / (a + r), h = b / (a + r);
    const px = k.x + k.vx * dt, py = k.y + k.vy * dt, ex = f.x - px, ey = f.y - py, x = px + g * ex, y = py + g * ey, d = Math.hypot(x - k.x, y - k.y);
    k = { x, y, vx: k.vx + h * ex, vy: k.vy + h * ey, a: (1 - g) * a, b: (1 - g) * b, c: c - h * b }; return d;
  };
  // Zonder route: de snelheid die de telefoon zelf meet (doppler) is rustiger dan het verschil tussen punten, dat door gps-ruis altijd iets te lang uitvalt.
  const own = c => c.vt > 0.8 * c.t && Math.abs(c.v - c.g) <= 0.16 * c.g + 10 ? 0.8 * c.v + 0.2 * c.g : c.g;
  // Op de route is de afstand langs de straat nauwkeuriger dan losse gps-punten. Verschillen ze te veel, dan telt de gps.
  const best = c => { const r = c.p1 - c.p0, over = c.g - r; return c.on && over <= 0.3 * c.g + 8 + (c.acc || 0) && -over <= 0.13 * c.g + 8 ? Math.max(0, r) : own(c); };
  const close = () => { if (run) { const b = best(run); S.m += b; if (run.on && b === Math.max(0, run.p1 - run.p0)) S.rm += b; } run = null; };
  const total = () => shown = Math.max(shown, S.m + (run ? best(run) : 0));
  let m0 = S.m, v0 = S.mv; // tijd op de hele kilometer, ook als die midden in een stuk zonder gps ligt
  const marks = () => { const out = [], m = total(); while (m >= (S.splits.length + 1) * 1000) { const q = (S.splits.length + 1) * 1000; S.splits.push(m > m0 ? v0 + (S.mv - v0) * Math.max(0, Math.min(1, (q - m0) / (m - m0))) : S.mv); out.push(S.splits.length); } m0 = m; v0 = S.mv; return out; };
  const L = {
    get m() { return total(); }, get mv() { return S.mv + slowT; }, get still() { return S.still; }, get filled() { return S.filled; }, get splits() { return S.splits; }, get begun() { return S.t0 > 0; },
    /* f: {x, y, acc, t, speed, alt, altAcc}; u: uitkomst van de routevolger {mode, p, gapM} */
    add(f, u) {
      const acc = num(f.acc) ? f.acc : 15; if (acc > 65) return []; S.am += (acc - S.am) / 60;
      if (num(f.alt) && num(f.altAcc) && f.altAcc > 0 && f.altAcc <= 30) { if (!bucket || f.t - bucket.t >= 5) { if (bucket) S.alt.push([Math.round(bucket.t), Math.round(bucket.s / bucket.n * 10) / 10, Math.round(bucket.a / bucket.n * 10) / 10]); bucket = { t: f.t, s: 0, a: 0, n: 0 }; } bucket.s += f.alt; bucket.a += f.altAcc; bucket.n++; }
      const on = !!u && u.mode === 'on' || !!u && u.mode === 'done', p = u ? u.p : 0;
      if (!S.t0) { S.t0 = S.tl = f.t; smooth(f, 1); if (on) run = { on, p0: p, p1: p, g: 0 }; L.xy = [f.x, f.y]; return []; }
      const dt = f.t - S.tl; if (dt <= 0) return []; S.tl = f.t;
      if (dt > GAP) { // scherm op slot of geen signaal: vul aan langs de route, anders in een rechte lijn
        close(); if (slowT) { S.still += slowT; slowT = slowG = 0; } const line = L.xy ? Math.hypot(f.x - L.xy[0], f.y - L.xy[1]) : 0, way = u && num(u.gapM) && u.gapM >= line * 0.8 - 15 && u.gapM / dt < 7.5 ? u.gapM : null, m = way === null ? line : Math.max(way, 0);
        if (m / dt >= 0.45 && m / dt < 7.5) { S.m += m; S.mv += dt; S.filled += m; S.filledS += dt; if (way === null) S.fl += m; } else S.still += dt;
        k = null; smooth(f, 1); L.xy = [f.x, f.y]; run = { on, p0: p, p1: p, g: 0 }; return marks();
      }
      const d = smooth(f, dt), v = Math.hypot(k.vx, k.vy), told = num(f.speed) && f.speed >= 0; if (told) sp = sp === null ? f.speed : sp + (f.speed - sp) * Math.min(1, dt * 0.6); else sp = null;
      const slow = told ? sp < (L.idle || slowT ? 0.9 : 0.6) && v < 3 : v < (L.idle || slowT ? 0.9 : 0.75); L.xy = [f.x, f.y];
      if (run && run.on !== on) close(); if (!run) run = { on, p0: on ? p : 0, p1: on ? p : 0, g: 0 };
      if (slow) { slowT += dt; slowG += d; if (slowT > 7) { S.still += slowT; slowT = slowG = 0; L.idle = true; } if (L.idle) { S.still += slowT; slowT = slowG = 0; } }
      else { L.idle = false; S.mv += dt + slowT; run.acc = Math.max(run.acc || 0, acc); run.g += d + slowG; run.t = (run.t || 0) + dt; if (told) { run.v = (run.v || 0) + (f.speed + (run.sp === undefined ? f.speed : run.sp)) / 2 * dt; run.vt = (run.vt || 0) + dt; run.sp = f.speed; } slowT = slowG = 0; if (on) run.p1 = p; if (run.g >= CHUNK) { close(); run = { on, p0: p, p1: p, g: 0, sp: told ? f.speed : undefined }; } }
      return marks();
    },
    end() { close(); S.mv += slowT; slowT = 0; if (bucket && bucket.n) { S.alt.push([Math.round(bucket.t), bucket.s / bucket.n, bucket.a / bucket.n]); bucket = null; } S.m = Math.max(S.m, shown); return L.result(); },
    result() { const e = climb(S.alt, S.tl - S.t0); return { m: total(), mv: S.mv + slowT, still: S.still, s: S.tl - S.t0, filled: S.filled, splits: S.splits.slice(), guess: S.fl, margin: 6 + S.am * 0.8 + S.rm * 0.01 + (S.filled - S.fl) * 0.02 + S.fl * 0.35 + Math.max(0, total() - S.rm - S.filled) * 0.03, ...e }; },
    state() { const c = { ...S, m: total(), mv: S.mv + slowT, alt: S.alt.map(q => q.slice()), splits: S.splits.slice() }; return c; }
  };
  return L;
}
/* Hoogte: mediaan tegen uitschieters, dan middelen over een halve minuut, en pas tellen als het verschil groter is dan de ruis. */
function climb(A, secs) {
  if (A.length < 12 || A.length * 5 < secs * 0.4) return { up: null, down: null, range: null };
  const med = A.map((q, i) => { const w = A.slice(Math.max(0, i - 2), i + 3).map(p => p[1]).sort((a, b) => a - b); return w[w.length >> 1]; });
  const avg = med.map((_, i) => { let s = 0, w = 0; for (let j = Math.max(0, i - 6); j <= Math.min(med.length - 1, i + 6); j++) if (Math.abs(A[j][0] - A[i][0]) <= 32) { const g = 1 - Math.abs(j - i) / 7; s += med[j] * g; w += g; } return s / w; });
  const as = A.map(q => q[2]).sort((a, b) => a - b), h = Math.max(2, Math.min(5, as[as.length >> 1] * 0.45)); let up = 0, down = 0, ref = avg[0], hi = ref, lo = ref, dir = 0, top = ref, bot = ref;
  for (const a of avg) { top = Math.max(top, a); bot = Math.min(bot, a);
    if (dir >= 0) { if (a > hi) hi = a; if (hi - a >= h) { if (hi > ref) up += hi - ref; ref = hi; lo = a; dir = -1; continue; } }
    if (dir <= 0) { if (a < lo) lo = a; if (a - lo >= h) { if (ref > lo) down += ref - lo; ref = lo; hi = a; dir = 1; } } }
  if (dir > 0) up += hi - ref; else if (dir < 0) down += ref - lo; else if (hi - ref >= h) up += hi - ref; else if (ref - lo >= h) down += ref - lo;
  return { up, down, range: top - bot };
}
/* Zeef vooraf: een punt dat plots tientallen meters verspringt, is een gps-fout en geen sprint. Houdt de sprong aan, dan geloven we hem. */
function sieve() {
  let l = null, vx = 0, vy = 0, no = 0;
  return f => {
    const acc = num(f.acc) ? f.acc : 15, dt = l ? f.t - l.t : 0; if (!l || dt <= 0 || dt > GAP) { l = f; vx = vy = 0; no = 0; return true; }
    const e = Math.hypot(f.x - l.x - vx * dt, f.y - l.y - vy * dt), way = Math.hypot(f.x - l.x, f.y - l.y);
    if (acc <= 65 && no < 6 && e > 14 + acc * 0.9 + dt * 1.5 && way / dt > 6.5) { no++; return false; }
    if (no >= 6) { vx = vy = 0; } else { const g = Math.min(0.5, dt * 0.25); vx += ((f.x - l.x) / dt - vx) * g; vy += ((f.y - l.y) / dt - vy) * g; const s = Math.hypot(vx, vy); if (s > 7) { vx *= 7 / s; vy *= 7 / s; } }
    no = 0; l = f; return true;
  };
}
return { create, climb, sieve };
})();
if (typeof module !== 'undefined') module.exports = RunLog;
