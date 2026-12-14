/* Aiva Holidays: only an https Trip.com link copied from the affiliate portal is ever served, and the card ships
   hidden until one is configured. Offline: nothing is contacted. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, onRequest, packagesUrl } from '../functions/api/travel/holiday-options.js';

const get = async (env) => (await onRequestGet({ env })).json();

// Not configured: no link, so the Holidays card stays hidden.
assert.deepEqual(await get({}), { affiliate: '', seller: '' });
assert.deepEqual(await get(undefined), { affiliate: '', seller: '' });

// A tracked Trip.com link is served unchanged, with Trip.com named as the seller.
const tracked = 'https://uk.trip.com/packages/?Allianceid=1234567&SID=7654321&trip_sub1=aiva';
assert.deepEqual(await get({ TRIPCOM_PACKAGES_AFFILIATE_URL: tracked }), { affiliate: tracked, seller: 'Trip.com' });
assert.equal(packagesUrl('https://www.trip.com/'), 'https://www.trip.com/');
assert.equal(packagesUrl('  https://trip.com/packages/  '), 'https://trip.com/packages/');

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

// The card ships hidden, and its script is both on the page and in the offline app shell.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.match(html, /<div class="as-card rail-card" data-holidays="1" id="asHolidays" hidden>/);
assert.equal(html.split('id="asHolidays"').length - 1, 1);
assert.match(html, /<script src="aiva-tickets\.js" defer><\/script>[\s\S]*<script src="aiva-holidays\.js" defer><\/script>/);
assert.match(readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8'), /'\.\/aiva-holidays\.js'/);

// The card never shows a package price and always carries the ad disclosure and a sponsored link.
const script = readFileSync(new URL('../public/aiva-holidays.js', import.meta.url), 'utf8');
assert.match(script, /Ad · Aiva may earn a commission on your booking\./);
assert.match(script, /link\(url, 'Search holiday packages on Trip\.com', true\)/);
assert.doesNotMatch(script, /£|GBP|price:/);

console.log('holiday-test: ok');
