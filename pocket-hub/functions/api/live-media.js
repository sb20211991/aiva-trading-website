/* GET /api/live-media?kind=photo|video&q=<words> -> {items:[{url, page, title, credit, licence}]}  (Wikimedia Commons)
   GET /api/live-media?kind=draw&q=<description>  -> image/jpeg  (FLUX.1 schnell on Cloudflare Workers AI, about $0.0006)
   The app's own copy, independent of the website's. What Aiva AI shows on screen during a Live Voice conversation. Photos and videos are freely licensed and always carry
   their credit; nothing is invented when none are found. */
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
});
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const plain = (html, max) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&(?:quot|#34);/g, '"').replace(/&(?:#39|apos);/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const hits = new Map();
function tooMany(request, max, now = Date.now()) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local', list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (list.length >= max) return true;
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

export function commonsItems(data, video) {
  return Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => {
    const i = p.imageinfo?.[0] || {}, m = i.extmetadata || {}, mime = String(i.mime || '');
    if (video ? !/^video\//.test(mime) : !/^image\/(?:jpeg|png|webp)$/.test(mime)) return null;
    const url = video ? i.url : i.thumburl || i.url;
    if (!/^https:\/\/(?:[\w-]+\.)?wikimedia\.org\//.test(url || '') || !/^https:\/\/commons\.wikimedia\.org\//.test(i.descriptionurl || '')) return null;
    return { url, page: i.descriptionurl, title: plain(p.title, 200).replace(/^File:/, '').replace(/\.\w{2,5}$/, '').replace(/_/g, ' '),
      credit: plain(m.Artist?.value, 80) || 'Wikimedia Commons', licence: plain(m.LicenseShortName?.value, 40) };
  }).filter(Boolean).slice(0, 4);
}

export async function onRequestGet(context, fetcher = fetch) {
  const { request, env = {} } = context;
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'Origin not allowed' }, 403);
  const params = new URL(request.url).searchParams, kind = params.get('kind');
  const q = (params.get('q') || '').replace(/[\s|<>[\]{}#]+/g, ' ').trim().slice(0, 300);
  if (!q || !['photo', 'video', 'draw'].includes(kind)) return json({ error: 'Nothing to show' }, 400);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://aiva-live-media.cache/v1/${kind}?q=${encodeURIComponent(q.toLowerCase())}`);
  try { const hit = cache && await cache.match(key); if (hit) return hit; } catch {}
  if (tooMany(request, kind === 'draw' ? 8 : 40)) return json({ error: 'Too many requests' }, 429, { 'Retry-After': '30' });
  let response;
  try {
    if (kind === 'draw') {
      if (typeof env.AI?.run !== 'function') return json({ error: 'Drawing is not switched on.' }, 503);
      const out = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt: q, steps: 4 });
      if (typeof out?.image !== 'string') throw new Error('no image');
      response = new Response(Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' } });
    } else {
      const search = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '8',
        gsrsearch: `${q} filetype:${kind === 'video' ? 'video' : 'bitmap'}`, prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName' });
      // A busy search service answers 200 with an "error" object: that is not the same as finding nothing.
      let data;
      for (let i = 0; !data; i++) {
        if (i === 3) { // topic categories do not depend on the search service
          for (const k of ['gsrnamespace', 'gsrlimit', 'gsrsearch']) search.delete(k);
          for (const [k, v] of [['generator', 'categorymembers'], ['gcmtitle', `Category:${kind === 'video' ? 'Videos of ' : ''}${q}`], ['gcmtype', 'file'], ['gcmlimit', '20']]) search.set(k, v);
        }
        const res = await fetcher(`${COMMONS}?${search}`, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'AivaAssistant/1.0 (https://aivatrading.uk)' } });
        const body = res.ok ? await res.json() : { error: { code: res.status } };
        if (!body.error) data = body;
        else {
          console.log('live-media commons', String(body.error.code).slice(0, 60));
          if (i === 3) return json({ error: 'The picture library is busy just now.', code: String(body.error.code).slice(0, 60) }, 502);
          await new Promise((r) => setTimeout(r, 300 * (i + 1)));
        }
      }
      const items = commonsItems(data, kind === 'video');
      if (!items.length && search.has('gcmtitle')) return json({ error: 'The picture library is busy just now.' }, 502);
      response = json({ items }, 200, items.length ? { 'Cache-Control': 'public, max-age=86400' } : {});
      if (!items.length) return response;
    }
  } catch { return json({ error: 'That could not be loaded just now.' }, 502); }
  if (cache) context.waitUntil?.(cache.put(key, response.clone()).catch(() => {}));
  return response;
}

export function onRequest() { return json({ error: 'Method not allowed' }, 405); }
