/* GET /api/travel/destinations?q=<what was typed>[&search=1]
   -> { query, results: [{ name, area, country, cc, kind }], source }

   The Aiva Holidays "Where to?" box suggests every country, holiday area and city or town of about 1,000+ people from
   the app's own world list (public/destinations, GeoNames). This endpoint finds the rest (villages, small resorts,
   islands and regions anywhere in the world) in OpenStreetMap:
   - While typing (no `search`): Photon (komoot), a geocoder made for search-as-you-type. The app only asks when its own
     list has few matches for three or more letters, after a pause in typing.
   - When the traveller taps "Search all places" (`search=1`): Photon, then Nominatim (OSMF) if Photon is down or finds
     nothing. Nominatim's usage policy allows searches a user asks for, but not search-as-you-type, so it is only ever
     used for that tap.
   Both are free services that ask for fair use: answers are cached at the edge for a week, and each visitor has a
   request budget. Only places are returned (no addresses, shops or hotels), and nothing about the visitor is sent on. */
import { json, fetchJSON, cached, NOMINATIM } from '../../_lib/emergency.js';
import { destText } from '../../../public/aiva-destinations.js';

export const PHOTON_API = 'https://photon.komoot.io/api/';
const UA = 'AivaPocketHub/1.2 (+https://app.aivatrading.uk; Aiva Holidays destination search)';

/* OpenStreetMap features that are destinations, and what to call them. */
const KINDS = {
  place: { city: 'City', town: 'Town', village: 'Village', hamlet: 'Village', suburb: 'District', quarter: 'District', island: 'Island',
    islet: 'Island', archipelago: 'Islands', region: 'Region', state: 'Region', province: 'Region', county: 'Region', district: 'Region',
    municipality: 'Town', country: 'Country', territory: 'Region' },
  boundary: { administrative: 'Region', national_park: 'National park', protected_area: 'Protected area' },
  natural: { peninsula: 'Peninsula', bay: 'Bay', beach: 'Beach', archipelago: 'Islands', island: 'Island' }
};
export const kindOf = (key, value) => KINDS[key]?.[value] || '';

export function shape(feature) {
  const p = feature?.properties || {};
  const kind = kindOf(p.osm_key, p.osm_value), name = String(p.name || '').trim();
  if (!kind || !name || name.length > 120) return null;
  const same = s => destText(s) === destText(name);
  const area = [p.state, p.county, p.city, p.district].find(s => s && !same(s)) || '';
  const country = kind === 'Country' ? '' : String(p.country || '');
  return { name, area: String(area), country: same(country) ? '' : country, cc: String(p.countrycode || '').toUpperCase().slice(0, 2), kind };
}

/* A Nominatim (jsonv2) result in the same shape. */
export function shapeNominatim(r) {
  const kind = kindOf(r?.category || r?.class, r?.type), a = r?.address || {};
  const name = String(r?.name || String(r?.display_name || '').split(',')[0]).trim();
  if (!kind || !name || name.length > 120) return null;
  const same = s => destText(s) === destText(name);
  const area = [a.state, a.county, a.city, a.town, a.state_district].find(s => s && !same(s)) || '';
  const country = kind === 'Country' ? '' : String(a.country || '');
  return { name, area: String(area), country: same(country) ? '' : country, cc: String(a.country_code || '').toUpperCase().slice(0, 2), kind };
}

const unique = list => {
  const out = [], seen = new Set();
  for (const r of list) {
    const id = r && `${destText(r.name)}|${destText(r.area)}|${r.cc}`;
    if (!r || seen.has(id)) continue;
    seen.add(id); out.push(r);
    if (out.length >= 8) break;
  }
  return out;
};

export async function photonDestinations(q, fetcher = fetch) {
  const url = `${PHOTON_API}?${new URLSearchParams({ q, limit: '15', lang: 'en' })}`;
  const d = await fetchJSON(url, { headers: { 'User-Agent': UA } }, fetcher, 8000);
  return unique((Array.isArray(d?.features) ? d.features : []).map(shape));
}

export async function nominatimDestinations(q, fetcher = fetch) {
  const url = `${NOMINATIM}/search?${new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '10', 'accept-language': 'en' })}`;
  const d = await fetchJSON(url, { headers: { 'User-Agent': UA } }, fetcher, 10000);
  return unique((Array.isArray(d) ? d : []).map(shapeNominatim));
}

/* Fair use: per visitor, per edge isolate, on top of the shared cache (cache hits are free). */
const BUDGET = { max: 60, windowMs: 10 * 60000 }, use = new Map();
export function allowed(ip, now = Date.now()) {
  const u = use.get(ip);
  if (!u || now > u.reset) { if (use.size > 10000) use.clear(); use.set(ip, { n: 1, reset: now + BUDGET.windowMs }); return true; }
  if (u.n >= BUDGET.max) return false;
  u.n++; return true;
}

export async function onRequestGet({ request }, fetcher = fetch, useCache = true) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const key = destText(q);
  if (key.replace(/\s/g, '').length < 3) return json({ error: 'Type at least three letters of a place.' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'anon', asked = url.searchParams.get('search') === '1';
  const lookup = async () => {
    if (!allowed(ip)) throw Object.assign(new Error('Too many searches. Please wait a few minutes.'), { status: 429 });
    let found = null;
    try { found = await photonDestinations(q, fetcher); } catch (e) { if (!asked) throw e; }
    if (found?.length || !asked) return { results: found, source: 'Photon (komoot) · © OpenStreetMap contributors' };
    return { results: await nominatimDestinations(q, fetcher), source: 'Nominatim · © OpenStreetMap contributors' };
  };
  try {
    const out = await (useCache ? cached(`aiva-dest-v2-${asked ? 's' : 't'}-${encodeURIComponent(key)}`, 604800, lookup) : lookup());
    return json({ query: q, results: out.results, source: out.source }, 200, 86400);
  } catch (e) {
    if (e.status === 429) return json({ error: e.message }, 429);
    return json({ error: 'Place search is not available right now.' }, 503);
  }
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
