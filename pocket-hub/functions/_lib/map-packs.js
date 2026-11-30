/* Aiva Maps region packs: GET /api/maps/packs (catalogue) and GET|HEAD /api/maps/packs/f/<file> (pack files).
   Packs live in Aiva's own Cloudflare R2 bucket, bound as MAP_PACKS (see docs/aiva-maps-offline.md). Files are
   served with HTTP range support, so the app downloads them in verified 8 MB pieces and can resume. File names carry
   the data version, so they never change and can be cached for a year.
   Without the bucket, a test package built into the deployment itself is used when there is one: public/packs/ holds
   manifest.json and each file split into 16 MB parts (Pages serves files of up to 25 MB), joined here per request.
   Otherwise the catalogue answers honestly ({ configured: false }) and the app keeps offering visible-area downloads.
   Nothing is fetched from public tile servers here. */
import { json } from './emergency.js';

const FILE = /^[a-z0-9][a-z0-9._-]{0,150}\.(pmtiles|tsv\.gz|route\.bin)$/;
const TYPES = { pmtiles: 'application/vnd.pmtiles', gz: 'application/gzip', bin: 'application/octet-stream' };

/* "bytes=a-b", "bytes=a-" or "bytes=-n" -> { offset, length } within size; null = whole file; false = unsatisfiable. */
export function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (m[1] === '' && m[2] === '')) return false;
  let start, end;
  if (m[1] === '') { const n = Number(m[2]); if (!n) return false; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (!Number.isSafeInteger(start) || start >= size || end < start) return false;
  return { offset: start, length: end - start + 1 };
}

export function validManifest(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.packs)) return false;
  return m.packs.every((p) => p && typeof p.id === 'string' && FILE.test(p.file) && Number.isSafeInteger(p.bytes) && p.bytes > 127 && Number.isSafeInteger(p.chunkSize) && p.chunkSize > 0
    && Array.isArray(p.chunks) && p.chunks.length === Math.ceil(p.bytes / p.chunkSize) && p.chunks.every((h) => /^[0-9a-f]{64}$/.test(h))
    && Array.isArray(p.bbox) && p.bbox.length === 4 && p.bbox.every(Number.isFinite) && (!p.index || (FILE.test(p.index.file) && /^[0-9a-f]{64}$/.test(p.index.sha256)))
    && (!p.route || (FILE.test(p.route.file) && Number.isSafeInteger(p.route.bytes) && Number.isSafeInteger(p.route.chunkSize) && p.route.chunkSize > 0
      && Array.isArray(p.route.chunks) && p.route.chunks.length === Math.ceil(p.route.bytes / p.route.chunkSize) && p.route.chunks.every((h) => /^[0-9a-f]{64}$/.test(h)))));
}

/* The deployment's own test package as an R2-like bucket: head(name) and get(name, { range }) over 16 MB parts. */
export function assetBucket(assets, origin) {
  let manifestP = null;
  const asset = async (p, range) => { const r = await assets.fetch(new Request(origin + '/packs/' + p, range ? { headers: { Range: `bytes=${range[0]}-${range[1]}` } } : {})); return r.ok ? r : null; };
  const manifest = () => (manifestP ||= asset('manifest.json').then((r) => (r ? r.json() : null)).catch(() => null));
  const fileOf = async (name) => { const m = await manifest(); return m?.files?.[name] || null; };
  return {
    async exists() { return !!(await manifest()); },
    async head(name) { if (name === 'manifest.json') return (await manifest()) ? { size: 0, httpEtag: '"m"' } : null; const f = await fileOf(name); return f ? { size: f.size, httpEtag: `"${f.etag || f.size}"` } : null; },
    async get(name, opts) {
      if (name === 'manifest.json') { const m = await manifest(); return m && { text: async () => JSON.stringify({ updated: m.updated, packs: m.packs }) }; }
      const f = await fileOf(name); if (!f) return null;
      const off = opts?.range?.offset ?? 0, len = opts?.range?.length ?? f.size, out = new Uint8Array(len);
      for (let w = 0; w < len;) {
        const pos = off + w, k = Math.floor(pos / f.partSize), inPart = pos - k * f.partSize, n = Math.min(len - w, f.partSize - inPart);
        const r = await asset(`${name}.p${String(k).padStart(3, '0')}`, [inPart, inPart + n - 1]); if (!r) return null;
        let b = new Uint8Array(await r.arrayBuffer()); if (r.status === 200) b = b.subarray(inPart, inPart + n); // asset server ignored the range
        if (b.length !== n) return null; out.set(b, w); w += n;
      }
      return { body: out, text: async () => new TextDecoder().decode(out) };
    }
  };
}

export async function packsHandler(request, env = {}) {
  const url = new URL(request.url), rest = url.pathname.replace(/^\/api\/maps\/packs\/?/, '');
  let bucket = env.MAP_PACKS;
  if (!bucket && env.ASSETS) { const a = assetBucket(env.ASSETS, url.origin); if (await a.exists()) bucket = a; }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
  if (rest === '' || rest === 'manifest.json') {
    if (!bucket) return json({ configured: false, packs: [], reason: 'Country and region downloads are being prepared.' }, 200, 300);
    const obj = await bucket.get('manifest.json');
    if (!obj) return json({ configured: true, packs: [] }, 200, 60);
    let m; try { m = JSON.parse(await obj.text()); } catch { m = null; }
    if (!validManifest(m)) return json({ configured: true, packs: [], error: 'Catalogue is being updated.' }, 200, 60);
    return json({ configured: true, updated: m.updated || null, attribution: '© OpenStreetMap contributors (ODbL) · © OpenMapTiles', packs: m.packs }, 200, 300);
  }
  const name = rest.startsWith('f/') ? decodeURIComponent(rest.slice(2)) : '';
  if (!FILE.test(name)) return json({ error: 'Not found' }, 404);
  if (!bucket) return json({ error: 'Map packs are not available yet.' }, 503);
  const head = await bucket.head(name);
  if (!head) return json({ error: 'Not found' }, 404);
  const size = head.size, range = parseRange(request.headers.get('Range'), size);
  const headers = new Headers({ 'Content-Type': TYPES[name.split('.').pop()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', ETag: head.httpEtag });
  if (range === false) { headers.set('Content-Range', `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  if (request.method === 'HEAD') { headers.set('Content-Length', String(size)); return new Response(null, { status: 200, headers }); }
  const obj = await bucket.get(name, range ? { range } : undefined);
  if (!obj) return json({ error: 'Not found' }, 404);
  if (!range) { headers.set('Content-Length', String(size)); return new Response(obj.body, { status: 200, headers }); }
  headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`);
  headers.set('Content-Length', String(range.length));
  return new Response(obj.body, { status: 206, headers });
}
