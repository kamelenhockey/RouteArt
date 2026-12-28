/* Uitpakken van de ingesloten kaart (varints in base64). */
const MapCodec = (() => {
  const reader = b64 => { const s = atob(b64), n = s.length, B = new Uint8Array(n); for (let i = 0; i < n; i++) B[i] = s.charCodeAt(i); let p = 0;
    const u = () => { let v = 0, m = 1, b; do { b = B[p++]; v += (b & 127) * m; m *= 128; } while (b & 128); return v; };
    return { u, z: () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; } }; };
  function decode(D) {
    const r = reader(D.net), n = r.u(), ids = new Float64Array(n), lat = new Float64Array(n), lon = new Float64Array(n);
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) { a += r.z(); b += r.z(); c += r.z(); ids[i] = a; lat[i] = b / 1e7; lon[i] = c / 1e7; }
    const nodeTags = new Map(), nt = r.u(); let k = 0; for (let i = 0; i < nt; i++) { k += r.u(); nodeTags.set(k, D.nodeTags[r.u()]); }
    const nw = r.u(), ways = new Array(nw); let next = 0, id = 0;
    for (let w = 0; w < nw; w++) { id += r.z(); const tags = Object.assign({}, D.wayTags[r.u()]), nm = r.u(), m = r.u(), refs = new Int32Array(m); if (nm) tags.name = D.names[nm - 1];
      for (let i = 0; i < m; i++) { const q = r.u(); refs[i] = q ? next - q : next++; } ways[w] = { id, refs, tags }; }
    return { ids, lat, lon, nodeTags, ways, bbox: D.bbox, date: D.date };
  }
  // Vlakken en lijnen voor de achtergrond: [soort, ringen][]
  function shapes(b64) { const r = reader(b64), n = r.u(), out = []; for (let i = 0; i < n; i++) { const kind = r.u(), q = r.u(), rings = []; for (let k = 0; k < q; k++) { const m = r.u(), R = new Float64Array(m * 2); let a = 0, b = 0; for (let j = 0; j < m; j++) { a += r.z(); b += r.z(); R[2 * j] = a / 1e6; R[2 * j + 1] = b / 1e6; } rings.push(R); } out.push({ kind, rings }); } return out; }
  /* Kaartstukken van Nederland: rijen van 0,0225 graad en kolommen van 0,0375 graad, ongeveer 2,5 bij 2,5 km. */
  const TA = 0.0225, TO = 0.0375;
  function tile(B, row, col) {
    const len = B[0] | B[1] << 8 | B[2] << 16 | B[3] << 24, J = JSON.parse(new TextDecoder().decode(B.subarray(4, 4 + len))); let p = 4 + len;
    const u = () => { let v = 0, m = 1, b; do { if (p >= B.length) throw new Error('kaartstuk te kort'); b = B[p++]; v += (b & 127) * m; m *= 128; } while (b & 128); return v; }, z = () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; }, sum = (n, f, C) => { const o = new C(n); let a = 0; for (let i = 0; i < n; i++) o[i] = a += f(); return o; }, list = n => { const o = new Int32Array(n); for (let i = 0; i < n; i++) o[i] = u(); return o; };
    const la0 = Math.round(row * TA * 1e6), lo0 = Math.round(col * TO * 1e6), n = u(), lat = sum(n, z, Int32Array), lon = sum(n, z, Int32Array); for (let i = 0; i < n; i++) { lat[i] += la0; lon[i] += lo0; }
    const shared = sum(u(), u, Int32Array), nt = u(), tagN = sum(nt, u, Int32Array), tagT = list(nt), nw = u(), wt = list(nw), wn = list(nw), wl = list(nw), refs = new Array(nw); let next = 0;
    for (let w = 0; w < nw; w++) { const r = refs[w] = new Int32Array(wl[w]); for (let i = 0; i < r.length; i++) { const q = u(); r[i] = q ? next - q : next++; } }
    const na = u(), bg = []; for (let i = 0; i < na; i++) { const kind = u(), q = u(); bg.push({ kind, rings: Array.from({ length: q }, () => u()) }); }
    for (const k of [0, 1]) for (const a of bg) a.rings.forEach((m, i) => { let R = m; if (!k) { R = a.rings[i] = new Float64Array(m * 2); } const c = R.length / 2; let s = k ? lo0 : la0; for (let j = 0; j < c; j++) { s += z(); R[2 * j + k] = s / 1e6; } });
    return { row, col, lat, lon, shared, tagN, tagT, wt, wn, refs, bg, nt: J.nt, tags: J.wt, names: J.n, parks: J.pk, places: J.pl };
  }
  /* Voegt losse stukken samen tot een kaart. Knopen op de rand komen in beide stukken voor en worden weer een knoop. */
  function merge(T, box) {
    let n = 0; for (const t of T) n += t.lat.length; const lat = new Float64Array(n), lon = new Float64Array(n), ids = new Float64Array(n), edge = new Map(), used = new Set(), nodeTags = new Map(), ways = [], bg = [], places = [], parks = []; let k = 0;
    for (const t of T) {
      const g = new Int32Array(t.lat.length), sh = new Set(t.shared);
      for (let i = 0; i < g.length; i++) { const key = t.lat[i] * 1e8 + t.lon[i]; if (sh.has(i)) { const e = edge.get(key); if (e !== undefined) { g[i] = e; continue; } edge.set(key, k); } let id = key; if (used.has(id)) { id = -key; while (used.has(id)) id -= 5e14; } used.add(id); ids[k] = id; lat[k] = t.lat[i] / 1e6; lon[k] = t.lon[i] / 1e6; g[i] = k++; }
      t.tagN.forEach((i, q) => nodeTags.set(g[i], t.nt[t.tagT[q]]));
      t.refs.forEach((r, w) => { const tags = Object.assign({}, t.tags[t.wt[w]]); if (t.wn[w]) tags.name = t.names[t.wn[w] - 1]; ways.push({ id: ways.length + 1, refs: r.map(i => g[i]), tags }); });
      for (const [name, i] of t.parks) parks.push([name, bg.length + i]); bg.push(...t.bg); places.push(...t.places);
    }
    return { raw: { ids: ids.slice(0, k), lat: lat.slice(0, k), lon: lon.slice(0, k), nodeTags, ways, bbox: box }, bg, places, parks };
  }
  /* Welke stukken horen bij een plek: een vierkant van size bij size stukken met de plek zo veel mogelijk in het midden. */
  function around(la, lo, size) { const r = Math.round(la / TA - size / 2), c = Math.round(lo / TO - size / 2), keys = []; for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) keys.push((r + i) + '/' + (c + j)); return { keys, box: [r * TA, c * TO, (r + size) * TA, (c + size) * TO] }; }
  return { decode, shapes, tile, merge, around };
})();
if (typeof module !== 'undefined') module.exports = MapCodec;
