/* Aiva Maps API: GET /api/maps/{search|reverse|route}
   Free, legally usable providers only; every result names its source.
   - Search and reverse lookup: Photon (komoot, OpenStreetMap data) with Nominatim (OSMF) as fallback.
   - Routes: FOSSGIS OSRM (routing.openstreetmap.de) for car, bicycle and foot, with alternatives, turn-by-turn steps
     and the lane data mapped in OpenStreetMap. FOSSGIS asks for fair use, so answers are cached and each visitor has
     a request budget.
   Map data © OpenStreetMap contributors (ODbL). */
import { json, fetchJSON, cached, distanceM } from './emergency.js';
import { FOSSGIS, point } from './travel.js';

export const PHOTON = 'https://photon.komoot.io';
export const NOMINATIM = 'https://nominatim.openstreetmap.org';
const UA = 'AivaPocketHub/1.2 (+https://app.aivatrading.uk; Aiva Maps)';
const PROFILES = { car: 'car', bike: 'bike', foot: 'foot' };
/* Photon ranks and labels in these languages; other languages search the local names and fall back to English labels. */
const PHOTON_LANGS = new Set(['en', 'de', 'fr']);

const round = (v, d = 6) => Math.round(v * 10 ** d) / 10 ** d;
const base = (lang) => String(lang || 'en').toLowerCase().split(/[-_]/)[0];

/* ---------- Search ---------- */
function photonFeature(f) {
  const p = f.properties || {}, [lon, lat] = f.geometry?.coordinates || [];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const parts = [street && street !== p.name ? street : '', p.district || p.locality, p.city && p.city !== p.name ? p.city : '', p.state, p.country].filter(Boolean);
  return {
    name: p.name || street || p.city || p.country || '', label: [...new Set(parts)].join(', '), lat: round(lat), lon: round(lon),
    kind: p.osm_value || p.type || '', category: p.osm_key || '', cc: String(p.countrycode || '').toLowerCase(),
    extent: Array.isArray(p.extent) ? p.extent : null, osm: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : '', source: 'Photon (OpenStreetMap)'
  };
}
function nominatimItem(r) {
  const lat = Number(r.lat), lon = Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const a = r.address || {};
  const name = r.name || r.namedetails?.name || String(r.display_name || '').split(',')[0];
  return {
    name, label: String(r.display_name || '').split(',').slice(1, 4).map((s) => s.trim()).join(', '), lat: round(lat), lon: round(lon),
    kind: r.type || '', category: r.class || r.category || '', cc: String(a.country_code || '').toLowerCase(),
    extent: Array.isArray(r.boundingbox) ? [Number(r.boundingbox[2]), Number(r.boundingbox[1]), Number(r.boundingbox[3]), Number(r.boundingbox[0])] : null,
    osm: r.osm_type && r.osm_id ? `${String(r.osm_type)[0].toUpperCase()}${r.osm_id}` : '', source: 'Nominatim (OpenStreetMap)'
  };
}
const dedupe = (items) => {
  const out = [];
  for (const it of items) if (it && it.name && !out.some((o) => o.name === it.name && distanceM(o, it) < 150)) out.push(it);
  return out;
};

export async function search(q, { lat, lon, lang = 'en', limit = 8, fetcher = fetch } = {}) {
  const near = Number.isFinite(lat) && Number.isFinite(lon);
  const l = base(lang);
  const pq = new URLSearchParams({ q, limit: String(limit) });
  if (PHOTON_LANGS.has(l)) pq.set('lang', l);
  if (near) { pq.set('lat', String(lat)); pq.set('lon', String(lon)); pq.set('location_bias_scale', '0.3'); }
  const attempts = [];
  try {
    const d = await fetchJSON(`${PHOTON}/api/?${pq}`, { headers: { 'User-Agent': UA } }, fetcher, 8000);
    const results = dedupe((d.features || []).map(photonFeature));
    attempts.push({ source: 'photon', ok: true, count: results.length });
    if (results.length) return { query: q, results, attempts };
  } catch (e) { attempts.push({ source: 'photon', ok: false }); }
  const nq = new URLSearchParams({ q, format: 'jsonv2', limit: String(limit), addressdetails: '1', namedetails: '1', 'accept-language': lang || 'en' });
  if (near) nq.set('viewbox', [lon - 0.5, lat + 0.5, lon + 0.5, lat - 0.5].join(','));
  try {
    const d = await fetchJSON(`${NOMINATIM}/search?${nq}`, { headers: { 'User-Agent': UA } }, fetcher, 10000);
    const results = dedupe((Array.isArray(d) ? d : []).map(nominatimItem));
    attempts.push({ source: 'nominatim', ok: true, count: results.length });
    return { query: q, results, attempts };
  } catch { attempts.push({ source: 'nominatim', ok: false }); }
  const err = new Error('Search is not available right now. Downloaded areas can still be searched offline.'); err.status = 503; err.attempts = attempts;
  throw err;
}

export async function reverse(lat, lon, { lang = 'en', fetcher = fetch } = {}) {
  const l = base(lang);
  try {
    const d = await fetchJSON(`${PHOTON}/reverse?lat=${lat}&lon=${lon}&limit=1${PHOTON_LANGS.has(l) ? `&lang=${l}` : ''}`, { headers: { 'User-Agent': UA } }, fetcher, 8000);
    const r = photonFeature((d.features || [])[0] || {});
    if (r) return { ...r, lat: round(lat), lon: round(lon) };
  } catch {}
  const d = await fetchJSON(`${NOMINATIM}/reverse?lat=${lat}&lon=${lon}&format=jsonv2&addressdetails=1&zoom=18&accept-language=${encodeURIComponent(lang)}`, { headers: { 'User-Agent': UA } }, fetcher, 10000)
    .catch(() => { throw Object.assign(new Error('Address lookup is not available right now.'), { status: 503 }); });
  const r = nominatimItem(d);
  if (!r) { const e = new Error('No address found here'); e.status = 404; throw e; }
  return { ...r, lat: round(lat), lon: round(lon) };
}

/* ---------- Routes ---------- */
/* Lanes at a maneuver: OSRM puts them on the intersection where the maneuver happens. Each lane lists its arrows
   (indications) and whether it can be used for this route (valid). Only lanes mapped in OpenStreetMap are known. */
export function lanesOf(step) {
  const lanes = step?.intersections?.[0]?.lanes;
  return Array.isArray(lanes) && lanes.length ? lanes.map((l) => ({ indications: (l.indications || []).filter((x) => x !== 'none'), valid: !!l.valid })) : null;
}
export function shapeStep(st) {
  const m = st.maneuver || {};
  return {
    type: m.type || '', modifier: m.modifier || '', exit: m.exit ?? null, bearingAfter: m.bearing_after ?? null, bearingBefore: m.bearing_before ?? null,
    location: Array.isArray(m.location) ? [round(m.location[0]), round(m.location[1])] : null,
    name: st.name || '', ref: st.ref || '', destinations: st.destinations || '', exits: st.exits || '', rotary: st.rotary_name || '',
    distance: Math.round(st.distance || 0), duration: Math.round(st.duration || 0), mode: st.mode || '', lanes: lanesOf(st),
    junctions: (st.intersections || []).length, side: st.driving_side === 'left' || st.driving_side === 'right' ? st.driving_side : ''
  };
}
export function shapeRoute(r, profile) {
  const coords = (r.geometry?.coordinates || []).map(([x, y]) => [round(x), round(y)]);
  const steps = (r.legs || []).flatMap((leg) => (leg.steps || []).map(shapeStep));
  return { profile, distance: Math.round(r.distance || 0), duration: Math.round(r.duration || 0), summary: (r.legs || []).map((l) => l.summary).filter(Boolean).join(' · '), coords, steps };
}

export async function route(points, profile, { alternatives = true, fetcher = fetch } = {}) {
  if (!PROFILES[profile]) { const e = new Error('Choose driving, cycling or walking.'); e.status = 400; throw e; }
  const path = points.map((p) => `${p.lon},${p.lat}`).join(';');
  const qs = new URLSearchParams({ overview: 'full', geometries: 'geojson', steps: 'true', alternatives: alternatives && points.length === 2 ? '2' : 'false' });
  /* OSRM answers HTTP 400 with a code (NoRoute, NoSegment) for places it cannot route; any other failure means the
     provider is unavailable (503, so the app can offer the offline router). */
  let d = null;
  try {
    const res = await fetcher(`${FOSSGIS}/routed-${PROFILES[profile]}/route/v1/driving/${path}?${qs}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    d = await res.json().catch(() => null);
    if (!res.ok && !d?.code) d = null;
  } catch { d = null; }
  if (!d) throw Object.assign(new Error('Routing provider unavailable'), { status: 503 });
  if (d?.code && d.code !== 'Ok') { const e = new Error(d.code === 'NoRoute' ? 'No route found for this mode.' : 'Directions are not available for these places.'); e.status = 404; throw e; }
  const routes = (d.routes || []).map((r) => shapeRoute(r, profile));
  if (!routes.length) { const e = new Error('No route found for this mode.'); e.status = 404; throw e; }
  return { profile, routes, source: 'FOSSGIS OSRM (OpenStreetMap)', fetched: new Date().toISOString() };
}

/* ---------- Licensed map views (configuration only; nothing is enabled until the owner adds a key) ----------
   Satellite and hybrid imagery: Esri World Imagery through ArcGIS Location Platform (MAPS_IMAGERY_PROVIDER=esri) or
   MapTiler Satellite (MAPS_IMAGERY_PROVIDER=maptiler), with the provider's browser key in MAPS_IMAGERY_KEY. Restrict
   that key to app.aivatrading.uk in the provider's console: it is sent to the browser, as each provider requires.
   Street-level imagery: Mapillary coverage, with a client token in MAPILLARY_TOKEN (free; CC BY-SA imagery).
   Photorealistic 3D meshes (Google Map Tiles API) are not offered: they need a billed Google account and a separate
   3D Tiles renderer, so the app shows its own 3D view from OpenStreetMap buildings and terrain instead. */
const IMAGERY = {
  esri: (key) => ({ provider: 'esri', name: 'Esri World Imagery', tiles: [`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`], tileSize: 256, maxzoom: 19, attribution: 'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community' }),
  maptiler: (key) => ({ provider: 'maptiler', name: 'MapTiler Satellite', tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${encodeURIComponent(key)}`], tileSize: 512, maxzoom: 20, attribution: '© MapTiler © OpenStreetMap contributors' })
};
export function mapConfig(env = {}) {
  const provider = String(env.MAPS_IMAGERY_PROVIDER || '').toLowerCase().trim(), key = String(env.MAPS_IMAGERY_KEY || '').trim();
  const token = String(env.MAPILLARY_TOKEN || '').trim();
  return {
    imagery: IMAGERY[provider] && key ? IMAGERY[provider](key) : null,
    streetLevel: token ? { provider: 'mapillary', tiles: [`https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(token)}`], attribution: 'Street-level coverage: Mapillary (CC BY-SA)' } : null,
    photorealistic: null
  };
}

/* ---------- Fair use: per-visitor budgets (per edge isolate, on top of the shared cache) ---------- */
const BUDGET = { route: { max: 60, windowMs: 10 * 60000 }, search: { max: 120, windowMs: 10 * 60000 } }, use = new Map();
export function allowed(kind, ip, now = Date.now()) {
  const key = kind + '|' + ip, b = BUDGET[kind], u = use.get(key);
  if (!u || now > u.reset) { if (use.size > 10000) use.clear(); use.set(key, { n: 1, reset: now + b.windowMs }); return true; }
  if (u.n >= b.max) return false;
  u.n++; return true;
}

export async function mapsHandler(request, env = {}, fetcher = fetch, useCache = true) {
  const url = new URL(request.url), action = url.pathname.replace(/^\/api\/maps\/?/, '').split('/')[0];
  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  const memo = (key, ttl, fn) => (useCache ? cached('maps1-' + key, ttl, fn) : fn());
  const lang = (url.searchParams.get('lang') || 'en').slice(0, 10);
  const limitErr = () => json({ error: 'Too many requests. Please wait a few minutes.' }, 429);
  try {
    if (action === 'config') return json(mapConfig(env), 200, 300);
    if (action === 'search') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
      if (q.length < 2) return json({ error: 'Type at least two characters.' }, 400);
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      const near = Number.isFinite(lat) && Number.isFinite(lon) && url.searchParams.has('lat');
      const key = `s-${base(lang)}-${near ? `${lat.toFixed(1)}_${lon.toFixed(1)}` : 'x'}-${encodeURIComponent(q.toLowerCase())}`;
      const out = await memo(key, 86400, () => { if (!allowed('search', ip)) throw Object.assign(new Error('Too many requests. Please wait a few minutes.'), { status: 429 }); return search(q, { lat: near ? lat : NaN, lon: near ? lon : NaN, lang, fetcher }); });
      return json(out, 200, 3600);
    }
    if (action === 'reverse') {
      const p = point(`${url.searchParams.get('lat')},${url.searchParams.get('lon')}`);
      if (!p) return json({ error: 'lat and lon are required' }, 400);
      const lat = round(p.lat, 4), lon = round(p.lon, 4);
      return json(await memo(`r-${base(lang)}-${lat}_${lon}`, 86400, () => reverse(lat, lon, { lang, fetcher })), 200, 3600);
    }
    if (action === 'route') {
      const mode = url.searchParams.get('mode') || 'car';
      const pts = [url.searchParams.get('from'), ...url.searchParams.getAll('via'), url.searchParams.get('to')].map(point);
      if (pts.length < 2 || pts.some((p) => !p)) return json({ error: 'Choose a start and a destination.' }, 400);
      if (pts.length > 6) return json({ error: 'Up to four stops are supported.' }, 400);
      const key = `rt-${mode}-${pts.map((p) => `${round(p.lat, 5)}_${round(p.lon, 5)}`).join('~')}`;
      const out = await memo(key, 300, () => { if (!allowed('route', ip)) throw Object.assign(new Error('Too many route requests. Please wait a few minutes.'), { status: 429 }); return route(pts, mode, { fetcher }); });
      return json(out, 200, 60);
    }
    return json({ error: 'Unknown maps request' }, 404);
  } catch (e) {
    const status = e.status || 503;
    if (status === 429) return limitErr();
    return json({ error: status === 503 ? (action === 'route' ? 'Directions are not available right now. Downloaded areas can still be routed offline.' : e.message) : e.message }, status);
  }
}
