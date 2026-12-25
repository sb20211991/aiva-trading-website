/* Aiva Ferry sales gate. Offline: no distributor is contacted. */
import assert from 'node:assert/strict';
import { salesStatus, FERRY_DISTRIBUTORS, FERRY_REQUIRED_DATA } from '../functions/_lib/ferry-sales.js';

// No contract: unavailable, no price or payment is offered, and both official partner programmes are named.
{
  const s = salesStatus({});
  assert.equal(s.available, false);
  assert.deepEqual(s.paymentMethods, []);
  assert.deepEqual(s.distributors.map((d) => d.name), ['Ferryhopper', 'Direct Ferries Connect']);
}
// Half-configured or non-https gateways stay unavailable.
assert.equal(salesStatus({ FERRY_SALES_GATEWAY_URL: 'https://gw.example' }).available, false);
assert.equal(salesStatus({ FERRY_SALES_GATEWAY_URL: 'http://gw.example', FERRY_SALES_GATEWAY_KEY: 'k' }).available, false);
// Full contract configuration is available, with the distributor name taken from config.
{
  const s = salesStatus({ FERRY_SALES_GATEWAY_URL: 'https://gw.example', FERRY_SALES_GATEWAY_KEY: 'k', FERRY_SALES_PROVIDER: 'Ferryhopper' });
  assert.equal(s.available, true);
  assert.equal(s.provider, 'Ferryhopper');
}
assert.equal(FERRY_DISTRIBUTORS.length, 2);
assert.ok(FERRY_REQUIRED_DATA.includes('luggage and baggage allowance'));
assert.deepEqual(salesStatus({}).requiredData, FERRY_REQUIRED_DATA);
// A sailing date without a clock time plans from 08:00 local that day, not from now.
{
  const { onRequestGet } = await import('../functions/api/travel/transfers.js');
  const day = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), bodies = [];
  const f = async (url, init) => { if (String(url).includes('routes')) bodies.push(String(init?.body || '')); return new Response('{}', { status: 500 }); };
  await onRequestGet({ request: new Request(`https://app.aivatrading.uk/api/travel/transfers?from=51.0,1.3&to=50.95,1.85&day=${day}&tz=Europe/London`), env: { GOOGLE_MAPS_API_KEY: 'k' } }, f);
  const times = bodies.map((b) => (b.match(/"departureTime":"([^"]+)"/) || [])[1]).filter(Boolean);
  assert.ok(times.includes(`${day}T08:00:00.000Z`), times.join(','));
}

// Ferry search (ferry=1): a ferry-only search of the open feeds finds real crossings even when the mixed search prefers
// trains, slow detours are dropped, and a route the open feeds do not cover is "unknown" (null), never "no ferry".
{
  const { onRequestGet, ferryCrossings } = await import('../functions/api/travel/transfers.js');
  const day = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const leg = (mode, from, to, dep, arr, extra = {}) => ({ mode, from: { name: from, departure: dep, tz: 'Europe/Helsinki' }, to: { name: to, arrival: arr, tz: 'Europe/Helsinki' },
    startTime: dep, endTime: arr, duration: (Date.parse(arr) - Date.parse(dep)) / 1000, ...extra });
  const it = (dep, hours, via) => ({ duration: hours * 3600, startTime: dep, endTime: new Date(Date.parse(dep) + hours * 3600e3).toISOString(), transfers: via ? 1 : 0,
    legs: [leg('FERRY', 'Helsinki', via || 'Tallinn', dep, new Date(Date.parse(dep) + hours * 3600e3).toISOString(), { routeShortName: via ? 'Helsinki-Mariehamn' : 'Helsinki-Tallinn', agencyName: 'Tallink Grupp AS', headsign: 'Tallinn' })] });
  const plans = [];
  const f = async (url) => { url = String(url);
    if (url.includes('transitous') && url.includes('/plan')) { plans.push(url); const ferryOnly = /transitModes=FERRY(&|$)/.test(url);
      return Response.json({ itineraries: ferryOnly ? [it(`${day}T07:30:00Z`, 2), it(`${day}T10:30:00Z`, 2), it(`${day}T14:45:00Z`, 42, 'Mariehamn')] : [] }); }
    return new Response('{}', { status: 500 }); };
  const r = await (await onRequestGet({ request: new Request(`https://app.aivatrading.uk/api/travel/transfers?from=60.16,24.95&to=59.44,24.77&day=${day}&ferry=1`), env: {} }, f)).json();
  assert.equal(r.modes.ferry.available, true);
  assert.equal(r.modes.ferry.routes.length, 2, 'the 42-hour detour is dropped');
  assert.ok(r.modes.ferry.routes.every((x) => x.steps.some((s) => s.kind === 'ferry' && s.operator === 'Tallink Grupp AS')));
  assert.ok(plans.some((u) => /transitModes=FERRY(&|$)/.test(u)), 'a ferry-only search was made');
  // Without ferry=1 (airport transfers), no extra ferry search is made.
  plans.length = 0;
  await onRequestGet({ request: new Request(`https://app.aivatrading.uk/api/travel/transfers?from=60.16,24.95&to=59.44,24.77&day=${day}`), env: {} }, f);
  assert.ok(!plans.some((u) => /transitModes=FERRY(&|$)/.test(u)));
  // Not in the open feeds: unknown, not "no ferry".
  const none = async (url) => (String(url).includes('/plan') ? Response.json({ itineraries: [] }) : new Response('{}', { status: 500 }));
  const r2 = await (await onRequestGet({ request: new Request(`https://app.aivatrading.uk/api/travel/transfers?from=51.12,1.33&to=50.96,1.86&day=${day}&ferry=1`), env: {} }, none)).json();
  assert.equal(r2.modes.ferry.available, null); assert.deepEqual(r2.modes.ferry.routes, []);
  assert.deepEqual(await ferryCrossings({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, none), []);
}
console.log('FERRY SALES GATE CHECKS PASSED');

// Affiliate links are public destinations only. The reservation gateway remains private.
{
  const { onRequestGet } = await import('../functions/api/travel/ferry-options.js');
  const options = (url, widget) => onRequestGet({ env: {
    DIRECT_FERRIES_AFFILIATE_URL: url, DIRECT_FERRIES_WIDGET_URL: widget, FERRY_SALES_GATEWAY_KEY: 'private'
  } }).json();
  assert.deepEqual(await options(), { affiliate: '', widget: '' });
  const landing = 'https://www.directferries.co.uk/?ref=example', frame = 'https://www.directferries.com/widget?site=example';
  assert.deepEqual(await options(landing, frame), { affiliate: landing, widget: frame });
  for (const invalid of ['https://notdirectferries.com/', 'https://directferries.com.example.com/', 'javascript:alert(1)',
    'https://name:pw@directferries.com/', 'https://ww2.directferries.com/secure/affiliate/login.aspx',
    'https://directferries.com/?resetToken=private', 'https://directferries.com/?email=me%40example.org', 'http://directferries.co.uk/']) {
    assert.deepEqual(await options(invalid, invalid), { affiliate: '', widget: '' });
  }
}

// Day and cancellation filtering use the port clock, including crossings at midnight.
// A mixed bus + ferry price must not become a ferry fare.
{
  const { onRequestGet } = await import('../functions/api/travel/sailings.js');
  const day = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const midnight = Date.parse(day + 'T00:00:00Z');
  const at = hours => new Date(midnight + hours * 36e5).toISOString();
  const it = (n, cancelled = false) => ({
    startTime: at(n), endTime: at(n + 2), duration: 7200,
    legs: [{ mode: 'FERRY', duration: 7200, agencyName: 'Test operator', cancelled,
      from: { name: 'Tokyo', departure: at(n), tz: 'Asia/Tokyo' }, to: { name: 'Port', arrival: at(n + 2), tz: 'Asia/Tokyo' } }]
  });
  const step = (type, n) => ({ travelMode: 'TRANSIT', transitDetails: {
    transitLine: { vehicle: { type }, agencies: [{ name: 'Local ferry' }] },
    localizedValues: { departureTime: { timeZone: 'Asia/Tokyo' }, arrivalTime: { timeZone: 'Asia/Tokyo' } },
    stopDetails: { departureStop: { name: 'A' }, arrivalStop: { name: 'B' }, departureTime: at(n), arrivalTime: at(n + 1) }
  } });
  const route = steps => ({ duration: '3600s', legs: [{ steps }], travelAdvisory: { transitFare: { currencyCode: 'JPY', units: '600' } } });
  const mock = async url => String(url).includes('transitous')
    ? Response.json({ itineraries: [it(-8), it(-8), it(15), it(-10), it(3, true)] })
    : Response.json({ routes: [route([step('FERRY', 2)]), route([step('BUS', 7), step('FERRY', 8)])] });
  const request = new Request('https://app.aivatrading.uk/api/travel/sailings?from=35,139&to=36,140&tz=Asia%2FTokyo&day=' + day);
  const data = await (await onRequestGet({ request, env: { GOOGLE_MAPS_API_KEY: 'test' } }, mock)).json();
  assert.equal(data.routes.length, 2);
  assert.equal(data.routes[0].steps[0].departs, '01:00');
  assert.equal(data.routes[0].fare, null);
  assert.deepEqual(data.routes[1].fare, { currency: 'JPY', amount: 600 });
  assert.equal((await onRequestGet({ request: new Request(request.url.replace(day, '2030-02-30')) }, mock)).status, 400);
  assert.equal((await onRequestGet({ request }, async () => Response.json({ error: 'down' }))).status, 503);
}
// A typed New York terminal in summer. The approach begins the evening before the sailing.
{
  const { onRequestGet } = await import('../functions/api/travel/sailings.js');
  const day = (new Date().getUTCFullYear() + 1) + '-07-04';
  const request = new Request('https://app.aivatrading.uk/api/travel/sailings?from=40.7,-74&to=40.6,-74.1&cc=us&day=' + day);
  let start;
  const fetcher = async url => {
    start = new URL(url).searchParams.get('time');
    const stamp = time => day + 'T' + time + ':00Z';
    const leg = (mode, a, b) => ({ mode, startTime: stamp(a), endTime: stamp(b), duration: 900,
      from: { name: 'A', tz: 'America/New_York' }, to: { name: 'B', tz: 'America/New_York' } });
    return Response.json({ itineraries: [{ startTime: stamp('03:50'), endTime: stamp('04:20'), duration: 1800,
      legs: [leg('WALK', '03:50', '04:05'), leg('FERRY', '04:05', '04:20')] }] });
  };
  const data = await (await onRequestGet({ request }, fetcher)).json();
  assert.equal(start, day + 'T02:00:00Z');
  assert.equal(data.routes[0].steps[0].departs, '00:05');
  // A full response before midnight cannot crowd out tomorrow's results.
  const starts = [];
  const previous = async url => {
    const start = new URL(url).searchParams.get('time');
    starts.push(start);
    const stamp = start === day + 'T04:00:00Z' ? '04:30' : '03:30';
    const dep = day + 'T' + stamp + ':00Z', arr = day + 'T05:00:00Z';
    return Response.json({ itineraries: [{ startTime: dep, endTime: arr, duration: 1800,
      legs: [{ mode: 'FERRY', startTime: dep, endTime: arr, duration: 1800,
        from: { name: 'A', tz: 'America/New_York' }, to: { name: 'B', tz: 'America/New_York' } }] }] });
  };
  const later = await (await onRequestGet({ request }, previous)).json();
  assert.deepEqual(starts, [day + 'T02:00:00Z', day + 'T04:00:00Z']);
  assert.equal(later.routes.length, 1);
  assert.equal(later.routes[0].steps[0].departs, '00:30');
}
// The ferry section always shows how to cancel and get a refund: Direct Ferries took the payment, so the card
// opens Direct Ferries' own Manage booking. Aiva never claims to refund a booking it did not take payment for.
{
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/aiva-ferries.js', import.meta.url), 'utf8');
  assert.match(js, /id="ferryRefund"/);
  assert.match(js, />Request a refund</);
  assert.ok(js.includes("link(base + 'myaccount.htm', 'Manage booking & refund')"));
  assert.match(js, /starts with DFP/);
  assert.ok(!/fetch\([^)]*refund/i.test(js), 'the ferry refund card calls no API');
}
console.log('FERRY PARTNER AND SAILING TESTS PASSED');
