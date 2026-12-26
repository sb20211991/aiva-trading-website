/* Builds public/embassies/<ISO>.json (one file per nationality) for "Lost passport: contact your embassy".
   Usage: node scripts/build-embassies.mjs <database_of_embassies.csv> <overpass.json>   (run by .github/workflows/refresh-embassies.yml)
   Sources (values are copied, never guessed):
     1. github.com/database-of-embassies/database-of-embassies: Wikidata, public domain (CC0), snapshot 30 Aug 2024.
     2. OpenStreetMap office=diplomatic, the whole world, through Overpass (ODbL): most of the phone numbers and emails.
   Row: [type, city, lat, lon, phone, email, website, wikidataId, osmId, name, address, emergencyPhone, hours]; "covers" lists other countries it serves. */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { namesOther, fromOSM } from '../functions/api/emergency/embassies.js';
const [csvPath, osmPath] = process.argv.slice(2);
if (!csvPath || !osmPath) { console.error('Usage: build-embassies.mjs <csv> <geojson>'); process.exit(1); }
const OUT = new URL('../public/embassies/', import.meta.url), here = (p) => new URL('../public/' + p, import.meta.url);

const iso = new Map(), known = JSON.parse(readFileSync(here('emergency-numbers.json'), 'utf8')).countries;
const dn = new Intl.DisplayNames(['en'], { type: 'region' });
for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b), n = dn.of(c); if (n !== c && !['EU', 'EZ', 'UN', 'QO', 'ZZ', 'XA', 'XB', 'UK', 'SU', 'DD', 'YU', 'CS', 'AN', 'BU', 'TP', 'ZR', 'FX', 'NT', 'DY', 'HV', 'NH', 'RH', 'VD', 'YD'].includes(c)) iso.set(n, c); }
const CODES = new Set([...iso.values(), 'XK']);
for (const [c, v] of Object.entries(known)) iso.set(v.name, c);
for (const [n, c] of Object.entries({ 'Antigua and Barbuda': 'AG', 'Bosnia and Herzegovina': 'BA', 'Czech Republic': 'CZ', 'Democratic Republic of the Congo': 'CD', 'Republic of the Congo': 'CG', 'East Timor': 'TL',
  'Federated States of Micronesia': 'FM', 'Government of Sweden': 'SE', Vatican: 'VA', 'Ivory Coast': 'CI', 'Kingdom of Denmark': 'DK', 'Ministry of Foreign Affairs and Cooperation of the Republic of Rwanda': 'RW',
  'Ministry of Foreign Affairs of Algeria': 'DZ', "Ministry of Foreign Affairs of the People's Republic of China": 'CN', "People's Republic of China": 'CN', 'Ministry of Foreign Affairs of the Russian Federation': 'RU',
  Myanmar: 'MM', Palestine: 'PS', 'Saint Kitts and Nevis': 'KN', 'Saint Lucia': 'LC', 'Saint Vincent and the Grenadines': 'VC', 'São Tomé and Príncipe': 'ST', 'The Bahamas': 'BS', 'The Gambia': 'GM',
  'Trinidad and Tobago': 'TT', Turkey: 'TR', 'United States of America': 'US', 'government of the Philippines': 'PH', 'Hong Kong': 'HK', Macau: 'MO', Kosovo: 'XK' })) iso.set(n, c);

/* Territories whose residents hold another state's passport: the app sends them to that state (see aiva-embassy.js). */
const TERRITORY = new Set('AI BM IO KY FK GI GG IM JE MS PN SH GS TC VG AS GU MP PR UM VI AW CW SX BQ GP MQ GF RE YT NC PF PM WF BL MF TF GL FO NF CX CC HM TK NU CK HK MO AX SJ BV AQ'.split(' '));
/* Offices that do not serve citizens. */
const NOT_CONSULAR = /commercial|trade|cultur|militar|defen[cs]e|medical|education|attach|residence|résidence|residenz|handels|cancelled|former /i;
const typeOf = (t) => { t = String(t || '').toLowerCase();
  if (/residen|state representation|quebec|european|non_diplomatic|company|trade|administration|permanent/.test(t)) return '';
  if (/honorary/.test(t)) return 'honorary consulate'; if (/consulate general/.test(t)) return 'consulate general'; if (/high commission/.test(t)) return 'high commission';
  if (/embassy|legation/.test(t)) return 'embassy'; if (/nunciature|delegation/.test(t)) return 'apostolic nunciature'; if (/consul/.test(t)) return 'consulate';
  return 'representative office'; };
const group = (t) => (/consul/.test(t) ? 'c' : 'e');
const dist = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.hypot(x, y) * 6371000; };
const url = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const n5 = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.round(+v * 1e5) / 1e5);
const all = new Map(), put = (op, host, m) => { if (!all.has(op)) all.set(op, {}); (all.get(op)[host] ||= []).push(m); };

const [head, ...lines] = readFileSync(csvPath, 'utf8').trim().split('\n'), H = head.split(';'), skipped = {}, seen = new Set();
for (const line of lines) {
  const r = Object.fromEntries(line.split(';').map((v, i) => [H[i], v.trim()])), q = r.QID.split('/').pop();
  const op = iso.get(r.operator), host = iso.get(r.country), type = typeOf(r.type);
  if (!op || !host) { const k = !op ? r.operator : 'host ' + r.country; skipped[k] = (skipped[k] || 0) + 1; continue; }
  if (!type || op === host || TERRITORY.has(op) || seen.has(op + q)) continue; seen.add(op + q);
  put(op, host, { type, city: /^Q\d+$/.test(r.city) ? '' : r.city, lat: n5(r.latitude), lon: n5(r.longitude), phone: r.phone, email: r.email.replace(/^mailto:/i, ''), web: url(r.website), q, osm: 0, name: '', address: '', emergency: '', hours: '',
    covers: r.jurisdictions.split('|').map((j) => iso.get(j)).filter((c) => c && c !== host && c !== op) });
}
let merged = 0, added = 0; const wrong = [];
const osm = JSON.parse(readFileSync(osmPath, 'utf8')), codes = (v) => String(v || '').toUpperCase().split(/[;,]/).map((x) => x.trim()).filter((c) => CODES.has(c));
const offices = osm.elements.map((e) => ({ m: fromOSM(e), t: e.tags })).filter((o) => o.m).map((o) => ({ ...o, ops: codes(o.t.country), hosts: codes(o.t.target) }));
const placed = offices.filter((o) => o.hosts.length === 1);
/* No "target": the address country, or the host shared by the five nearest offices when all are within 5 km. */
const hostOf = (o) => { const a = codes(o.t['addr:country'])[0]; if (a) return a;
  const near = placed.filter((x) => Math.abs(x.m.lat - o.m.lat) < 0.05 && Math.abs(x.m.lon - o.m.lon) < 0.2).map((x) => [dist([x.m.lat, x.m.lon], [o.m.lat, o.m.lon]), x.hosts[0]]).filter((x) => x[0] < 5000).sort((a, b) => a[0] - b[0]).slice(0, 5);
  return near.length === 5 && near.every((x) => x[1] === near[0][1]) ? near[0][1] : ''; };
for (const o of offices) {
  const { m, ops } = o, hosts = o.hosts.length ? o.hosts : [hostOf(o)].filter(Boolean), type = m.type;
  if (!ops.length || !hosts.length || NOT_CONSULAR.test(m.name)) continue;
  // The first target is the host; some mappers list every accredited country, so later ones are "covers".
  for (const op of ops) { const host = hosts[0]; if (op === host || TERRITORY.has(op)) continue;
    const other = namesOther(m.name, op, host); if (other) { wrong.push(`${op} in ${host}: ${m.name} (${other})`); continue; }
    const near = (all.get(op)?.[host] || []).find((x) => !x.osm && x.lat != null && group(x.type) === group(type) && dist([x.lat, x.lon], [m.lat, m.lon]) < 400);
    // OpenStreetMap is the newer source, so its contact details come first.
    if (near) { Object.assign(near, { osm: m.osm, name: m.name, address: m.address, emergency: m.emergency, hours: m.hours, lat: n5(m.lat), lon: n5(m.lon), city: near.city || m.city, phone: [m.phone, near.phone].filter(Boolean).join('; '), email: m.email || near.email, web: m.web || near.web }); merged++; continue; }
    put(op, host, { ...m, lat: n5(m.lat), lon: n5(m.lon), q: '', covers: hosts.slice(1) }); added++; }
}
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const index = {}, stat = { missions: 0, phone: 0, email: 0, web: 0 };
for (const [op, hosts] of [...all].sort()) {
  const missions = {}, covers = {};
  for (const [h, list] of Object.entries(hosts).sort()) {
    // Wikidata often holds a second, bare item for the same embassy: drop an entry with no contact, place or map position when a fuller one exists.
    const full = list.filter((m) => m.lat != null || m.phone || m.email || m.web), keep = list.filter((m) => full.includes(m) || !full.some((x) => group(x.type) === group(m.type)));
    missions[h] = keep.map((m) => [m.type, m.city, m.lat, m.lon, m.phone, m.email, m.web, m.q, m.osm, m.name, m.address, m.emergency, m.hours]);
    for (const m of keep) { stat.missions++; for (const k of ['phone', 'email', 'web']) if (m[k]) stat[k]++; for (const c of m.covers) if (!hosts[c]) (covers[c] ||= new Set()).add(h); }
  }
  writeFileSync(new URL(op + '.json', OUT), JSON.stringify({ missions, covers: Object.fromEntries(Object.entries(covers).map(([c, s]) => [c, [...s]])) }));
  index[op] = Object.keys(missions).length;
}
writeFileSync(new URL('index.json', OUT), JSON.stringify({ sources: 'Wikidata (Aug 2024) and OpenStreetMap contributors', osmDate: osm.osm3s?.timestamp_osm_base || '', nationalities: index }));
console.log({ nationalities: all.size, ...stat, merged, added, skipped, wrongCountry: wrong.length }); if (process.env.VERBOSE) console.log(wrong.join('\n'));
