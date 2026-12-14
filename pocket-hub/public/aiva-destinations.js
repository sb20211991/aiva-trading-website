/* Aiva destinations: every country, every city and town in the world (about 139,000 places of 1,000+ people), and
   the holiday islands, coasts, regions and resorts travellers ask for (Tenerife, Algarve, Costa del Sol, Bali,
   Zanzibar, Sidari…), searched on the device from the first letter typed. Accents, capitals, hyphens and apostrophes
   do not matter ("sao paulo" finds São Paulo, "sharm el sheikh" finds Sharm el-Sheikh), and many places also answer
   to their names in other languages and scripts (Lisboa, Londres, Wien, Brasil, أربيل, هەولێر, 伦敦).

   Data, built by scripts/build-destinations.mjs from GeoNames (CC BY 4.0) and i18n-iso-countries (MIT):
   - destinations/world.txt: countries, holiday areas, cities of 100,000+ people, capitals and resorts, with names
     in other languages. Fetched once, when someone starts typing a destination (about 150 KB compressed).
   - destinations/towns-<n>.txt: every other town, in alphabetical slices (about 40 KB compressed each); only the
     slice holding what is being typed is fetched, from the second letter on.
   Both are then kept by the browser and the app's offline cache. Villages that are in neither are looked up online
   by the caller (/api/travel/destinations).

   Shared by the browser (dynamic import from aiva-holidays.js) and Node (the build script and test/holiday-test.mjs),
   so nothing here touches the page. */

export const DATA_VERSION = 1;

/* One spelling for matching: lower case, no accents or Arabic diacritics, Arabic/Persian/Kurdish letter variants
   folded together, apostrophes dropped, every other punctuation mark turned into a space. */
export function destText(s) {
  return String(s ?? '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/gu, '')
    .replace(/['’ʼ`´]/gu, '')
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o').replace(/[đð]/g, 'd')
    .replace(/þ/g, 'th').replace(/ł/g, 'l').replace(/ı/g, 'i')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/* Towns files are alphabetical slices of town spellings; world.txt lists where each slice starts. The slices that
   can hold names starting with `key` run from the one `key` sorts into to the one its last possible name sorts into. */
export function townSlices(key, starts) {
  if (!key || !starts?.length) return [];
  const find = k => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= k) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const a = find(key), b = find(key + '\uffff');
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/* Flag from a two-letter country code (regional indicator symbols); a globe when there is no single country. */
export function flagOf(cc) {
  const c = String(cc || '').toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '🌍';
}

const KIND_PLACE = 0, KIND_COUNTRY = 1, KIND_AREA = 2;

/* Destination files: a header line, then tab-separated records in blocks:
     #regions    one region name per line (line number = region id, in base 36, used by places)
     #countries  code, rank, name, keys
     #areas      name, code, parent label, rank, kind, keys
     #towns      (one line, after a tab) where each towns slice starts, separated by "|"
     #places     name, code, region id, rank, keys
   "Keys" are other spellings already in destText form, separated by "|". A record's own key is its name in
   destText form; when that is not simply the lower-case name it comes first in keys, after "=".
   A towns file has only #places; pass the world index as `base` so its region ids and country names resolve. */
export function parseDestinations(text, base = null) {
  const lines = String(text || '').split('\n');
  if (!/^AIVA-DESTINATIONS\t/.test(lines[0] || '')) throw new Error('Not an Aiva destinations file');
  const regions = base ? base.regions : [], countries = base ? base.countries : new Map();
  const names = [], keys = [], cc = [], area = [], label = [], rank = [], kind = [], altKeys = [], altOwner = [];
  let block = '', placesStart = -1, towns = base ? base.towns : [];
  const keysOf = (i, field, name) => {
    let own = name.toLowerCase();
    if (field) {
      const list = field.split('|');
      if (list[0].startsWith('=')) own = list.shift().slice(1);
      for (const k of list) if (k) { altKeys.push(k); altOwner.push(i); }
    }
    keys[i] = own;
  };
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n];
    if (!line) continue;
    if (line.startsWith('#towns\t')) { towns = line.slice(7).split('|'); continue; }
    if (line[0] === '#') { block = line.slice(1).trim(); if (block === 'places' && placesStart < 0) placesStart = names.length; continue; }
    if (block === 'regions') { regions.push(line); continue; }
    const f = line.split('\t'), i = names.length;
    if (block === 'countries') {
      countries.set(f[0], f[2]);
      names.push(f[2]); cc.push(f[0]); area.push(''); label.push('Country'); rank.push(Number(f[1]) || 0); kind.push(KIND_COUNTRY);
      keysOf(i, f[3], f[2]);
    } else if (block === 'areas') {
      names.push(f[0]); cc.push(f[1]); area.push(f[2] || ''); label.push(f[4] || 'Area'); rank.push(Number(f[3]) || 0); kind.push(KIND_AREA);
      keysOf(i, f[5], f[0]);
    } else if (block === 'places') {
      names.push(f[0]); cc.push(f[1]); area.push(f[2] ? regions[parseInt(f[2], 36)] || '' : ''); label.push(''); rank.push(Number(f[3]) || 0);
      kind.push(KIND_PLACE);
      keysOf(i, f[4], f[0]);
    }
  }
  return {
    version: Number((lines[0] || '').split('\t')[1]) || 0, regions, countries, towns, names, keys, cc, area, label,
    rank: Uint8Array.from(rank), kind: Uint8Array.from(kind), altKeys, altOwner: Int32Array.from(altOwner),
    size: names.length, placesStart: placesStart < 0 ? names.length : placesStart
  };
}

/* Match quality, before the place's own rank (0-99: size, capital, holiday popularity) is added. A whole-name match
   beats the start of a name, which beats the start of a later word ("janeiro" → Rio de Janeiro), which beats a match
   inside a word. Close tiers let a famous place come before an obscure one: "york" lists York, then New York. */
const EXACT = 230, ALT_EXACT = 220, PREFIX = 200, WORD = 180, ALT_PREFIX = 170, ALT_WORD = 150, INSIDE = 60;

function quality(key, q, exact, prefix, word, inside) {
  if (key.startsWith(q)) return key.length === q.length ? exact : prefix;
  if (q.length > 1 && key.includes(' ' + q)) return word;
  if (inside && q.length > 3 && key.includes(q)) return inside;
  return 0;
}

function scan(index, q, out) {
  const best = new Map();
  const take = (i, s) => { if (s > (best.get(i) || 0)) best.set(i, s); };
  const { keys, rank, altKeys, altOwner, size, placesStart } = index;
  if (q.length === 1) {
    /* One letter: names starting with it. Places are stored best ranked first, so the first few dozen are enough. */
    for (let i = 0, found = 0; i < size && found < 40; i++) {
      if (keys[i].startsWith(q)) { take(i, (keys[i].length === 1 ? EXACT : PREFIX) + rank[i]); if (i >= placesStart) found++; }
    }
    for (let j = 0; j < altKeys.length; j++) if (altKeys[j].startsWith(q)) take(altOwner[j], ALT_PREFIX + rank[altOwner[j]]);
  } else {
    for (let i = 0; i < size; i++) { const s = quality(keys[i], q, EXACT, PREFIX, WORD, INSIDE); if (s) take(i, s + rank[i]); }
    for (let j = 0; j < altKeys.length; j++) {
      const s = quality(altKeys[j], q, ALT_EXACT, ALT_PREFIX, ALT_WORD, 0);
      if (s) take(altOwner[j], s + rank[altOwner[j]]);
    }
  }
  for (const [i, s] of best) out.push([s, index, i]);
}

/* Up to `limit` destinations for what was typed, best first, from one index or several (the world list and any
   towns files loaded). Each result: { name, cc, country, area, label, kind: 'country'|'area'|'place', flag, sub, value }.
   `sub` describes it under its name ("Rio de Janeiro, Brazil"); `value` is what goes in the search box. */
export function searchDestinations(indexes, query, { limit = 8 } = {}) {
  const list = (Array.isArray(indexes) ? indexes : [indexes]).filter(Boolean);
  const q = destText(query).slice(0, 80);
  if (!list.length || !q) return [];
  const found = [];
  for (const index of list) scan(index, q, found);
  found.sort((a, b) => b[0] - a[0] || a[1].names[a[2]].length - b[1].names[b[2]].length);
  const out = [], seen = new Set();
  for (const [, index, i] of found) {
    const r = describe(index, i);
    const id = `${r.kind}|${destText(r.name)}|${r.cc}|${destText(r.area)}`;
    if (seen.has(id)) continue;
    seen.add(id); out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

const STATE_COUNTRIES = new Set(['US', 'CA', 'AU']);
export function describe(index, i) {
  const name = index.names[i], cc = index.cc[i], k = index.kind[i];
  const country = k === KIND_COUNTRY ? name : index.countries.get(cc) || '';
  const area = index.area[i] && destText(index.area[i]) !== destText(name) ? index.area[i] : '';
  if (k === KIND_COUNTRY) return { name, cc, country, area: '', label: 'Country', kind: 'country', flag: flagOf(cc), sub: 'Country', value: name };
  if (k === KIND_AREA) {
    return { name, cc, country, area, label: index.label[i], kind: 'area', flag: flagOf(cc),
      sub: [index.label[i], [area, country].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
      value: [name, country].filter(Boolean).join(', ') };
  }
  return { name, cc, country, area, label: '', kind: 'place', flag: flagOf(cc), sub: [area, country].filter(Boolean).join(', '),
    value: [name, STATE_COUNTRIES.has(cc) ? area : '', country].filter(Boolean).join(', ') };
}

/* Browser: fetch and parse each file once, on first use. A failure is not kept, so the next keystroke tries again. */
const fileUrl = name => new URL(`./destinations/${name}?v=${DATA_VERSION}`, import.meta.url);
let world = null;
const slices = new Map();
export function loadDestinations(fetcher = (...a) => fetch(...a)) {
  if (!world) {
    world = fetcher(fileUrl('world.txt'), { credentials: 'same-origin' })
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.text(); })
      .then(text => parseDestinations(text))
      .catch(err => { world = null; throw err; });
  }
  return world;
}
/* The towns slices for what was typed (an array of indexes for searchDestinations), or none while it is still too
   short to narrow down to `max` slices (one letter usually spans several). */
export function loadTowns(query, fetcher = (...a) => fetch(...a), { max = 2 } = {}) {
  const key = destText(query);
  if (!key) return Promise.resolve([]);
  return loadDestinations(fetcher).then(base => {
    const wanted = townSlices(key, base.towns);
    if (!wanted.length || wanted.length > max) return [];
    return Promise.all(wanted.map(n => {
      if (!slices.has(n)) {
        slices.set(n, fetcher(fileUrl(`towns-${n}.txt`), { credentials: 'same-origin' })
          .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.text(); })
          .then(text => parseDestinations(text, base))
          .catch(err => { slices.delete(n); throw err; }));
      }
      return slices.get(n);
    }));
  });
}
