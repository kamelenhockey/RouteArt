/* ================================================================== Gebied kiezen: kaartstukken van heel Nederland (alleen in de webapp) */
const HOME = { name: 'Groningen', la: 53.219, lo: 6.568 }, AREAKEY = 'routeart.area.v1', SIZE = 4, MAPDATE = '/*MAPDATE*/';
const sameArea = (a, b) => !!a && !!b && Math.abs(a.la - b.la) < 1e-4 && Math.abs(a.lo - b.lo) < 1e-4, cleanArea = a => a && [a.la, a.lo].every(isNum) && a.la > 50 && a.la < 54.5 && a.lo > 3 && a.lo < 8 ? { name: str(a.name, 60) || 'Gebied', la: a.la, lo: a.lo } : null;
const inHome = a => a.la > 53.203 && a.la < 53.237 && a.lo > 6.532 && a.lo < 6.608;
let areaLog = [], areaJob = 0, places = null; const loadedAreas = [];
try { const v = JSON.parse(localStorage.getItem(AREAKEY)); if (Array.isArray(v)) areaLog = v.map(cleanArea).filter(Boolean).slice(0, 8); } catch (_) {}
const keepRecent = a => { areaLog = [a, ...areaLog.filter(q => !sameArea(q, a) && q.name !== a.name)].slice(0, 8); try { localStorage.setItem(AREAKEY, JSON.stringify(areaLog)); } catch (_) {} };
/* Opslag op de telefoon */
let dbP = null; const db = () => dbP || (dbP = new Promise((ok, no) => { const q = indexedDB.open('routeart', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }));
const dbGet = async k => { try { const d = await db(); return await new Promise((ok, no) => { const q = d.transaction('k').objectStore('k').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } catch (_) { return undefined; } };
const dbPut = async (k, v) => { try { const d = await db(); await new Promise((ok, no) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(v, k); t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); }); } catch (_) {} };
async function getFile(path, none) { const id = MAPDATE + '/' + path, h = await dbGet(id); if (h) return h; const r = await fetch(path); if (r.status === 404 && none) { await dbPut(id, new ArrayBuffer(0)); return new ArrayBuffer(0); } if (!r.ok) throw new Error('net'); const b = await r.arrayBuffer(); await dbPut(id, b); return b; }
const unzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
async function fetchArea(a, step) {
  const w = MapCodec.around(a.la, a.lo, SIZE); let n = 0; if (typeof DecompressionStream === 'undefined') throw new Error('oud');
  const T = await Promise.all(w.keys.map(async k => { const b = await getFile('k/' + k + '.bin', true); step(++n / w.keys.length); if (!b.byteLength) return null; const [r, c] = k.split('/').map(Number); return MapCodec.tile(await unzip(b), r, c); })), L = T.filter(Boolean); if (!L.length) throw new Error('leeg');
  const q = MapCodec.merge(L, w.box); q.raw.date = MAPDATE; const m = openMap(q.raw, { embedded: false, area: a, source: 'OpenStreetMap, kaart van Nederland', bg: q.bg, places: q.places, parkNames: q.parks }); if (m.net.totalLength < 3000) throw new Error('leeg'); prepareDrawing(m); return m;
}
/* Kaart van een plek openen. o: {quiet: niet zelf zoeken, zone: rond deze plek blijven, then} */
async function openArea(a, o) {
  o = o || {}; const id = ++areaJob; document.querySelectorAll('dialog[open]').forEach(d => d.close()); if (inHome(a)) a = { ...a, home: true };
  let m = a.home ? embedded : loadedAreas.find(q => sameArea(q.area, a));
  if (!m) {
    stopIntro(); const tell = f => note('Kaart van ' + a.name + ' laden… ' + Math.round(f * 100) + '%'); tell(0); say('Kaart van ' + a.name + ' laden.');
    try { m = await fetchArea(a, f => { if (id === areaJob) tell(f); }); loadedAreas.unshift(m); loadedAreas.length = Math.min(loadedAreas.length, 2); }
    catch (e) { if (id === areaJob) note(e.message === 'leeg' ? 'Hier zijn te weinig wegen of paden. De kaart werkt alleen in Nederland.' : e.message === 'oud' ? 'Voor andere gebieden heeft je telefoon een nieuwere versie van iOS nodig (16.4 of hoger).' : 'De kaart van ' + a.name + ' kon niet worden geladen. Controleer je internet.', e.message === 'net' || e.name === 'TypeError' ? [['Probeer opnieuw', () => openArea(a, o)], ['Sluiten', () => note(null)]] : [['Sluiten', () => note(null)]]); return false; }
    if (id !== areaJob) return false; note(null);
  }
  keepRecent({ name: a.name, la: a.la, lo: a.lo }); S.zone = null; const n = m.net; if (o.zone && !a.home) S.zone = { x: (a.lo - n.lonC) * n.kx, y: (a.la - n.latC) * n.ky }; if (!S.bikeSet) S.prefs.bike = !a.home; useMap(m, true); showArea(a.name); if (o.then) o.then(); else if (!o.quiet) { if (S.shape) search(true); } return true;
}
const showArea = name => { $('areaTxt').textContent = $('areaNm').textContent = name; $('area').setAttribute('aria-label', 'Gebied: ' + name + '. Ander gebied kiezen'); };
/* Zoeken op plaats, wijk of park */
const KINDS = ['stad', 'plaats', 'dorp', 'wijk', 'buurtschap', 'buurt', 'park'], plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^['’`]s[- ]/, 's ').replace(/[^a-z0-9]+/g, ' ').trim();
async function loadPlaces() { if (places) return places; const b = await getFile('plaatsen.json'); places = JSON.parse(new TextDecoder().decode(b)).map(q => ({ name: q[0], ctx: q[1], la: q[2], lo: q[3], k: q[4], p: plain(q[0]) })); return places; }
function findPlaces(t) { const q = plain(t); if (!q || !places) return []; const out = []; for (const p of places) { const i = p.p === q ? 0 : p.p.startsWith(q) ? 1 : (' ' + p.p).includes(' ' + q) ? 2 : -1; if (i >= 0) out.push([i * 10 + p.k + (i ? p.p.length / 40 : 0), p]); } return out.sort((a, b) => a[0] - b[0]).slice(0, 12).map(q2 => q2[1]); }
const nearPlace = (la, lo) => { let b = null, bd = 1e9; for (const p of places || []) { if (p.k > 4) continue; const d = Math.hypot((p.la - la) * 111, (p.lo - lo) * 68) * (p.k === 0 ? 0.6 : p.k < 3 ? 0.8 : 1.2); if (d < bd) { bd = d; b = p; } } return b ? b.name : 'Jouw plek'; };
function areaItem(p, sub) { const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), s = document.createElement('small'); n.textContent = p.name; s.textContent = sub; b.append(n, s); b.onclick = () => openArea({ name: p.name, la: p.la, lo: p.lo }, { zone: true }); li.append(b); return li; }
function listAreas() {
  const L = $('areaList'), t = $('areaIn').value.trim(); L.textContent = ''; const H = $('areaHint');
  if (!t) { H.textContent = areaLog.length ? 'Eerder gebruikt' : 'Bijvoorbeeld De Bilt, Vondelpark of Kralingen.'; for (const p of areaLog.filter(q => !inHome(q))) L.append(areaItem(p, 'staat op je telefoon')); L.append(areaItem(HOME, 'ingebouwd')); return; }
  if (!places) { H.textContent = 'Plaatsen laden…'; return; } const R = findPlaces(t); H.textContent = R.length ? '' : 'Niets gevonden. Probeer een plaats in de buurt.'; for (const p of R) L.append(areaItem(p, KINDS[p.k] + ', ' + p.ctx));
}
function openAreas() { stopIntro(); $('areaIn').value = ''; listAreas(); $('dArea').showModal(); loadPlaces().then(listAreas).catch(() => { $('areaHint').textContent = 'De lijst met plaatsen laadt niet. Controleer je internet.'; }); }
/* Kaart bij jou in de buurt ophalen; daarna gaat het verder met then(positie op de nieuwe kaart) */
async function areaHere(c, then, fail) { try { await loadPlaces(); } catch (_) {} const a = { name: nearPlace(c.latitude, c.longitude), la: Math.round(c.latitude * 200) / 200, lo: Math.round(c.longitude * 200) / 200 }; if (!await openArea(a, { quiet: true, then: () => then(toXY(c)) })) fail(); }
if (WEB) {
  $('areaRow').hidden = false; $('here').hidden = false; $('here').onclick = () => { stopIntro(); roomy(); startHere(); }; $('area').onclick = openAreas; $('areaIn').oninput = listAreas; $('areaIn').onkeydown = e => { if (e.key === 'Enter') { const b = $('areaList').querySelector('button'); if (b && $('areaIn').value.trim()) b.click(); } };
  $('areaMe').onclick = () => { $('dArea').close(); locate(p => { S.zone = null; startFrom(p); }, 1500); };
}
