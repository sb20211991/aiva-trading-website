/* Aiva Holidays: package holidays worldwide, cheapest to luxury. The card is always on the page; sellers open their
   own public holiday search, and only links from an approved affiliate programme are served as tracked ("Ad") links.
   Offline: nothing is contacted. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, onRequest, packagesUrl, affiliateUrl, SELLERS } from '../functions/api/travel/holiday-options.js';

const get = async (env) => (await onRequestGet({ env })).json();

// Not configured: no tracked links, so every seller opens its ordinary public search with no "Ad" label.
assert.deepEqual(await get({}), { affiliate: '', seller: '', links: {} });
assert.deepEqual(await get(undefined), { affiliate: '', seller: '', links: {} });

// A tracked Trip.com link is served unchanged, with Trip.com named as the seller.
const tracked = 'https://uk.trip.com/packages/?Allianceid=1234567&SID=7654321&trip_sub1=aiva';
assert.deepEqual(await get({ TRIPCOM_PACKAGES_AFFILIATE_URL: tracked }),
  { affiliate: tracked, seller: 'Trip.com', links: { tripcom: tracked } });
assert.equal(packagesUrl('https://www.trip.com/'), 'https://www.trip.com/');
assert.equal(packagesUrl('  https://trip.com/packages/  '), 'https://trip.com/packages/');

// Every seller has its own optional variable, and each link must lead to that seller's own site.
const jet2 = 'https://www.jet2holidays.com/?utm_source=aiva';
const awinTui = 'https://www.awin1.com/cread.php?awinmid=1234&awinaffid=98765&ued=https%3A%2F%2Fwww.tui.co.uk%2F';
const awinKuoni = 'https://www.awin1.com/cread.php?awinmid=4321&awinaffid=98765';
assert.deepEqual((await get({
  JET2HOLIDAYS_AFFILIATE_URL: jet2, TUI_HOLIDAYS_AFFILIATE_URL: awinTui, KUONI_HOLIDAYS_AFFILIATE_URL: awinKuoni,
  EXPEDIA_HOLIDAYS_AFFILIATE_URL: 'https://www.tui.co.uk/', BA_HOLIDAYS_AFFILIATE_URL: 'https://www.britishairways.com/login'
})).links, { jet2, tui: awinTui, kuoni: awinKuoni });
assert.deepEqual(Object.keys(SELLERS).sort(), ['ba', 'easyjet', 'expedia', 'jet2', 'kuoni', 'lastminute', 'tripcom', 'tui']);

// Awin links need numeric programme and publisher ids, and a destination (if given) on the seller's site.
const tui = SELLERS.tui.host;
for (const bad of [
  'https://www.awin1.com/cread.php?awinmid=1234', 'https://www.awin1.com/cread.php?awinmid=x&awinaffid=1',
  'https://www.awin1.com/cread.php?awinmid=1&awinaffid=2&ued=https%3A%2F%2Fevil.example%2F',
  'https://www.awin1.com/cread.php?awinmid=1&awinaffid=2&ued=http%3A%2F%2Fwww.tui.co.uk%2F',
  'https://www.awin1.com/other.php?awinmid=1&awinaffid=2', 'https://awin1.com.example.net/cread.php?awinmid=1&awinaffid=2'
]) assert.equal(affiliateUrl(bad, tui), '', bad);
assert.equal(affiliateUrl('https://www.tui.co.uk/', 'not a pattern'), '');

// Everything else is refused: other hosts and look-alikes, http, ports, credentials, fragments, login or token links.
for (const bad of [
  'http://uk.trip.com/packages/', 'https://trip.com.example.net/', 'https://notrip.com/', 'https://uk.trip.com:8443/',
  'https://user:pw@uk.trip.com/', 'https://uk.trip.com/packages/#top', 'https://uk.trip.com/account/login',
  'https://uk.trip.com/?token=abc', 'https://uk.trip.com/?password=x', 'https://www.awin1.com/cread.php?awinmid=22405',
  'javascript:alert(1)', 'not a url', '', 'https://uk.trip.com/%E0%A4%A', 'https://uk.trip.com/' + 'a'.repeat(5000)
]) assert.equal(packagesUrl(bad), '', bad);
assert.equal(packagesUrl(42), '');

// Only GET is served.
assert.equal(onRequest().status, 405);

// The card is visible, once, with its script after the shared ticket helpers and in the offline app shell.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.match(html, /<div class="as-card rail-card" data-holidays="1" id="asHolidays">/);
assert.equal(html.split('id="asHolidays"').length - 1, 1);
assert.match(html, /<script src="aiva-tickets\.js" defer><\/script>[\s\S]*<script src="aiva-holidays\.js" defer><\/script>/);
assert.match(readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8'), /'\.\/aiva-holidays\.js'/);
// The dashboard opens it directly, and Aiva Search has a Holidays category that shows only this card.
assert.match(html, /data-go="travel" data-travel-start="holidays">🏝️ Holiday packages →<\/button>/);
const ui = readFileSync(new URL('../public/aiva-search-ui.js', import.meta.url), 'utf8');
assert.match(ui, /\['holidays', '🏝️', 'Holidays'\]/);
assert.match(ui, /#travel\[data-asu\]:not\(\[data-asu="holidays"\]\) #asHolidays\{display:none!important\}/);
assert.match(ui, /if \(el\.closest\('#asHolidays'\)\) return 'holidays';/);

// The card never shows a package price; only tracked links carry the ad disclosure and a sponsored link.
const script = readFileSync(new URL('../public/aiva-holidays.js', import.meta.url), 'utf8');
assert.match(script, /Ad · Aiva may earn a commission on your booking\./);
assert.match(script, /link\(paid \|\| target, label, !!paid\)/);
assert.doesNotMatch(script, /£|GBP|price:/);
// Budget tiers from cheapest to luxury, each with sellers that exist.
const tiers = [...script.matchAll(/(cheap|value|premium|luxury): \{ label: '[^']+', hint: '[^']+', sellers: \[([^\]]+)\]/g)];
assert.deepEqual(tiers.map(m => m[1]), ['cheap', 'value', 'premium', 'luxury']);
for (const [, , list] of tiers) for (const key of list.match(/[a-z0-9]+/g)) assert.ok(SELLERS[key], key);
// Public seller pages only, on each seller's own site; Expedia's package search link carries the trip.
for (const url of script.match(/https:\/\/[^'`\s)]+/g)) {
  const host = new URL(url.replace(/\$\{.*$/, '')).hostname;
  assert.ok(Object.values(SELLERS).some(s => s.host.test(host)), url);
}
assert.match(script, /https:\/\/www\.expedia\.co\.uk\/go\/package\/search\/FlightHotel\/\$\{t\.date\}\/\$\{addDays\(t\.date, t\.nights\)\}\/\?\$\{q\}/);
assert.match(script, /\['FromAirport', t\.from\], \['Destination', t\.dest\], \['NumRoom', '1'\], \['NumAdult', String\(t\.adults\)\],\s*\['NumChild', '0'\]/);
assert.match(script, /\['sort', 'PRICE_LOW_TO_HIGH'\]/);
assert.match(script, /id === 'cheap' \? ' checked' : ''/);

// ---- "Where to?": every country, holiday area, city and town in the world, suggested from the first letter.
{
  const { gzipSync } = await import('node:zlib');
  const { readdirSync } = await import('node:fs');
  const { destText, parseDestinations, searchDestinations, townSlices, loadTowns } = await import('../public/aiva-destinations.js');
  const dir = new URL('../public/destinations/', import.meta.url);
  const worldText = readFileSync(new URL('world.txt', dir), 'utf8');
  const world = parseDestinations(worldText);
  const files = async url => {
    try { return new Response(readFileSync(new URL(new URL(url).pathname.split('/').pop(), dir), 'utf8')); } catch { return new Response('', { status: 404 }); }
  };
  const find = async (q, limit = 8) => searchDestinations([world, ...(await loadTowns(q, files))], q, { limit });
  const first = async q => (await find(q))[0] || {};

  // GeoNames data, credited; sizes that suit a phone: the world list once, then one small slice per name typed.
  assert.match(worldText.split('\n')[0], /^AIVA-DESTINATIONS\t1\t\d{4}-\d{2}-\d{2}\tGeoNames \(CC BY 4\.0\)/);
  assert.ok(world.countries.size >= 240, 'countries');
  assert.ok(world.kind.filter(k => k === 2).length >= 250, 'holiday areas');
  assert.ok(world.size - world.placesStart >= 6000, 'world cities');
  assert.ok(gzipSync(worldText).length <= 220 * 1024, 'world.txt stays small');
  const slices = readdirSync(dir).filter(f => /^towns-\d+\.txt$/.test(f));
  assert.equal(slices.length, world.towns.length, 'one file per slice start');
  let towns = 0;
  for (const f of slices) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(gzipSync(text).length <= 50 * 1024, `${f} stays small`);
    towns += parseDestinations(text, world).size;
  }
  assert.ok(world.size - world.placesStart + towns >= 135000, 'every city and town of about 1,000+ people');

  // The traveller's own examples, with or without accents and capitals.
  for (const q of ['Rio de Janeiro', 'rio de janeiro', 'Rio', 'rio de j']) {
    const r = await first(q);
    assert.deepEqual([r.name, r.country, r.value], ['Rio de Janeiro', 'Brazil', 'Rio de Janeiro, Brazil'], q);
  }
  for (const q of ['Sao Paulo', 'São Paulo', 'sao paulo', 'SAO', 'Sao P']) {
    const r = await first(q);
    assert.deepEqual([r.name, r.country, r.value], ['São Paulo', 'Brazil', 'São Paulo, Brazil'], q);
  }
  // Any letter brings several places at once, best known first.
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') assert.ok((await find(letter)).length >= 5, letter);
  assert.ok(['Rome', 'Rio de Janeiro', 'Rhodes'].includes((await first('r')).name));
  // Countries: every one by its English name, and in other languages.
  for (const [cc, name] of world.countries) {
    const list = await find(name, 5);
    assert.ok(list.some(r => r.kind === 'country' && r.cc === cc), `${name} (${cc})`);
  }
  for (const [q, cc] of [['Brasil', 'BR'], ['Espagne', 'ES'], ['Türkiye', 'TR'], ['USA', 'US'], ['UK', 'GB'], ['Holland', 'NL'], ['تورکیا', 'TR']]) {
    const r = await first(q);
    assert.deepEqual([r.kind, r.cc], ['country', cc], q);
  }
  // Holiday islands, coasts, regions and resorts that are not towns.
  for (const [q, name, label] of [['Tenerife', 'Tenerife', 'Island'], ['Mallorca', 'Majorca', 'Island'], ['Algarve', 'Algarve', 'Region'],
    ['costa del', 'Costa del Sol', 'Coast'], ['Zakynthos', 'Zante', 'Island'], ['Sidari', 'Sidari', 'Resort'], ['Hersonissos', 'Hersonissos', 'Resort'],
    ['Los Cristianos', 'Los Cristianos', 'Resort'], ['Bali', 'Bali', 'Island'], ['Zanzibar', 'Zanzibar', 'Island'], ['Lake Garda', 'Lake Garda', 'Lake']]) {
    const r = await first(q);
    assert.deepEqual([r.name, r.kind, r.label], [name, 'area', label], q);
  }
  assert.equal((await first('Tenerife')).value, 'Tenerife, Spain');
  // Spelling: accents, hyphens, apostrophes, St/Saint, other languages and scripts.
  for (const [q, name] of [['sharm el sheikh', 'Sharm el-Sheikh'], ['oludeniz', 'Ölüdeniz'], ['kusadasi', 'Kuşadası'], ['Kardamena', 'Kardámaina'],
    ['st lucia', 'Saint Lucia'], ['Londres', 'London'], ['Lisboa', 'Lisbon'], ['Wien', 'Vienna'], ['هەولێر', 'Erbil'], ['Hawler', 'Erbil'],
    ['سلێمانی', 'Sulaymaniyah'], ['Slemani', 'Sulaymaniyah'], ['москва', 'Moscow'], ['伦敦', 'London'], ['NYC', 'New York City'], ['floripa', 'Florianópolis']]) {
    assert.equal((await first(q)).name, name, q);
  }
  // US, Canadian and Australian places carry their state, so the seller finds the right one.
  assert.equal((await first('Orlando')).value, 'Orlando, Florida, United States');
  assert.equal((await first('York')).value, 'York, United Kingdom');
  // Smaller towns come from their alphabetical slice, from the second letter on; one letter alone fetches none.
  assert.ok(townSlices('s', world.towns).length > 2);
  assert.deepEqual(await loadTowns('s', files), []);
  assert.equal(townSlices('sao paulo', world.towns).length, 1);
  assert.equal((await first('Arraial do Cabo')).name, 'Arraial do Cabo');
  // Every town in the slices can be found by its own name (a sample of names found once in their country).
  const sample = [];
  for (const f of slices) {
    const lines = readFileSync(new URL(f, dir), 'utf8').split('\n').slice(2).filter(Boolean);
    for (let i = 0; i < lines.length; i += 97) sample.push(lines[i].split('\t'));
  }
  let found = 0;
  for (const [name, cc] of sample) if ((await find(name)).some(r => r.name === name && r.cc === cc)) found++;
  assert.ok(sample.length > 1000 && found / sample.length > 0.97, `towns found by name: ${found}/${sample.length}`);
  if (process.env.VERBOSE) console.log(`towns found by name: ${found}/${sample.length}`);
  assert.equal(destText('  Ölüdeniz – Fethiye  '), 'oludeniz fethiye');
  assert.deepEqual(searchDestinations(world, '   '), []);
}

// ---- /api/travel/destinations: villages and resorts the world list does not have, from Photon (OpenStreetMap).
{
  const { onRequestGet: dests, onRequest: destsOther, allowed } = await import('../functions/api/travel/destinations.js');
  const feature = (name, key, value, extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [19.8, 39.8] },
    properties: { name, osm_key: key, osm_value: value, country: 'Greece', countrycode: 'GR', state: 'Ionian Islands', ...extra } });
  const calls = [];
  const photon = features => async (url, init) => {
    calls.push({ url: String(url), ua: init?.headers?.['User-Agent'] || '' });
    return new Response(JSON.stringify({ type: 'FeatureCollection', features }), { headers: { 'Content-Type': 'application/json' } });
  };
  const ask = (q, fetcher, ip = '203.0.113.9', asked = false) => dests({ request: new Request(`https://app.aivatrading.uk/api/travel/destinations?q=${encodeURIComponent(q)}${asked ? '&search=1' : ''}`,
    { headers: { 'CF-Connecting-IP': ip } }) }, fetcher, false);
  const res = await ask('Sidari', photon([
    feature('Sidari', 'place', 'village'), feature('Sidari Beach Hotel', 'tourism', 'hotel'), feature('Sidari', 'place', 'village'),
    feature('Canal d’Amour', 'natural', 'beach'), feature('Ereikoussa', 'place', 'island'), feature('Pizza Sidari', 'amenity', 'restaurant'),
    feature('Corfu', 'boundary', 'administrative', { state: 'Ionian Islands' }), feature('Greece', 'place', 'country')
  ]));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.results, [
    { name: 'Sidari', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Village' },
    { name: 'Canal d’Amour', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Beach' },
    { name: 'Ereikoussa', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Island' },
    { name: 'Corfu', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Region' },
    { name: 'Greece', area: 'Ionian Islands', country: '', cc: 'GR', kind: 'Country' }
  ]);
  assert.match(body.source, /OpenStreetMap/);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/photon\.komoot\.io\/api\/\?q=Sidari&limit=15&lang=en$/);
  assert.match(calls[0].ua, /^AivaPocketHub\/[\d.]+ \(\+https:\/\/app\.aivatrading\.uk; Aiva Holidays/);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=86400');
  // Too short, upstream down, too many requests, other methods. While typing, Nominatim is never asked.
  assert.equal((await ask('si', photon([]))).status, 400);
  assert.equal((await ask('  ', photon([]))).status, 400);
  const down = await ask('Kassiopi', async url => { calls.push({ url: String(url) }); return new Response('busy', { status: 502 }); });
  assert.equal(down.status, 503);
  assert.match((await down.json()).error, /not available right now/);
  assert.ok(calls.every(c => !/nominatim/.test(c.url)), 'no Nominatim while typing');
  // "Search all places" (search=1): Photon first; Nominatim only when Photon is down or finds nothing.
  const nominatim = [{ place_id: 1, category: 'place', type: 'village', name: 'Agios Gordios', display_name: 'Agios Gordios, Corfu, Ionian Islands, Greece',
    address: { village: 'Agios Gordios', county: 'Corfu Regional Unit', state: 'Ionian Islands', country: 'Greece', country_code: 'gr' } },
  { place_id: 2, category: 'tourism', type: 'hotel', name: 'Agios Gordios Hotel', address: { country_code: 'gr' } }];
  const both = (photonOk) => async (url, init) => {
    const u = String(url);
    calls.push({ url: u, ua: init?.headers?.['User-Agent'] || '' });
    if (u.startsWith('https://photon.komoot.io/')) return photonOk ? new Response(JSON.stringify({ features: [] })) : new Response('down', { status: 503 });
    return new Response(JSON.stringify(nominatim), { headers: { 'Content-Type': 'application/json' } });
  };
  for (const photonOk of [false, true]) {
    calls.length = 0;
    const r = await ask('Agios Gordios', both(photonOk), '203.0.113.20', true);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.deepEqual(b.results, [{ name: 'Agios Gordios', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Village' }]);
    assert.match(b.source, /^Nominatim · © OpenStreetMap contributors$/);
    assert.deepEqual(calls.map(c => new URL(c.url).hostname), ['photon.komoot.io', 'nominatim.openstreetmap.org']);
    assert.match(calls[1].url, /\/search\?q=Agios\+Gordios&format=jsonv2&addressdetails=1&limit=10&accept-language=en$/);
    assert.match(calls[1].ua, /Aiva Holidays/);
  }
  calls.length = 0;
  const viaPhoton = await (await ask('Sidari', photon([feature('Sidari', 'place', 'village')]), '203.0.113.21', true)).json();
  assert.equal(viaPhoton.results[0].name, 'Sidari');
  assert.deepEqual(calls.map(c => new URL(c.url).hostname), ['photon.komoot.io'], 'Nominatim only when Photon has nothing');
  for (let i = 0; i < 60; i++) assert.equal(allowed('198.51.100.7'), true);
  assert.equal(allowed('198.51.100.7'), false);
  assert.equal((await ask('Paleokastritsa', photon([]), '198.51.100.7')).status, 429);
  assert.equal(destsOther().status, 405);
}

// ---- The card uses the worldwide search, and keeps it in the offline app shell.
{
  const ui = readFileSync(new URL('../public/aiva-holidays.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /<datalist|list="holPlaces"/);
  assert.match(ui, /role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="holSugg"/);
  assert.match(ui, /import\('\.\/aiva-destinations\.js'\)/);
  assert.match(ui, /\/api\/travel\/destinations\?q=\$\{encodeURIComponent\(q\)\}\$\{asked \? '&search=1' : ''\}/);
  assert.match(ui, /Search all places for/);
  assert.match(ui, /Places: GeoNames · OpenStreetMap contributors/);
  assert.match(readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8'), /'\.\/aiva-destinations\.js'/);
}

console.log('holiday-test: ok');
