/* Aiva Flights cancellation: LiteAPI refund quote (GET .../cancellations) then cancel (POST .../cancellations).
   Only the booking device (cancel token from the book reply) with the booking email can cancel. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { onRequestPost: fb, flightCancelToken, shapeCancelQuote } = await import('../functions/api/travel/flight-book.js');
const req = (b) => new Request('https://app.aivatrading.uk/api/travel/flight-book', { method: 'POST', body: JSON.stringify(b), headers: { Origin: 'https://app.aivatrading.uk', 'content-type': 'application/json' } });
const calls = [];
const up = (...replies) => async (url, init = {}) => { calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null }); const [reply, status = 200] = replies.shift() || [{}]; return new Response(JSON.stringify(reply), { status }); };
const sb = { LITEAPI_KEY: 'sand_x' };

// The book reply carries the device cancel token and the ticket data.
let r = await fb({ request: req({ action: 'book', prebookId: 'PB1234', transactionId: 'tr_2222' }), env: sb },
  up([{ data: { booking: { bookingId: 'BK77', status: 'CONFIRMED', pnr: 'QQ1234', ticketData: { confirmationId: 'TK-1', ticketedAt: '2026-12-05T10:00:00Z' }, journey: { pricing: { display: { total: 202.5, currency: 'GBP' } } } } } }], [{ data: [] }]));
let d = await r.json();
assert.equal(r.status, 200);
const token = await flightCancelToken('BK77', sb);
assert.equal(d.cancelToken, token); assert.deepEqual([d.ticketId, d.ticketedAt], ['TK-1', '2026-12-05T10:00:00Z']);
assert.notEqual(token, await flightCancelToken('BK78', sb));

const owner = [{ data: { bookingId: 'BK77', status: 'CONFIRMED', contact: { email: 'ada@example.com' } } }];
const ask = (action, extra = {}) => req({ action, bookingId: 'BK77', email: 'ada@example.com', token, ...extra });
assert.equal((await fb({ request: ask('cancelQuote', { token: 'forged' }), env: sb }, up())).status, 403, 'needs the device token');
assert.equal((await fb({ request: ask('cancelQuote', { email: 'eve@example.com' }), env: sb }, up(owner))).status, 404, 'needs the booking email');
assert.equal((await fb({ request: ask('cancelQuote', { email: '' }), env: sb }, up())).status, 400);

calls.length = 0;
r = await fb({ request: ask('cancelQuote'), env: sb }, up(owner, [{ data: [{ confidence: 'confirmed', isRefundable: true, isVoidable: false,
  refund: { display: { amount: 150, currency: 'GBP' } }, penalty: { display: { amount: 52.5, currency: 'GBP' } },
  penalties: [{ type: 'cancellation_fee', description: 'Airline cancellation fee', pricing: { display: { amount: 52.5 } } }], tickets: [{ ticketNumber: '125-1234567890', status: 'OPEN' }] }] }]));
d = await r.json();
assert.equal(calls[1].url, 'https://api.liteapi.travel/v3.0/flights/bookings/BK77/cancellations'); assert.equal(calls[1].method, 'GET');
assert.deepEqual([d.refundable, d.voidable, d.refund, d.penalty, d.currency, d.confidence, d.tickets[0].number], [true, false, 150, 52.5, 'GBP', 'confirmed', '125-1234567890']);
assert.deepEqual(shapeCancelQuote({ isRefundable: false }), { confidence: 'unknown', refundable: false, voidable: null, refund: null, penalty: null, currency: '', penalties: [], tickets: [] });

calls.length = 0;
r = await fb({ request: ask('cancel'), env: sb }, up(owner, [{ data: { bookingId: 'BK77', status: 'CANCELLED_WITH_CHARGES', cancellation_fee: 52.5, refund_amount: 150, currency: 'GBP', destination: 'original_payment' } }]));
d = await r.json();
assert.equal(calls[1].method, 'POST'); assert.equal(calls[1].body, null); assert.match(calls[1].url, /\/flights\/bookings\/BK77\/cancellations$/);
assert.deepEqual([d.status, d.refund, d.fee, d.destination, d.pending], ['CANCELLED_WITH_CHARGES', 150, 52.5, 'original_payment', false]);
r = await fb({ request: ask('cancel'), env: sb }, up(owner, [{ data: { bookingId: 'BK77', status: 'CONFIRMED', cancellation_fee: 0, refund_amount: 0, currency: 'GBP' } }, 202]));
d = await r.json(); assert.deepEqual([d.status, d.pending], ['CANCEL_PENDING', true]);
r = await fb({ request: ask('cancel'), env: sb }, up([{ data: { bookingId: 'BK77', status: 'CANCELLED', contact: { email: 'ada@example.com' } } }]));
d = await r.json(); assert.equal(d.already, true);
r = await fb({ request: ask('cancel'), env: sb }, up(owner, [{ error: { description: 'Ticket already used' } }, 409]));
assert.equal(r.status, 409); assert.equal((await r.json()).error, 'Ticket already used');
assert.equal((await fb({ request: ask('cancel'), env: { LITEAPI_KEY: 'prod_x' } }, up())).status, 403, 'live cancel needs FLIGHT_BOOKING_LIVE');

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.match(app, /action:'cancelQuote'/); assert.match(app, /action:'cancel',/); assert.match(app, /data-fcancel=/); assert.match(app, /data-fbooking=/);
console.log('FLIGHT CANCELLATION CHECKS PASSED');
