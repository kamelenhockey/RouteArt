/* ================================================================== Route lopen: live positie, afslagen, stem */
const NAV = RouteNav, LOOPKEY = 'routeart.loop.v1', iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), q = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + q : m + ':' + q; };
const spokenPace = s => { const m = Math.floor(Math.round(s) / 60), q = Math.round(s) % 60; return m + (m === 1 ? ' minuut' : ' minuten') + (q ? ' en ' + q + (q === 1 ? ' seconde' : ' seconden') : '') + ' per kilometer.'; };
const pace = (m, s) => m > 60 && s > 20 ? clock(s / m * 1000) : '–';
const ARROW = { turn: 'M13 43V24a9 9 0 0 1 9-9h16M29 5l10 10-10 10', sharp: 'M12 43V14l22 20M36 19v16H20', keep: 'M17 43V30L34 13M20 12h15v15', uturn: 'M13 43V18a9.5 9.5 0 0 1 19 0v17M22 26l10 10 10-10', jog: 'M12 43V28h20V8M22 17L32 7l10 10', finish: 'M14 43V7h23l-7 9 7 9H14', ahead: 'M24 43V7M12 19L24 7l12 12' };
const toXY = c => { const n = run && run.proj || net; return { x: (c.longitude - n.lonC) * n.kx + (n.dx || 0), y: (c.latitude - n.latC) * n.ky, acc: c.accuracy }; };
const toGeo = (x, y) => { const n = run && run.proj || net; return [n.latC + y / n.ky, n.lonC + (x - (n.dx || 0)) / n.kx]; };
const onMap = (p, m) => p.x > net.minX - m && p.x < net.maxX + m && p.y > net.minY - m && p.y < net.maxY + m;
let plan0 = null;
function openRun() {
  const r = cur(); if (!ready()) return; stopIntro(); endPlay(); plan0 = NAV.plan(E, net, map.raw, r, r.xy);
  $('drWhat').textContent = r.job.name + ', ' + kmTxt(r.length) + ' km met ' + (plan0.cues.length - 1) + ' aanwijzingen.';
  $('drHow').textContent = !WEB ? 'Live volgen met je eigen positie werkt in de webapp op je telefoon. Hier kun je zien en horen hoe dat gaat met een proefloop.' : (r.closed ? 'Loop naar de route. Je kunt overal op het rondje beginnen, de app start vanzelf.' : 'Loop naar het beginpunt, de app start vanzelf.') + ' Telefoon in je zak? Tik tijdens het lopen op Zakmodus: je scherm wordt zwart, gps en stem lopen door. Gebruik niet de zijknop, want dan stopt de gps.';
  $('drLive').hidden = !WEB; $('drSim').className = WEB ? '' : 'primary'; $('drList').open = false;
  const L = $('cueList'); L.textContent = ''; for (const c of plan0.cues) { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('div'); a.textContent = c.d >= 1000 ? kmTxt(c.d) + ' km' : mTxt(c.d); b.textContent = c.kind === 'finish' ? 'Einde' : NAV.cap(NAV.action(c)) + (NAV.place(c) ? ', ' + NAV.place(c) : ''); li.append(a, b); L.append(li); }
  $('dRun').showModal();
}
/* Stem */
let voice = null; const pickVoice = () => { try { const V = speechSynthesis.getVoices().filter(v => /^nl/i.test(v.lang)); voice = V.find(v => /nl[-_]NL/i.test(v.lang)) || V[0] || null; } catch (_) {} };
if ('speechSynthesis' in window) { pickVoice(); try { speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (_) {} }
function speak(t, first) { if (!run || !run.voice || !('speechSynthesis' in window)) return; try { if (!first) speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'nl-NL'; if (voice) u.voice = voice; speechSynthesis.speak(u); } catch (_) {} }
/* Scherm aan houden */
async function stayAwake() { if (!run || run.sim) return; run.awake = false; try { if ('wakeLock' in navigator) { run.lock = await navigator.wakeLock.request('screen'); if (run) run.awake = true; } } catch (_) {} warn(); }

function startRun(live, session) {
  if (!ready()) return; if ($('dRun').open) $('dRun').close(); const r = cur(); if (picking) setPicking(false); gizmo = false; showMode(); compare(false); reveal = null; fly = null; note(null);
  const R0 = plan0 && plan0.xy === r.xy ? plan0 : NAV.plan(E, net, map.raw, r, r.xy);
  run = { r, R0, f: NAV.follow(R0), live, sim: live ? null : NAV.runner(R0, { speed: 2.9, noise: 2.5 }), voice: $('drVoice').checked, pos: null, show: null, turn: 0, turnShow: 0, north: false, free: false, z: 1.45, track: [], log: RunLog.create(session && session.log), sieve: RunLog.sieve(), u: null, t0: 0, at: performance.now(), lastFix: performance.now(), rec: makeRec(r, freeName(r)), awake: true, saved: 0, name: r.job.name, place: place(), area: map.area };
  if (live) { try { run.code = codeFor(r); } catch (_) {} }
  if (session) { run.f.resume(session.p, session.begin, session.bins, session.at / 1000); run.track = session.track; run.t0 = session.t0; const e = run.track[run.track.length - 1]; if (e) run.log.xy = [e[0], e[1]]; }
  showNav(false);
  const p = NAV.at(R0, 0); view.z = run.z; view.x = p[0]; view.y = p[1]; runSize(); navText(null); stats();
  speak(live ? (session ? 'We gaan verder.' : r.closed ? 'Loop naar de route, dan begin ik vanzelf.' : 'Loop naar het beginpunt.') : 'Proefloop. Zo klinkt het onderweg.', true);
  if (live) { watchMe(); stayAwake(); }
  else { run.simT = Date.now() / 1000; run.tick = setInterval(() => { if (!run || document.hidden) return; const s = run.sim.step(1); onFix({ ...s, t: s.t }); }, 330); }
  run.sec = setInterval(() => { stats(); warn(); }, 1000); stage.focus({ preventScroll: true });
}
function showNav(open) {
  document.body.classList.add('nav'); $('nav').hidden = false; $('nVoice').setAttribute('aria-pressed', run.voice); $('nNorth').setAttribute('aria-pressed', run.north); $('nStop').classList.remove('sure'); stopTxt('Stop'); $('navBack').hidden = true; pocket(false); $('navArrow').parentNode.classList.remove('line');
  $('nL1').textContent = open ? 'Tijd' : 'Te gaan'; $('nL2').textContent = open ? 'Gem. tempo' : 'Tijd'; $('nL3').textContent = open ? 'Tempo nu' : 'Gem. tempo';
}
const noLoc = again => note('RouteArt mag je locatie niet zien.' + (iOS ? ' Ga naar Instellingen, Privacy en beveiliging, Locatievoorzieningen, Safari-websites en kies ‘Tijdens gebruik’ met ‘Exacte locatie’ aan.' + (standalone ? ' Lukt het dan nog niet, open RouteArt dan in Safari zelf.' : '') : ' Sta locatie toe voor deze site in je browser.'), [['Probeer opnieuw', () => { note(null); again(); }]]);
function watchMe() { if (run.watch !== undefined) navigator.geolocation.clearWatch(run.watch); run.watch = navigator.geolocation.watchPosition(g => { const c = g.coords, v = a => a === null || a === undefined ? NaN : a; const now = Date.now(), at = Math.abs(g.timestamp - now) < 4000 ? g.timestamp : now, t = Math.max(run && run.now ? run.now + 0.001 : 0, at / 1000); if (run) onFix({ ...toXY(c), t, speed: v(c.speed), alt: v(c.altitude), altAcc: v(c.altitudeAccuracy) }); }, noGps, { enableHighAccuracy: true, maximumAge: 1000, timeout: 25000 }); }
function noGps(e) {
  if (!run) return; if (e.code === 1) { const o = run.open; endRun(); noLoc(o ? openFree : openRun); }
  else { run.noFix = true; warn(); }
}
function onFix(q) {
  const now = q.t; run.noFix = false; run.lastFix = performance.now(); if (run.live && !run.sieve(q)) return; const far = !onMap(q, 400); run.far = far; const u = run.f.update(q); run.u = u; run.pos = q; if (!run.show) run.show = { x: q.x, y: q.y };
  if (u.ev === 'start' && !run.t0) { run.t0 = now; run.clock0 = performance.now(); }
  const extra = []; run.now = now; if (run.t0) {
    const T = run.track, l = T[T.length - 1], d = l ? Math.hypot(q.x - l[0], q.y - l[1]) : 0; if (!((q.acc || 8) > 65) && (!l || d > Math.max(5, Math.min(20, (q.acc || 8) * 0.5)))) T.push([q.x, q.y, now, Number.isFinite(q.alt) && q.altAcc > 0 && q.altAcc <= 30 ? Math.round(q.alt * 10) / 10 : null]);
    for (const k of run.log.add(q, u)) { const L = run.log, last = L.splits[k - 1] - (k > 1 ? L.splits[k - 2] : 0); extra.push(k + ' kilometer. ' + spokenPace(last) + (k > 1 ? ' Gemiddeld ' + spokenPace(L.splits[k - 1] / k) : '')); }
  }
  if (u.mode === 'on') run.turn = u.course; else if (u.mode === 'off' && u.target || run.open) { const m = run.track.slice(-3); if (m.length > 1) run.turn = NAV.bearing(m[0], m[m.length - 1]); }
  if (u.say.length) { speak(u.say.join(' ')); say(u.say.join(' ')); } for (const s of extra) speak(s, true);
  run.at = performance.now(); navText(u); stats(); warn(); dirty(); if (run.live && run.t0 && performance.now() - run.saved > 8000) keepLoop();
  if (u.mode === 'done') { const done = run; setTimeout(() => { if (run === done) finish2(true); }, 900); if (run.watch !== undefined) { navigator.geolocation.clearWatch(run.watch); run.watch = undefined; } clearInterval(run.tick); }
}
function navText(u) {
  if (run.open) return freeText(u);
  const A = $('navArrow'), set = (d, t) => { A.setAttribute('d', d); A.setAttribute('transform', t || ''); }, dist = m => { $('navDist').textContent = m === null ? '' : m >= 1000 ? nl(m / 1000, 1) + ' km' : nl(Math.max(0, Math.round(m / 10) * 10), 0) + ' m'; }, put = (a, b) => { $('navDo').textContent = a; $('navThen').textContent = b || ''; }, flip = a => a < 0 ? 'translate(48 0) scale(-1 1)' : '';
  $('nav').classList.toggle('off', !!u && u.mode === 'off');
  if (!u) { set(ARROW.ahead); dist(null); put('Je positie zoeken…', 'Dit kan buiten even duren.'); return; }
  const turnMap = run.free || run.north || u.mode === 'wait' ? 0 : run.turn, to = () => { const b = NAV.bearing([run.pos.x, run.pos.y], [u.target.x, u.target.y]) - turnMap; return 'rotate(' + b.toFixed(0) + ' 24 24)'; };
  if (u.mode === 'wait') { if (run.far) { set(ARROW.ahead, to()); dist(u.target.dist); put('Je bent buiten deze kaart', 'De route ligt in ' + place() + '. Ga erheen, of doe een proefloop.'); return; } set(ARROW.ahead, to()); dist(u.target.dist); put(run.R0.closed ? 'naar de route' : 'naar het begin', 'De app start vanzelf.'); return; }
  if (u.mode === 'off') { set(ARROW.ahead, to()); dist(u.target.dist); put('terug naar de route', ''); return; }
  if (u.mode === 'done') { set(ARROW.finish); dist(null); put('Klaar! Je tekening is af.'); return; }
  const c = u.cue; dist(u.gap); if (c.kind === 'finish') { set(ARROW.finish); put('tot het einde'); return; }
  set(ARROW[c.kind], flip(c.a)); put(NAV.cap(NAV.action(c)) + (NAV.place(c) ? ', ' + NAV.place(c) : ''), u.then && u.then.d - c.end < 120 ? 'daarna ' + NAV.action(u.then) : '');
}
const elapsed = () => !run.t0 ? 0 : run.sim ? run.now - run.t0 : Date.now() / 1000 - run.t0;
function stats() { if (!run) return; const small = (id, a, b) => { const e = $(id); e.textContent = a; if (b) { const s = document.createElement('small'); s.textContent = ' ' + b; e.append(s); } }, u = run.u, t = elapsed(); if (run.open) { const v = u && run.t0 && !run.log.idle ? u.v : 0; small('nLeft', clock(t)); small('nTime', pace(run.log.m, run.log.mv), pace(run.log.m, run.log.mv) !== '–' ? '/km' : ''); small('nPace', v > 0.8 ? clock(Math.round(1000 / v / 5) * 5) : '–', v > 0.8 ? '/km' : ''); return; } small('nLeft', kmTxt(u && u.mode !== 'wait' ? u.left : run.R0.L), 'km'); small('nTime', clock(t)); small('nPace', pace(run.log.m, run.log.mv), pace(run.log.m, run.log.mv) !== '–' ? '/km' : ''); }
function warn() { if (!run) return; const late = run.live && performance.now() - run.lastFix > 14000, t = run.noFix || late ? 'Geen gps-signaal. Ga even in de open lucht staan.' : run.u && run.u.weak ? 'Zwak gps-signaal, let zelf goed op.' : run.live && !run.awake && !(run.lock && !run.lock.released) ? 'Je scherm kan uitgaan. Zet ‘Automatisch slot’ op je iPhone op ‘Nooit’ tijdens het lopen.' : ''; $('navWarn').textContent = t; $('navWarn').hidden = !t; }

/* Kaart met jou in beeld; de looprichting wijst omhoog */
function runSize() {
  const r = stage.getBoundingClientRect(); if (!r.width) return; const fy = r.height * (run.free ? 0.5 : 0.6), D = Math.ceil(2 * Math.hypot(r.width / 2, Math.max(fy, r.height - fy))); MARGIN = 0.1; W = H = D; dpr = Math.min(2, window.devicePixelRatio || 1);
  spin.style.cssText = 'inset:auto;left:' + Math.round(r.width / 2 - D / 2) + 'px;top:' + Math.round(fy - D / 2) + 'px;width:' + D + 'px;height:' + D + 'px'; over.width = over.height = Math.round(D * dpr); drawn = null; run.h = r.height; viewChanged();
}
function lookAround() { if (run.free) return; run.free = true; run.turnShow = 0; turnNow = 0; $('navBack').hidden = false; runSize(); }
$('navBack').onclick = () => { if (!run) return; run.free = false; $('navBack').hidden = true; view.z = run.z; runSize(); dirty(); };
function drawMe(p, heading) {
  const x = sx(p.x), y = sy(p.y), a = Math.min(160, (p.acc || 0) * view.z); if (a > 14) { octx.beginPath(); octx.arc(x, y, a, 0, 7); octx.fillStyle = 'rgba(29,111,184,.12)'; octx.fill(); }
  if (heading !== null) { octx.save(); octx.translate(x, y); octx.rotate(heading / 180 * Math.PI); octx.beginPath(); octx.moveTo(0, -27); octx.lineTo(10, -10); octx.lineTo(-10, -10); octx.closePath(); octx.fillStyle = '#1D6FB8'; octx.fill(); octx.restore(); }
  octx.beginPath(); octx.arc(x, y, 12, 0, 7); octx.fillStyle = '#FFFEFA'; octx.fill(); octx.beginPath(); octx.arc(x, y, 8.5, 0, 7); octx.fillStyle = '#1D6FB8'; octx.fill();
}
let frameAt = 0;
function drawRun(now) {
  const dt = Math.min(0.1, Math.max(0.001, (now - frameAt) / 1000)); frameAt = now; const u = run.u, R = run.f.R, open = run.open; let move = false;
  if (run.pos) {
    const k = calm.matches ? 1 : 1 - Math.exp(-dt * 7), dx = run.pos.x - run.show.x, dy = run.pos.y - run.show.y; run.show.x += dx * k; run.show.y += dy * k; if (Math.hypot(dx, dy) * view.z > 0.6) move = true;
    if (!run.free) {
      let want = run.north || !u || u.mode === 'wait' ? 0 : run.turn; want = run.turnShow + NAV.norm(want - run.turnShow); const d = want - run.turnShow; run.turnShow += d * (calm.matches ? 1 : 1 - Math.exp(-dt * 5)); if (Math.abs(d) > 0.4) move = true;
      if (u && u.mode === 'wait' && u.target) { const z = clamp(run.h * 0.34 / Math.max(40, u.target.dist), 0.02, 1.45); view.z += (z - view.z) * (Math.abs(z / view.z - 1) > 0.03 ? 1 : 0); } else if (Math.abs(view.z - run.z) > 1e-3) view.z = run.z;
      const X = run.show.x, Y = run.show.y; turnNow = -run.turnShow / 180 * Math.PI; if (Math.abs(view.x - X) + Math.abs(view.y - Y) > 0.01 || !drawn || Math.abs(drawn.z - view.z) > 1e-6 || Math.cos(drawn.turn - turnNow) < 0.25) { view.x = X; view.y = Y; const q = queued; queued = true; viewChanged(); queued = q; }
      spin.style.transform = 'rotate(' + (-run.turnShow).toFixed(2) + 'deg)';
    } else spin.style.transform = 'none';
  }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, W, H); const p = u && u.mode !== 'wait' ? u.p : 0, live = !open && u && u.mode !== 'wait', w = routeW(view.z), P = (a, b) => { const q = new Path2D(), s = NAV.at(R, a), e = NAV.at(R, b); q.moveTo(s[0], -s[1]); for (let i = s[2] + 1; i <= e[2]; i++) q.lineTo(R.xy[i][0], -R.xy[i][1]); q.lineTo(e[0], -e[1]); return q; };
  world(octx, view, W, H, dpr); octx.lineJoin = octx.lineCap = 'round';
  if (open) { drawTrack(); octx.setTransform(dpr, 0, 0, dpr, 0, 0); if (run.track.length) dot(run.track[0][0], run.track[0][1], 7, INK, '#FFFEFA'); if (run.pos) drawMe({ ...run.show, acc: run.pos.acc }, run.track.length > 1 ? run.turn : null); return move; }
  if (live && p > 1) { octx.strokeStyle = 'rgba(110,104,98,.55)'; octx.lineWidth = w * 0.7 / view.z; octx.stroke(P(0, p)); }
  // Wat straks komt is lichter dan de eerstvolgende 220 meter, zodat kruisende stukken je niet in de war brengen
  const end = live ? Math.min(R.L, p + 220) : R.L; if (live && end < R.L) { octx.strokeStyle = '#FBC4B4'; octx.lineWidth = w / view.z; octx.stroke(P(end, R.L)); } strokeRoute(octx, P(p, end), view.z, 1, 1.15);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (live) { octx.strokeStyle = '#FFFEFA'; octx.lineWidth = 2.6; for (let d = p + 26; d < end - 8; d += 34) { const a = NAV.at(R, d), b = NAV.bearing(NAV.at(R, d - 4), NAV.at(R, d + 4)) / 180 * Math.PI; octx.save(); octx.translate(sx(a[0]), sy(a[1])); octx.rotate(b); octx.beginPath(); octx.moveTo(-3.6, 2.4); octx.lineTo(0, -2.2); octx.lineTo(3.6, 2.4); octx.stroke(); octx.restore(); } }
  if (u && u.cue) { const a = NAV.at(R, u.cue.d); dot(a[0], a[1], 9.5, u.cue.kind === 'finish' ? RED : '#FFFEFA', INK); }
  if (u && u.target && (u.mode === 'off' || u.mode === 'wait') && run.pos) { octx.beginPath(); octx.moveTo(sx(run.show.x), sy(run.show.y)); octx.lineTo(sx(u.target.x), sy(u.target.y)); octx.setLineDash([3, 9]); octx.lineWidth = 4; octx.strokeStyle = '#1D6FB8'; octx.stroke(); octx.setLineDash([]); }
  if (run.pos) drawMe({ ...run.show, acc: run.pos.acc }, live && u.mode === 'on' ? u.course : null);
  return move;
}

/* Afronden, onderbreken en doorgaan */
const stopTxt = t => { $('nStop').lastElementChild.textContent = t; };
function stopTracking() { pocket(false); if (run.watch !== undefined) navigator.geolocation.clearWatch(run.watch); clearInterval(run.tick); clearInterval(run.sec); if (run.lock) { try { run.lock.release(); } catch (_) {} } }
function endRun() { if (!run) return; stopTracking(); try { speechSynthesis.cancel(); } catch (_) {} run = null; document.body.classList.remove('nav'); $('nav').hidden = true; spin.style.cssText = ''; MARGIN = 0.22; turnNow = 0; drawn = null; userMoved = false; over.className = ''; resize(); renderBase(); showResult(false); }
let last = null;
function finish2(done) {
  const begun = !!run.t0, sim = !!run.sim, R = run, ll = run.track.map(q => [...toGeo(q[0], q[1]), q[2], q[3]]), stats = { ...run.log.end(), cover: run.open ? 0 : run.f.coverage }; dropLoop(); const spoken = done && run.voice; if (spoken) run.voice = false; stopTracking(); run = null;
  document.body.classList.remove('nav'); $('nav').hidden = true; spin.style.cssText = ''; MARGIN = 0.22; turnNow = 0; drawn = null; userMoved = false; over.className = ''; resize(); renderBase(); showResult(false); if (!spoken) try { speechSynthesis.cancel(); } catch (_) {}
  if (!begun) return; const o = { kind: R.open ? 'vrij' : 'route', name: R.name, stats, ll, date: new Date().toISOString(), place: R.place, area: R.area, code: R.code, r: R.r, shape: R.r ? R.r.job.shapeId : '', text: R.r ? R.r.job.text : '' };
  addRun(o, R.open ? 'Goed gelopen!' : done ? 'Klaar! Je tekening is af.' : 'Gestopt', sim);
}
/* Elke echte loop gaat vanzelf in het loopboek; weggooien kan daarna */
function addRun(o, title, sim) {
  const F = flat(o.ll.map(q => [q[0], q[1]])), T = tidy(F, 1.5), a = o.ll[0], back = p => a ? [a[0] + p[1] / 111290, a[1] + p[0] / (111320 * Math.cos(a[0] * Math.PI / 180))] : [0, 0];
  const q = cleanRun({ ...o.stats, kind: o.kind, name: o.name, date: o.date, place: o.place, area: o.area, code: o.code, shape: o.shape, text: o.text, path: packLine(T.map(back)) }); last = { q, ll: o.ll, sim }; let msg = '';
  if (!sim && q.m >= 50) { loadRuns(); runs.unshift(q); runs.length = Math.min(runs.length, MAXRUNS); msg = storeRuns() ? 'Bewaard bij Mijn routes, onder Verzameling.' : 'Bewaren lukt niet in deze browser. Bewaar je loop als GPX.'; if (o.r) { loadSaved(); const z = findSaved(o.r); if (z) { z.done = true; z.run = { ...o.stats, date: o.date }; storeSaved(); renderSheet(); } } }
  else if (!sim) msg = 'Te kort om te bewaren.'; showRun(q, q.name, title, sim, msg);
}
/* Overzicht van een loop: meteen na afloop, of later vanuit Mijn routes */
function showRun(q, name, title, sim, msg) {
  const fresh = title !== undefined, mv = isNum(q.mv) && q.mv > 0 ? q.mv : q.s, G = $('ddGrid'), own = q.kind === 'vrij', P0 = lineOf(q), P = pace(q.m, mv), high = isNum(q.up), kept = runs.includes(q); shown = q;
  $('ddT').textContent = fresh ? title : name; $('ddTxt').textContent = (fresh ? own ? '' : name + '. ' : q.date ? dayTxt(q.date, true) + '. ' : '') + (own ? '' : 'Je liep ' + nl(q.cover * 100, 0) + '% van de tekening.'); $('ddTxt').hidden = !$('ddTxt').textContent;
  $('ddLine').textContent = ''; $('ddLine').hidden = P0.length < 2; if (P0.length > 1) $('ddLine').append(thumb(P0)); $('ddNameRow').hidden = !(own && kept); $('ddName').value = q.name === 'Vrije loop' ? '' : q.name;
  G.textContent = ''; statBox(G, 'Afstand', kmTxt(q.m), 'km'); statBox(G, 'Gemiddeld tempo', P, P === '–' ? '' : '/km'); statBox(G, 'Tijd', clock(q.s)); statBox(G, 'Hoogtemeters', high ? '± ' + nl(q.up, 0) : '–', high ? 'm' : '');
  const N = []; if (isNum(q.margin) && q.m > 200) N.push('Gemeten: ' + nl(q.m, 0) + ' m, marge ongeveer ' + nl(Math.ceil(q.margin / 10) * 10, 0) + ' m. In je tempo is dat ' + nl(Math.max(1, Math.round(q.margin / q.m * mv / q.m * 1000)), 0) + ' s per km.'); if (q.m > 60 && mv > 20) N.push('Gemiddeld ' + nl(q.m / mv * 3.6, 1) + ' km/u.'); if (q.still >= 15) N.push(clock(q.still) + ' stilgestaan, dat telt niet mee in je tempo.');
  if (high) N.push('Hoogte volgens je telefoon, geschat: ' + nl(q.up, 0) + ' m omhoog, ' + nl(q.down || 0, 0) + ' m omlaag, ' + nl(q.range || 0, 0) + ' m tussen hoogste en laagste punt.'); else if (!sim && mv > 60) N.push('Je telefoon gaf geen bruikbare hoogte door.');
  if (q.filled >= 30) N.push((q.filled >= 1000 ? kmTxt(q.filled) + ' km' : mTxt(q.filled)) + (q.guess > 1 ? ' is geschat op je tempo, omdat er even geen gps was.' : ' is aangevuld langs de route, omdat er even geen gps was.')); $('ddNote').textContent = N.join('\n');
  const T = $('ddKm'), K = q.splits || [], B = T.tBodies[0], rows = K.map((v, i) => [String(i + 1), v - (i ? K[i - 1] : 0), 1000]), rest = q.m - K.length * 1000, rt = mv - (K[K.length - 1] || 0); if (K.length && rest > 80 && rt > 5) rows.push([nl(rest / 1000, 2), rt / rest * 1000, rest]); T.hidden = !K.length; B.textContent = ''; const full = rows.map(r => r[1]), slow = Math.max(...full, 1), fast = Math.min(...rows.filter(r => r[2] === 1000).map(r => r[1]));
  for (const r of rows) { const tr = document.createElement('tr'), a = document.createElement('th'), b = document.createElement('td'), c = document.createElement('td'), bar = document.createElement('i'); a.scope = 'row'; a.textContent = r[0] + ' km'; bar.style.width = Math.max(8, r[1] / slow * 100).toFixed(1) + '%'; if (r[1] === fast && K.length > 1) bar.className = 'top'; b.append(bar); c.textContent = clock(r[1]) + (r[2] < 1000 ? ' /km' : ''); tr.append(a, b, c); B.append(tr); }
  $('ddMsg').textContent = sim ? 'Dit was een proefloop, dus er valt niets te bewaren.' : msg || ''; $('ddPic').hidden = sim || P0.length < 2 || !q.path; $('ddGpx').hidden = !fresh || sim; $('ddOpen').hidden = fresh || !q.code || !kept; $('ddDel').hidden = sim || !kept; $('ddDel').classList.remove('sure'); $('ddDel').textContent = 'Verwijder'; $('dDone').showModal(); $('dDone').scrollTop = 0;
}
let shown = null; const rename = () => { if (!shown || shown.kind !== 'vrij' || !runs.includes(shown)) return; shown.name = $('ddName').value.trim().slice(0, 60) || 'Vrije loop'; storeRuns(); };
$('ddName').oninput = rename; $('dDone').addEventListener('close', () => { if ($('dSaved').open) { if ($('vBook').hidden) renderSaved(); else renderBook(); } });
$('ddPic').onclick = () => { rename(); openPic(shown); };
$('ddDel').onclick = () => { const b = $('ddDel'); if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Zeker weten?'; return; } runs = runs.filter(q => q !== shown); storeRuns(); for (const z of saved) if (z.run && z.run.date === shown.date) { z.run = undefined; z.done = false; storeSaved(); } $('dDone').close(); };
$('ddOpen').onclick = () => { const c = shown.code; document.querySelectorAll('dialog[open]').forEach(d => d.close()); openCode(c); };
$('ddGpx').onclick = async () => { const pts = last.ll.map(q => '      <trkpt lat="' + q[0].toFixed(7) + '" lon="' + q[1].toFixed(7) + '">' + (isNum(q[3]) ? '<ele>' + q[3] + '</ele>' : '') + '<time>' + new Date(q[2] * 1000).toISOString() + '</time></trkpt>').join('\n'), nm = last.q.name, x = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="RouteArt" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>RouteArt ' + nm.replace(/[<>&]/g, '') + '</name>\n    <type>running</type>\n    <trkseg>\n' + pts + '\n    </trkseg>\n  </trk>\n</gpx>\n'; const ok = await save(new Blob([x], { type: 'application/gpx+xml' }), 'RouteArt-loop-' + last.q.date.slice(0, 10) + '-' + plainName(nm) + '.gpx'); $('ddMsg').textContent = ok ? 'GPX bewaard.' : 'De GPX kon niet worden bewaard.'; };
function keepLoop() { if (!run || !run.live || !run.t0) return; run.saved = performance.now(); if (run.open) { try { localStorage.setItem(FREEKEY, JSON.stringify({ v: 1, t0: run.t0, at: Date.now(), voice: run.voice, place: run.place, area: run.area, log: run.log.state(), track: run.track.map(q => { const g = toGeo(q[0], q[1]); return [Math.round(g[0] * 1e6) / 1e6, Math.round(g[1] * 1e6) / 1e6, Math.round(q[2]), q[3] === undefined ? null : q[3]]; }) })); } catch (_) {} return; } try { localStorage.setItem(LOOPKEY, JSON.stringify({ v: 1, rec: run.rec, p: run.f.p, begin: run.f.begin, bins: run.f.bins(), t0: run.t0, log: run.log.state(), track: run.track.map(q => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(q[2]), q[3]]), at: Date.now() })); } catch (_) {} }
function dropLoop() { try { localStorage.removeItem(LOOPKEY); localStorage.removeItem(FREEKEY); } catch (_) {} }
function offerLoop() {
  if (offerFree()) return true;
  let s = null; try { s = JSON.parse(localStorage.getItem(LOOPKEY)); } catch (_) {} if (!s) return false; const rec = cleanSaved(s.rec || {}), ok = rec && [s.p, s.begin, s.t0, s.at].every(isNum) && Array.isArray(s.track) && s.track.every(q => Array.isArray(q) && (q.length === 3 || q.length === 4) && q.slice(0, 3).every(isNum) && (q[3] === undefined || q[3] === null || isNum(q[3]))) && Array.isArray(s.bins) && s.bins.every(isNum); if (!ok || Date.now() - s.at > 4 * 3600e3) { dropLoop(); return false; }
  note('Je was bezig met ‘' + rec.name + '’.', [['Ga verder', () => openSaved(rec, () => { if (ready()) startRun(true, s); })], ['Weggooien', () => { dropLoop(); note(null); }]]); return true;
}
$('run').onclick = openRun; $('drLive').onclick = () => startRun(true); $('drSim').onclick = () => startRun(false);
$('nVoice').onclick = () => { run.voice = !run.voice; $('nVoice').setAttribute('aria-pressed', run.voice); if (run.voice) speak('Stem aan.'); else try { speechSynthesis.cancel(); } catch (_) {} };
$('nNorth').onclick = () => { run.north = !run.north; $('nNorth').setAttribute('aria-pressed', run.north); if (run.free) $('navBack').click(); navText(run.u); dirty(); };
{ let t = 0; $('nStop').onclick = () => { const b = $('nStop'); if (!b.classList.contains('sure')) { b.classList.add('sure'); stopTxt('Zeker?'); clearTimeout(t); t = setTimeout(() => { b.classList.remove('sure'); stopTxt('Stop'); }, 3500); } else { clearTimeout(t); finish2(false); } }; }
document.addEventListener('visibilitychange', () => { if (!run) return; if (document.hidden) keepLoop(); else { stayAwake(); if (run.live && run.watch !== undefined) watchMe(); run.lastFix = performance.now(); dirty(); } }); addEventListener('pagehide', keepLoop);

/* Zakmodus: scherm zwart en op slot, terwijl de app open blijft. Zo houdt de iPhone de gps en de stem aan. */
let pkT = 0, pkH = 0; const themeC = document.querySelector('meta[name=theme-color]');
function pocketHint() { $('pocket').classList.remove('dim'); clearTimeout(pkT); pkT = setTimeout(() => $('pocket').classList.add('dim'), 7000); }
function pocket(on) {
  const P = $('pocket'); if (on === !P.hidden) return; clearTimeout(pkT); clearTimeout(pkH); $('pkOpen').classList.remove('hold'); P.hidden = !on; document.body.classList.toggle('dark', on); if (themeC) themeC.content = on ? '#000000' : '#F5F3EC';
  if (run) run.pocket = on; if (on) { if (!run.voice) { run.voice = true; $('nVoice').setAttribute('aria-pressed', true); } speak(run.open ? 'Zakmodus aan. Ik meet gewoon door.' : 'Zakmodus aan. Ik praat je langs de route.'); pocketHint(); $('pkOpen').focus({ preventScroll: true }); } else if (run) { drawn = null; dirty(); stage.focus({ preventScroll: true }); }
}
$('nPocket').onclick = () => pocket(true);
{ const P = $('pocket'), b = $('pkOpen'), up = () => { clearTimeout(pkH); b.classList.remove('hold'); };
  for (const t of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'contextmenu', 'wheel']) P.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); }, { passive: false });
  P.addEventListener('pointerdown', e => { e.stopPropagation(); pocketHint(); if (b.contains(e.target)) { b.classList.add('hold'); clearTimeout(pkH); pkH = setTimeout(() => pocket(false), 1200); } }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) P.addEventListener(t, up);
  b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pocket(false); } }); b.addEventListener('click', e => { if (e.detail === 0) pocket(false); }); }

/* Eigen positie op de gewone kaart, alleen op verzoek */
function locate(then, room) { // room: zoveel meter moet je van de kaartrand zijn, anders halen we de kaart om je heen op
  if (!navigator.geolocation) { note('Deze browser geeft geen locatie door.'); return; } note('Je positie zoeken…'); navigator.geolocation.getCurrentPosition(g => { note(null); const p = toXY(g.coords); if (!onMap(p, -(room || 200))) { areaHere(g.coords, q => { if (!onMap(q, 0)) { note('Je bent buiten Nederland. Daar heb ik geen kaart van.'); return; } myPos = q; then(q); dirty(); }, () => { if (onMap(p, 0)) { note(null); myPos = p; then(p); dirty(); } }); return; } myPos = p; then(p); dirty(); }, e => note(e.code === 1 ? 'RouteArt mag je locatie niet zien. Sta dat toe bij de instellingen van je telefoon of browser.' : 'Je positie is niet gevonden. Probeer het buiten nog eens.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }); }
const startHere = () => locate(startFrom, WEB ? 1500 : 0);
function startFrom(p) { const s = E.snap(net, p.x, p.y, S.prefs, Math.min(1500, S.km * 400), 400); if (!s) { note('Hier is geen bereikbaar pad in de buurt.'); return; } s.click = [p.x, p.y]; S.start = s; setPicking(false); changed(); syncControls(); }
if (WEB) {
  $('me').hidden = false; $('me').onclick = () => { stopIntro(); locate(p => { userMoved = true; fly = { a: { ...view }, b: { z: Math.max(view.z, 0.9), x: p.x, y: p.y }, t0: performance.now(), ms: 700 }; }); };
  if ('serviceWorker' in navigator) { let want = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (want) location.reload(); }); navigator.serviceWorker.register('sw.js').then(reg => { const tell = () => { if (reg.waiting && navigator.serviceWorker.controller && !run) note('Er is een nieuwe versie van RouteArt.', [['Vernieuwen', () => { want = true; reg.waiting.postMessage('skip'); }], ['Later', () => note(null)]]); }; tell(); reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') tell(); }); }); document.addEventListener('visibilitychange', () => { if (!document.hidden && !run) reg.update().catch(() => {}); }); }).catch(() => {}); }
  const boot = new Promise(ok => { if (!/^#r=/.test(location.hash) && areaLog[0] && !inHome(areaLog[0])) { intro = false; reveal = null; setTimeout(() => openArea(areaLog[0], { zone: true }).finally(ok), 80); } else ok(); });
  setTimeout(async () => { await boot; if (await openHash()) return; if (offerLoop()) return; if (await takePost()) return; let seen = true; try { seen = localStorage.getItem('routeart.tip') === '1'; } catch (_) {} if (iOS && !standalone && !seen && $('note').hidden) note('Tip: zet RouteArt op je beginscherm. Tik in Safari op het deelicoon en kies ‘Zet op beginscherm’.', [['Begrepen', () => { note(null); try { localStorage.setItem('routeart.tip', '1'); } catch (_) {} }]]); }, 1500);
}
