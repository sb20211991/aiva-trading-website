/* Fills missing phone numbers and emails in public/embassies/*.json. Run after build-embassies.mjs, by .github/workflows/refresh-embassies.yml.
   Sources, in order: 1. Wikidata's current record of the office. 2. The office's own official website (its page, then its contact page).
   Values are copied, never guessed. A web page is used only when its address belongs to one office in one country, the page still talks about an
   embassy or consulate, the phone number has the host country's dialling code, and the email is on the site's own or a government/embassy domain.
   Existing contacts are never replaced. Row item 14 is the office's contact page, kept when the phone or email is still missing. */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import net from 'node:net';
import dns from 'node:dns';
import { cleanEmail, fromWikidata } from '../functions/api/emergency/embassies.js';

// Far-away servers need more than Node's 250 ms per address, and the runner has no IPv6. UV_THREADPOOL_SIZE (set in the workflow) keeps dead names from blocking the others.
net.setDefaultAutoSelectFamilyAttemptTimeout(8000); dns.setDefaultResultOrder('ipv4first');
const UA = 'Mozilla/5.0 (compatible; AivaPocketHub/1.1; +https://app.aivatrading.uk; embassy contact refresh)';
export const DIAL = Object.fromEntries('AD376 AE971 AF93 AG1 AL355 AM374 AO244 AR54 AT43 AU61 AW297 AZ994 BA387 BB1 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BM1 BN673 BO591 BR55 BS1 BT975 BW267 BY375 BZ501 CA1 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CW599 CY357 CZ420 DE49 DJ253 DK45 DM1 DO1 DZ213 EC593 EE372 EG20 EH212 ER291 ES34 ET251 FI358 FJ679 FM691 FR33 GA241 GB44 GD1 GE995 GH233 GI350 GL299 GM220 GN224 GQ240 GR30 GT502 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IN91 IQ964 IR98 IS354 IT39 JM1 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1 KZ7 LA856 LB961 LC1 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MR222 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NG234 NI505 NL31 NO47 NP977 NR674 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PR1 PS970 PT351 PW680 PY595 QA974 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SI386 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TD235 TG228 TH66 TJ992 TL670 TM993 TN216 TO676 TR90 TT1 TV688 TW886 TZ255 UA380 UG256 US1 UY598 UZ998 VA39 VC1 VE58 VN84 VU678 WS685 XK383 YE967 ZA27 ZM260 ZW263'.split(' ').map((s) => [s.slice(0, 2), s.slice(2)]));

/* Directories, social pages and other sites that are not the office's own. */
const NOT_OFFICIAL = /(^|\.)(embassypages|embassy-worldwide|embassyworld|embassies\.info|wikipedia|wikidata|facebook|twitter|x|instagram|youtube|google|goo|bit|linkedin|vk|ok|t|web\.archive|blogspot|wordpress|visahq|tripadvisor)\.(com|org|net|gl|ly|me|ru|info)$|web\.archive\.org|protocol\.dfat/i;
const OFFICE_WORD = /embass|consul|high commission|embajad|embaixad|ambasc|ambas[ai]d|botschaft|ambassad|konsul|posol|посольств|консул|سفار|قنصل|كونسول|大使|领事|領事|대사관|영사|πρεσβ|προξεν|büyükelçi|başkonsolos|veleposl|velvyslan|suurlähety|nagykövet|đại sứ|lãnh sự|kedutaan|สถานทูต|สถานเอก|שגריר|дипломат|diplomat|nunci|nunzi|delegation|representative office|taipei/i;
const GOVERNMENT = /(^|\.)(gov|gob|gouv|go|gub|gv|gc|govt|mil|mfa|mofa|mae|mea|minrex|mid|mzv|msz|kum|diplo|esteri|state|fcdo|fco|dfat|um|dfa|sre|bmeia|eda|exteriores|diplomatie|diplobel|minbuza|mne|europa|itamaraty|cancilleria|rree|kemlu|kln|moi)(\.|$)|government|(emb|amb|consul|konsul|botschaft|embaj|embaix|mission|diplo|foreign|ministry|nunci)/i;
const base = (h) => { const p = h.toLowerCase().replace(/\.$/, '').split('.'); return p.slice(p.length > 2 && p.at(-1).length === 2 && p.at(-2).length <= 4 ? -3 : -2).join('.'); };
const host = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const digits = (s) => s.replace(/\D/g, '');

export function toPhone(raw, cc) {
  const code = DIAL[cc]; if (!code) return '';
  let s = String(raw).replace(/%20/g, ' ').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/[‐‑–—]/g, '-').replace(/\(0\)/g, '').replace(/[^\d+()./ -].*$/, '').trim(), d = digits(s);
  if (/^\(?\+/.test(s)) { /* already international */ } else if (/^00/.test(s)) { s = '+' + s.replace(/^00\s*/, ''); d = d.slice(2); }
  else if (code === '1' && d.length === 10) { s = '+1 ' + s; d = '1' + d; }
  else if (cc === 'GB' && /^0[1-37]\d{8,9}$/.test(d)) { s = '+44 ' + s.replace(/^\(?0/, (m) => m.replace('0', '')); d = '44' + d.slice(1); }
  else return '';
  if (!d.startsWith(code) || d.length < code.length + 5 || d.length > 15 || /^(\d)\1+$/.test(d.slice(code.length)) || /0{6}|1234567/.test(d)) return '';
  return s.replace(/[()]/g, ' ').replace(/[./]/g, ' ').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').replace(/^\+\s+/, '+').replace(/[ -]+$/, '').trim();
}
const entities = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&commat;/g, '@').replace(/&period;/g, '.').replace(/&plus;/g, '+');
const cf = (h) => { let o = ''; const k = parseInt(h.slice(0, 2), 16); for (let i = 2; i < h.length; i += 2) o += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) ^ k); return o; };
const BAD_MAIL = /^(web(master|admin|team)?|no-?reply|press|presse|prensa|imprensa|stampa|media|feedback|semplific|comunicacion|communicat|complain|reclam|jobs?|hr|recruit|careers?|privacy|dpo|gdpr|cookies?|support|abuse|postmaster|trade|commerc|cultur|kultur|tender|procure|example|name|user|your|test|scholar|educa|visa)/i;
const rank = (e) => (/emergen|passport|citizen|consul|konsul|assist|protec/i.test(e.split('@')[0]) ? 0 : /emb|amb|info|contact|mail|office|botsch|mission|post/i.test(e.split('@')[0]) ? 1 : 2);

/* `wrongPlace(localPart)` says the address names a city where this office is not (rigaconsulate@ on the page of the embassy in Mexico). */
export function extract(html, pageUrl, cc, wrongPlace = () => false) {
  const src = entities(html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' '));
  const text = src.replace(/<\/(p|div|li|tr|td|h\d|dd|dt)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ');
  if (!OFFICE_WORD.test(text) && !OFFICE_WORD.test(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '')) return null;
  const site = base(host(pageUrl)), mails = new Set(), ph = [], em = [];
  const addMail = (v) => { let e; try { e = cleanEmail(decodeURIComponent(v).split('?')[0]).toLowerCase(); } catch { return; } const dom = e.split('@')[1] || '';
    if (e && !BAD_MAIL.test(e) && !/honorary|honorar|honcons/i.test(e) && !wrongPlace(e.split('@')[0]) && !/\.(png|jpe?g|gif|webp|svg)$/.test(e) && (base(dom) === site || GOVERNMENT.test(dom) || (/(emb|amb|consul|konsul|mission)/.test(e.split('@')[0]) && /^(gmail|yahoo|hotmail|outlook|live|aol|icloud|protonmail|libero|virgilio|orange|wanadoo|t-online|gmx|web|mail)\./.test(dom)))) mails.add(e); };
  for (const m of src.matchAll(/mailto:([^"'>\s]+)/gi)) addMail(m[1]);
  for (const m of src.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) addMail(cf(m[1]));
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) addMail(m[0].replace(/\.$/, ''));
  const addPhone = (raw, before) => { const label = before.split('\n').filter((l) => l.trim()).slice(-2).join(' ').slice(-70), last = label.slice(-24);
    if (/fax|факс|فاكس|传真|傳真|팩스|telefaks|φαξ/i.test(last) && !/tel|phone|тел|هاتف|电话/i.test(last.replace(/tele?fax|telefaks/gi, ''))) return;
    if (/whats ?app|visa|vfs|trade|commerc/i.test(last)) return;
    const p = toPhone(raw, cc); if (!p) return;
    (/emergenc|urgenc|notfall|notruf|duty|24 ?h|24\/7|экстр|طوار|紧急|緊急|긴급|acil|awaryjn|pohotov/i.test(label) ? em : ph).push(p); };
  for (const m of text.matchAll(/(?:\(?\+|\b00)\s?\d[\d\s().\/\u00a0‐‑–-]{6,22}\d/g)) addPhone(m[0], text.slice(Math.max(0, m.index - 90), m.index));
  for (const m of src.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)) addPhone(m[1], src.slice(Math.max(0, m.index - 400), m.index).replace(/<[^>]*>?/g, '\n'));
  const uniq = (l) => { const s = new Set(); return l.filter((p) => { const k = digits(p).slice(-8); return !s.has(k) && s.add(k); }); };
  const list = [...mails], emergency = uniq(em).slice(0, 1), used = new Set(emergency.map((p) => digits(p).slice(-8)));
  // A page with very many addresses is a directory of offices, so none of them can be tied to this one.
  const directory = list.length > 15 || uniq(ph).length > 15;
  return { directory, phones: directory ? [] : uniq(ph).filter((p) => !used.has(digits(p).slice(-8))).slice(0, 2), emergency: directory ? [] : emergency,
    email: directory ? '' : list.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]?.[2] || '', contact: contactLinks(src, pageUrl) };
}
export function contactLinks(src, pageUrl) {
  const out = [];
  for (const m of src.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)[^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const label = m[2].replace(/<[^>]+>/g, ' ').trim(); let u; try { u = new URL(m[1], pageUrl); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || base(u.hostname) !== base(host(pageUrl)) || /\.(pdf|docx?|jpe?g|png)$/i.test(u.pathname)) continue;
    const hit = /contact|contato|contacto|kontakt|contatti|kapcsolat|iletişim|iletisim|yhteys|контакт|اتصل|تواصل|联系|聯絡|연락|επικοινων|liên hệ|hubungi|お問い合わせ|ติดต่อ/i.test(label) ? 0 : /contact|contacto|kontakt|contatti|iletisim/i.test(u.pathname) ? 1 : -1;
    if (hit >= 0 && !out.some((x) => x[1] === u.href)) out.push([hit, u.href]);
  }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 2);
}

const wait = (ms) => new Promise((f) => setTimeout(f, ms));
async function page(u, again = 2) {
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en,*;q=0.5' }, signal: AbortSignal.timeout(15000), redirect: 'follow' });
  if (r.status === 429 && again) { await r.body?.cancel(); await wait(Math.min(60, Number(r.headers.get('retry-after')) || 15) * 1000); return page(u, again - 1); }
  if (!r.ok || !/html/.test(r.headers.get('content-type') || 'html')) { await r.body?.cancel(); throw new Error('HTTP ' + r.status); }
  const b = Buffer.from(await r.arrayBuffer()).subarray(0, 1500000), cs = /charset=["']?([\w-]+)/i.exec((r.headers.get('content-type') || '') + b.subarray(0, 2000).toString('latin1'))?.[1];
  let t; try { t = new TextDecoder(cs || 'utf-8').decode(b); } catch { t = b.toString('utf8'); }
  return { url: r.url || u, html: t };
}
/* Redirected to another organisation's site, or from an office page to a bare home page: not this office any more. */
export const sameSite = (from, to) => { const a = new URL(from), b = new URL(to); return !(a.pathname.length > 4 && b.pathname.length <= 1 && a.hostname === b.hostname) && (base(a.hostname) === base(b.hostname) || (GOVERNMENT.test(b.hostname) && b.pathname.length > 1)); };

/* Contacts read by hand from official pages, for offices whose own site does not open to the script. [nationality, host, type, city, {phone, email}] */
const CHECKED = [
  // consular-protection.ec.europa.eu (European Commission), 27 Dec 2026
  // mofa.gov.iq/london/en/contact-us, 27 Dec 2026
  ['IQ', 'GB', 'consulate', 'London', { phone: '+44 20 7590 9220', email: '' }],
  ['RO', 'GB', 'embassy', 'South Kensington', { phone: '+44 20 7937 9666', email: 'londra@mae.ro' }],
];
/* Last pass: visa-only or webmaster addresses, visa contact pages and general help pages do not help someone who lost a passport. */
export function tidy(files) {
  for (const f of Object.values(files)) for (const l of Object.values(f.missions)) for (const r of l) {
    if (/^[^@]*visa|^w*admin@/i.test(r[5]) && !/visas?.*(consul|passport)/i.test(r[5])) r[5] = '';
    if (r[13] && /visa|ukvi|gov\.uk\/contact/i.test(r[13])) r.length = 13;
  }
  for (const [nat, cc, type, city, c] of CHECKED) for (const r of files[nat]?.missions[cc] || []) if (r[0] === type && r[1] === city) { r[4] ||= c.phone; r[5] ||= c.email; }
}

async function main() {
  const DIR = new URL('../public/embassies/', import.meta.url), files = {};
  for (const f of readdirSync(DIR)) if (/^[A-Z]{2}\.json$/.test(f)) files[f.slice(0, 2)] = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
  const rows = Object.entries(files).flatMap(([nat, f]) => Object.entries(f.missions).flatMap(([cc, l]) => l.map((r) => ({ nat, cc, r }))));
  const count = () => ({ offices: rows.length, phone: rows.filter(({ r }) => r[4] || r[11]).length, email: rows.filter(({ r }) => r[5]).length, contactPage: rows.filter(({ r }) => r[13]).length });
  console.log('before', count()); const t0 = Date.now(), LIMIT = Number(process.env.MINUTES || 45) * 60000, late = () => Date.now() - t0 > LIMIT;

  const byQ = new Map(); for (const x of rows) if (x.r[7]) { if (!byQ.has(x.r[7])) byQ.set(x.r[7], []); byQ.get(x.r[7]).push(x); }
  const ids = [...byQ.keys()]; let failed = 0; const closed = new Set();
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.slice(i, i + 50).join('%7C')}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }), d = await r.json();
      for (const [id, e] of Object.entries(d.entities || {})) { const w = fromWikidata(id, e); for (const { r: row } of byQ.get(id) || []) { if (w.closed) { closed.add(row); continue; } if (!row[4]) row[4] = w.phone; if (!row[5]) row[5] = w.email; if (!row[6]) row[6] = w.web; } }
    } catch { failed++; }
  }
  console.log('wikidata', count(), 'failed batches', failed, 'closed', closed.size);

  const byUrl = new Map(), key = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').toLowerCase();
  for (const x of rows) if (x.r[6] && !closed.has(x.r)) { const k = key(x.r[6]); if (!byUrl.has(k)) byUrl.set(k, []); byUrl.get(k).push(x); }
  const jobs = [];
  for (const list of byUrl.values()) {
    if (NOT_OFFICIAL.test(host(list[0].r[6])) || new Set(list.map((x) => x.nat + x.cc)).size > 1) continue;
    const heads = list.filter((x) => !/consul/.test(x.r[0])), pick = list.length === 1 ? list : heads.length === 1 ? heads : [];
    if (pick.length && (!(pick[0].r[4] || pick[0].r[11]) || !pick[0].r[5])) jobs.push(pick[0]);
  }
  const fold = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, ''), places = new Map(), en = new Intl.DisplayNames(['en'], { type: 'region' });
  const place = (v, cc) => { v = fold(v); if (v.length >= 4 && v !== 'info' && v !== 'embassy') { if (!places.has(v)) places.set(v, new Set()); places.get(v).add(cc); } };
  for (const { cc, r } of rows) place(r[1], cc); for (const cc of Object.keys(DIAL)) place(en.of(cc), cc);
  const elsewhere = (cc, city) => (local) => { const l = fold(local), mine = fold(city); if (mine.length >= 4 && l.includes(mine)) return false; const hits = [...places].filter(([v]) => l.includes(v)); return hits.length > 0 && !hits.some(([, s]) => s.has(cc)); };
  // Hostnames that belong to one office only: when its saved page is gone, the home page is still that office's.
  const hostRows = new Map(); for (const x of rows) if (x.r[6]) { const h = host(x.r[6]); hostRows.set(h, (hostRows.get(h) || new Set()).add(x.nat + x.cc)); }
  const errors = {};
  // One request at a time per website, many websites at once.
  const queues = new Map(); for (const j of jobs) { const h = base(host(j.r[6])); if (!queues.has(h)) queues.set(h, []); queues.get(h).push(j); }
  const work = [...queues.values()].sort((a, b) => b.length - a.length), st = { pages: 0, error: 0, moved: 0, notOffice: 0, directory: 0, skippedLate: 0 }, sample = [];
  console.log('official sites', jobs.length, 'on', work.length, 'domains');
  await Promise.all(Array.from({ length: 48 }, async () => { let q; while ((q = work.shift())) { let bad = 0; for (const { nat, cc, r } of q) {
    if (late() || bad >= 6) { st.skippedLate++; continue; }
    try {
      const wrong = elsewhere(cc, r[1]); await wait(300); let p;
      try { p = await page(r[6]); } catch (e) { const u = new URL(r[6]); if (/HTTP 4(04|10)/.test(e.message) && u.pathname.length > 1 && hostRows.get(u.hostname)?.size === 1) p = await page(u.origin + '/'); else throw e; }
      bad = 0; st.pages++; if (!sameSite(r[6], p.url)) { st.moved++; continue; }
      const x = extract(p.html, p.url, cc, wrong); if (!x) { st.notOffice++; continue; }
      const got = { phones: x.phones, emergency: x.emergency, email: x.email }; if (x.directory) st.directory++;
      let contact = '';
      for (const u of x.contact) { if (got.phones.length + got.emergency.length && got.email) break;
        try { const c = await page(u); st.pages++; const y = sameSite(p.url, c.url) && extract(c.html, c.url, cc, wrong); if (!y) continue; contact ||= c.url; if (!got.phones.length) got.phones = y.phones; if (!got.emergency.length) got.emergency = y.emergency; got.email ||= y.email; } catch {} }
      if (!r[4] && !r[11]) r[4] = got.phones.join('; '); if (!r[11] && got.emergency.length && !digits(r[4]).includes(digits(got.emergency[0]).slice(-8))) r[11] = got.emergency[0]; if (!r[5]) r[5] = got.email;
      if (!(r[4] || r[11]) || !r[5]) { if (contact && contact !== r[6]) r[13] = contact; }
      if (got.phones.length || got.email) sample.push(`${nat} in ${cc} ${r[0]} ${r[1]} | ${r[4]} | ${r[11]} | ${r[5]} | ${r[6]}`);
    } catch (e) { const why = /HTTP/.test(e.message) ? e.message : e.name === 'TimeoutError' ? 'timeout' : e.cause?.code || e.name; if (!/HTTP 4(04|10)/.test(why)) bad++; st.error++; const k = `${base(host(r[6]))} ${why}`; errors[k] = (errors[k] || 0) + 1; }
  } } }));
  console.log('sites', count(), st, Math.round((Date.now() - t0) / 1000) + 's');
  console.log('errors', Object.entries(errors).sort((a, b) => b[1] - a[1]).slice(0, 45).map((x) => x.join(' x')).join(' | '));
  for (let i = 0; i < sample.length; i += Math.max(1, Math.floor(sample.length / 120))) console.log(sample[i]);
  // The same email or phone on offices of different nationalities means a shared supplier or a taken-over site, not an embassy: report it.
  const owner = new Map(); for (const { nat, r } of rows) if (r[5]) { if (!owner.has(r[5])) owner.set(r[5], new Set()); owner.get(r[5]).add(nat); }
  console.log('emails shared by nationalities:', [...owner].filter(([, s]) => s.size > 1).map(([e, s]) => `${e}(${[...s]})`).slice(0, 60).join(' '));
  tidy(files);
  for (const [nat, f] of Object.entries(files)) writeFileSync(new URL(nat + '.json', DIR), JSON.stringify(f));
  const ix = new URL('index.json', DIR), d = JSON.parse(readFileSync(ix, 'utf8')); writeFileSync(ix, JSON.stringify({ ...d, sources: 'Wikidata, OpenStreetMap contributors and official embassy websites', contacts: count() }));
  process.exit(0);
}
if (process.argv[1]?.endsWith('enrich-embassies.mjs')) await main();
