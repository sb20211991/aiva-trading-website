/* Test helper: writes PMTiles v3 archives (spec: github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) with gzip
   directories, optional leaf directories and run-length entries, so the reader is exercised on every structure the
   spec allows. Real packs built by Planetiler are cross-checked against Protomaps' own CLI in the pack workflow. */
import { gzipSync } from 'node:zlib';
await import('../public/aiva-maps-packs.js');
const P = globalThis.AivaMapPacks;

function varints(nums) { const b = []; for (let n of nums) { while (n > 127) { b.push((n % 128) | 128); n = Math.floor(n / 128); } b.push(n); } return b; }
function dirBytes(entries) {
  const out = [entries.length]; let last = 0;
  for (const e of entries) { out.push(e.tileId - last); last = e.tileId; }
  for (const e of entries) out.push(e.runLength);
  for (const e of entries) out.push(e.length);
  entries.forEach((e, i) => out.push(i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length ? 0 : e.offset + 1));
  return gzipSync(Uint8Array.from(varints(out)));
}
/* tiles: [{ z, x, y, data }] (plain MVT bytes). leafSize > 0 splits the directory into leaves of that many entries. */
export function writePmtiles(tiles, { leafSize = 0, gzipTiles = true, bbox = [-180, -85, 180, 85], metadata = {} } = {}) {
  const sorted = tiles.map((t) => ({ ...t, id: P.zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.id - b.id);
  const entries = [], parts = []; let off = 0, contents = 0;
  for (const t of sorted) {
    const bytes = gzipTiles ? gzipSync(t.data) : Buffer.from(t.data);
    const prev = entries[entries.length - 1];
    if (prev && prev.tileId + prev.runLength === t.id && Buffer.compare(prev.bytes, bytes) === 0) { prev.runLength++; continue; }
    entries.push({ tileId: t.id, offset: off, length: bytes.length, runLength: 1, bytes }); parts.push(bytes); off += bytes.length; contents++;
  }
  let root, leaves = Buffer.alloc(0);
  if (leafSize && entries.length > leafSize) {
    const rootEntries = [], leafParts = []; let lo = 0;
    for (let i = 0; i < entries.length; i += leafSize) { const b = dirBytes(entries.slice(i, i + leafSize)); rootEntries.push({ tileId: entries[i].tileId, offset: lo, length: b.length, runLength: 0 }); leafParts.push(b); lo += b.length; }
    root = dirBytes(rootEntries); leaves = Buffer.concat(leafParts);
  } else root = dirBytes(entries);
  const meta = gzipSync(Buffer.from(JSON.stringify(metadata))), data = Buffer.concat(parts);
  const h = Buffer.alloc(127); h.write('PMTiles', 0, 'latin1'); h[7] = 3;
  const u64 = (o, v) => { h.writeUInt32LE(v % 2 ** 32, o); h.writeUInt32LE(Math.floor(v / 2 ** 32), o + 4); };
  const rootOff = 127, metaOff = rootOff + root.length, leafOff = metaOff + meta.length, dataOff = leafOff + leaves.length;
  u64(8, rootOff); u64(16, root.length); u64(24, metaOff); u64(32, meta.length); u64(40, leafOff); u64(48, leaves.length); u64(56, dataOff); u64(64, data.length);
  u64(72, sorted.length); u64(80, entries.length); u64(88, contents);
  h[96] = 1; h[97] = 2; h[98] = gzipTiles ? 2 : 1; h[99] = 1;
  const zs = sorted.map((t) => t.z); h[100] = Math.min(...zs); h[101] = Math.max(...zs);
  bbox.forEach((v, i) => h.writeInt32LE(Math.round(v * 1e7), 102 + 4 * i)); h[118] = h[100];
  h.writeInt32LE(Math.round(((bbox[0] + bbox[2]) / 2) * 1e7), 119); h.writeInt32LE(Math.round(((bbox[1] + bbox[3]) / 2) * 1e7), 123);
  return new Uint8Array(Buffer.concat([h, root, meta, leaves, data]));
}
