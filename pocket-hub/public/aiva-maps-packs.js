/* Aiva Maps region packs: whole cities, regions and countries for use without internet.
   A pack is one PMTiles v3 archive (OpenMapTiles vector tiles, the schema Aiva Maps already renders and routes on)
   plus a compact place/street search index. Packs are built by Aiva from Geofabrik's free OpenStreetMap extracts
   (.github/workflows/maps-region-packs.yml) and served from Aiva's own storage through /api/maps/packs, never from
   public OpenStreetMap or OpenFreeMap tile servers.
   On the device a pack is downloaded in 8 MB pieces with HTTP range requests; every piece is checked against the
   SHA-256 list in the catalogue before it is stored in IndexedDB, so a download can stop and resume at any piece
   and a damaged piece is never kept. Tiles are then read straight out of the stored pieces.
   Pure parts (PMTiles reader, tile ids, search index) run in Node too and are shared with the tests and the
   pack build tools. Map data © OpenStreetMap contributors (ODbL), tiles © OpenMapTiles. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AivaMapPacks = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';

  /* ---------- PMTiles v3 (spec: github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) ---------- */
  const tilesBelow = (z) => (4 ** z - 1) / 3; // number of tiles in all zoom levels below z
  function zxyToTileId(z, x, y) {
    if (z > 26 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw new Error('tile out of range');
    const n = 2 ** z; let d = 0;
    for (let s = n / 2; s >= 1; s /= 2) {
      const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      if (ry === 0) { if (rx === 1) { x = n - 1 - x; y = n - 1 - y; } const t = x; x = y; y = t; }
    }
    return tilesBelow(z) + d;
  }
  function tileIdToZxy(id) {
    let z = 0; while (z < 27 && tilesBelow(z + 1) <= id) z++;
    let t = id - tilesBelow(z), x = 0, y = 0;
    for (let s = 1; s < 2 ** z; s *= 2) {
      const q = t % 4, rx = q >> 1, ry = (q & 1) ^ rx;
      if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const k = x; x = y; y = k; }
      x += s * rx; y += s * ry; t = Math.floor(t / 4);
    }
    return [z, x, y];
  }
  function varint(b, p) { let v = 0, m = 1, byte; do { if (p >= b.length) throw new Error('truncated varint'); byte = b[p++]; v += (byte & 0x7f) * m; m *= 128; } while (byte & 0x80); return [v, p]; }
  const COMPRESSION = { 0: 'unknown', 1: 'none', 2: 'gzip', 3: 'brotli', 4: 'zstd' };
  function parseHeader(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < 127) throw new Error('Not a map pack (file too short)');
    if (String.fromCharCode(...b.subarray(0, 7)) !== 'PMTiles') throw new Error('Not a map pack (wrong file type)');
    if (b[7] !== 3) throw new Error('Unsupported map pack version ' + b[7]);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), u64 = (o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32, ll = (o) => dv.getInt32(o, true) / 1e7;
    return {
      rootOffset: u64(8), rootLength: u64(16), metadataOffset: u64(24), metadataLength: u64(32), leafOffset: u64(40), leafLength: u64(48),
      dataOffset: u64(56), dataLength: u64(64), addressedTiles: u64(72), tileEntries: u64(80), tileContents: u64(88), clustered: b[96] === 1,
      internalCompression: b[97], tileCompression: b[98], tileType: b[99], minZoom: b[100], maxZoom: b[101],
      bbox: [ll(102), ll(106), ll(110), ll(114)], centerZoom: b[118], center: [ll(119), ll(123)]
    };
  }
  async function decompress(bytes, c) {
    if (c === 1 || c === 0) return bytes;
    if (c !== 2) throw new Error(`Map pack uses ${COMPRESSION[c] || c} compression, which this device cannot read`);
    if (bytes.length >= 2 && (bytes[0] !== 0x1f || bytes[1] !== 0x8b)) return bytes; // already plain
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function parseDirectory(b) {
    let [n, p] = varint(b, 0); const e = new Array(n); let id = 0, v;
    for (let i = 0; i < n; i++) { [v, p] = varint(b, p); id += v; e[i] = { tileId: id, offset: 0, length: 0, runLength: 1 }; }
    for (let i = 0; i < n; i++) { [v, p] = varint(b, p); e[i].runLength = v; }
    for (let i = 0; i < n; i++) { [v, p] = varint(b, p); e[i].length = v; }
    for (let i = 0; i < n; i++) { [v, p] = varint(b, p); e[i].offset = v === 0 && i > 0 ? e[i - 1].offset + e[i - 1].length : v - 1; }
    return e;
  }
  function findEntry(entries, id) {
    let lo = 0, hi = entries.length - 1;
    while (lo <= hi) { const k = (lo + hi) >> 1, c = id - entries[k].tileId; if (c > 0) lo = k + 1; else if (c < 0) hi = k - 1; else return entries[k]; }
    if (hi >= 0) { const e = entries[hi]; if (e.runLength === 0 || id - e.tileId < e.runLength) return e; }
    return null;
  }
  /* read(offset, length) -> Promise<Uint8Array>: any byte source (stored pieces, a file, a test buffer). */
  function Reader(read) {
    const leaves = new Map(); let headerP = null, rootP = null;
    const header = () => (headerP ||= read(0, 127).then(parseHeader));
    const dir = async (offset, length) => parseDirectory(await decompress(await read(offset, length), (await header()).internalCompression));
    const root = () => (rootP ||= header().then((h) => dir(h.rootOffset, h.rootLength)));
    async function leaf(offset, length) {
      const k = offset + ':' + length; if (leaves.has(k)) { const v = leaves.get(k); leaves.delete(k); leaves.set(k, v); return v; }
      const v = dir((await header()).leafOffset + offset, length); leaves.set(k, v); if (leaves.size > 48) leaves.delete(leaves.keys().next().value);
      try { return await v; } catch (e) { leaves.delete(k); throw e; }
    }
    /* Raw (still compressed) bytes of a tile, or null when the archive has no such tile. */
    async function rawTile(z, x, y) {
      const h = await header(); if (z < h.minZoom || z > h.maxZoom) return null;
      const id = zxyToTileId(z, x, y); let entries = await root();
      for (let depth = 0; depth < 4; depth++) {
        const e = findEntry(entries, id); if (!e) return null;
        if (e.runLength > 0) return read(h.dataOffset + e.offset, e.length);
        entries = await leaf(e.offset, e.length);
      }
      throw new Error('Map pack directory is too deep');
    }
    async function tile(z, x, y) { const raw = await rawTile(z, x, y); return raw ? decompress(raw, (await header()).tileCompression) : null; }
    /* Every tile entry (tile id, offset, length, run length), in tile-id order: used by the build tools. */
    async function* entries() {
      async function* walk(list) { for (const e of list) { if (e.runLength > 0) yield e; else yield* walk(await leaf(e.offset, e.length)); } }
      yield* walk(await root());
    }
    async function metadata() { const h = await header(); if (!h.metadataLength) return {}; return JSON.parse(new TextDecoder().decode(await decompress(await read(h.metadataOffset, h.metadataLength), h.internalCompression))); }
    return { header, tile, rawTile, entries, metadata };
  }

  /* ---------- Search index: one line per place, "key\tname\talternative names\tkind\tlon\tlat" ----------
     The key holds every name, then " | " and the kind (pharmacy, hospital, station...), so "pharmacy" finds pharmacies
     whatever they are called locally; a match in the names always ranks above a match on the kind. */
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\t\n\r]+/g, ' ').trim();
  const clean = (s) => String(s || '').replace(/[\t\n\r]+/g, ' ').trim();
  function indexLine(name, alts, kind, lon, lat) { return [norm(name + ' ' + alts.join(' ')) + ' | ' + norm(String(kind || '').replace(/_/g, ' ')), clean(name), alts.map(clean).join('|'), clean(kind), (+lon).toFixed(6), (+lat).toFixed(6)].join('\t'); }
  const haversine = (a, b) => { const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r, s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2; return 12742018 * Math.asin(Math.min(1, Math.sqrt(s))); };
  /* Substring search in the key column. Word starts rank above mid-word matches, then nearer places first. */
  /* A town or city whose name is exactly what was typed comes first ("Chelmsford" is the city, not Chelmsford Road),
     and typing a kind of place ("hospital", "station") lists places of that kind before things merely named so. */
  const PLACE_KINDS = new Set(['city', 'town', 'village', 'hamlet', 'suburb', 'borough', 'quarter', 'neighbourhood', 'state', 'province', 'country', 'island']);
  function searchIndex(text, query, near = null, limit = 12) {
    const q = norm(query); if (!q || !text) return [];
    const hits = []; let pos = 0;
    while (hits.length < 3000 && (pos = text.indexOf(q, pos)) !== -1) {
      const ls = text.lastIndexOf('\n', pos) + 1; let le = text.indexOf('\n', pos); if (le < 0) le = text.length;
      const tab = text.indexOf('\t', ls);
      if (tab > pos) {
        const [key, name, alts, kind, lon, lat] = text.slice(ls, le).split('\t'), at = pos - ls, bar = key.lastIndexOf(' | ');
        const word = at === 0 || key[at - 1] === ' ', onKind = bar >= 0 && at > bar, exact = norm(name) === q, settlement = PLACE_KINDS.has(kind);
        hits.push({ name, label: [alts ? alts.split('|')[0] : '', kind].filter(Boolean).join(' · '), kind, lat: +lat, lon: +lon, offline: true,
          score: (bar >= 0 && key.slice(bar + 3) === q ? -1.2 : (onKind ? 3 : key.startsWith(q) ? 0 : word ? 1 : 2) - (exact ? 1 : 0) - (exact && settlement ? 1.5 : 0)) + (near ? haversine([near.lon, near.lat], [+lon, +lat]) / 50000 : 0) });
      }
      pos = le + 1;
    }
    return hits.sort((a, b) => a.score - b.score).slice(0, limit);
  }

  const pure = { zxyToTileId, tileIdToZxy, parseHeader, parseDirectory, findEntry, decompress, Reader, varint, norm, indexLine, searchIndex, haversine };
  if (typeof indexedDB === 'undefined' || typeof document === 'undefined') return pure;

  /* ---------- Device storage (IndexedDB): pack details, verified 8 MB pieces, search indexes ---------- */
  const DB_NAME = 'aiva-map-packs';
  let dbP = null;
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  function db() {
    return (dbP ||= new Promise((res, rej) => {
      const o = indexedDB.open(DB_NAME, 1);
      o.onupgradeneeded = () => { const d = o.result; d.createObjectStore('packs', { keyPath: 'id' }); d.createObjectStore('pieces'); d.createObjectStore('index'); };
      o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error);
    }));
  }
  async function tx(store, mode, fn) { const d = await db(); const t = d.transaction(store, mode); const out = await fn(t.objectStore(store)); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage write was cancelled (device storage may be full)')); }); return out; }
  const getPack = (id) => tx('packs', 'readonly', (s) => req(s.get(id)));
  const allPacks = () => tx('packs', 'readonly', (s) => req(s.getAll()));
  const putPack = (p) => tx('packs', 'readwrite', (s) => req(s.put(p)));
  /* A pack holds the map file (pieces "<id>@<version>:<n>") and, when it has one, the road graph ("...:r<n>"). */
  const pieceKey = (p, i, tag = '') => `${p.id}@${p.version}:${tag}${i}`;

  /* Readers over stored pieces, with the most recent pieces kept at hand. */
  const readers = new Map(); const pieceCache = new Map();
  function pieceRead(p, tag, cs) {
    const piece = async (i) => {
      const k = pieceKey(p, i, tag); if (pieceCache.has(k)) return pieceCache.get(k);
      const blob = await tx('pieces', 'readonly', (s) => req(s.get(k))); if (!blob) throw new Error('A piece of this map pack is missing. Update or download it again.');
      pieceCache.set(k, blob); if (pieceCache.size > 24) pieceCache.delete(pieceCache.keys().next().value); return blob;
    };
    return async (offset, length) => {
      if (!length) return new Uint8Array(0);
      const first = Math.floor(offset / cs), last = Math.floor((offset + length - 1) / cs), parts = [];
      for (let i = first; i <= last; i++) { const b = await piece(i), s = i === first ? offset - i * cs : 0, e = i === last ? offset + length - i * cs : cs; parts.push(b.slice(s, e)); }
      return new Uint8Array(await new Blob(parts).arrayBuffer());
    };
  }
  function storedReader(p) {
    const key = p.id + '@' + p.version; if (readers.has(key)) return readers.get(key);
    const r = Reader(pieceRead(p, '', p.chunkSize)); readers.set(key, r); return r;
  }

  /* ---------- Installed packs, used by the map, search and routing ---------- */
  let installed = [];
  const indexes = new Map();
  const settings = { get preferOffline() { try { return localStorage.getItem('aiva-maps-packs-prefer') === '1'; } catch { return false; } }, set preferOffline(v) { try { localStorage.setItem('aiva-maps-packs-prefer', v ? '1' : '0'); } catch {} } };
  const ready = (async () => { try { installed = (await allPacks()).filter((p) => p.complete); } catch { installed = []; } })();
  async function refresh() { installed = (await allPacks()).filter((p) => p.complete); readers.clear(); indexes.clear(); notify(); }
  const listeners = new Set(); const notify = () => listeners.forEach((f) => { try { f(); } catch {} });
  const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const lat2y = (lat, z) => { const r = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
  const tileInBox = (z, x, y, b) => x >= lon2x(b[0], z) && x <= lon2x(b[2], z) && y >= lat2y(b[3], z) && y <= lat2y(b[1], z);
  function covering(lon, lat) { return installed.find((p) => lon >= p.bbox[0] && lon <= p.bbox[2] && lat >= p.bbox[1] && lat <= p.bbox[3]) || null; }
  const TILE_URL = /\/(\d{1,2})\/(\d+)\/(\d+)\.pbf(?:\?|$)/;
  /* A vector-tile URL from the map style -> a Response from a downloaded pack, an empty 204 when a pack covers the
     place but has no tile there (sea, or outside the country), or null when no pack covers it. */
  async function tileResponse(url) {
    await ready; const m = TILE_URL.exec(url); if (!m || !installed.length) return null;
    const z = +m[1], x = +m[2], y = +m[3]; let covered = false;
    for (const p of installed) {
      if (z > p.maxzoom || z < p.minzoom || !tileInBox(z, x, y, p.bbox)) continue;
      covered = true;
      try { const t = await storedReader(p).tile(z, x, y); if (t && t.length) return new Response(t, { headers: { 'Content-Type': 'application/x-protobuf', 'X-Aiva-Source': 'pack:' + p.id } }); } catch {}
    }
    return covered ? new Response(null, { status: 204, headers: { 'X-Aiva-Source': 'pack' } }) : null;
  }
  async function packIndex(p) {
    const k = p.id + '@' + p.version; if (indexes.has(k)) return indexes.get(k);
    const v = tx('index', 'readonly', (s) => req(s.get(k))).then((x) => x || ''); indexes.set(k, v); return v;
  }
  async function search(q, near) {
    await ready; const out = [];
    for (const p of installed) out.push(...searchIndex(await packIndex(p), q, near, 12).map((h) => ({ ...h, pack: p.name })));
    return out.sort((a, b) => a.score - b.score).slice(0, 12);
  }

  /* ---------- Offline routing over a pack's road graph (aiva-maps-router.js) ---------- */
  const graphs = new Map(); // one road graph in memory at a time: a country can take a few hundred MB
  const inBox = (pt, b) => pt.lon >= b[0] - 0.05 && pt.lon <= b[2] + 0.05 && pt.lat >= b[1] - 0.05 && pt.lat <= b[3] + 0.05;
  function routablePack(from, to) { return installed.find((p) => p.route && inBox(from, p.bbox) && inBox(to, p.bbox)) || null; }
  async function routeGraph(p) {
    const key = p.id + '@' + p.version; if (graphs.has(key)) return graphs.get(key);
    if (!root.AivaMapsRouter) throw new Error('Offline router not loaded');
    graphs.clear(); const g = root.AivaMapsRouter.open(pieceRead(p, 'r', p.route.chunkSize)); graphs.set(key, g);
    try { return await g; } catch (e) { graphs.delete(key); throw e; }
  }
  /* Route between two points inside one downloaded pack with road data; null when no pack covers both. */
  async function route(from, to, mode = 'car') {
    await ready; const p = routablePack(from, to); if (!p) return null;
    const g = await routeGraph(p), r = await g.route(from, to, mode);
    return { ...r, pack: p.name };
  }

  /* ---------- Offline public transport over a pack's timetable (aiva-maps-transit.js) ---------- */
  const timetables = new Map();
  async function timetable(p) {
    const key = p.id + '@' + p.version; if (timetables.has(key)) return timetables.get(key);
    if (!root.AivaMapsTransit) throw new Error('Offline timetables not loaded');
    const t = root.AivaMapsTransit.open(pieceRead(p, 't', p.transit.chunkSize)); timetables.set(key, t);
    try { return await t; } catch (e) { timetables.delete(key); throw e; }
  }
  /* Journeys between two points inside one pack with a timetable; null when none covers both. */
  async function journeys(from, to, when = new Date()) {
    await ready; const p = installed.find((x) => x.transit && inBox(from, x.bbox) && inBox(to, x.bbox)); if (!p) return null;
    return { ...(await timetable(p)).journeys(from, to, when), pack: p.name };
  }
  async function departures(place, when = new Date()) {
    await ready; const p = installed.find((x) => x.transit && inBox(place, x.bbox)); if (!p) return null;
    return { ...(await timetable(p)).departures(place, when), pack: p.name };
  }

  /* ---------- Catalogue and downloads ---------- */
  const API = '/api/maps/packs';
  let catalogueP = null;
  function catalogue(force = false) {
    if (force) catalogueP = null;
    return (catalogueP ||= fetch(API, { signal: AbortSignal.timeout(15000) }).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Catalogue unavailable'); return d; }).catch((e) => { catalogueP = null; throw e; }));
  }
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
  const jobs = new Map(); // pack id -> { ctl, done, total, bytes, state, error }
  async function fetchRange(url, start, end, signal, tries = 4) {
    for (let a = 0; ; a++) {
      try {
        /* no-store: pieces live in IndexedDB, so the browser's HTTP cache would only double the space used (and could
           hand back a damaged copy on retry). */
        const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal, cache: 'no-store' });
        if (r.status !== 206 && !(r.status === 200 && start === 0)) throw new Error('HTTP ' + r.status);
        const b = new Uint8Array(await r.arrayBuffer());
        return r.status === 200 ? b.subarray(0, end - start + 1) : b;
      } catch (e) { if (signal.aborted || a >= tries - 1) throw e; await new Promise((res) => setTimeout(res, 800 * 2 ** a)); }
    }
  }
  async function storage() {
    let persisted = false, usage = 0, quota = 0;
    try { persisted = await navigator.storage.persisted(); } catch {}
    try { const e = await navigator.storage.estimate(); usage = e.usage || 0; quota = e.quota || 0; } catch {}
    return { persisted, usage, quota };
  }
  /* Download (or resume, or update) one pack from its catalogue entry. */
  async function download(entry, onProgress = () => {}) {
    if (jobs.has(entry.id)) return jobs.get(entry.id).promise;
    const ctl = new AbortController(), job = { ctl, done: 0, total: entry.chunks.length + (entry.route?.chunks.length || 0) + (entry.transit?.chunks.length || 0), bytes: 0, state: 'downloading', error: '' };
    jobs.set(entry.id, job);
    const tell = () => { onProgress(job); notify(); };
    job.promise = (async () => {
      try {
        try { await navigator.storage?.persist?.(); } catch {}
        const prev = await getPack(entry.id);
        const st = await storage(), need = entry.bytes + (entry.route?.bytes || 0) + (entry.transit?.bytes || 0) + (entry.index?.bytes || 0) * 4;
        if (st.quota && st.quota - st.usage < need * 1.05 && !(prev && prev.version === entry.version)) throw new Error(`Not enough free storage: this pack needs about ${(need / 1048576).toFixed(0)} MB.`);
        const p = { id: entry.id, name: entry.name, group: entry.group || '', version: entry.version, file: entry.file, bytes: entry.bytes, chunkSize: entry.chunkSize, chunks: entry.chunks.length,
          bbox: entry.bbox, minzoom: entry.minzoom ?? 0, maxzoom: entry.maxzoom ?? 14, osmDate: entry.osmDate || '', complete: false, started: Date.now(),
          route: entry.route ? { bytes: entry.route.bytes, chunkSize: entry.route.chunkSize, chunks: entry.route.chunks.length, nodes: entry.route.nodes || 0 } : null,
          transit: entry.transit ? { bytes: entry.transit.bytes, chunkSize: entry.transit.chunkSize, chunks: entry.transit.chunks.length, stops: entry.transit.stops, start: entry.transit.start, days: entry.transit.days, licence: entry.transit.licence || '', source: entry.transit.source || '' } : null,
          previous: prev && prev.complete && prev.version !== entry.version ? prev.version : prev?.previous || null };
        await putPack(p);
        const have = new Set(await tx('pieces', 'readonly', (s) => req(s.getAllKeys(IDBKeyRange.bound(`${p.id}@${p.version}:`, `${p.id}@${p.version}:￿`)))));
        const files = [{ tag: '', url: `${API}/f/${encodeURIComponent(entry.file)}`, bytes: p.bytes, cs: p.chunkSize, hashes: entry.chunks }], todo = [];
        if (entry.route) files.push({ tag: 'r', url: `${API}/f/${encodeURIComponent(entry.route.file)}`, bytes: entry.route.bytes, cs: entry.route.chunkSize, hashes: entry.route.chunks });
        if (entry.transit) files.push({ tag: 't', url: `${API}/f/${encodeURIComponent(entry.transit.file)}`, bytes: entry.transit.bytes, cs: entry.transit.chunkSize, hashes: entry.transit.chunks });
        for (const f of files) for (let i = 0; i < f.hashes.length; i++) { if (have.has(pieceKey(p, i, f.tag))) { job.done++; job.bytes += Math.min(f.cs, f.bytes - i * f.cs); } else todo.push([f, i]); }
        tell();
        let next = 0, stop = false;
        const worker = async () => {
          while (next < todo.length && !ctl.signal.aborted && !stop) {
            const [f, i] = todo[next++], start = i * f.cs, end = Math.min(f.bytes, start + f.cs) - 1;
            const bytes = await fetchRange(f.url, start, end, ctl.signal);
            if (bytes.length !== end - start + 1) throw new Error('A download piece was incomplete. Try again.');
            if ((await sha256(bytes)) !== f.hashes[i]) throw new Error('A download piece failed its integrity check and was not saved. Try again.');
            await tx('pieces', 'readwrite', (s) => req(s.put(new Blob([bytes]), pieceKey(p, i, f.tag))));
            job.done++; job.bytes += bytes.length; tell();
          }
        };
        /* A failed piece stops the others taking new pieces; pieces already on their way finish and are kept. */
        const guarded = () => worker().catch((e) => { stop = true; throw e; });
        const failed = (await Promise.allSettled([guarded(), guarded(), guarded()])).find((r) => r.status === 'rejected');
        if (failed && !ctl.signal.aborted) throw failed.reason;
        if (ctl.signal.aborted) throw new Error('paused');
        /* Search index, then a real read of the archive before the pack is marked ready. */
        let text = '';
        if (entry.index) {
          const r = await fetch(`${API}/f/${encodeURIComponent(entry.index.file)}`, { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw new Error('Search index download failed (HTTP ' + r.status + ')');
          const gz = new Uint8Array(await r.arrayBuffer()); if ((await sha256(gz)) !== entry.index.sha256) throw new Error('The search index failed its integrity check. Try again.');
          text = new TextDecoder().decode(await decompress(gz, 2));
        }
        await tx('index', 'readwrite', (s) => req(s.put(text, p.id + '@' + p.version)));
        readers.delete(p.id + '@' + p.version);
        const h = await storedReader(p).header(); if (h.maxZoom < 1) throw new Error('The downloaded map pack is not readable.');
        if (p.route) { const hl = await pieceRead(p, 'r', p.route.chunkSize)(0, 4); if (hl.length !== 4) throw new Error('The downloaded road data is not readable.'); }
        p.complete = true; p.finished = Date.now(); p.places = text ? text.split('\n').length : 0; await putPack(p);
        if (p.previous) { await removeVersion(p.id, p.previous); p.previous = null; await putPack(p); }
        job.state = 'done'; tell(); await refresh();
      } catch (e) {
        job.state = ctl.signal.aborted ? 'paused' : 'error'; job.error = ctl.signal.aborted ? '' : e.message || String(e); tell();
      } finally { jobs.delete(entry.id); notify(); }
      return job;
    })();
    return job.promise;
  }
  async function removeVersion(id, version) {
    await tx('pieces', 'readwrite', (s) => req(s.delete(IDBKeyRange.bound(`${id}@${version}:`, `${id}@${version}:￿`))));
    await tx('index', 'readwrite', (s) => req(s.delete(id + '@' + version)));
    for (const k of [...pieceCache.keys()]) if (k.startsWith(`${id}@${version}:`)) pieceCache.delete(k);
  }
  async function remove(id) {
    jobs.get(id)?.ctl.abort();
    const p = await getPack(id); if (!p) return;
    await removeVersion(id, p.version); if (p.previous) await removeVersion(id, p.previous);
    await tx('packs', 'readwrite', (s) => req(s.delete(id))); await refresh();
  }
  const pause = (id) => jobs.get(id)?.ctl.abort();

  /* ---------- Download manager (rendered into Aiva Maps' sheet) ---------- */
  const STR = {
    packsTitle: 'Countries and regions', packsHint: 'Download whole countries or regions for maps, place search, nearby places and driving, cycling and walking directions with no internet, Wi-Fi or mobile data.',
    packsKeepOpen: 'Keep Aiva open while it downloads. If it stops, it carries on from where it stopped.', packsNone: 'Country and region downloads are not available yet. You can still download any visible area.',
    packsFilter: 'Find a country or region', packsSelected: 'Download selected ({n}, {size})', packsInstalled: 'Downloaded {date}', packsUpdate: 'Update', packsDelete: 'Delete', packsPause: 'Pause',
    packsResume: 'Resume', packsProgress: '{pct}% · {done} of {size}', packsPrefer: 'Use downloaded maps first (saves mobile data)', packsStorage: 'Storage used: {used} of {quota}', packsPersist: 'Protected from automatic clean-up: {state}',
    yes: 'yes', no: 'no — on iPhone, add Aiva to the Home Screen to protect downloads', packsError: 'Stopped: {msg}', packsData: 'Map data from {date}', packsOffline: 'Connect to the internet to see the countries you can download.'
  };
  const size = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB');
  const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function manager(box, opts = {}) {
    const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
    const t = (k, v = {}) => { const s = opts.t ? opts.t(k, v) : ''; return s && s !== k ? s : fill(STR[k] || k, v); };
    const picked = new Set(); let filter = '';
    let cat = { configured: false, packs: [] }, catErr = '';
    try { cat = await catalogue(); } catch (e) { catErr = navigator.onLine ? e.message : t('packsOffline'); }
    async function draw() {
      if (!box.isConnected) { listeners.delete(redraw); return; }
      const mine = await allPacks(), st = await storage(), byId = new Map(mine.map((p) => [p.id, p]));
      const list = [...(cat.packs || [])];
      for (const p of mine) if (!list.some((e) => e.id === p.id)) list.push({ ...p, local: true });
      const shown = list.filter((e) => !filter || norm(e.name + ' ' + (e.group || '') + ' ' + e.id).includes(norm(filter)));
      const groups = {}; for (const e of shown) (groups[e.group || 'Other'] ||= []).push(e);
      const row = (e) => {
        const p = byId.get(e.id), job = jobs.get(e.id), stale = p?.complete && !e.local && p.version !== e.version;
        let right = '', sub = `${size(e.bytes)}${e.osmDate ? ' · ' + t('packsData', { date: e.osmDate }) : ''}`;
        if (job) { sub = t('packsProgress', { pct: Math.floor((100 * job.done) / job.total), done: size(job.bytes), size: size(e.bytes) }); right = `<button type="button" class="am-btn light" data-pk-pause="${escH(e.id)}">${escH(t('packsPause'))}</button>`; }
        else if (p?.complete) { sub = `${t('packsInstalled', { date: new Date(p.finished).toLocaleDateString() })} · ${size(p.bytes)}`; right = `${stale ? `<button type="button" class="am-btn light" data-pk-get="${escH(e.id)}">${escH(t('packsUpdate'))}</button>` : ''}<button type="button" class="am-btn light" data-pk-del="${escH(e.id)}">${escH(t('packsDelete'))}</button>`; }
        else if (p) { right = `${e.local ? '' : `<button type="button" class="am-btn light" data-pk-get="${escH(e.id)}">${escH(t('packsResume'))}</button>`}<button type="button" class="am-btn light" data-pk-del="${escH(e.id)}">${escH(t('packsDelete'))}</button>`; }
        else right = `<input type="checkbox" data-pk-pick="${escH(e.id)}"${picked.has(e.id) ? ' checked' : ''} aria-label="${escH(e.name)}">`;
        const err = job?.state === 'error' ? `<br><small>${escH(t('packsError', { msg: job.error }))}</small>` : '';
        const bar = job ? `<progress max="${job.total}" value="${job.done}" style="width:100%"></progress>` : '';
        return `<div class="am-li"><span>${p?.complete ? '✅' : '🌍'}</span><span style="flex:1"><b>${escH(e.name)}</b><small>${escH(sub)}</small>${bar}${err}</span>${right}</div>`;
      };
      const sel = [...picked].map((id) => list.find((e) => e.id === id)).filter(Boolean), selBytes = sel.reduce((a, e) => a + e.bytes, 0);
      box.innerHTML = `<h4>🌍 ${escH(t('packsTitle'))}</h4><p class="mini">${escH(t('packsHint'))}</p>
        ${catErr ? `<p class="mini">${escH(catErr)}</p>` : !cat.configured || !(cat.packs || []).length ? `<p class="mini">${escH(t('packsNone'))}</p>` : ''}
        ${list.length > 6 ? `<label class="am-field">${escH(t('packsFilter'))}<input type="search" data-pk-filter value="${escH(filter)}"></label>` : ''}
        ${Object.entries(groups).sort().map(([g, es]) => `<h4 style="margin-top:10px">${escH(g)}</h4>${es.sort((a, b) => a.name.localeCompare(b.name)).map(row).join('')}`).join('')}
        ${sel.length ? `<div class="am-row"><button type="button" class="am-btn gold" data-pk-start>${escH(t('packsSelected', { n: sel.length, size: size(selBytes) }))}</button></div>` : ''}
        <p class="mini">${escH(t('packsKeepOpen'))}</p>
        <label class="am-row"><input type="checkbox" data-pk-prefer${settings.preferOffline ? ' checked' : ''}> ${escH(t('packsPrefer'))}</label>
        <div class="am-src">${escH(t('packsStorage', { used: size(st.usage), quota: size(st.quota) }))} · ${escH(t('packsPersist', { state: st.persisted ? t('yes') : t('no') }))}<br>© OpenStreetMap contributors (ODbL) · © OpenMapTiles · Geofabrik</div>`;
      const f = box.querySelector('[data-pk-filter]'); if (f) f.oninput = () => { filter = f.value; draw().then(() => { const g = box.querySelector('[data-pk-filter]'); if (g) { g.focus(); g.setSelectionRange(g.value.length, g.value.length); } }); };
      box.querySelectorAll('[data-pk-pick]').forEach((c) => (c.onchange = () => { c.checked ? picked.add(c.dataset.pkPick) : picked.delete(c.dataset.pkPick); draw(); }));
      const go = async (ids) => { for (const id of ids) { const e = (cat.packs || []).find((x) => x.id === id); if (e) { picked.delete(id); await download(e); } } };
      const startBtn = box.querySelector('[data-pk-start]'); if (startBtn) startBtn.onclick = () => go([...picked]);
      box.querySelectorAll('[data-pk-get]').forEach((b) => (b.onclick = () => go([b.dataset.pkGet])));
      box.querySelectorAll('[data-pk-pause]').forEach((b) => (b.onclick = () => pause(b.dataset.pkPause)));
      box.querySelectorAll('[data-pk-del]').forEach((b) => (b.onclick = () => remove(b.dataset.pkDel)));
      const pr = box.querySelector('[data-pk-prefer]'); if (pr) pr.onchange = () => { settings.preferOffline = pr.checked; };
    }
    let pending = false; const redraw = () => { if (pending) return; pending = true; setTimeout(() => { pending = false; draw(); }, 400); };
    listeners.add(redraw); await draw();
  }

  return { ...pure, ready, refresh, installed: () => installed, covering, tileResponse, search, route, routablePack, journeys, departures, catalogue, download, pause, remove, jobs, storage, manager, settings, STR, onChange: (f) => listeners.add(f) };
});
