/* Aiva Train and Aiva Tram checks. Upstream rail calls and the distributor gateway are mocked, so this runs
   offline as part of the deploy and proves the app never invents a fare, station or departure. */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const pub = (f) => new URL('../public/' + f, import.meta.url);
const url = (p) => 'https://app.aivatrading.uk' + p;
const reply = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const router = (table) => async (u) => {
  for (const [needle, body] of table) if (String(u).includes(needle)) return new Response(JSON.stringify(body));
  throw Object.assign(new Error('unexpected upstream ' + u), { status: 599 });
};

const STOP_A = { type: 'STOP', name: 'London St. Pancras Int.', id: 'stop-lon', lat: 51.5308, lon: -0.1238, country: 'GB', tz: 'Europe/London', modes: ['HIGHSPEED_RAIL', 'SUBURBAN', 'BUS'] };
const STOP_B = { type: 'STOP', name: 'St Pancras Way', id: 'stop-way', lat: 51.5417, lon: -0.1371, country: 'GB', modes: ['BUS'] };

const leg = (mode, over = {}) => ({
  mode, duration: 6900, realTime: true, routeShortName: mode === 'TRAM' ? 'Purple Line' : 'EST 9116',
  agencyName: mode === 'TRAM' ? 'Metrolink' : 'Eurostar', headsign: mode === 'TRAM' ? 'Altrincham' : 'Paris Nord',
  intermediateStops: [{ name: 'Lille Europe' }], startTime: '2026-12-02T08:05:00Z', endTime: '2026-12-02T10:02:00Z',
  from: { name: 'London St. Pancras Int.', tz: 'Europe/London', departure: '2026-12-02T08:05:00Z', track: '9' },
  to: { name: 'Paris Nord', tz: 'Europe/Paris', arrival: '2026-12-02T11:02:00Z', track: '4' }, ...over
});
const walk = (from, to) => ({ mode: 'WALK', duration: 300, distance: 240, startTime: '2026-12-02T08:00:00Z', endTime: '2026-12-02T08:05:00Z',
  from: { name: from, tz: 'Europe/London', departure: '2026-12-02T08:00:00Z' }, to: { name: to, tz: 'Europe/London', arrival: '2026-12-02T08:05:00Z' } });
const itin = (id, mode) => ({ id, duration: 7500, startTime: '2026-12-02T08:00:00Z', endTime: '2026-12-02T10:05:00Z', transfers: 0, legs: [walk('START', 'London St. Pancras Int.'), leg(mode), walk('Paris Nord', 'END')] });

// Multilingual city search, non-destructive spelling suggestions and explicit stations.
{
  const { trainPlaces, trainPoint } = await import('../public/aiva-rail-places.js');
  const exact = q => trainPlaces(q).exact;
  for (const q of ['Paris', 'PARÍS', 'París, Francia', 'Parigi', 'Parijs', 'Paryż', 'باريس', 'پاریس', '巴黎', 'パリ']) {
    assert.equal(exact(q).name, 'Paris', q);
    assert.equal(exact(q).country, 'FR');
    assert.equal(trainPlaces(q).local[0].kind, 'city');
  }
  for (const q of ['London', 'Londres', 'Londres, Reino Unido', 'Londra', 'لندن', 'لەندەن', '伦敦']) {
    assert.equal(exact(q).name, 'London', q);
    assert.equal(exact(q).country, 'GB');
  }
  assert.equal(exact('Munchen').name, 'Munich');
  assert.equal(exact('Bruxelles').name, 'Brussels');
  assert.equal(exact('Roma').name, 'Rome');
  for (const [q, name] of [['Pairs', 'Paris'], ['Pariss', 'Paris'], ['Londn', 'London'], ['Manchestr', 'Manchester']]) {
    assert.ok(!exact(q));
    assert.ok(trainPlaces(q).local.some(s => s.correction && s.name === name), q);
  }
  for (const q of ['Paris, Texas', 'London, Ontario', 'Hilton London Metropole', 'Roma Termini',
    'München Hbf', 'Victoria', 'Newport, England', 'London, Wales', 'Glasgow, England', 'Belfast, Scotland']) {
    assert.ok(!exact(q));
    assert.equal(trainPlaces(q).query, q);
  }
  assert.equal(exact('London Victoria').country, 'GB');
  for (const name of ['Victoria', 'Euston', 'Paddington', 'Waterloo']) {
    for (const suffix of ['', ' Station', ' railway station', ' Train Station']) {
      const match = trainPlaces(name + suffix);
      assert.equal(match.local[0].name, 'London ' + name);
      assert.equal(match.query, name + suffix);
      assert.ok(!match.exact);
    }
  }
  assert.equal(exact('Londres, Inglaterra').name, 'London');
  assert.equal(exact('Newport, Wales').name, 'Newport');
  assert.equal(exact('Edinburgh, Scotland').name, 'Edinburgh');
  assert.equal(exact('Belfast, Northern Ireland').name, 'Belfast');
  const london = exact('Londres'), paris = exact('París'), station = exact('Gare de Lyon');
  assert.equal(trainPoint(london, paris).name, 'London St Pancras International');
  assert.equal(trainPoint(paris, london).name, 'Paris Gare du Nord');
  assert.equal(trainPoint(paris, exact('Lyon')).name, 'Paris Gare de Lyon');
  assert.equal(trainPoint(station, london), station);
  assert.equal(exact('Londres St Pancras').name, 'London St Pancras International');
  assert.equal(trainPoint(london, exact('Roma')), london);
  const { findStations } = await import('../functions/_lib/rail.js');
  const stops = await findStations({ q: 'Londres', mode: 'train', fetcher: u => {
    assert.equal(new URL(u).searchParams.get('text'), 'London');
    return reply([STOP_A, { ...STOP_A, name: 'London', country: 'CA' }])();
  } });
  assert.deepEqual(stops.map(s => s.name), [STOP_A.name]);
  const unicode = await findStations({ q: 'النجف', mode: 'train', fetcher: reply([
    { ...STOP_A, name: 'النجف الجديدة' }, { ...STOP_A, name: 'النجف', modes: ['RAIL'] }
  ]) });
  assert.equal(unicode[0].name, 'النجف');
}

// ---- Stations: names, address fallback, nearby detection and the train/tram filter.
{
  const { onRequestGet: stations } = await import('../functions/api/rail/stations.js');
  let d = await (await stations({ request: new Request(url('/api/rail/stations?q=st%20pancras&mode=train')) }, reply([STOP_A, STOP_B]))).json();
  assert.equal(d.stations.length, 1); assert.equal(d.stations[0].name, 'London St. Pancras Int.');
  assert.deepEqual(d.stations[0].modes, ['train', 'bus']); assert.equal(d.stations[0].country, 'GB');

  // A tram section must not offer a bus stop.
  d = await (await stations({ request: new Request(url('/api/rail/stations?q=piccadilly&mode=tram')) }, reply([{ ...STOP_A, modes: ['TRAM'] }, STOP_B]))).json();
  assert.deepEqual(d.stations.map((s) => s.name), ['London St. Pancras Int.']);
  assert.deepEqual(d.stations[0].modes, ['tram']);

  // No stop matches: hotels and addresses come back as places so the journey can start at the door.
  const place = { type: 'ADDRESS', name: 'Hilton London Metropole', id: 'addr-1', lat: 51.5165, lon: -0.1703, country: 'GB' };
  const fetchPlaces = async (u) => {
    if (String(u).includes('type=STOP')) return new Response(JSON.stringify([]));
    return new Response(JSON.stringify([place]));
  };
  d = await (await stations({ request: new Request(url('/api/rail/stations?q=Hilton%20London%20Metropole&mode=train')) }, fetchPlaces)).json();
  assert.deepEqual(d.stations, []); assert.equal(d.places[0].kind, 'address'); assert.equal(d.places[0].name, 'Hilton London Metropole');

  // Nearby stations: distance-ordered, one entry per station, mode-filtered.
  const near = [
    { stopId: 'p1', parentId: 'p', name: 'Piccadilly (Manchester Metrolink)', lat: 53.4774, lon: -2.2309, modes: ['TRAM'] },
    { stopId: 'p2', parentId: 'p', name: 'Piccadilly (Manchester Metrolink)', lat: 53.4775, lon: -2.231, modes: ['TRAM'] },
    { stopId: 'b1', parentId: 'b', name: 'Piccadilly Gardens bus stop', lat: 53.4808, lon: -2.236, modes: ['BUS'] },
    { stopId: 't1', parentId: 't', name: 'Manchester Piccadilly rail', lat: 53.4774, lon: -2.2309, modes: ['RAIL'] }
  ];
  d = await (await stations({ request: new Request(url('/api/rail/stations?lat=53.4774&lon=-2.2309&mode=tram&radius=2000')) }, reply(near))).json();
  assert.deepEqual(d.stations.map((s) => s.id), ['p1']); assert.equal(d.stations[0].distance, 0);
  assert.equal((await stations({ request: new Request(url('/api/rail/stations')) }, reply([]))).status, 400);
  assert.equal((await stations({ request: new Request(url('/api/rail/stations?q=Paris')) }, async () => { throw new Error('down'); })).status, 503);
}

// ---- Search: train and tram journeys from the open feeds, plus the honest no-distributor state.
{
  const { onRequestGet: search } = await import('../functions/api/rail/search.js');
  const place = (id, name, lat, lon, modes = ['TRAM']) => ({ stopId: id, name, lat, lon, modes });
  const plan = (its) => ({ itineraries: its, direct: [] });
  const table = [['/plan?', plan([itin('a', 'HIGHSPEED_RAIL'), itin('b', 'BUS')])], ['/map/stops', [place('s1', 'London St Pancras', 51.53, -0.12, ['RAIL'])]]];
  let d = await (await search({ request: new Request(url('/api/rail/search?from=51.5308,-0.1238&to=48.8809,2.3553&mode=train&time=2026-12-02T08:00:00Z&pax=2')), env: {} }, router(table))).json();
  assert.equal(d.mode, 'train'); assert.equal(d.itineraries.length, 1); assert.equal(d.itineraries[0].legs[1].line, 'EST 9116');
  assert.equal(d.live, true); assert.equal(d.sales.available, false); assert.match(d.sales.reason, /distributor/);
  assert.deepEqual(d.sales.fares, []); assert.equal(d.stations.from.length, 1); assert.match(d.source, /Transitous/);
  assert.equal(d.note, '');

  // Tram search keeps only tram itineraries.
  d = await (await search({ request: new Request(url('/api/rail/search?from=53.4774,-2.2309&to=53.3874,-2.3477&mode=tram&time=2026-12-02T09:00:00Z')), env: {} }, router([['/plan?', plan([itin('t', 'TRAM'), itin('r', 'REGIONAL_RAIL')])], ['/map/stops', [place('m1', 'Piccadilly (Manchester Metrolink)', 53.4774, -2.2309)]]]))).json();
  assert.equal(d.mode, 'tram'); assert.deepEqual(d.itineraries.map((i) => i.id), ['t']); assert.equal(d.itineraries[0].legs[1].operator, 'Metrolink');
  assert.equal(d.sales.available, false);

  // Combined tram & metro (urban) search keeps both tram and metro itineraries, and drops bus/rail.
  d = await (await search({ request: new Request(url('/api/rail/search?from=48.2082,16.3738&to=48.185,16.312&mode=urban&time=2026-12-02T09:00:00Z')), env: {} }, router([['/plan?', plan([itin('t', 'TRAM'), itin('u', 'SUBWAY'), itin('b', 'BUS')])], ['/map/stops', [place('v1', 'Stephansplatz', 48.2082, 16.3738, ['SUBWAY', 'TRAM'])]]]))).json();
  assert.equal(d.mode, 'urban'); assert.deepEqual(d.itineraries.map((i) => i.id), ['t', 'u']); assert.equal(d.sales.available, false);

  // Nothing found: an empty list with the feed-horizon note, never an invented journey.
  d = await (await search({ request: new Request(url('/api/rail/search?from=51.5308,-0.1238&to=48.8809,2.3553&time=2026-12-02T08:00:00Z')), env: {} }, router([['/plan?', plan([])], ['/map/stops', []]]))).json();
  assert.deepEqual(d.itineraries, []); assert.match(d.note, /Nothing is estimated/);

  assert.equal((await search({ request: new Request(url('/api/rail/search?from=51.5,-0.1&to=51.5,-0.1')) })).status, 400);
  assert.equal((await search({ request: new Request(url('/api/rail/search?from=bad&to=48.9,2.4')) })).status, 400);
  const down = await search({ request: new Request(url('/api/rail/search?from=51.5,-0.1&to=48.9,2.4')) }, async () => { throw new Error('down'); });
  assert.equal(down.status, 503); assert.match((await down.json()).error, /temporarily unavailable/);

  // With an authorised distributor connected, real quotes are passed through and shown cheapest first.
  const env = { RAIL_SALES_GATEWAY_URL: 'https://rail.example', RAIL_SALES_GATEWAY_KEY: 'secret' };
  const fares = { fares: [
    { itineraryId: 'a', quoteId: 'q1', amount: 86.5, currency: 'GBP', description: 'Standard', refundable: false, payment: { provider: 'card', sessionId: 'sess_1', sdkUrl: 'https://pay.example/sdk.js', methods: ['card', 'apple_pay', 'google_pay', 'crypto'] } },
    { itineraryId: 'zzz', quoteId: 'q2', amount: 12, currency: 'GBP' },
    { itineraryId: 'a', quoteId: 'q3', amount: 'free', currency: 'GBP' }
  ] };
  d = await (await search({ request: new Request(url('/api/rail/search?from=51.5308,-0.1238&to=48.8809,2.3553&time=2026-12-02T08:00:00Z')), env }, router([...table, ['rail.example/fares', fares]]))).json();
  assert.equal(d.sales.available, true); assert.equal(d.sales.fares.length, 1);
  assert.deepEqual([d.sales.fares[0].amount, d.sales.fares[0].currency, d.sales.fares[0].payment.sessionId], [86.5, 'GBP', 'sess_1']);
  // The checkout advertises exactly the methods the session can take: an unknown one is dropped, never shown.
  assert.deepEqual(d.sales.fares[0].payment.methods, ['card', 'apple_pay', 'google_pay']);
}

// ---- Live departure board.
{
  const { onRequestGet: board } = await import('../functions/api/rail/departures.js');
  const rows = { stopTimes: [
    { mode: 'TRAM', routeShortName: 'Blue Line', headsign: 'Ashton-under-Lyne', agencyName: 'Metrolink', realTime: true, cancelled: false,
      place: { name: 'Piccadilly', tz: 'Europe/London', scheduledDeparture: '2026-12-02T09:00:00Z', departure: '2026-12-02T09:03:00Z', track: 'P1' } },
    { mode: 'TRAM', routeShortName: 'Yellow Line', headsign: 'Eccles', agencyName: 'Metrolink', realTime: false, tripCancelled: true,
      place: { name: 'Piccadilly', tz: 'Europe/London', scheduledDeparture: '2026-12-02T09:06:00Z', departure: '2026-12-02T09:06:00Z' } },
    { mode: 'BUS', routeShortName: '192', headsign: 'Stockport', place: { scheduledDeparture: '2026-12-02T09:01:00Z', departure: '2026-12-02T09:01:00Z' } }
  ], place: { name: 'Piccadilly (Manchester Metrolink)', tz: 'Europe/London' } };
  const d = await (await board({ request: new Request(url('/api/rail/departures?stopId=gb-dft-bods_940GZZMAPIC&mode=tram&n=5')) }, reply(rows))).json();
  assert.deepEqual(d.departures.map((x) => x.line), ['Blue Line', 'Yellow Line']);
  assert.equal(d.departures[0].delay, 3); assert.equal(d.departures[0].platform, 'P1'); assert.equal(d.departures[0].mode, 'tram');
  assert.equal(d.departures[1].cancelled, true); assert.equal(d.live, true); assert.equal(d.stop.name, 'Piccadilly (Manchester Metrolink)');
  assert.equal((await board({ request: new Request(url('/api/rail/departures?stopId=..')) })).status, 400);
  const down = await board({ request: new Request(url('/api/rail/departures?stopId=gb-123')) }, async () => { throw new Error('down'); });
  assert.equal(down.status, 503);
}

// ---- Ticket sales: refused without a distributor, complete with one.
{
  const { onRequestPost: order } = await import('../functions/api/rail/order.js');
  const req = (body, origin = 'https://app.aivatrading.uk') => new Request(url('/api/rail/order'), { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'content-type': 'application/json' } });
  let r = await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok', passengers: [{ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }] }), env: {} });
  let d = await r.json();
  assert.equal(r.status, 503); assert.match(d.error, /nothing was sold or charged/i); assert.equal(d.restriction.available, false);
  assert.ok(d.restriction.distributors.some((x) => /Trainline/.test(x.name)));

  const env = { RAIL_SALES_GATEWAY_URL: 'https://rail.example', RAIL_SALES_GATEWAY_KEY: 'k' };
  assert.equal((await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok' }, 'https://evil.example'), env }, reply({}))).status, 403);
  assert.equal((await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok', passengers: [{ firstName: 'Ada', lastName: '', email: 'ada@example.com' }] }), env }, reply({}))).status, 400);
  assert.equal((await order({ request: req({ action: 'order', quoteId: 'q1', passengers: [] }), env }, reply({}))).status, 400);

  let sent = null;
  const gateway = async (u, init) => { sent = { url: String(u), body: JSON.parse(init.body), key: init.headers['X-API-Key'] }; return new Response(JSON.stringify({ orderId: 'ord_1', pnr: 'PNR9X', status: 'CONFIRMED', operator: 'Eurostar', from: 'London St Pancras', to: 'Paris Nord', depart: '2026-12-02T09:01:00Z', arrive: '2026-12-02T12:20:00Z', fare: { amount: 86.5, currency: 'GBP' }, ticket: { barcode: 'BC-123' } })); };
  r = await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok_1', passengers: [{ firstName: ' Ada ', lastName: 'Lovelace', email: 'ada@example.com' }] }), env }, gateway);
  d = await r.json();
  assert.equal(r.status, 200); assert.equal(sent.url, 'https://rail.example/orders'); assert.equal(sent.key, 'k');
  assert.deepEqual([d.orderId, d.pnr, d.status, d.operator], ['ord_1', 'PNR9X', 'CONFIRMED', 'Eurostar']);
  assert.deepEqual(d.ticket, { barcode: 'BC-123', qrPayload: 'BC-123' }); assert.equal(d.fare.amount, 86.5);

  const pending = await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok',
    passengers: [{ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }] }), env }, reply({ orderId: 'ord_pending' }));
  const pendingOrder = await pending.json();
  assert.equal(pendingOrder.status, 'UNKNOWN');
  assert.equal(pendingOrder.ticket.qrPayload, '');

  const failing = await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok', passengers: [{ firstName: 'A', lastName: 'B', email: 'a@b.co' }] }), env },
    async () => new Response(JSON.stringify({ error: { message: 'Fare expired' } }), { status: 409 }));
  assert.equal(failing.status, 409); assert.match((await failing.json()).error, /Fare expired/);

  const { quoteFares } = await import('../functions/_lib/rail-sales.js');
  const bad = await quoteFares(env, { mode: 'train', from: 'a', to: 'b', depart: '2026-12-02T08:00:00Z', passengers: 2, itineraries: ['a'] },
    async () => new Response(JSON.stringify({ fares: [{ itineraryId: 'a', amount: -1, currency: 'GBP' }, { itineraryId: 'a', amount: 10, currency: 'pounds' }] })));
  assert.deepEqual(bad, []);
}

// ---- Refunds: only from the buying device (refund token) with the ticket email, and only after the
//      traveller has seen the distributor's quote. Nothing is cancelled or invented without a distributor.
{
  const { onRequestPost: order } = await import('../functions/api/rail/order.js');
  const { refundToken, shapeRefundQuote, shapeRefund, sameToken } = await import('../functions/_lib/ticket-refunds.js');
  const req = (body, origin = 'https://app.aivatrading.uk') => new Request(url('/api/rail/order'), { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'content-type': 'application/json' } });
  const env = { RAIL_SALES_GATEWAY_URL: 'https://rail.example', RAIL_SALES_GATEWAY_KEY: 'k' };

  // The order reply carries the refund token, signed over the order reference with the gateway secret.
  const issued = await (await order({ request: req({ action: 'order', quoteId: 'q1', paymentToken: 'tok', passengers: [{ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }] }), env },
    reply({ orderId: 'ord_1', status: 'CONFIRMED', ticket: { barcode: 'BC' } }))).json();
  const token = await refundToken('rail', 'ord_1', 'k');
  assert.equal(issued.refundToken, token); assert.equal(token.length, 64);
  assert.notEqual(token, await refundToken('rail', 'ord_2', 'k'));
  assert.notEqual(token, await refundToken('rail', 'ord_1', 'another key'));
  assert.equal(sameToken(token, token), true); assert.equal(sameToken(token.slice(1) + '0', token), false); assert.equal(sameToken(undefined, token), false);

  const ask = (action, extra = {}) => req({ action, orderId: 'ord_1', email: 'ada@example.com', token, ...extra });
  let r = await order({ request: ask('refundQuote'), env: {} });
  assert.equal(r.status, 503); assert.match((await r.json()).error, /Nothing was changed/);

  // Another device, another order, a bad email or a foreign page: refused before the distributor is called.
  let calls = 0;
  const never = async () => { calls++; return new Response('{}'); };
  assert.equal((await order({ request: ask('refundQuote', { token: 'forged' }), env }, never)).status, 403);
  assert.equal((await order({ request: ask('refundQuote', { token: undefined }), env }, never)).status, 403);
  assert.equal((await order({ request: ask('refund', { orderId: 'ord_2', quoteId: 'rq_1' }), env }, never)).status, 403, 'a token opens only its own order');
  assert.equal((await order({ request: ask('refundQuote', { email: 'not-an-email' }), env }, never)).status, 400);
  assert.equal((await order({ request: ask('refundQuote', { orderId: '' }), env }, never)).status, 400);
  assert.equal((await order({ request: req({ action: 'refundQuote', orderId: 'ord_1', email: 'ada@example.com', token }, 'https://evil.example'), env }, never)).status, 403);
  assert.equal((await order({ request: ask('refund'), env }, never)).status, 400, 'a refund needs the accepted quote');
  assert.equal(calls, 0);

  let sent = [];
  const gateway = (...replies) => async (u, init) => {
    sent.push({ url: String(u), body: JSON.parse(init.body), key: init.headers['X-API-Key'] });
    const [b, s = 200] = replies.shift();
    return new Response(JSON.stringify(b), { status: s });
  };
  // Quote: the distributor's figures, asked with the email on the ticket. Nothing is cancelled.
  r = await order({ request: ask('refundQuote'), env }, gateway([{ refundable: true, amount: 76.5, fee: 10, currency: 'gbp', quoteId: 'rq_1', conditions: 'Refundable until departure.', expires: '2026-12-02T08:00:00Z' }]));
  let d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(sent[0].url, 'https://rail.example/orders/ord_1/refund-quote'); assert.deepEqual(sent[0].body, { email: 'ada@example.com' }); assert.equal(sent[0].key, 'k');
  assert.deepEqual([d.refundable, d.amount, d.fee, d.currency, d.quoteId, d.orderId], [true, 76.5, 10, 'GBP', 'rq_1', 'ord_1']);

  // A "refundable" reply without the amount, the currency or the quote is never shown as money back.
  assert.equal(shapeRefundQuote({ refundable: true, amount: 10, currency: 'GBP' }).refundable, false);
  assert.equal(shapeRefundQuote({ refundable: true, currency: 'GBP', quoteId: 'x' }).unconfirmed, true);
  assert.equal(shapeRefundQuote({ refundable: true, amount: -5, currency: 'GBP', quoteId: 'x' }).refundable, false);
  assert.deepEqual([shapeRefundQuote({ refundable: false, amount: 50, currency: 'GBP', quoteId: 'x' }).amount, shapeRefundQuote({}).unconfirmed], [null, false]);

  // Refund: sent with the accepted quote; the distributor's outcome is passed through as it is.
  sent = [];
  r = await order({ request: ask('refund', { quoteId: 'rq_1' }), env }, gateway([{ status: 'refunded', amount: 76.5, currency: 'GBP', reference: 'RF-9', destination: 'original_payment' }]));
  d = await r.json();
  assert.equal(sent[0].url, 'https://rail.example/orders/ord_1/refunds'); assert.deepEqual(sent[0].body, { email: 'ada@example.com', quoteId: 'rq_1' });
  assert.deepEqual([d.status, d.amount, d.currency, d.reference, d.destination], ['REFUNDED', 76.5, 'GBP', 'RF-9', 'original_payment']);
  assert.equal(shapeRefund({ status: 'pending' }).status, 'REFUND_PENDING');
  assert.equal(shapeRefund({ status: 'DECLINED', reason: 'Ticket already used' }).reason, 'Ticket already used');
  assert.equal(shapeRefund({ status: 'DECLINED' }).status, 'REJECTED');
  assert.equal(shapeRefund({}).status, 'UNKNOWN');
  r = await order({ request: ask('refund', { quoteId: 'rq_1' }), env }, gateway([{ error: { message: 'Refund quote expired' } }, 409]));
  assert.equal(r.status, 409); assert.match((await r.json()).error, /Refund quote expired/);
  assert.equal((await order({ request: ask('refundQuote'), env }, gateway([{ error: 'down' }, 502]))).status, 503);
  // An order reference with special characters still reaches its own order, encoded.
  const odd = 'AB/12 ?x', oddToken = await refundToken('rail', odd, 'k');
  sent = [];
  await order({ request: ask('refundQuote', { orderId: odd, token: oddToken }), env }, gateway([{ refundable: false }]));
  assert.equal(sent[0].url, 'https://rail.example/orders/AB%2F12%20%3Fx/refund-quote');

  // The app asks for the quote first, cancels only on confirmation, and offers seller refund steps.
  const app = readFileSync(pub('aiva-rail.js'), 'utf8');
  assert.match(app, /action: 'refundQuote'/); assert.match(app, /action: 'refund',/);
  assert.match(app, /data-rail-refund-confirm/); assert.match(app, /Cancel or refund a \$\{noun\} ticket/);
  assert.match(app, /email: mail/);
}

// ---- The sections ship in the app shell, with no external link anywhere in the booking journey.
{
  const q = String.fromCharCode(34);
  const html = readFileSync(pub('index.html'), 'utf8');
  for (const id of ['asRailTrain', 'asRailTram', 'railTrainBody', 'railTramBody']) assert.ok(html.includes('id=' + q + id + q), id);
  assert.match(html, /Aiva Train/); assert.match(html, /Aiva Tram/);
  assert.ok(html.includes('data-rail-section=' + q + 'train' + q));
  assert.ok(html.includes('data-rail-section=' + q + 'tram' + q));
  assert.ok(html.includes('src=' + q + 'aiva-rail.js' + q));
  assert.ok(html.includes('src=' + q + 'vendor/qrcode.js' + q));
  const travel = html.slice(html.indexOf('<section id=' + q + 'travel' + q), html.indexOf('</section>', html.indexOf('<section id=' + q + 'travel' + q)));
  assert.ok(!travel.includes('href=' + q + 'http'), 'no external link in the travel section');
  assert.ok(!travel.includes('target=' + q + '_blank' + q));
  assert.ok(existsSync(pub('aiva-rail.js'))); assert.ok(existsSync(pub('vendor/qrcode.js')));
  const sw = readFileSync(pub('service-worker.js'), 'utf8');
  assert.ok(sw.includes('aiva-rail.js')); assert.ok(sw.includes('vendor/qrcode.js'));
}

// ---- The vendored QR generator still produces a scannable matrix for a ticket payload.
{
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(pub('vendor/qrcode.js'), 'utf8'), ctx);
  const qr = ctx.qrcode(0, 'M');
  qr.addData('AIVA|PNR9X|London St Pancras-Paris Nord|2026-12-02T09:01Z');
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
  assert.match(svg, /^<svg/); assert.match(svg, /<path/); assert.ok(svg.length > 500);
  assert.equal(qr.getModuleCount() >= 21, true);
}
console.log('AIVA TRAIN AND TRAM CHECKS PASSED');
