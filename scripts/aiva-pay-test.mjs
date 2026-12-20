#!/usr/bin/env node
/* Aiva Pay end-to-end tests with mocked Square (sandbox), Stripe (test), PayPal (sandbox) and BitPay (test) APIs
   and a real SQLite (D1-compatible) database. No network calls and no real money. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pay = await import(pathToFileURL(path.join(root, 'functions/_lib/aiva-pay.js')).href);
const commerce = await import(pathToFileURL(path.join(root, 'functions/_lib/commerce.js')).href);

function d1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) })
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => {
    db.exec('BEGIN');
    try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
}

const base = 'https://aivatrading.uk';
const ADMIN = 'merchant-admin-key-for-tests-0001';
const env = {
  ASSETS: { fetch: async () => new Response(readFileSync(path.join(root, 'data/aiva-products.json'), 'utf8')) },
  ORDERS_DB: d1(),
  SQUARE_ACCESS_TOKEN: 'sandbox-token', SQUARE_LOCATION_ID: 'LOC_TEST', SQUARE_ENVIRONMENT: 'sandbox',
  SQUARE_WEBHOOK_SIGNATURE_KEY: 'test-signature-key-123456', SQUARE_WEBHOOK_NOTIFICATION_URL: base + '/api/square-webhook',
  MERCHANT_ADMIN_KEY: ADMIN
};

let seq = 0;
const state = { squareOrders: {}, stripeSessions: {}, paypalOrders: {}, bitpay: {} };
const calls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  calls.push(url);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('https://connect.squareupsandbox.com/')) {
    if (url.endsWith('/v2/online-checkout/payment-links')) {
      const body = JSON.parse(init.body);
      assert.equal(body.order.metadata.channel, 'aiva-pay');
      assert.equal(body.checkout_options.ask_for_shipping_address, false);
      const id = 'SQORDER_' + (++seq).toString().padStart(6, '0');
      state.squareOrders[id] = { id, state: 'OPEN', metadata: body.order.metadata, total: body.order.line_items[0].base_price_money.amount };
      return json({ payment_link: { id: 'LINK' + seq, url: 'https://sandbox.square.link/u/' + id, order_id: id } });
    }
    const m = url.match(/\/v2\/orders\/(\w+)$/);
    if (m) return json({ order: state.squareOrders[m[1]] });
    return json({ errors: [{ code: 'NOT_FOUND' }] }, 404);
  }
  if (url.startsWith('https://api.stripe.com/')) {
    assert.match(init.headers.Authorization, /^Bearer sk_(test|live)_/);
    if (url.endsWith('/v1/account')) return json({ charges_enabled: true, payouts_enabled: true, country: 'GB',
      capabilities: { card_payments: 'active', alipay_payments: 'active', wechat_pay_payments: 'active', klarna_payments: 'pending', pay_by_bank_payments: 'active' } });
    if (url.includes('/v1/webhook_endpoints')) {
      if (init.method === 'POST') { const p = new URLSearchParams(init.body); assert.equal(p.get('url'), base + '/api/stripe-pay-webhook'); state.hooks = (state.hooks || 0) + 1; return json({ id: 'we_' + state.hooks, secret: 'whsec_live_' + state.hooks }); }
      if (init.method === 'DELETE') { state.deleted = (state.deleted || 0) + 1; return json({ deleted: true }); }
      return json({ data: state.hooks ? [{ id: 'we_' + state.hooks, url: base + '/api/stripe-pay-webhook' }] : [] });
    }
    if (url.endsWith('/v1/refunds')) { const p = new URLSearchParams(init.body); state.stripeRefunded = (state.stripeRefunded || 0) + Number(p.get('amount')); return json({ id: 're_' + (++seq), status: 'succeeded', charge: 'ch_live_1' }); }
    if (url.includes('/v1/charges/')) return json({ id: 'ch_live_1', amount_refunded: state.stripeRefunded });
    if (url.endsWith('/v1/checkout/sessions') && init.method === 'POST') {
      const p = new URLSearchParams(init.body);
      assert.equal(p.get('mode'), 'payment');
      assert.equal(p.get('line_items[0][price_data][currency]'), 'gbp');
      assert.equal(p.get('adaptive_pricing[enabled]'), 'false');
      const id = 'cs_test_' + (++seq);
      state.stripeSessions[id] = { id, amount_total: Number(p.get('line_items[0][price_data][unit_amount]')), currency: 'gbp', client_reference_id: p.get('client_reference_id'),
        metadata: { aiva_order_id: p.get('metadata[aiva_order_id]') }, payment_status: 'unpaid', payment_method_types: [p.get('payment_method_types[0]')],
        wechat: p.get('payment_method_options[wechat_pay][client]') };
      return json({ id, url: 'https://checkout.stripe.com/c/pay/' + id });
    }
    const m = url.match(/\/v1\/checkout\/sessions\/(\w+)$/);
    if (m) return json(state.stripeSessions[m[1]]);
  }
  if (url.startsWith('https://api-m.paypal.com/')) {
    if (url.endsWith('/v1/oauth2/token')) return json({ access_token: 'A21_LIVE' });
    if (url.endsWith('/v1/notifications/webhooks') && init.method === 'POST') return json({ id: 'WH-LIVE-1', url: base + '/api/paypal-webhook' }, 201);
    if (url.endsWith('/v1/notifications/webhooks')) return json({ webhooks: [] });
    const rf = url.match(/\/v2\/payments\/captures\/(\w+)\/refund$/);
    if (rf) return json({ id: 'RFLIVE' + (++seq), status: 'COMPLETED' }, 201);
  }
  if (url.startsWith('https://api-m.sandbox.paypal.com/')) {
    if (url.endsWith('/v1/oauth2/token')) return json({ access_token: 'A21_TEST' });
    if (url.endsWith('/v2/checkout/orders') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      const id = 'PPORDER' + String(++seq).padStart(6, '0');
      state.paypalOrders[id] = { id, unit: body.purchase_units[0] };
      return json({ id, status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=' + id }] });
    }
    const m = url.match(/\/v2\/checkout\/orders\/(\w+)\/capture$/);
    if (m) {
      const o = state.paypalOrders[m[1]];
      return json({ id: o.id, status: 'COMPLETED', payer: { email_address: 'buyer@example.com', name: { given_name: 'Test', surname: 'Buyer' } },
        purchase_units: [{ ...o.unit, payments: { captures: [{ id: 'CAP' + o.id, status: 'COMPLETED', amount: o.unit.amount }] } }] }, 201);
    }
    if (url.endsWith('/v1/notifications/verify-webhook-signature')) {
      return json({ verification_status: init.body.includes('"transmission_sig":"good"') ? 'SUCCESS' : 'FAILURE' });
    }
  }
  if (url.startsWith('https://test.bitpay.com/')) {
    if (url.endsWith('/invoices') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      assert.equal(body.currency, 'GBP');
      assert.deepEqual(body.paymentCurrencies, ['BTC', 'ETH', 'USDC']);
      const id = 'BPINV' + String(++seq).padStart(6, '0');
      state.bitpay[id] = { id, orderId: body.orderId, price: body.price, currency: 'GBP', status: 'new', url: 'https://test.bitpay.com/i/' + id };
      return json({ data: state.bitpay[id] });
    }
    const m = url.match(/\/invoices\/(\w+)\?token=/);
    if (m) return json({ data: state.bitpay[m[1]] });
    const r = url.match(/\/rates\/(\w+)\/GBP$/);
    if (r) return json({ data: { code: 'GBP', rate: { BTC: 70000, ETH: 2500, USDC: 0.79 }[r[1]] } });
  }
  throw Error('Unexpected network call: ' + url);
};

const call = async (handler, pathq, { method = 'GET', body, headers = {}, raw } = {}) => {
  const req = new Request(base + pathq, {
    method, headers: { ...(body || raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined), redirect: 'manual'
  });
  const res = await handler(req, env);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, location: res.headers.get('Location'), data: ct.includes('json') ? await res.json() : null };
};
const key = () => crypto.randomUUID();
const confirmFor = (body) => ({ confirmed: true, confirmedAmountPence: body.requestId && reqAmounts[body.requestId] ? reqAmounts[body.requestId] : body.amountPence, ...body });
const reqAmounts = {};
const checkout = (body) => call(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', body: confirmFor(body), headers: { Origin: base } });
const status = async (id) => (await call(pay.handlePayStatus, '/api/pay-status?id=' + id)).data;
const admin = { Authorization: 'Bearer ' + ADMIN };

/* 1. Only activated providers are offered. */
let methods = (await call(pay.handlePayMethods, '/api/pay-methods')).data;
assert.equal(methods.ready, true);
assert.deepEqual(methods.methods.map((m) => m.id), ['card'], 'Square only: cards (Visa/Mastercard/Amex) with Apple Pay / Google Pay');
assert.deepEqual(methods.wallets, ['apple_pay', 'google_pay']);
assert.equal((await checkout({ method: 'paypal', amountPence: 1000, key: key() })).status, 400, 'inactive method refused');

/* 2. Customer-entered amount through Square, double-click protection, verified webhook. */
assert.equal((await checkout({ method: 'card', amountPence: 50, key: key() })).status, 400, 'below minimum');
assert.equal((await checkout({ method: 'card', amountPence: 1000001, key: key() })).status, 400, 'above maximum');
assert.equal((await call(pay.handlePayMethods, '/api/pay-methods')).data.maxPence, 1000000, 'the original £10,000 card limit is unchanged');
assert.equal((await call(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', body: { method: 'card', amountPence: 1000, key: key() }, headers: { Origin: 'https://evil.example' } })).status, 403);
const k1 = key();
let r = await checkout({ method: 'card', amountPence: 2500, reference: 'INV-1001 <x>', key: k1 });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.url, /^https:\/\/sandbox\.square\.link\//);
const sqOrder = r.data.orderId;
const again = await checkout({ method: 'card', amountPence: 2500, reference: 'INV-1001', key: k1 });
assert.equal(again.data.orderId, sqOrder, 'same browser session reuses the same checkout');
assert.equal(again.data.reused, true);
assert.equal(Object.keys(state.squareOrders).length, 1, 'no duplicate provider checkout');
let s = await status(sqOrder);
assert.equal(s.status, 'pending');
assert.equal(s.reference, 'INV-1001 x');
const sqEvent = (type, payment, id) => JSON.stringify({ event_id: id, type, data: { object: { payment } } });
const sqSend = async (raw) => {
  const sig = await commerce.squareSignature(raw, env.SQUARE_WEBHOOK_SIGNATURE_KEY, env.SQUARE_WEBHOOK_NOTIFICATION_URL);
  return call(commerce.handleSquareWebhook, '/api/square-webhook', { method: 'POST', raw, headers: { 'x-square-hmacsha256-signature': sig } });
};
r = await sqSend(sqEvent('payment.updated', { id: 'PAY1', order_id: sqOrder, status: 'COMPLETED', amount_money: { amount: 2500, currency: 'GBP' }, buyer_email_address: 'a@example.com' }, 'evt-sq-1'));
assert.equal(r.data.paid, true);
s = await status(sqOrder);
assert.equal(s.status, 'paid');
assert.equal(s.amountPence, 2500);
const row = env.ORDERS_DB.raw.prepare('SELECT * FROM orders WHERE session_id=?').get(sqOrder);
assert.equal(row.review_reason, null, 'no stock review for a payment');
assert.equal(JSON.parse(row.line_items_json)[0].amountSource, 'customer_entered');
assert.ok(JSON.parse(row.line_items_json)[0].customerConfirmedAt > 0, 'confirmation recorded');
assert.equal(env.ORDERS_DB.raw.prepare("SELECT COUNT(*) n FROM inventory").get().n, 0, 'payments never touch stock');
r = await checkout({ method: 'card', amountPence: 2500, key: k1 });
assert.equal(r.status, 409, 'completed session cannot be paid twice');

/* 3. Merchant payment requests (invoice QR) with Stripe Alipay; signed webhook; single use. */
Object.assign(env, { AIVA_PAY_TEST_MODE: 'true', STRIPE_SECRET_KEY: 'sk_test_123', STRIPE_WEBHOOK_SECRET: 'whsec_test_secret', STRIPE_PAY_METHODS: 'card,apple_pay,google_pay,alipay,wechat_pay,klarna' });
methods = (await call(pay.handlePayMethods, '/api/pay-methods')).data;
assert.deepEqual(methods.methods.map((m) => m.id), ['card', 'alipay', 'wechat_pay', 'klarna']);
assert.equal((await call(pay.handleAdminPayRequests, '/api/admin-pay-requests')).status, 401);
r = await call(pay.handleAdminPayRequests, '/api/admin-pay-requests', { method: 'POST', headers: admin, body: { amountPence: 12000, reference: 'ORDER-77', description: 'Sample order', expiresInDays: 30 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
const reqId = r.data.request.id;
reqAmounts[reqId] = 12000;
assert.equal((await call(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', body: { method: 'card', requestId: reqId, key: key(), confirmed: true, confirmedAmountPence: 1 }, headers: { Origin: base } })).status, 422, 'confirmation must match the server amount, not a tampered one');
assert.equal((await call(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', body: { method: 'card', amountPence: 2500, key: key() }, headers: { Origin: base } })).status, 422, 'unconfirmed amount refused');
assert.match(reqId, /^AP[A-Z0-9]{10}$/);
assert.equal(r.data.url, base + '/pay?r=' + reqId);
const pub = (await call(pay.handlePayRequest, '/api/pay-request?id=' + reqId)).data;
assert.equal(pub.amountPence, 12000);
assert.equal(pub.status, 'open');
r = await checkout({ method: 'alipay', amountPence: 1, requestId: reqId, key: key() });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.url, /^https:\/\/checkout\.stripe\.com\//);
const stOrder = r.data.orderId;
const session = Object.values(state.stripeSessions).find((x) => x.metadata.aiva_order_id === stOrder);
assert.equal(session.amount_total, 12000, 'request amount wins over browser amount');
assert.deepEqual(session.payment_method_types, ['alipay']);
assert.equal(JSON.parse(env.ORDERS_DB.raw.prepare('SELECT line_items_json j FROM orders WHERE session_id=?').get(stOrder).j)[0].amountSource, 'payment_request');
r = await checkout({ method: 'wechat_pay', requestId: reqId, key: key() });
assert.equal(Object.values(state.stripeSessions).at(-1).wechat, 'web');
const stripeSend = async (event, secret = env.STRIPE_WEBHOOK_SECRET) => {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = await pay.stripeSignature(secret, t, raw);
  return call(pay.handleStripePayWebhook, '/api/stripe-pay-webhook', { method: 'POST', raw, headers: { 'Stripe-Signature': `t=${t},v1=${sig}` } });
};
assert.equal((await stripeSend({ id: 'evt_bad', type: 'checkout.session.completed', livemode: false, data: { object: {} } }, 'whsec_wrong')).status, 401, 'forged webhook refused');
const paidSession = { ...session, payment_status: 'paid', payment_intent: 'pi_test_1', customer_details: { email: 'b@example.com', name: 'Li Wei' } };
r = await stripeSend({ id: 'evt_1', type: 'checkout.session.completed', livemode: false, data: { object: paidSession } });
assert.equal(r.data.paid, true, JSON.stringify(r.data));
assert.equal((await stripeSend({ id: 'evt_1', type: 'checkout.session.completed', livemode: false, data: { object: paidSession } })).data.duplicate, true);
assert.equal((await status(stOrder)).status, 'paid');
assert.equal((await call(pay.handlePayRequest, '/api/pay-request?id=' + reqId)).data.status, 'paid', 'single-use request closed');
r = await checkout({ method: 'card', requestId: reqId, key: key() });
assert.equal(r.status, 409, 'paid request cannot be charged again');
/* The second (wechat) session for the same request must never be marked paid at a different amount. */
const wechat = Object.values(state.stripeSessions).at(-1);
r = await stripeSend({ id: 'evt_2', type: 'checkout.session.completed', livemode: false, data: { object: { ...wechat, amount_total: 100, payment_status: 'paid', payment_intent: 'pi_x' } } });
assert.equal(r.data.ignored, 'amount_mismatch');
r = await stripeSend({ id: 'evt_3', type: 'charge.refunded', livemode: false, data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', amount_refunded: 12000 } } });
assert.equal((await status(stOrder)).status, 'refunded');
r = await stripeSend({ id: 'evt_4', type: 'checkout.session.expired', livemode: false, data: { object: { ...wechat } } });
assert.equal((await status(wechat.metadata.aiva_order_id)).status, 'expired', 'unpaid session expires');
assert.equal((await stripeSend({ id: 'evt_5', type: 'checkout.session.completed', livemode: true, data: { object: paidSession } })).data.ignored, 'mode', 'live events ignored in test mode');

/* 4. PayPal: hosted approval, capture on return, webhook verification. */
Object.assign(env, { PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_WEBHOOK_ID: 'WH-1', PAYPAL_ENVIRONMENT: 'sandbox' });
r = await checkout({ method: 'paypal', amountPence: 4999, reference: 'PP-1', key: key() });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.url, /^https:\/\/www\.sandbox\.paypal\.com\//);
const ppOrder = r.data.orderId;
const ppId = Object.keys(state.paypalOrders).at(-1);
r = await call(pay.handlePaypalReturn, `/api/paypal-return?id=${ppOrder}&token=WRONG000000`);
assert.equal(r.location, base + '/pay', 'token must match the order');
assert.equal((await status(ppOrder)).status, 'pending');
r = await call(pay.handlePaypalReturn, `/api/paypal-return?id=${ppOrder}&token=${ppId}`);
assert.equal(r.location, `${base}/pay-receipt.html?id=${ppOrder}`);
assert.equal((await status(ppOrder)).status, 'paid');
const ppHook = (sig) => call(pay.handlePaypalWebhook, '/api/paypal-webhook', { method: 'POST', body: { id: 'WH-EVT-1', event_type: 'PAYMENT.CAPTURE.REFUNDED',
  resource: { id: 'RF1', status: 'COMPLETED', amount: { value: '10.00', currency_code: 'GBP' }, links: [{ rel: 'up', href: `https://api.paypal.com/v2/payments/captures/CAP${ppId}` }] } },
  headers: { 'paypal-transmission-sig': sig, 'paypal-transmission-id': 't', 'paypal-transmission-time': 't', 'paypal-cert-url': 'https://api.paypal.com/c', 'paypal-auth-algo': 'SHA256withRSA' } });
assert.equal((await ppHook('bad')).status, 401);
assert.equal((await ppHook('good')).status, 200);
s = await status(ppOrder);
assert.equal(s.status, 'paid');
assert.equal(s.refundedPence, 1000, 'partial PayPal refund recorded');

/* 5. Cryptocurrency through BitPay: quote, invoice, confirmations, expiry. */
Object.assign(env, { BITPAY_API_TOKEN: 'bp_test_token', BITPAY_ENVIRONMENT: 'test' });
methods = (await call(pay.handlePayMethods, '/api/pay-methods')).data;
assert.deepEqual(methods.cryptoCurrencies, ['BTC', 'ETH', 'USDC']);
const q = (await call(pay.handleCryptoQuote, '/api/pay-crypto-quote?amountPence=7000')).data;
assert.equal(q.quotes.find((x) => x.currency === 'BTC').amount, 0.001);
r = await checkout({ method: 'crypto', amountPence: 7000, reference: 'BTC-1', key: key() });
assert.equal(r.status, 200, JSON.stringify(r.data));
const bpOrder = r.data.orderId;
const inv = Object.values(state.bitpay).at(-1);
const ipn = () => call(pay.handleBitpayIpn, '/api/bitpay-ipn', { method: 'POST', body: { event: { code: 1003 }, data: { id: inv.id } } });
Object.assign(inv, { status: 'paid', transactionCurrency: 'BTC' });
await ipn();
s = await status(bpOrder);
assert.equal(s.status, 'confirming');
assert.equal(s.crypto, 'BTC');
Object.assign(inv, { status: 'confirmed' });
assert.equal((await ipn()).data.paid, true);
assert.equal((await status(bpOrder)).status, 'paid');
r = await checkout({ method: 'crypto', amountPence: 3000, key: key() });
const inv2 = Object.values(state.bitpay).at(-1);
Object.assign(inv2, { status: 'expired', exceptionStatus: 'paidPartial' });
await call(pay.handleBitpayIpn, '/api/bitpay-ipn', { method: 'POST', body: { id: inv2.id } });
assert.equal((await status(r.data.orderId)).status, 'expired');
assert.match(env.ORDERS_DB.raw.prepare('SELECT review_reason r FROM orders WHERE session_id=?').get(r.data.orderId).r, /underpaid/);

/* 6. Unified history: every provider in one admin list. */
const hist = (await call(commerce.handleAdminOrders, '/api/admin-orders?limit=200', { headers: admin })).data.orders;
assert.deepEqual([...new Set(hist.map((o) => o.provider))].sort(), ['bitpay', 'paypal', 'square', 'stripe']);
assert.ok(!JSON.stringify(hist).match(/\b4[0-9]{15}\b/), 'no card numbers stored');
/* 7. Live activation from the merchant dashboard: webhooks created through the provider APIs, only active capabilities offered. */
const live = { ASSETS: env.ASSETS, ORDERS_DB: d1(), MERCHANT_ADMIN_KEY: ADMIN, SQUARE_ACCESS_TOKEN: 'sandbox-token', SQUARE_LOCATION_ID: 'LOC_TEST', SQUARE_ENVIRONMENT: 'sandbox',
  SQUARE_WEBHOOK_SIGNATURE_KEY: 'test-signature-key-123456', SQUARE_WEBHOOK_NOTIFICATION_URL: base + '/api/square-webhook',
  STRIPE_LIVE_SECRET_KEY: 'sk_live_abc', PAYPAL_CLIENT_ID: 'live-id', PAYPAL_CLIENT_SECRET: 'live-secret' };
const callL = async (handler, pathq, opts = {}) => {
  const req = new Request(base + pathq, { method: opts.method || 'GET', headers: { ...(opts.body || opts.raw ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    body: opts.raw ?? (opts.body ? JSON.stringify(opts.body) : undefined) });
  const res = await handler(req, live, commerce.handleCreateRefund);
  return { status: res.status, data: await res.json() };
};
assert.deepEqual((await callL(pay.handlePayMethods, '/api/pay-methods')).data.methods.map((m) => m.id), ['card'], 'unapproved providers stay hidden');
let rep = (await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { headers: admin })).data;
assert.equal(rep.stripe.credentials, true);
assert.equal(rep.stripe.mode, 'disabled');
assert.deepEqual(rep.stripe.account.methods, ['card', 'alipay', 'wechat_pay', 'pay_by_bank', 'apple_pay', 'google_pay']);
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'stripe', action: 'activate' } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.report.stripe.mode, 'live');
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'stripe', action: 'activate' } });
assert.equal(state.deleted, 1, 'reconnecting replaces the old endpoint');
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'paypal', action: 'activate' } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.report.paypal.mode, 'live');
assert.deepEqual((await callL(pay.handlePayMethods, '/api/pay-methods')).data.methods.map((m) => m.id), ['card', 'alipay', 'wechat_pay', 'pay_by_bank', 'paypal'], 'Klarna hidden while Stripe reports it pending');
r = await callL(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', headers: { Origin: base }, body: { method: 'pay_by_bank', amountPence: 5000, key: key(), confirmed: true, confirmedAmountPence: 5000 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
const liveOrder = r.data.orderId;
const liveSession = Object.values(state.stripeSessions).find((x) => x.metadata.aiva_order_id === liveOrder);
{
  const raw = JSON.stringify({ id: 'evt_live_1', type: 'checkout.session.completed', livemode: true, data: { object: { ...liveSession, payment_status: 'paid', payment_intent: 'pi_live_1' } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = await pay.stripeSignature('whsec_live_2', t, raw);
  r = await callL(pay.handleStripePayWebhook, '/api/stripe-pay-webhook', { method: 'POST', raw, headers: { 'Stripe-Signature': `t=${t},v1=${sig}` } });
  assert.equal(r.data.paid, true, 'webhook verified with the secret created by activation');
}
assert.equal((await callL(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', body: { orderId: liveOrder } })).status, 401);
r = await callL(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', headers: admin, body: { orderId: liveOrder, amountPence: 2000 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await callL(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', headers: admin, body: { orderId: liveOrder, amountPence: 3001 } });
assert.equal(r.status, 400, 'cannot refund more than remains');
r = await callL(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', headers: admin, body: { orderId: liveOrder } });
assert.equal(r.data.amountPence, 3000);
let lr = live.ORDERS_DB.raw.prepare('SELECT payment_status, refunded_total FROM orders WHERE session_id=?').get(liveOrder);
assert.deepEqual({ ...lr }, { payment_status: 'refunded', refunded_total: 5000 });
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'stripe', action: 'deactivate' } });
assert.deepEqual((await callL(pay.handlePayMethods, '/api/pay-methods')).data.methods.map((m) => m.id), ['card', 'paypal'], 'deactivation hides Stripe methods immediately');
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'stripe', action: 'activate' } });
r = await callL(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'stripe', action: 'deactivate' } });
assert.equal(r.data.report.stripe.mode, 'disabled', 'the report after a change shows the saved state');

/* 8. Free bank transfer from any UK bank: owner-entered details, unique reference, owner-confirmed arrival, two parts of /pay. */
const callingBank = (e) => async (handler, pathq, opts = {}) => {
  const req = new Request(base + pathq, { method: opts.method || 'GET', headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const res = await handler(req, e, commerce.handleCreateRefund);
  return { status: res.status, data: await res.json() };
};
const bankEnv = { ASSETS: env.ASSETS, ORDERS_DB: d1(), MERCHANT_ADMIN_KEY: ADMIN };
const callB = callingBank(bankEnv);
const bankSetup = (body, headers = admin) => callB(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers, body: { provider: 'bank', ...body } });
let PK = ''; // the owner's private key, read from the dashboard report below
const bankPay = (body) => callB(pay.handlePayCheckout, '/api/pay-checkout', { method: 'POST', headers: { Origin: base },
  body: { method: 'bank_transfer', confirmed: true, confirmedAmountPence: body.amountPence, privateKey: PK, ...body } });
const bankMethods = async (k) => (await callB(pay.handlePayMethods, '/api/pay-methods' + (k === undefined ? '' : '?k=' + encodeURIComponent(k)))).data;
const bankStatus = async (id) => (await callB(pay.handlePayStatus, '/api/pay-status?id=' + id)).data;
const bankMark = (orderId, action, headers = admin) => callB(pay.handleAdminBankTransfer, '/api/admin-bank-transfer', { method: 'POST', headers, body: { orderId, action } });
const DETAILS = { accountName: 'Aiva Trading Limited', sortCode: '12-34-56', accountNumber: '12345678' };

let bm = (await callB(pay.handlePayMethods, '/api/pay-methods')).data;
assert.deepEqual(bm.methods, [], 'bank transfer is never offered before the owner saves details');
assert.equal(bm.bankMaxPence, undefined);
assert.equal((await bankPay({ amountPence: 1000, key: key() })).status, 400, 'inactive bank transfer refused');
assert.equal((await bankSetup({ action: 'save', ...DETAILS }, {})).status, 401, 'only the merchant can set bank details');
r = await bankSetup({ action: 'save', ...DETAILS, sortCode: '12-34-5' });
assert.equal(r.status, 409); assert.match(r.data.error, /sort code/i);
r = await bankSetup({ action: 'save', ...DETAILS, accountNumber: '1234567' });
assert.equal(r.status, 409); assert.match(r.data.error, /8 digits/);
assert.equal((await bankSetup({ action: 'activate' })).status, 409, 'cannot switch on without details');
r = await bankSetup({ action: 'save', ...DETAILS, sortCode: '12 34 56' });
assert.equal(r.status, 200, JSON.stringify(r.data));
const link1 = r.data.report.bank.privateLink;
assert.match(link1, /^https:\/\/aivatrading\.uk\/pay-private\?k=[a-z2-9]{22}$/, 'saving details creates the owner’s private link');
PK = link1.split('k=')[1];
assert.deepEqual({ ...r.data.report.bank, updatedAt: !!r.data.report.bank.updatedAt, privateLink: !!r.data.report.bank.privateLink },
  { mode: 'live', configured: true, accountName: 'Aiva Trading Limited', sortCode: '12-34-56', accountEnding: '5678', updatedAt: true, lockedByCloudflare: false, privateLink: true });
assert.ok(!JSON.stringify(r.data.report).includes('12345678'), 'the full account number is never sent back to the dashboard');

/* Private: the public /pay never shows bank transfer; only the owner's private link does. */
bm = await bankMethods();
assert.deepEqual(bm.methods, [], 'public /pay: no bank transfer, no account details');
assert.equal('private' in bm, false, 'the public /pay response is unchanged');
assert.equal((await bankMethods('a'.repeat(22))).private, false);
assert.equal((await bankMethods(PK)).private, true, 'the private page learns its QR is current');
assert.equal(bm.bankMaxPence, undefined);
assert.deepEqual((await bankMethods('a'.repeat(22))).methods, [], 'a wrong key shows nothing');
assert.deepEqual((await bankMethods(PK.toUpperCase())).methods, [], 'the key must match exactly');
assert.equal((await bankPay({ amountPence: 1000, key: key(), privateKey: undefined })).status, 400, 'checkout without the private key refused');
assert.equal((await bankPay({ amountPence: 1000, key: key(), privateKey: 'b'.repeat(22) })).status, 400);
bm = await bankMethods(PK);
assert.deepEqual(bm.methods.map((m) => m.id), ['bank_transfer'], 'private link shows bank transfer');
assert.equal(bm.ready, true);
assert.equal(bm.bankMaxPence, 999999999, 'no Aiva maximum for bank transfers: the payer’s bank applies its own limit');
r = await bankSetup({ action: 'save', ...DETAILS, accountName: 'Aiva Trading Ltd' });
assert.equal(r.data.report.bank.privateLink, link1, 'changing bank details keeps the same private QR');
r = await bankSetup({ action: 'save', ...DETAILS });

/* Part 2 (emergency): anyone, any amount — far above the £10,000 card limit, and as small as £1. */
assert.equal((await bankPay({ amountPence: 99, key: key() })).status, 400, 'below £1 refused');
assert.equal((await bankPay({ amountPence: 2500000, key: key(), confirmedAmountPence: 1 })).status, 422, 'amount must be confirmed exactly');
const bk1 = key();
r = await bankPay({ amountPence: 2500000, reference: 'Sam <b>', part: 'emergency', key: bk1 });
assert.equal(r.status, 200, JSON.stringify(r.data));
const bankOrder = r.data.orderId;
const ref1 = r.data.bank.reference;
assert.match(ref1, /^AIVA[A-HJ-NP-Z2-9]{6}$/);
assert.deepEqual({ ...r.data.bank, reference: 'x' }, { accountName: 'Aiva Trading Limited', sortCode: '12-34-56', accountNumber: '12345678', reference: 'x', amountPence: 2500000 });
assert.equal(r.data.url, `${base}/pay-private-receipt.html?id=${bankOrder}`);
r = await bankPay({ amountPence: 2500000, reference: 'Sam', part: 'emergency', key: bk1 });
assert.equal(r.data.orderId, bankOrder, 'pressing pay again shows the same transfer');
assert.equal(r.data.bank.reference, ref1, 'and the same reference: one transfer, never two');
assert.equal(r.data.reused, true);
assert.equal(bankEnv.ORDERS_DB.raw.prepare("SELECT COUNT(*) n FROM orders WHERE provider='bank'").get().n, 1);
let bs = await bankStatus(bankOrder);
assert.equal(bs.status, 'pending');
assert.equal(bs.part, 'emergency');
assert.equal(bs.reference, 'Sam b');
assert.equal(bs.bank.reference, ref1, 'unpaid transfer: the receipt page shows the details again');
assert.equal(bs.bank.sortCode, '12-34-56');
const bankRow = bankEnv.ORDERS_DB.raw.prepare('SELECT * FROM orders WHERE session_id=?').get(bankOrder);
assert.deepEqual({ provider: bankRow.provider, mode: bankRow.mode, status: bankRow.payment_status, ref: bankRow.provider_order_ref }, { provider: 'bank', mode: 'live', status: 'pending', ref: ref1 });
assert.equal(JSON.parse(bankRow.line_items_json)[0].part, 'emergency');

/* The owner confirms arrival in the dashboard; nothing else can mark it paid. */
assert.equal((await bankMark(bankOrder, 'received', {})).status, 401, 'customers cannot mark their own transfer paid');
assert.equal((await bankMark(sqOrder, 'received')).status, 404, 'only bank transfers can be confirmed this way');
r = await bankMark(bankOrder, 'received');
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.paid, true);
assert.equal((await bankMark(bankOrder, 'received')).status, 409, 'a transfer is counted once');
bs = await bankStatus(bankOrder);
assert.equal(bs.status, 'paid');
assert.equal(bs.bank, undefined, 'paid transfers no longer show the account details');
assert.ok(bs.paidAt > 0);

/* Part 1 (customer): what the payment is for, order reference; refunds are sent from the banking app and recorded here. */
r = await bankPay({ amountPence: 4250, reference: 'INV-2001', part: 'customer', purpose: 'haircut', key: key() });
const bankOrder2 = r.data.orderId;
assert.notEqual(r.data.bank.reference, ref1, 'every transfer gets its own reference');
assert.deepEqual([(await bankStatus(bankOrder2)).part, (await bankStatus(bankOrder2)).purpose], ['customer', 'haircut']);
assert.match(JSON.parse(bankEnv.ORDERS_DB.raw.prepare('SELECT line_items_json j FROM orders WHERE session_id=?').get(bankOrder2).j)[0].name, /Haircut — INV-2001/);
assert.equal((await bankStatus(bankOrder)).purpose, null, 'emergency payments carry no purpose');
r = await bankPay({ amountPence: 700, part: 'customer', purpose: '<script>', key: key() });
assert.equal((await bankStatus(r.data.orderId)).purpose, null, 'only the listed purposes are accepted');
assert.equal((await bankMark(r.data.orderId, 'not_received')).status, 200);
r = await bankPay({ amountPence: 800, purpose: 'haircut', key: key() });
const plain = await bankStatus(r.data.orderId);
assert.ok(!('part' in plain) && !('purpose' in plain), 'requests without a part (the public /pay) are stored exactly as before');
assert.ok(!('part' in JSON.parse(bankEnv.ORDERS_DB.raw.prepare('SELECT line_items_json j FROM orders WHERE session_id=?').get(r.data.orderId).j)[0]));
assert.equal((await bankMark(r.data.orderId, 'not_received')).status, 200);
assert.equal((await bankMark(bankOrder2, 'received')).status, 200);
r = await callB(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', headers: admin, body: { orderId: bankOrder2, amountPence: 1000 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.recorded, true);
bs = await bankStatus(bankOrder2);
assert.deepEqual([bs.status, bs.refundedPence], ['paid', 1000]);
r = await callB(pay.handlePayRefund, '/api/pay-refund', { method: 'POST', headers: admin, body: { orderId: bankOrder2 } });
assert.equal(r.data.amountPence, 3250);
assert.equal((await bankStatus(bankOrder2)).status, 'refunded');

/* A transfer that never arrives can be closed, and reopened as received if it turns up late. */
r = await bankPay({ amountPence: 1500, key: key() });
const bankOrder3 = r.data.orderId;
assert.equal((await bankMark(bankOrder3, 'not_received')).status, 200);
assert.equal((await bankStatus(bankOrder3)).status, 'failed');
assert.equal((await bankMark(bankOrder3, 'received')).status, 200, 'late arrival can still be confirmed');
assert.equal((await bankStatus(bankOrder3)).status, 'paid');

/* Payment requests keep their fixed amount and stay in part 1. */
r = await callB(pay.handleAdminPayRequests, '/api/admin-pay-requests', { method: 'POST', headers: admin, body: { amountPence: 9900, reference: 'ORDER-88' } });
const bankReq = r.data.request.id;
r = await bankPay({ amountPence: 100, confirmedAmountPence: 9900, requestId: bankReq, part: 'emergency', key: key() });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.bank.amountPence, 9900, 'request amount wins');
assert.equal((await bankStatus(r.data.orderId)).part, 'customer');
assert.equal((await bankMark(r.data.orderId, 'received')).status, 200);
assert.equal((await callB(pay.handlePayRequest, '/api/pay-request?id=' + bankReq)).data.status, 'paid', 'single-use request closed by a bank transfer');

/* A new private QR stops the old one at once; a pending transfer keeps its receipt. */
r = await bankPay({ amountPence: 1200, key: key() });
const pendingBeforeRotate = r.data.orderId;
assert.equal((await bankSetup({ action: 'new_private_link' }, {})).status, 401, 'only the merchant can make a new private QR');
r = await bankSetup({ action: 'new_private_link' });
assert.equal(r.status, 200);
const link2 = r.data.report.bank.privateLink;
assert.notEqual(link2, link1);
assert.deepEqual((await bankMethods(PK)).methods, [], 'old private QR no longer shows bank transfer');
assert.equal((await bankPay({ amountPence: 1000, key: key() })).status, 400, 'old private key refused at checkout');
PK = link2.split('k=')[1];
assert.deepEqual((await bankMethods(PK)).methods.map((m) => m.id), ['bank_transfer'], 'new private QR works');
assert.equal((await bankStatus(pendingBeforeRotate)).bank.reference.length, 10, 'a transfer already started still shows its details');

/* Switching off hides the method at once, even on the private link; Cloudflare variables, when set, lock the details. */
assert.equal((await bankSetup({ action: 'deactivate' })).data.report.bank.mode, 'disabled');
assert.deepEqual((await bankMethods(PK)).methods, []);
assert.equal((await bankSetup({ action: 'activate' })).data.report.bank.mode, 'live');
assert.equal((await bankSetup({ action: 'activate' })).data.report.bank.privateLink, link2, 'switching back on keeps the private QR');
const lockedEnv = { ...bankEnv, AIVA_BANK_ACCOUNT_NAME: 'Aiva Trading Ltd', AIVA_BANK_SORT_CODE: '654321', AIVA_BANK_ACCOUNT_NUMBER: '87654321' };
r = await callingBank(lockedEnv)(pay.handleAdminPaySetup, '/api/admin-pay-setup', { method: 'POST', headers: admin, body: { provider: 'bank', action: 'save', ...DETAILS } });
assert.equal(r.status, 409); assert.match(r.data.error, /Cloudflare/);
assert.equal(r.data.report.bank.lockedByCloudflare, true);
assert.equal(r.data.report.bank.sortCode, '65-43-21', 'Cloudflare details win as one complete set');
assert.equal(r.data.report.bank.accountEnding, '4321');
const bankHist = (await callB(commerce.handleAdminOrders, '/api/admin-orders?limit=200', { headers: admin })).data.orders;
assert.ok(bankHist.some((o) => o.provider === 'bank' && o.provider_order_ref === ref1), 'bank transfers appear in the payment history with their reference');

console.log(`Aiva Pay tests passed: Square, Stripe (Alipay/WeChat), PayPal, BitPay, bank transfer, requests, webhooks, refunds (${calls.length} mocked API calls).`);
