/* Aiva Maps region packs: PMTiles reader, tile ids, search index, pack build tools and the /api/maps/packs server
   (catalogue, range requests, safety). Runs offline: packs are written here from known tiles. */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encodeTile } from './mvt-encode.mjs';
import { writePmtiles } from './pmtiles-write.mjs';
import { packsHandler, parseRange, validManifest } from '../functions/_lib/map-packs.js';
import { build, merge, unreferenced, chunkHashes } from '../scripts/map-pack-tools.mjs';
await import('../public/aiva-maps-packs.js');
await import('../public/aiva-maps-core.js');
const P = globalThis.AivaMapPacks;
const C = globalThis.AivaMapsCore;
const memRead = (bytes) => async (o, l) => bytes.subarray(o, o + l);

/* ---------- Tile ids: the PMTiles Hilbert order ---------- */
{
  assert.equal(P.zxyToTileId(0, 0, 0), 0);
  assert.deepEqual([[0, 0], [0, 1], [1, 1], [1, 0]].map(([x, y]) => P.zxyToTileId(1, x, y)), [1, 2, 3, 4], 'spec: zoom 1 runs (0,0) (0,1) (1,1) (1,0)');
  assert.equal(P.zxyToTileId(2, 0, 0), 5); assert.equal(P.zxyToTileId(3, 0, 0), 21);
  for (let z = 1; z <= 7; z++) {
    let prev = null; const n = 4 ** z, base = (n - 1) / 3;
    for (let id = base; id < base + n; id++) {
      const [tz, x, y] = P.tileIdToZxy(id); assert.equal(tz, z); assert.equal(P.zxyToTileId(z, x, y), id);
      if (prev) assert.equal(Math.abs(prev[0] - x) + Math.abs(prev[1] - y), 1, `Hilbert curve: consecutive tiles touch (z${z} id ${id})`);
      prev = [x, y];
    }
  }
  const big = P.zxyToTileId(14, 8186, 5448); assert.deepEqual(P.tileIdToZxy(big), [14, 8186, 5448]);
  assert.throws(() => P.zxyToTileId(2, 4, 0));
}

/* ---------- Reader: root and leaf directories, run lengths, gzip, metadata ---------- */
const named = (name, extra = {}) => encodeTile({ place: [{ type: 1, props: { class: 'city', name, ...extra }, points: [[2048, 2048]] }] });
{
  const tiles = [{ z: 0, x: 0, y: 0, data: named('World') }];
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) tiles.push({ z: 2, x, y, data: x === 3 ? named('Sea') : named(`T${x}${y}`) });
  for (const leafSize of [0, 3]) {
    const bytes = writePmtiles(tiles, { leafSize, metadata: { name: 'test', 'planetiler:osm:osmosisreplicationtime': '2026-11-29T21:00:00Z' } });
    const r = P.Reader(memRead(bytes)), h = await r.header();
    assert.equal(h.minZoom, 0); assert.equal(h.maxZoom, 2); assert.equal(h.tileCompression, 2); assert.equal(h.addressedTiles, 17);
    assert.ok(h.tileEntries < 17, 'identical neighbouring tiles share one run-length entry');
    if (leafSize) assert.ok(h.leafLength > 0, 'leaf directories written');
    for (const t of tiles) assert.equal(C.decodeTile(await r.tile(t.z, t.x, t.y)).place.features[0].props.name, C.decodeTile(t.data).place.features[0].props.name, `tile ${t.z}/${t.x}/${t.y} (leaf ${leafSize})`);
    assert.equal(await r.tile(1, 0, 0), null, 'missing zoom level'); assert.equal(await r.tile(3, 0, 0), null, 'beyond max zoom');
    assert.equal((await r.metadata()).name, 'test');
    let n = 0; for await (const e of r.entries()) n += e.runLength; assert.equal(n, 17);
  }
  await assert.rejects(P.Reader(memRead(new Uint8Array(200))).header(), /wrong file type/);
}

/* ---------- Search index: accents, other scripts, word starts, distance ---------- */
{
  const text = [P.indexLine('Café de Flore', [], 'cafe', 2.3326, 48.854), P.indexLine('Canton Tower', ['广州塔'], 'tower', 113.3191, 23.109),
    P.indexLine('قەڵای هەولێر', ['Erbil Citadel', 'قلعة أربيل'], 'castle', 44.009, 36.191), P.indexLine('Oxford Street', [], 'street', -0.1415, 51.5154),
    P.indexLine('Oxford Street', [], 'street', -1.2577, 51.752), P.indexLine('Boxford', [], 'village', 0.98, 52.03)].join('\n');
  assert.equal(P.searchIndex(text, 'cafe de')[0].name, 'Café de Flore', 'accent-insensitive');
  assert.equal(P.searchIndex(text, '广州')[0].name, 'Canton Tower', 'Chinese name');
  assert.equal(P.searchIndex(text, 'erbil')[0].name, 'قەڵای هەولێر', 'English alternative for a Kurdish name');
  assert.equal(P.searchIndex(text, 'هەولێر')[0].lat, 36.191, 'Kurdish (Sorani) script');
  const ox = P.searchIndex(text, 'oxford', { lat: 51.75, lon: -1.26 });
  assert.equal(ox[0].lon, -1.2577, 'nearest Oxford Street first'); assert.equal(ox[ox.length - 1].name, 'Boxford', 'mid-word matches rank last');
  assert.equal(P.searchIndex(text, 'village')[0].name, 'Boxford', 'the kind is searchable (e.g. "pharmacy" finds Pharmacie du Rocher)');
  assert.deepEqual(P.searchIndex(text, '51.75'), [], 'never matches the coordinate columns');
  const kinds = P.indexLine('Pharmacie du Rocher', [], 'pharmacy', 7.42, 43.73) + '\n' + P.indexLine('Pharmacy Lane', [], 'street', 7.0, 43.0) + '\n' + P.indexLine('Gare de Monaco', [], 'bus_stop', 7.41, 43.73);
  assert.deepEqual(P.searchIndex(kinds, 'pharmacy', { lat: 43.73, lon: 7.42 }).map((h) => h.name), ['Pharmacie du Rocher', 'Pharmacy Lane'], 'typing a kind of place lists that kind first, then other names');
  assert.equal(P.searchIndex(kinds, 'bus stop')[0].name, 'Gare de Monaco');
  const towns = [P.indexLine('Chelmsford Road', [], 'street', 0.33, 51.48), P.indexLine('Chelmsford', [], 'city', 0.4685, 51.7356), P.indexLine('Chelmsford Avenue', [], 'street', 0.32, 51.47)].join('\n');
  assert.equal(P.searchIndex(towns, 'Chelmsford', { lat: 51.4766, lon: 0.3233 })[0].kind, 'city', 'the city ranks above nearer streets named after it');
  const hosp = [P.indexLine('Hospital', [], 'bus_stop', 0.33, 51.48), P.indexLine('Basildon University Hospital', [], 'hospital', 0.45, 51.56), P.indexLine('Hospital Road', [], 'street', 0.331, 51.481)].join('\n');
  assert.equal(P.searchIndex(hosp, 'hospital', { lat: 51.48, lon: 0.33 })[0].kind, 'hospital', 'a real hospital before a bus stop called Hospital');
  assert.deepEqual(P.searchIndex('', 'x'), []);
}

/* ---------- Build tools: a real pack file, pieces, catalogue entry, index ---------- */
const dir = await mkdtemp(path.join(tmpdir(), 'aiva-packs-'));
let entry, packBytes;
try {
  const z = 14, x0 = C.lon2x(-0.1276, z), y0 = C.lat2y(51.5072, z), tiles = [];
  for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) {
    tiles.push({ z, x: x0 + dx, y: y0 + dy, data: encodeTile({
      poi: [{ type: 1, props: { class: 'pharmacy', subclass: 'pharmacy', name: `Boots ${dx}${dy}`, 'name:zh-Hans': '博姿' }, points: [[100 + dx, 200 + dy]] }],
      transportation_name: [{ type: 2, props: { class: 'primary', name: 'Strand', 'name:ar': 'ستراند' }, points: [[0, 2048], [4096, 2048]] }, { type: 2, props: { class: 'primary', name: 'Strand' }, points: [[0, 2100], [4000, 2100]] }],
      place: dx === 1 && dy === 1 ? [{ type: 1, props: { class: 'city', name: 'London', 'name:ckb': 'لەندەن', 'name:zh-Hans': '伦敦' }, points: [[2048, 2048]] }] : [] }) });
  }
  tiles.push({ z: 10, x: x0 >> 4, y: y0 >> 4, data: named('London') });
  const bytes = writePmtiles(tiles, { leafSize: 4, bbox: [-0.2, 51.45, -0.05, 51.55], metadata: { 'planetiler:osm:osmosisreplicationtime': '2026-11-29T21:00:00Z' } });
  await writeFile(path.join(dir, 'in.pmtiles'), bytes);
  entry = await build({ in: path.join(dir, 'in.pmtiles'), id: 'Test Town', name: 'Test Town', group: 'Europe', out: path.join(dir, 'out'), chunk: '1000', source: 'unit test' });
  assert.equal(entry.id, 'test-town'); assert.equal(entry.version, '20261129'); assert.equal(entry.osmDate, '2026-11-29');
  assert.equal(entry.file, 'test-town-20261129.pmtiles'); assert.equal(entry.bytes, bytes.length);
  assert.equal(entry.chunks.length, Math.ceil(bytes.length / 1000)); assert.equal(entry.chunks[0], createHash('sha256').update(bytes.subarray(0, 1000)).digest('hex'));
  assert.deepEqual(await chunkHashes(path.join(dir, 'out', entry.file), 1000), entry.chunks);
  assert.deepEqual(entry.bbox, [-0.2, 51.45, -0.05, 51.55]); assert.equal(entry.minzoom, 10); assert.equal(entry.maxzoom, 14);
  assert.ok(validManifest({ packs: [entry] }), 'entry passes the server-side catalogue check');
  const gz = await readFile(path.join(dir, 'out', entry.index.file));
  assert.equal(createHash('sha256').update(gz).digest('hex'), entry.index.sha256);
  const text = gunzipSync(gz).toString();
  assert.equal(entry.index.places, text.split('\n').length);
  assert.equal(text.split('\n').filter((l) => l.split('\t')[1] === 'Strand').length, 9, 'two segments of one street in a tile give one entry (one per name per ~1 km)');
  assert.equal(text.split('\n')[0].split('\t')[1], 'London', 'cities rank first in the index');
  assert.equal(P.searchIndex(text, '伦敦')[0].name, 'London'); assert.equal(P.searchIndex(text, 'لەندەن')[0].name, 'London');
  assert.equal(P.searchIndex(text, '博姿').length, 9); assert.equal(P.searchIndex(text, 'ستراند')[0].kind, 'street');
  const lon = P.searchIndex(text, 'london')[0]; assert.ok(Math.abs(lon.lat - 51.5) < 0.05 && Math.abs(lon.lon + 0.12) < 0.05, 'index coordinates are real positions');
  packBytes = new Uint8Array(await readFile(path.join(dir, 'out', entry.file)));
  /* The pack read back through piece-sized reads, as the app reads its stored pieces. */
  const pieces = entry.chunks.map((_, i) => packBytes.subarray(i * 1000, (i + 1) * 1000));
  const pr = P.Reader(async (o, l) => { const out = new Uint8Array(l); let w = 0; while (w < l) { const i = Math.floor((o + w) / 1000), s = (o + w) % 1000, n = Math.min(1000 - s, l - w); out.set(pieces[i].subarray(s, s + n), w); w += n; } return out; });
  assert.equal(C.decodeTile(await pr.tile(14, x0 + 1, y0 + 1)).place.features[0].props['name:ckb'], 'لەندەن');
} finally { await rm(dir, { recursive: true, force: true }); }

/* ---------- Catalogue merge and storage clean-up ---------- */
{
  const old = { packs: [{ ...entry, version: '20261101', file: 'test-town-20261101.pmtiles', index: { ...entry.index, file: 'test-town-20261101.tsv.gz' } }, { ...entry, id: 'iraq', name: 'Iraq', group: 'Asia', file: 'iraq-1.pmtiles', index: null }] };
  const m = merge(old, [entry]);
  assert.deepEqual(m.packs.map((p) => p.id), ['iraq', 'test-town']); assert.equal(m.packs[1].version, '20261129'); assert.ok(m.updated);
  assert.deepEqual(unreferenced(['manifest.json', 'iraq-1.pmtiles', entry.file, 'test-town-20261101.pmtiles', 'test-town-20261001.pmtiles', 'test-town-20261101.tsv.gz'], m, old), ['test-town-20261001.pmtiles'], 'keeps the current and previous versions');
}

/* ---------- Server: /api/maps/packs ---------- */
{
  assert.deepEqual(parseRange('bytes=0-99', 1000), { offset: 0, length: 100 });
  assert.deepEqual(parseRange('bytes=900-', 1000), { offset: 900, length: 100 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { offset: 900, length: 100 });
  assert.deepEqual(parseRange('bytes=990-5000', 1000), { offset: 990, length: 10 });
  assert.equal(parseRange(null, 1000), null);
  for (const bad of ['bytes=1000-', 'bytes=5-4', 'items=0-1', 'bytes=-', 'bytes=0-1,5-6']) assert.equal(parseRange(bad, 1000), false, bad);

  const manifest = JSON.stringify({ updated: '2026-11-30T00:00:00Z', packs: [entry] });
  const objects = new Map([['manifest.json', new TextEncoder().encode(manifest)], [entry.file, packBytes]]);
  const gets = [];
  const bucket = {
    async head(k) { const b = objects.get(k); return b ? { size: b.length, httpEtag: '"e1"' } : null; },
    async get(k, o) { gets.push([k, o]); const b = objects.get(k); if (!b) return null; const s = o?.range ? b.subarray(o.range.offset, o.range.offset + o.range.length) : b; return { body: s, text: async () => new TextDecoder().decode(s) }; }
  };
  const call = (p, init = {}, env = { MAP_PACKS: bucket }) => packsHandler(new Request('https://app.aivatrading.uk' + p, init), env);

  let r = await call('/api/maps/packs', {}, {}); let d = await r.json();
  assert.equal(r.status, 200); assert.equal(d.configured, false); assert.deepEqual(d.packs, []);
  assert.equal((await call('/api/maps/packs/f/x.pmtiles', {}, {})).status, 503);
  r = await call('/api/maps/packs'); d = await r.json();
  assert.equal(d.configured, true); assert.equal(d.packs[0].id, 'test-town'); assert.match(r.headers.get('Cache-Control'), /max-age=300/);
  r = await call(`/api/maps/packs/f/${entry.file}`, { headers: { Range: 'bytes=1000-1999' } });
  assert.equal(r.status, 206); assert.equal(r.headers.get('Content-Range'), `bytes 1000-1999/${packBytes.length}`); assert.equal(r.headers.get('Accept-Ranges'), 'bytes');
  const piece = new Uint8Array(await r.arrayBuffer());
  assert.equal(createHash('sha256').update(piece).digest('hex'), entry.chunks[1], 'a served piece matches its catalogue hash');
  assert.deepEqual(gets.at(-1), [entry.file, { range: { offset: 1000, length: 1000 } }], 'only the requested bytes are read from storage');
  r = await call(`/api/maps/packs/f/${entry.file}`); assert.equal(r.status, 200); assert.equal((await r.arrayBuffer()).byteLength, packBytes.length);
  assert.match(r.headers.get('Cache-Control'), /immutable/);
  r = await call(`/api/maps/packs/f/${entry.file}`, { method: 'HEAD' }); assert.equal(r.status, 200); assert.equal(r.headers.get('Content-Length'), String(packBytes.length));
  r = await call(`/api/maps/packs/f/${entry.file}`, { headers: { Range: `bytes=${packBytes.length}-` } }); assert.equal(r.status, 416);
  for (const bad of ['/api/maps/packs/f/..%2Fmanifest.json', '/api/maps/packs/f/manifest.json', '/api/maps/packs/f/a/b.pmtiles', '/api/maps/packs/f/x.exe', '/api/maps/packs/other', '/api/maps/packs/f/missing.pmtiles'])
    assert.equal((await call(bad)).status, 404, bad);
  assert.equal((await call('/api/maps/packs', { method: 'POST' })).status, 405);
  objects.set('manifest.json', new TextEncoder().encode(JSON.stringify({ packs: [{ ...entry, chunks: ['nothex'] }] })));
  d = await (await call('/api/maps/packs')).json(); assert.deepEqual(d.packs, [], 'a damaged catalogue is never offered');
  objects.set('manifest.json', new TextEncoder().encode('{oops'));
  d = await (await call('/api/maps/packs')).json(); assert.deepEqual(d.packs, []);
}

console.log('map packs tests passed');

/* ---------- The deployment's own test package (no R2): files split into parts, joined per range ---------- */
{
  const { assetBucket } = await import('../functions/_lib/map-packs.js');
  const data = new Uint8Array(70_000); for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 251;
  const partSize = 32_768, parts = new Map();
  for (let k = 0; k * partSize < data.length; k++) parts.set(`t-1.pmtiles.p${String(k).padStart(3, '0')}`, data.subarray(k * partSize, (k + 1) * partSize));
  const entryT = { id: 't', name: 'T', file: 't-1.pmtiles', bytes: data.length, chunkSize: 16384, chunks: Array.from({ length: Math.ceil(data.length / 16384) }, () => 'a'.repeat(64)), bbox: [0, 0, 1, 1] };
  const files = { 'manifest.json': new TextEncoder().encode(JSON.stringify({ updated: 'x', packs: [entryT], files: { 't-1.pmtiles': { size: data.length, partSize } } })), ...Object.fromEntries(parts) };
  for (const honoursRange of [true, false]) {
    const calls = [];
    const assets = { async fetch(req) { const name = new URL(req.url).pathname.replace('/packs/', ''); calls.push(name); const b = files[name]; if (!b) return new Response('no', { status: 404 });
      const m = /bytes=(\d+)-(\d+)/.exec(req.headers.get('Range') || ''); if (m && honoursRange) return new Response(b.subarray(+m[1], +m[2] + 1), { status: 206 }); return new Response(b, { status: 200 }); } };
    const env = { ASSETS: assets }, call = (p, h = {}) => packsHandler(new Request('https://app.aivatrading.uk' + p, { headers: h }), env);
    const cat = await (await call('/api/maps/packs')).json(); assert.equal(cat.configured, true); assert.equal(cat.packs[0].id, 't');
    const r = await call('/api/maps/packs/f/t-1.pmtiles', { Range: 'bytes=30000-40000' }); assert.equal(r.status, 206);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), data.subarray(30000, 40001), `a range across two parts is joined (asset range ${honoursRange})`);
    assert.ok(calls.includes('t-1.pmtiles.p000') && calls.includes('t-1.pmtiles.p001'));
    const all = await call('/api/maps/packs/f/t-1.pmtiles'); assert.deepEqual(new Uint8Array(await all.arrayBuffer()), data);
    assert.equal((await call('/api/maps/packs/f/t-1.pmtiles', { Range: 'bytes=70000-' })).status, 416);
  }
  const none = await packsHandler(new Request('https://app.aivatrading.uk/api/maps/packs'), { ASSETS: { fetch: async () => new Response('', { status: 404 }) } });
  assert.equal((await none.json()).configured, false, 'no test package and no bucket: honestly not configured');
  console.log('test package (parts) checks passed');
}
