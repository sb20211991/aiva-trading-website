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

console.log('holiday-test: ok');
