/* Builds public/embassies/<ISO>.json (one file per nationality) for "Lost passport: contact your embassy".
   Usage: node scripts/build-embassies.mjs <database_of_embassies.csv> <osm-diplomatic.geojson>
   Sources (values are copied, never guessed):
     1. github.com/database-of-embassies/database-of-embassies: Wikidata, public domain (CC0), snapshot 30 Aug 2024.
     2. npm @worldwideview/wwv-plugin-embassies 1.1.4 data/data.json: OpenStreetMap office=diplomatic (ODbL), published May 2026.
   Phone numbers and emails are sparse in these snapshots; /api/emergency/embassies adds the current ones at look-up time.
   Row: [type, city, lat, lon, phone, email, website, wikidataId, osmId, localName]; "covers" lists other countries it serves. */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { namesOther } from '../functions/api/emergency/embassies.js';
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

/* The OSM file holds UTF-8 text that was once read as code page 437 ("Attach├⌐" = "Attaché"): turn it back. */
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
const fixText = (s) => { const b = []; for (const ch of String(s || '')) { const i = CP437.indexOf(ch), c = ch.codePointAt(0); if (i >= 0) b.push(128 + i); else if (c < 128) b.push(c); else return String(s); }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(b)); } catch { return String(s); } };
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
  put(op, host, { type, city: /^Q\d+$/.test(r.city) ? '' : r.city, lat: n5(r.latitude), lon: n5(r.longitude), phone: r.phone, email: r.email.replace(/^mailto:/i, ''), web: url(r.website), q, osm: 0, name: '',
    covers: r.jurisdictions.split('|').map((j) => iso.get(j)).filter((c) => c && c !== host && c !== op) });
}
let merged = 0, added = 0; const wrong = [];
for (const f of JSON.parse(readFileSync(osmPath, 'utf8')).features) {
  const p = f.properties, type = typeOf(p.type), list = (v) => String(v || '').toUpperCase().split(';').map((s) => s.trim()).filter((c) => CODES.has(c));
  const ops = list(p.country), hosts = list(p.target), [lon, lat] = f.geometry.coordinates;
  const name = fixText(p.name);
  if (!type || !ops.length || !hosts.length || NOT_CONSULAR.test(name)) continue;
  // The first target is the host; some mappers list every accredited country, so later ones are "covers".
  for (const op of ops) { const host = hosts[0]; if (op === host || TERRITORY.has(op)) continue;
    const other = namesOther(name, op, host); if (other) { wrong.push(`${op} in ${host}: ${name} (${other})`); continue; }
    const near = (all.get(op)?.[host] || []).find((m) => !m.osm && m.lat != null && group(m.type) === group(type) && dist([m.lat, m.lon], [lat, lon]) < 400);
    if (near) { near.osm = p.osm_id; near.name = name; merged++; continue; }
    put(op, host, { type, city: '', lat: n5(lat), lon: n5(lon), phone: '', email: '', web: '', q: '', osm: p.osm_id, name: name, covers: hosts.slice(1) }); added++; }
}
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const index = {}, stat = { missions: 0, phone: 0, email: 0, web: 0 };
for (const [op, hosts] of [...all].sort()) {
  const missions = {}, covers = {};
  for (const [h, list] of Object.entries(hosts).sort()) {
    // Wikidata often holds a second, bare item for the same embassy: drop an entry with no contact, place or map position when a fuller one exists.
    const full = list.filter((m) => m.lat != null || m.phone || m.email || m.web), keep = list.filter((m) => full.includes(m) || !full.some((x) => group(x.type) === group(m.type)));
    missions[h] = keep.map((m) => [m.type, m.city, m.lat, m.lon, m.phone, m.email, m.web, m.q, m.osm, m.name]);
    for (const m of keep) { stat.missions++; for (const k of ['phone', 'email', 'web']) if (m[k]) stat[k]++; for (const c of m.covers) if (!hosts[c]) (covers[c] ||= new Set()).add(h); }
  }
  writeFileSync(new URL(op + '.json', OUT), JSON.stringify({ missions, covers: Object.fromEntries(Object.entries(covers).map(([c, s]) => [c, [...s]])) }));
  index[op] = Object.keys(missions).length;
}
writeFileSync(new URL('index.json', OUT), JSON.stringify({ sources: 'Wikidata (Aug 2024) and OpenStreetMap contributors (May 2026)', nationalities: index }));
console.log({ nationalities: all.size, ...stat, merged, added, skipped, wrongCountry: wrong.length }); if (process.env.VERBOSE) console.log(wrong.join('\n'));
