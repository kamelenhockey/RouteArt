/* ================================================================== Loopboek en verzameling: alleen op dit apparaat */
const RUNKEY = 'routeart.runs.v1', MAXRUNS = 500; let runs = [];
const packLine = P => { let o = '', a = 0, b = 0; const put = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { o += String.fromCharCode((32 | v & 31) + 63); v >>= 5; } o += String.fromCharCode(v + 63); }; for (const [x, y] of P) { const la = Math.round(x * 1e5), lo = Math.round(y * 1e5); put(la - a); put(lo - b); a = la; b = lo; } return o; };
const unpackLine = t => { const P = []; let i = 0, a = 0, b = 0; const get = () => { let v = 0, s = 0, c; do { if (i >= t.length) return NaN; c = t.charCodeAt(i++) - 63; v |= (c & 31) << s; s += 5; } while (c >= 32); return v & 1 ? ~(v >> 1) : v >> 1; }; while (i < t.length) { a += get(); b += get(); if (!Number.isFinite(a + b)) break; P.push([a / 1e5, b / 1e5]); } return P; };
/* Gps trilt: middel een beetje en laat punten weg die niets toevoegen */
function tidy(P, eps) {
  const n = P.length; if (n < 3) return P.slice(); const M = P.map((_, i) => { let x = 0, y = 0, w = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { const g = 3 - Math.abs(i - j); x += P[j][0] * g; y += P[j][1] * g; w += g; } return i === 0 || i === n - 1 ? P[i] : [x / w, y / w]; });
  const keep = new Uint8Array(n), st = [[0, n - 1]]; keep[0] = keep[n - 1] = 1; while (st.length) { const [a, b] = st.pop(), dx = M[b][0] - M[a][0], dy = M[b][1] - M[a][1], l = dx * dx + dy * dy; let m = eps, k = -1; for (let i = a + 1; i < b; i++) { const t = l ? clamp(((M[i][0] - M[a][0]) * dx + (M[i][1] - M[a][1]) * dy) / l, 0, 1) : 0, d = Math.hypot(M[i][0] - M[a][0] - t * dx, M[i][1] - M[a][1] - t * dy); if (d > m) { m = d; k = i; } } if (k > 0) { keep[k] = 1; st.push([a, k], [k, b]); } } return M.filter((_, i) => keep[i]);
}
const flat = P => { if (!P.length) return []; const la = P[0][0], kx = 111320 * Math.cos(la * Math.PI / 180); return P.map(q => [(q[1] - P[0][1]) * kx, (q[0] - la) * 111290]); };
function cleanRun(o) {
  if (!o || ![o.m, o.s].every(isNum) || o.m < 0 || o.s < 0 || isNaN(new Date(o.date))) return null; const q = { id: str(o.id, 40) || newId(), date: o.date, kind: o.kind === 'vrij' ? 'vrij' : 'route', name: str(o.name, 60) || 'Loop', shape: str(o.shape, 20), text: RouteShapes.clean(str(o.text, 5)), place: str(o.place, 60), m: o.m, s: o.s, cover: isNum(o.cover) ? clamp(o.cover, 0, 1) : 0 };
  for (const k of ['mv', 'still', 'filled', 'guess', 'up', 'down', 'range', 'margin']) if (isNum(o[k]) && o[k] >= 0) q[k] = o[k]; q.splits = Array.isArray(o.splits) && o.splits.every(isNum) ? o.splits.slice(0, 60) : []; q.path = str(o.path, 60000); q.code = /^[A-Za-z0-9_-]{8,9000}$/.test(str(o.code, 9000)) ? o.code : ''; q.area = cleanArea(o.area) || undefined;
  if (Array.isArray(o.th) && o.th.every(p => Array.isArray(p) && isNum(p[0]) && isNum(p[1]))) q.th = o.th.slice(0, 120).map(p => [p[0], p[1]]); return q;
}
function loadRuns() { try { const t = localStorage.getItem(RUNKEY); if (t) runs = JSON.parse(t).map(cleanRun).filter(Boolean); } catch (_) {} }
function storeRuns() { try { localStorage.setItem(RUNKEY, JSON.stringify(runs)); return true; } catch (_) { return false; } }
loadRuns();
/* Loops die eerder bij een bewaarde route zijn gezet, horen ook in het boek */
function adopt() { let n = 0; for (const q of saved) if (q.run && q.done && isNum(q.run.m) && !runs.some(r => r.date === q.run.date)) { const r = cleanRun({ ...q.run, date: q.run.date || q.created, kind: 'route', name: q.name, shape: q.shape.id, text: q.shape.text, area: q.area, place: q.area ? q.area.name : 'Groningen', th: q.thumb }); if (r) { runs.push(r); n++; } } if (n) { runs.sort((a, b) => new Date(b.date) - new Date(a.date)); storeRuns(); } }
const fastest = q => { let b = Infinity; q.splits.forEach((v, i) => { b = Math.min(b, v - (i ? q.splits[i - 1] : 0)); }); return b; }, DONE = 0.8, lineOf = q => q.path ? flat(unpackLine(q.path)) : q.th || [];
/* Welke vormen, letters en cijfers zijn echt gelopen? */
function collected() { const M = new Map(), add = (k, q) => { const e = M.get(k) || { n: 0, q }; e.n++; M.set(k, e); }; for (const q of runs) if (q.kind === 'route' && q.cover >= DONE) { if (q.text) for (const c of new Set(q.text)) add('t' + c, q); else if (q.shape && q.shape !== 'schets') add(q.shape, q); } return M; }

const statBox = (G, t, v, unit) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = t; b.textContent = v; if (unit) { const s = document.createElement('small'); s.textContent = ' ' + unit; b.append(s); } d.append(a, b); G.append(d); };
const dayTxt = (d, long) => new Date(d).toLocaleDateString('nl-NL', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
let allRuns = false;
function renderBook() {
  const G = $('bkTot'), m = runs.reduce((a, q) => a + q.m, 0), C = collected(), fast = Math.min(Infinity, ...runs.map(fastest)), drawn = runs.filter(q => q.kind === 'vrij' || q.cover >= DONE).length; G.textContent = '';
  statBox(G, 'Loops', nl(runs.length, 0)); statBox(G, 'Afstand', m >= 1e5 ? nl(m / 1000, 0) : nl(m / 1000, 1), 'km'); statBox(G, 'Tekeningen af', nl(drawn, 0)); statBox(G, 'Snelste km', Number.isFinite(fast) ? clock(fast) : '–', Number.isFinite(fast) ? '/km' : '');
  const L = $('bkRuns'); L.textContent = ''; $('bkNone').hidden = runs.length > 0; const show = allRuns ? runs : runs.slice(0, 4);
  for (const q of show) { const li = document.createElement('li'), b = document.createElement('button'), d = document.createElement('div'), n = document.createElement('b'), s = document.createElement('small'), P = lineOf(q); b.append(P.length > 1 ? thumb(P) : document.createElement('span')); n.textContent = q.name; s.className = 'num'; s.textContent = dayTxt(q.date) + ', ' + kmTxt(q.m) + ' km, ' + pace(q.m, q.mv || q.s) + ' per km'; d.append(n, s); b.append(d); b.onclick = () => showRun(q, q.name); li.append(b); L.append(li); }
  $('bkMore').hidden = runs.length <= 4; $('bkMore').textContent = allRuns ? 'Toon minder' : 'Toon alle ' + runs.length + ' loops';
  const grid = (el, items) => { el.textContent = ''; for (const [key, name, P, make] of items) { const e = C.get(key), b = document.createElement('button'); b.className = e ? 'got' : ''; b.append(shapeSvg(P)); if (e && e.n > 1) { const i = document.createElement('i'); i.textContent = e.n + '×'; b.append(i); } b.setAttribute('aria-label', name + (e ? ', ' + e.n + ' keer gelopen' : ', nog niet gelopen') + '. Kies deze vorm'); b.title = name; b.onclick = () => { $('dSaved').close(); setShape(make()); if (phone.matches) note(name + ' gekozen.' + (e ? '' : ' Loop hem uit en hij komt in je verzameling.')); }; el.append(b); } };
  grid($('bkShapes'), RouteShapes.map(s => [s.id, s.name, s.pts, () => example(s.id)])); grid($('bkChars'), RouteShapes.chars.map(c => ['t' + c, (/\d/.test(c) ? 'Cijfer ' : 'Letter ') + c, RouteShapes.text(c, true).pts, () => textShape(c)]));
  const a = RouteShapes.filter(s => C.has(s.id)).length, l = RouteShapes.chars.filter(c => C.has('t' + c)).length; $('bkCount').textContent = a + ' van ' + RouteShapes.length + ' vormen gelopen'; $('bkCount2').textContent = l + ' van ' + RouteShapes.chars.length + ' letters en cijfers';
}
function bookTab(on) { $('vBook').hidden = !on; $('vRoutes').hidden = on; $('sgBook').setAttribute('aria-pressed', on); $('sgRoutes').setAttribute('aria-pressed', !on); if (on) { allRuns = false; renderBook(); } $('dSaved').scrollTop = 0; }
$('sgBook').onclick = () => bookTab(true); $('sgRoutes').onclick = () => bookTab(false); $('bkMore').onclick = () => { allRuns = !allRuns; renderBook(); };

/* ================================================================== Deelplaatje */
const PIC = { w: 1080, h: 1350 }; let pic = null, picStyle = 'kaart', picJob = 0;
async function drawPic(q, style) {
  const { w, h } = PIC, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), dark = style === 'donker', bg = dark ? '#162226' : '#F5F3EC', ink = dark ? '#F5F3EC' : '#162226', soft = dark ? '#A9B3B2' : '#5B6567', f = '"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,Arial,sans-serif', mh = 985;
  x.fillStyle = bg; x.fillRect(0, 0, w, h); const LL = q.path ? unpackLine(q.path) : []; let m = null, P;
  if (style === 'kaart' && LL.length > 1) { const has = n => LL.every(p => p[0] > n.bbox[0] && p[0] < n.bbox[2] && p[1] > n.bbox[1] && p[1] < n.bbox[3]); m = has(net) ? map : has(embedded.net) ? embedded : loadedAreas.find(a => has(a.net)) || null; if (!m && WEB) { try { const mid = LL[LL.length >> 1]; m = await fetchArea(q.area || { name: q.place, la: Math.round(mid[0] * 200) / 200, lo: Math.round(mid[1] * 200) / 200 }, () => {}); loadedAreas.unshift(m); loadedAreas.length = Math.min(2, loadedAreas.length); if (!has(m.net)) m = null; } catch (_) { m = null; } } }
  if (m) P = LL.map(p => [(p[1] - m.net.lonC) * m.net.kx, (p[0] - m.net.latC) * m.net.ky]); else P = lineOf(q);
  if (P.length > 1) {
    const b = bounds(P), z = Math.min((w - 200) / Math.max(40, b.x1 - b.x0), (mh - 210) / Math.max(40, b.y1 - b.y0), 1.6), v = { z, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, L = new Path2D(); P.forEach((p, i) => i ? L.lineTo(p[0], -p[1]) : L.moveTo(p[0], -p[1]));
    if (m) { drawMap(x, m, { ...v, z: z / 1.35 }, w / 1.35, mh / 1.35, 1.35, false); }
    world(x, v, w, mh, 1); x.lineJoin = x.lineCap = 'round'; if (m) { x.strokeStyle = '#FFFEFA'; x.lineWidth = 21 / z; x.stroke(L); } x.strokeStyle = RED; x.lineWidth = (m ? 12 : 15) / z; x.stroke(L); x.setTransform(1, 0, 0, 1, 0, 0);
  }
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = bg; x.fillRect(0, mh, w, h - mh); if (m) { x.fillStyle = ink; x.fillRect(0, mh, w, 2); } x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.fillStyle = ink;
  let fs = 84; do { x.font = '700 ' + fs + 'px ' + f; fs -= 4; } while (fs > 40 && x.measureText(q.name).width > w - 120); let nm = q.name; while (x.measureText(nm).width > w - 120 && nm.length > 4) nm = nm.slice(0, -2).trimEnd() + '…'; x.fillText(nm, 60, mh + 98);
  x.font = '400 29px ' + f; x.fillStyle = soft; x.fillText((style === 'kaart' && q.place ? q.place + ', ' : '') + dayTxt(q.date), 60, mh + 144);
  const mv = q.mv || q.s; [['Afstand', kmTxt(q.m), 'km'], ['Tempo', pace(q.m, mv), '/km'], ['Tijd', clock(q.s), '']].forEach(([t, v, u], i) => { const X = 60 + i * 340; x.fillStyle = soft; x.font = '400 26px ' + f; x.fillText(t, X, mh + 212); x.fillStyle = ink; x.font = '700 62px ' + f; x.fillText(v, X, mh + 272); const a = x.measureText(v).width; if (u && v !== '–') { x.font = '600 28px ' + f; x.fillText(u, X + a + 9, mh + 272); } });
  x.font = '400 19px ' + f; x.fillStyle = soft; if (m) x.fillText('Kaart © OpenStreetMap contributors, ODbL', 60, h - 34); x.textAlign = 'right'; x.font = '700 25px ' + f; x.fillStyle = ink; x.fillText('outeArt', w - 60, h - 34); const lw = x.measureText('outeArt').width; x.fillStyle = RED; x.fillText('R', w - 60 - lw, h - 34); return c;
}
async function renderPic() { const id = ++picJob, q = pic; if (!q) return; pic.blob = null; $('shGo').disabled = true; for (const b of document.querySelectorAll('#shStyle button')) b.setAttribute('aria-pressed', b.dataset.st === picStyle); $('shHint').textContent = picStyle === 'kaart' ? 'Op de kaart is te zien waar je liep. Wil je dat niet laten zien, kies dan Licht of Donker.' : 'Alleen de lijn, zonder kaart en plaats.'; const c = await drawPic(q, picStyle); if (id !== picJob) return; $('shImg').src = c.toDataURL('image/jpeg', 0.85); c.toBlob(b => { if (id === picJob && b) { pic.blob = b; $('shGo').disabled = false; } }, 'image/png'); }
function openPic(q) { pic = { ...q, blob: null }; $('shImg').alt = 'Voorbeeld van je deelplaatje: ' + q.name; $('shMsg').textContent = ''; $('dShare').showModal(); renderPic(); }
for (const b of document.querySelectorAll('#shStyle button')) b.onclick = () => { picStyle = b.dataset.st; renderPic(); };
$('shGo').onclick = async () => { if (!pic || !pic.blob) return; const ok = await save(pic.blob, 'RouteArt-' + pic.date.slice(0, 10) + '-' + plainName(pic.name) + '.png'); $('shMsg').textContent = ok ? '' : 'Bewaren is hier niet gelukt.'; };

/* ================================================================== Route delen met een link */
const SITE = () => location.href.split('#')[0];
const linkShape = o => o.text ? (() => { const g = RouteShapes.text(o.text, o.mode === 'loop'); return g && { id: 'tekst', name: g.name, text: g.text, loop: o.mode === 'loop', need: textKm(g.pts), pts: onPad(g.pts) }; })() : o.id ? RouteShapes.some(s => s.id === o.id) ? example(o.id) : null : { id: 'schets', name: o.title || 'Schets', pts: o.pts };
const codeFor = r => { const known = findSaved(r); return RouteLink.encode(makeRec(r, known ? known.name : r.job.name + ' ' + kmTxt(r.length) + ' km'), net); };
async function shareRoute() {
  if (!ready()) return; stopIntro(); const r = cur(); let url; try { url = SITE() + '#r=' + codeFor(r); } catch (_) { note('Van deze route kon geen link worden gemaakt.'); return; }
  const d = { title: 'RouteArt', text: 'Loop je mee? ' + r.job.name + ', ' + kmTxt(r.length) + ' km door ' + place() + '.', url };
  if (navigator.share && navigator.maxTouchPoints > 0) { try { await navigator.share(d); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); note('Link gekopieerd. Plak hem in een bericht. Wie hem opent, ziet precies deze route.', [['Sluiten', () => note(null)]]); } catch (_) { $('lkIn').value = url; $('dLink').showModal(); $('lkIn').select(); }
}
/* Gedeelde route openen: eerst de goede kaart, dan de knikpunten erop leggen */
async function openCode(code, then) {
  let o; try { o = RouteLink.decode(code); } catch (_) { note('Deze link is niet compleet. Vraag of je hem nog eens krijgt.', [['Sluiten', () => note(null)]]); return false; }
  const a = o.area ? cleanArea(o.area) : HOME; if (!a) return false; if (!(o.area ? sameArea(map.area, a) : map.embedded)) { if (!await openArea(a, { quiet: true, then: () => {} })) return false; }
  const rec = RouteLink.rebuild(o, net, linkShape(o)), c = rec && cleanSaved({ ...rec, area: map.area }); if (!c) { note('Deze route past niet meer op de kaart van nu.', [['Sluiten', () => note(null)]]); return false; }
  openSaved(c, () => { if (then) then(c); }); return true;
}
const codeIn = t => { const m = /#r=([A-Za-z0-9_-]{8,9000})/.exec(String(t || '')); return m ? m[1] : null; };
function received(code) {
  if (run) return null; document.querySelectorAll('dialog[open]').forEach(d => d.close());
  return openCode(code, c => { const inSafari = iOS && !standalone; note('Gedeelde route: ' + c.name + '. ' + (inSafari ? 'Heb je RouteArt op je beginscherm? Open hem dan daar, zodat je loop in je verzameling komt.' : 'Tik op Loop route om hem te lopen.'), inSafari ? [['Open in de app', () => toApp(code)], ['Hier verder', () => note(null)]] : [['Bewaar', () => { note(null); saveRoute(); }], ['Sluiten', () => note(null)]]); });
}
function openHash() { const c = codeIn(location.hash); if (!c) return null; try { history.replaceState(null, '', SITE()); } catch (_) {} return received(c); }
/* Een iPhone opent links altijd in Safari, en de app op het beginscherm heeft een eigen opslag. Daarom gaat de route mee via het klembord.
   Deelt de telefoon de cache wel tussen Safari en de app, dan ligt de route daar vanzelf al klaar. */
const POST = 'ra-post', postKey = () => SITE() + 'post';
const putPost = async code => { try { await (await caches.open(POST)).put(postKey(), new Response(JSON.stringify({ code, at: Date.now() }))); } catch (_) {} };
async function takePost() { if (!standalone || run) return false; try { const c = await caches.open(POST), r = await c.match(postKey()); if (!r) return false; await c.delete(postKey()); const q = await r.json(); if (!q || !(Date.now() - q.at < 24 * 3600e3)) return false; const code = codeIn('#r=' + q.code); return code ? !!await received(code) : false; } catch (_) { return false; } }
async function toApp(code) { const url = SITE() + '#r=' + code; let ok = false; try { await navigator.clipboard.writeText(url); ok = true; } catch (_) {} putPost(code); $('apUrl').value = url; $('apUrl').hidden = ok; $('apMsg').textContent = ok ? 'De link staat op je klembord.' : 'Kopieer eerst deze link.'; $('dApp').showModal(); }
async function pasteLink() { let t = null; try { t = await navigator.clipboard.readText(); } catch (_) {} const c = codeIn(t); if (c) { received(c); return; } $('paIn').value = ''; $('paMsg').textContent = t === null ? '' : 'Op je klembord staat geen RouteArt-link. Kopieer de link uit het bericht en plak hem hier.'; if (!$('dPaste').open) $('dPaste').showModal(); $('paIn').focus(); }
$('paste').onclick = pasteLink; $('paIn').oninput = () => { const c = codeIn($('paIn').value); if (c) received(c); else $('paMsg').textContent = $('paIn').value.trim() ? 'Dit is geen RouteArt-link.' : ''; }; $('apUrl').onfocus = () => $('apUrl').select();
if (WEB) { document.documentElement.classList.add('web'); $('shareR').hidden = false; $('paste').hidden = false; document.addEventListener('visibilitychange', () => { if (!document.hidden) takePost(); }); $('shareR').onclick = shareRoute; addEventListener('hashchange', openHash); $('lkIn').onfocus = () => $('lkIn').select(); }
