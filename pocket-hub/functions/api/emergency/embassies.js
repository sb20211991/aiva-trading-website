/* GET /api/emergency/embassies?nat=<ISO>&in=<ISO>&q=Q1,Q2
   Current contact details for one country's embassies and consulates in another, for travellers who lost a passport.
   OpenStreetMap (office=diplomatic, country=<nat>, inside <in>) and Wikidata (phone, email, website, closing date of the listed items).
   Each source may fail on its own; `live` says which one answered, and the app keeps its saved list. */
import { json, fetchJSON, cached, overpass } from '../../_lib/emergency.js';
import { COUNTRIES } from '../../_lib/esim.js';

const text = (v, n = 300) => String(v || '').trim().slice(0, n);
const web = (v) => { try { const u = new URL(/^[a-z]+:/i.test(v) ? v : 'https://' + v); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
export const cleanEmail = (v) => { const e = text(v).replace(/^mailto:/i, '').split(/[;,\s]/)[0]; return /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e) ? e : ''; };

/* Open data sometimes carries the wrong country code (the Embassy of Paraguay in Ankara was tagged as Iraq's). When an office's
   own name names a third country and not the expected one, it is left out: sending someone to the wrong embassy is worse than a gap. */
const LANGS = ['en', 'fr', 'es', 'pt', 'de', 'it', 'nl', 'tr', 'ru', 'uk', 'ar', 'fa', 'pl', 'cs', 'ro', 'sv', 'el', 'hu', 'sr', 'bg', 'id', 'vi', 'zh', 'ja', 'ko', 'th', 'he'];
const plain = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
let NAMES = null;
const names = () => { if (NAMES) return NAMES; NAMES = new Map();
  for (const l of LANGS) { let d; try { d = new Intl.DisplayNames([l], { type: 'region' }); } catch { continue; }
    for (const c of COUNTRIES) { let n = ''; try { n = plain(d.of(c)); } catch {} if (n.length >= 4 && n !== c.toLowerCase()) { if (!NAMES.has(c)) NAMES.set(c, new Set()); NAMES.get(c).add(n); } } }
  return NAMES; };
/* Names that contain another country's name: the two Congos, the two Sudans, Belarus ("Wit-Rusland") and US offices ("U.S. Embassy in Grenada"). */
const OWN = { CD: /[ck]ongo/, CG: /[ck]ongo/, MX: /mexic|messic/, TW: /republic of china|taipei/, GW: /bissau/, VA: /nun[zc]i/, SS: /sudan|soudan/, SD: /sudan|soudan/, BY: /wit rus|weiss|bielo|bela?rus/, US: /\bu s\b|americ|consular em|منافع/, BE: /wallon/, DK: /والدنمارك/ };
export function namesOther(name, nat, host) {
  const p = plain(name);
  if (OWN[nat]?.test(p)) return /^C[DG]$/.test(nat) && (nat === 'CD') !== /demo[ck]rat|rdc|kinshasa|الديمقراطية/.test(p) && /demo[ck]rat|republi|kinshasa/.test(p) ? (nat === 'CD' ? 'CG' : 'CD') : '';
  const t = ` ${plain(name)} `, hit = (c) => [...(names().get(c) || [])].some((n) => t.includes(` ${n} `));
  if (t.length < 6 || hit(nat)) return '';
  for (const c of names().keys()) if (c !== nat && c !== host && hit(c)) return c;
  return '';
}

export function missionType(t) {
  const d = String(t.diplomatic || ''), c = String(t.consulate || ''), e = String(t.embassy || '');
  if (/residence/.test(d + c + e) || /non_diplomatic|delegation/.test(d)) return '';
  if (/honorary/.test(c + d)) return 'honorary consulate';
  if (/consulate/.test(d) && !/embassy/.test(d)) return c === 'consulate_general' ? 'consulate general' : 'consulate';
  if (/embassy/.test(d) || t.amenity === 'embassy') return e === 'high_commission' ? 'high commission' : e === 'nunciature' ? 'apostolic nunciature' : 'embassy';
  return 'representative office';
}
const MULTILATERAL = /permanent mission|permanent delegation|permanent representation|to the united nations|to the un\b|to unesco|to nato|to the oecd|to the osce|to the european union|to the council of europe|to the oas|mission.*united nations|vertretung.*vereinten nationen|repr[eé]sentation permanente|mission permanente|science & technology section/i;
const BILATERAL = /embassy|botschaft|ambassade|embajada|ambasciata|consulat|high commission/i;
export const isMultilateralOnly = (name) => MULTILATERAL.test(String(name || '')) && !BILATERAL.test(String(name || ''));
/* Offices that moved away but are still on the open map: Senegal left 39 Marloes Road, London, in 2024 (senegal-embassy.uk). */
const GONE = new Set([825375392]);
/* Fax numbers listed as phones on the open map: Albania's consulate in London (gov.uk London Diplomatic List). */
const FAX = new Set(['442078288869']);
const calls = (v) => { const all = text(v).split(';').map((x) => x.trim()).filter(Boolean), keep = all.filter((x) => !FAX.has(x.replace(/\D/g, ''))); return keep.length === all.length ? text(v) : keep.join(';'); };
export function fromOSM(el) {
  if (GONE.has(el.id)) return null;
  const t = el.tags || {}, type = missionType(t), lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  const name = text(t['name:en'] || t.name);
  if (!type || !Number.isFinite(lat) || !Number.isFinite(lon) || isMultilateralOnly(name)) return null;
  return { osm: el.id, type, name, city: text(t['addr:city']), lat, lon,
    address: [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:postcode'], t['addr:city']].filter(Boolean).join(', '),
    phone: calls(t.phone || t['contact:phone']), emergency: text(t['emergency:phone'] || t['phone:emergency']), email: cleanEmail(t.email || t['contact:email']),
    web: web(t.website || t['contact:website'] || t.url || ''), hours: text(t.opening_hours) };
}
export function fromWikidata(id, entity) {
  const all = (p) => { const l = (entity?.claims?.[p] || []).filter((s) => s.rank !== 'deprecated' && !s.qualifiers?.P582), best = l.filter((s) => s.rank === 'preferred');
    return (best.length ? best : l).map((s) => s.mainsnak?.datavalue?.value).filter(Boolean); };
  return { q: id, phone: all('P1329').map((v) => text(v)).join('; '), email: cleanEmail(all('P968')[0]), web: all('P856')[0] ? web(all('P856')[0]) : '', closed: all('P576').length > 0 || all('P3999').length > 0 };
}

export async function onRequestGet({ request }, fetcher = fetch) {
  const p = new URL(request.url).searchParams, nat = String(p.get('nat') || '').toUpperCase(), host = String(p.get('in') || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(nat) || !/^[A-Z]{2}$/.test(host)) return json({ error: 'Choose a nationality and a country' }, 400);
  const ids = [...new Set(String(p.get('q') || '').split(',').filter((q) => /^Q\d{1,12}$/.test(q)))].sort().slice(0, 50);
  const osm = () => cached(`embassy-osm-${nat}-${host}`, 86400, async () => {
    const q = `[out:json][timeout:12];area["ISO3166-1"="${host}"]->.a;(nwr(area.a)["office"="diplomatic"]["country"~"(^|;) *${nat} *(;|$)"];nwr(area.a)["amenity"="embassy"]["country"="${nat}"];);out center tags 300;`;
    return (await overpass(q, fetcher)).map(fromOSM).filter((m) => m && !namesOther(m.name, nat, host));
  });
  const wiki = () => (ids.length ? cached(`embassy-wd-${ids.join('-')}`, 86400, async () => {
    const d = await fetchJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('%7C')}`, {}, fetcher);
    if (!d?.entities) throw new Error('Invalid Wikidata reply');
    return ids.map((id) => fromWikidata(id, d.entities[id]));
  }) : Promise.resolve([]));
  const [o, w] = await Promise.allSettled([osm(), wiki()]);
  return json({ nat, in: host, osm: o.status === 'fulfilled' ? o.value : [], wikidata: w.status === 'fulfilled' ? w.value : [],
    live: { osm: o.status === 'fulfilled', wikidata: w.status === 'fulfilled' && ids.length > 0 }, retrieved: new Date().toISOString() });
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
