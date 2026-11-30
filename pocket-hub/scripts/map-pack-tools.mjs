#!/usr/bin/env node
/* Aiva Maps region pack tools (used by .github/workflows/maps-region-packs.yml).
     build  --in region.pmtiles --id great-britain --name "Great Britain" --group Europe --out dir [--route region.route.bin] [--transit region.transit.bin] [--chunk 8388608] [--source URL]
            -> dir/<id>-<version>.pmtiles, dir/<id>-<version>.tsv.gz (search index) and dir/<id>.entry.json (catalogue entry
               with the SHA-256 of every 8 MB piece, which the app checks before it stores a piece)
     verify --in region.pmtiles --cli /path/to/pmtiles [--samples 40]
            -> reads sample tiles with Aiva's reader and with Protomaps' own pmtiles CLI and requires identical bytes
     merge  --manifest current.json --out manifest.json entry.json...   (replaces entries by id)
     prune  --manifest new.json --previous old.json --keys keys.txt    (prints stored files referenced by neither)
   Map data © OpenStreetMap contributors (ODbL); tiles in the OpenMapTiles schema (© OpenMapTiles). */
import { open, copyFile, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { validManifest } from '../functions/_lib/map-packs.js';

await import('../public/aiva-maps-packs.js');
await import('../public/aiva-maps-core.js');
const P = globalThis.AivaMapPacks;
const C = globalThis.AivaMapsCore;

export const CHUNK = 8 * 1024 * 1024;
const ALT_KEYS = ['name:en', 'name:zh-Hans', 'name:zh-Hant', 'name:zh', 'name:ar', 'name:ckb', 'name:ku', 'name:fa', 'name:tr', 'name:fr', 'name:de', 'name:es', 'name:ru', 'name:ja', 'name:ko', 'name:hi', 'name:ur', 'name:latin', 'name_en', 'name_int'];
const LAYERS = { place: 0, aerodrome_label: 1, poi: 2, mountain_peak: 3, park: 3, water_name: 3, transportation_name: 4 };

export async function fileReader(file) {
  const fh = await open(file, 'r');
  const read = async (offset, length) => { const b = Buffer.alloc(length); const { bytesRead } = await fh.read(b, 0, length, offset); if (bytesRead !== length) throw new Error('short read'); return new Uint8Array(b.buffer, b.byteOffset, length); };
  return { reader: P.Reader(read), read, close: () => fh.close() };
}
const plain = (b) => (b.length > 1 && b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(gunzipSync(b)) : b);

/* Named places, airports, points of interest, peaks, parks, water and streets from the street-level tiles.
   Streets are kept once per name per ~1 km, everything else once per name per ~200 m. */
export async function buildIndex(reader, read, { zoom = 14, max = 3_000_000 } = {}) {
  const h = await reader.header(), z = Math.min(zoom, h.maxZoom), first = (4 ** z - 1) / 3, last = (4 ** (z + 1) - 1) / 3; // tile ids of zoom z
  const seen = new Map(); let tiles = 0;
  for await (const e of reader.entries()) {
    if (e.tileId + e.runLength <= first || e.tileId >= last) continue;
    const raw = plain(await read(h.dataOffset + e.offset, e.length));
    for (let r = 0; r < e.runLength; r++) {
      const id = e.tileId + r; if (id < first || id >= last) continue;
      const [tz, tx, ty] = P.tileIdToZxy(id); tiles++;
      let d; try { d = C.decodeTile(raw, Object.keys(LAYERS)); } catch { continue; }
      for (const [ln, layer] of Object.entries(d)) {
        const toLL = C.tileToLonLat(tz, tx, ty, layer.extent);
        for (const f of layer.features) {
          const pr = f.props; if (!pr.name) continue;
          const pts = f.parts[0] || [], mid = pts[Math.floor(pts.length / 2)];
          if (!mid || mid[0] < 0 || mid[1] < 0 || mid[0] > layer.extent || mid[1] > layer.extent) continue;
          const [lon, lat] = toLL(mid[0], mid[1]), street = ln === 'transportation_name', g = street ? 100 : 500;
          const key = pr.name + '|' + Math.round(lat * g) + '|' + Math.round(lon * g);
          if (seen.has(key)) continue;
          const alts = [...new Set(ALT_KEYS.map((k) => pr[k]).filter((v) => v && v !== pr.name))];
          seen.set(key, [LAYERS[ln], P.indexLine(pr.name, alts, street ? 'street' : pr.subclass || pr.class || ln, lon, lat)]);
        }
      }
    }
  }
  const lines = [...seen.values()].sort((a, b) => a[0] - b[0]).slice(0, max).map((x) => x[1]);
  return { text: lines.join('\n'), places: lines.length, tiles };
}

export async function chunkHashes(file, size = CHUNK) {
  const fh = await open(file, 'r'), out = []; const b = Buffer.alloc(size);
  try { for (;;) { const { bytesRead } = await fh.read(b, 0, size, out.length * size); if (!bytesRead) break; out.push(createHash('sha256').update(b.subarray(0, bytesRead)).digest('hex')); if (bytesRead < size) break; } }
  finally { await fh.close(); }
  return out;
}

function args(argv) { const o = { _: [] }; for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) o[a.slice(2)] = argv[++i]; else o._.push(a); } return o; }

export async function build(o) {
  const { reader, read, close } = await fileReader(o.in);
  try {
    const h = await reader.header(), meta = await reader.metadata().catch(() => ({}));
    const osm = String(meta['planetiler:osm:osmosisreplicationtime'] || meta['osm:timestamp'] || '').slice(0, 10);
    const version = (o.version || process.env.AIVA_PACK_VERSION || osm.replace(/-/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '')).replace(/[^0-9a-z]/gi, '').toLowerCase();
    const id = String(o.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), base = `${id}-${version}`;
    await mkdir(o.out, { recursive: true });
    const file = base + '.pmtiles', idxFile = base + '.tsv.gz', chunk = Number(o.chunk || CHUNK);
    await copyFile(o.in, path.join(o.out, file));
    const idx = await buildIndex(reader, read);
    const gz = gzipSync(Buffer.from(idx.text), { level: 9 });
    await writeFile(path.join(o.out, idxFile), gz);
    const { size: bytes } = await stat(path.join(o.out, file));
    const entry = {
      id, name: o.name || id, group: o.group || '', version, osmDate: osm, built: new Date().toISOString(), source: o.source || '', file, bytes, chunkSize: chunk,
      chunks: await chunkHashes(path.join(o.out, file), chunk), bbox: h.bbox.map((v) => +v.toFixed(5)), minzoom: h.minZoom, maxzoom: h.maxZoom,
      tiles: h.addressedTiles, index: { file: idxFile, bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex'), places: idx.places },
      attribution: '© OpenStreetMap contributors (ODbL) · © OpenMapTiles'
    };
    if (o.route) {
      const rf = base + '.route.bin'; await copyFile(o.route, path.join(o.out, rf));
      const rb = await readFile(path.join(o.out, rf)), hl = rb.readUInt32LE(0), rh = JSON.parse(rb.subarray(4, 4 + hl).toString());
      if (rh.format !== 'aiva-route') throw new Error('not an Aiva route graph: ' + o.route);
      entry.route = { file: rf, bytes: rb.length, chunkSize: chunk, chunks: await chunkHashes(path.join(o.out, rf), chunk), nodes: rh.nodes, edges: rh.edges, restrictions: rh.restrictions };
    }
    if (o.transit) {
      const tf = base + '.transit.bin'; await copyFile(o.transit, path.join(o.out, tf));
      const tb = await readFile(path.join(o.out, tf)), th = JSON.parse(tb.subarray(4, 4 + tb.readUInt32LE(0)).toString());
      if (th.format !== 'aiva-transit') throw new Error('not an Aiva timetable: ' + o.transit);
      entry.transit = { file: tf, bytes: tb.length, chunkSize: chunk, chunks: await chunkHashes(path.join(o.out, tf), chunk), stops: th.stops, trips: th.trips, start: th.start, days: th.days, source: th.source, licence: th.licence, operators: th.agencies };
    }
    await writeFile(path.join(o.out, id + '.entry.json'), JSON.stringify(entry, null, 1));
    console.log(`pack ${id}: ${(bytes / 1048576).toFixed(1)} MB map${entry.route ? ` + ${(entry.route.bytes / 1048576).toFixed(1)} MB road graph (${entry.route.nodes} junctions, ${entry.route.restrictions} turn restrictions)` : ''}${entry.transit ? ` + ${(entry.transit.bytes / 1048576).toFixed(1)} MB timetable (${entry.transit.stops} stops, ${entry.transit.trips} trips)` : ''}, ${entry.chunks.length} pieces, zoom ${h.minZoom}-${h.maxZoom}, bbox ${entry.bbox}, ${idx.places} searchable places from ${idx.tiles} street-level tiles, data ${osm || 'unknown date'}`);
    return entry;
  } finally { await close(); }
}

export async function verify(o) {
  const { reader, close } = await fileReader(o.in);
  try {
    const h = await reader.header(), all = [];
    for await (const e of reader.entries()) all.push(e);
    if (!all.length) throw new Error('pack has no tiles');
    const n = Number(o.samples || 40), picks = [];
    for (let i = 0; i < n; i++) picks.push(all[Math.floor((i * (all.length - 1)) / Math.max(1, n - 1))]);
    let ok = 0;
    for (const e of picks) {
      const [z, x, y] = P.tileIdToZxy(e.tileId);
      if (P.zxyToTileId(z, x, y) !== e.tileId) throw new Error(`tile id round trip failed for ${e.tileId}`);
      const mine = await reader.tile(z, x, y);
      const theirs = plain(new Uint8Array(execFileSync(o.cli, ['tile', o.in, String(z), String(x), String(y)], { maxBuffer: 64 << 20 })));
      if (!mine || Buffer.compare(Buffer.from(mine), Buffer.from(theirs)) !== 0) throw new Error(`tile ${z}/${x}/${y}: Aiva reader (${mine?.length}) and pmtiles CLI (${theirs.length}) differ`);
      ok++;
    }
    console.log(`verify: ${ok}/${picks.length} sampled tiles identical to the pmtiles CLI (${all.length} entries, ${h.addressedTiles} tiles, zoom ${h.minZoom}-${h.maxZoom})`);
  } finally { await close(); }
}

export function merge(current, entries) {
  const byId = new Map((current?.packs || []).map((p) => [p.id, p]));
  for (const e of entries) byId.set(e.id, e);
  return { updated: new Date().toISOString(), packs: [...byId.values()].sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.name.localeCompare(b.name)) };
}
export function unreferenced(keys, ...manifests) {
  const keep = new Set(['manifest.json']); for (const m of manifests) for (const p of m?.packs || []) { keep.add(p.file); if (p.index) keep.add(p.index.file); if (p.route) keep.add(p.route.file); if (p.transit) keep.add(p.transit.file); }
  return keys.filter((k) => k && !keep.has(k));
}

if (process.argv[1] && import.meta.url === new URL('file://' + path.resolve(process.argv[1])).href) {
  const [cmd, ...rest] = process.argv.slice(2), o = args(rest);
  const readJSON = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } };
  if (cmd === 'build') await build(o);
  else if (cmd === 'verify') await verify(o);
  else if (cmd === 'merge') {
    const current = await readJSON(o.manifest);
    const entries = await Promise.all(o._.map(readJSON));
    if (!validManifest(current) || !validManifest({ packs: entries })) throw new Error('Invalid catalogue or pack entry; existing catalogue left intact');
    const manifest = merge(current, entries);
    await writeFile(o.out, JSON.stringify(manifest));
    console.log(`catalogue: ${manifest.packs.length} packs`);
  }
  else if (cmd === 'prune') { const keys = (await readFile(o.keys, 'utf8')).split('\n').map((s) => s.trim()); console.log(unreferenced(keys, await readJSON(o.manifest), await readJSON(o.previous)).join('\n')); }
  else { console.error('usage: map-pack-tools.mjs build|verify|merge|prune ...'); process.exit(2); }
}
