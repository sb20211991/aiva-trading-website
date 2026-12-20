#!/usr/bin/env node
/* Aiva Tap to Pay checks (no network, no real money): /api/tap-config and /api/tap-check against a mocked Square
   production API, and the page's Square Point of Sale links (iPhone and Android) and result reader. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tap = await import('../functions/_lib/tap-to-pay.js');

const APP = 'sq0idp-AivaTestApplication01';
const calls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  calls.push(url);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  assert.ok(url.startsWith('https://connect.squareup.com/'), 'Tap to Pay talks only to Square production: ' + url);
  assert.match(init.headers.Authorization, /^Bearer live-token-/);
  if (url.endsWith('/oauth2/token/status')) { assert.equal(init.method, 'POST'); return json({ client_id: APP, merchant_id: 'MERCHANT1', scopes: [] }); }
  const m = url.match(/\/v2\/orders\/([\w-]+)$/);
  if (m && m[1] === 'ORDERPAID001') return json({ order: { id: 'ORDERPAID001', state: 'COMPLETED', total_money: { amount: 1500, currency: 'GBP' }, tenders: [{ id: 'T1', type: 'CARD' }], closed_at: '2026-12-20T14:00:00Z' } });
  if (m && m[1] === 'ORDEROPEN001') return json({ order: { id: 'ORDEROPEN001', state: 'OPEN', total_money: { amount: 900, currency: 'GBP' }, tenders: [] } });
  return json({ errors: [{ code: 'NOT_FOUND' }] }, 404);
};

const live = { SQUARE_ENVIRONMENT: 'production', SQUARE_PRODUCTION_ACCESS_TOKEN: 'live-token-abcdefghij', SQUARE_PRODUCTION_LOCATION_ID: 'LOC1' };
const get = (p, env) => (p.startsWith('/api/tap-config') ? tap.handleTapConfig : tap.handleTapCheck)(new Request('https://aivatrading.uk' + p), env);

/* /api/tap-config */
let r = await get('/api/tap-config', live);
let d = await r.json();
assert.equal(r.status, 200);
assert.deepEqual(d, { ready: true, applicationId: APP, callbackUrl: 'https://aivatrading.uk/merchant-tools/tap', currency: 'GBP', minPence: 100, maxPence: 1000000 });
const before = calls.length;
await get('/api/tap-config', live);
assert.equal(calls.length, before, 'application ID is cached');
d = await (await get('/api/tap-config', { SQUARE_ENVIRONMENT: 'sandbox', SQUARE_ACCESS_TOKEN: 'sandbox-x', SQUARE_LOCATION_ID: 'L' })).json();
assert.equal(d.ready, false, 'no Tap to Pay without the production Square account (the Point of Sale API has no Sandbox)');
assert.equal(d.applicationId, null);
d = await (await get('/api/tap-config', { SQUARE_APPLICATION_ID: 'sq0idp-OwnerSetApplication9' })).json();
assert.equal(d.applicationId, 'sq0idp-OwnerSetApplication9', 'SQUARE_APPLICATION_ID wins when set');
assert.equal((await tap.handleTapConfig(new Request('https://aivatrading.uk/api/tap-config', { method: 'POST' }), live)).status, 405);

/* /api/tap-check */
d = await (await get('/api/tap-check?id=ORDERPAID001', live)).json();
assert.deepEqual(d, { found: true, paid: true, amountPence: 1500, currency: 'GBP', at: '2026-12-20T14:00:00Z' });
d = await (await get('/api/tap-check?id=ORDEROPEN001', live)).json();
assert.equal(d.found, true); assert.equal(d.paid, false, 'an open sale is not paid');
r = await get('/api/tap-check?id=ORDERMISSING', live);
assert.equal(r.status, 404); assert.equal((await r.json()).found, false);
assert.equal((await get('/api/tap-check?id=bad%20id', live)).status, 400);
assert.equal((await get('/api/tap-check?id=ORDERPAID001', {})).status, 503, 'needs Square');

/* The page script: Square Point of Sale links and the result reader. */
const ctx = { window: {}, document: { readyState: 'complete', querySelector: () => null, addEventListener() {} }, navigator: {}, URLSearchParams, console };
vm.createContext(ctx);
vm.runInContext(readFileSync(path.join(root, 'assets/aiva-tap.js'), 'utf8'), ctx);
const T = ctx.window.AivaTap;
const cfg = { applicationId: APP, callbackUrl: 'https://aivatrading.uk/merchant-tools/tap', currency: 'GBP' };

const ios = T.iosUrl(cfg, 1500, 'Aiva Tap to Pay · Haircut', 'aivatap-1');
assert.ok(ios.startsWith('square-commerce-v1://payment/create?data='));
const data = JSON.parse(decodeURIComponent(ios.split('data=')[1]));
assert.deepEqual(JSON.parse(JSON.stringify(data)), {
  amount_money: { amount: '1500', currency_code: 'GBP' }, callback_url: 'https://aivatrading.uk/merchant-tools/tap', client_id: APP, version: '1.3',
  notes: 'Aiva Tap to Pay · Haircut', state: 'aivatap-1', options: { supported_tender_types: ['CREDIT_CARD'], auto_return: true, skip_receipt: true }
});

const android = T.androidUrl(cfg, 1500, 'Haircut; £15 = paid', 'aivatap-2');
assert.ok(android.startsWith('intent:#Intent;action=com.squareup.pos.action.CHARGE;package=com.squareup;'));
assert.ok(android.endsWith(';end'));
const extras = Object.fromEntries(android.slice('intent:#Intent;'.length, -';end'.length).split(';').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))]; }));
assert.equal(extras['S.com.squareup.pos.WEB_CALLBACK_URI'], 'https://aivatrading.uk/merchant-tools/tap');
assert.equal(extras['S.com.squareup.pos.CLIENT_ID'], APP);
assert.equal(extras['S.com.squareup.pos.API_VERSION'], 'v2.0');
assert.equal(extras['i.com.squareup.pos.TOTAL_AMOUNT'], '1500');
assert.equal(extras['S.com.squareup.pos.CURRENCY_CODE'], 'GBP');
assert.equal(extras['S.com.squareup.pos.TENDER_TYPES'], 'com.squareup.pos.TENDER_CARD');
assert.equal(extras['S.com.squareup.pos.NOTE'], 'Haircut; £15 = paid', 'a note cannot break the intent');
assert.equal(extras['S.com.squareup.pos.REQUEST_METADATA'], 'aivatap-2');
assert.equal(extras['l.com.squareup.pos.AUTO_RETURN_TIMEOUT_MS'], '3200');

const pick = (o) => o && JSON.parse(JSON.stringify(o));
assert.deepEqual(pick(T.parseCallback('?data=' + encodeURIComponent(JSON.stringify({ status: 'ok', transaction_id: 'ORDERPAID001', client_transaction_id: 'C1', state: 'aivatap-1' })))),
  { platform: 'ios', ok: true, transactionId: 'ORDERPAID001', clientTransactionId: 'C1', state: 'aivatap-1', code: '' });
assert.equal(T.parseCallback('?data=' + encodeURIComponent(JSON.stringify({ status: 'error', error_code: 'payment_canceled', state: 's' }))).code, 'payment_canceled');
assert.equal(T.parseCallback('?data=%7Bbroken').code, 'data_invalid');
const a = pick(T.parseCallback('?com.squareup.pos.SERVER_TRANSACTION_ID=ORDERPAID001&com.squareup.pos.CLIENT_TRANSACTION_ID=C2&com.squareup.pos.REQUEST_METADATA=aivatap-2'));
assert.equal(a.platform, 'android'); assert.equal(a.ok, true); assert.equal(a.transactionId, 'ORDERPAID001'); assert.equal(a.state, 'aivatap-2');
const e = T.parseCallback('?com.squareup.pos.ERROR_CODE=TRANSACTION_CANCELED&com.squareup.pos.REQUEST_METADATA=x');
assert.equal(e.ok, false); assert.equal(e.code, 'TRANSACTION_CANCELED');
assert.equal(T.parseCallback(''), null);
assert.equal(T.parseCallback('?utm=1'), null);
assert.match(T.explain('UNAUTHORIZED_CLIENT_ID'), /step 3/);

assert.equal(T.parsePence('15'), 1500);
assert.equal(T.parsePence('£15.5'), 1550);
assert.equal(T.parsePence('1,250.00'), 125000);
assert.ok(Number.isNaN(T.parsePence('15.555')));
assert.ok(Number.isNaN(T.parsePence('abc')));
assert.equal(T.platform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), 'ios');
assert.equal(T.platform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios', 'iPad reports as a Mac with touch');
assert.equal(T.platform('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5), 'android');
assert.equal(T.platform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), 'other');

/* The page itself: an unlisted merchant tool (no public assistant over the till). */
const html = readFileSync(path.join(root, 'merchant-tools/tap.html'), 'utf8');
assert.match(html, /noindex/);
assert.match(html, /\.\.\/assets\/aiva-tap\.js\?v=/);
assert.match(html, /https:\/\/aivatrading\.uk\/merchant-tools\/tap/);
assert.doesNotMatch(html, /aiva-ai\.js/);
console.log('AIVA TAP TO PAY CHECKS PASSED');
