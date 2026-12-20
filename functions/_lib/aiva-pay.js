/* Aiva Pay — universal payment checkout for aivatrading.uk (/pay).
   One page, one QR code, every activated provider:
     Square  — Visa, Mastercard, Amex, Apple Pay, Google Pay (+ Clearpay when the owner enables it)
     Stripe  — cards, Alipay, WeChat Pay, Klarna, Clearpay, Pay by Bank (only the methods the owner lists)
     PayPal  — PayPal wallet (Orders v2, hosted approval)
     BitPay  — Bitcoin, Ethereum, USDC and other BitPay currencies, GBP settlement
     Bank    — free bank transfer from any UK bank: the customer copies Aiva's details and a unique reference into
               their own banking app; the owner confirms arrival in the merchant dashboard (no provider, no fee)
   A provider is offered only when its credentials, webhook verification and go-live approval are all present.
   Amounts are always decided on the server (payment request record or validated customer entry).
   Every payment is one row in the shared `orders` table, so one history covers all providers.
   No card data ever reaches this server: all payment details are entered on the provider's hosted page. */
import {
  respond, ensureSchema, hasDb, withSquareCredentials, squareConfigured, squareEnvName, webhookConfigured as squareWebhookConfigured,
  squareFetch, liveLocationReady, isTrustedCheckoutUrl, timingSafeEqual, merchantAuthorised, recordRefund,
  settlePayRequest, ORDER_SOURCE
} from './commerce.js';
import { readLimitedText, BodyTooLarge } from './body.js';

const str = (x) => (typeof x === 'string' ? x.trim() : '');
const now = () => Math.floor(Date.now() / 1000);
const MIN_PENCE = 100;
const DEFAULT_MAX_PENCE = 1000000; // £10,000 unless AIVA_PAY_MAX_PENCE says otherwise (unchanged: the owner keeps the original /pay exactly as it was)
/* What a part-1 customer payment is for (shown in the dashboard and on the provider's checkout line). */
const PURPOSES = { haircut: 'Haircut', aiva_app: 'Aiva Super App', online_work: 'Online job', physical_work: 'Physical job', order: 'Order or invoice', other: 'Other' };
/* Bank transfers have no Aiva limit: the payer's own bank applies its limits. This bound only keeps input sane (7 digits of pounds). */
const BANK_MAX_PENCE = 999999999;
const BANK_REF = /^AIVA[A-HJ-NP-Z2-9]{6}$/;
const ORDER_ID = /^[A-Za-z0-9_-]{8,191}$/;
const REQUEST_ID = /^AP[A-Z0-9]{10}$/;
const CLIENT_KEY = /^[A-Za-z0-9-]{16,64}$/;

export function maxPence(env) {
  const n = parseInt(str(env.AIVA_PAY_MAX_PENCE), 10);
  return Number.isSafeInteger(n) && n >= MIN_PENCE && n <= 100000000 ? n : DEFAULT_MAX_PENCE;
}
export function cleanReference(v) {
  return str(v).replace(/[^A-Za-z0-9 _./#-]/g, '').replace(/\s+/g, ' ').slice(0, 40).trim();
}
const cleanText = (v, max) => str(v).replace(/[\u0000-\u001f<>]/g, '').slice(0, max).trim();
const validEmail = (e) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const pounds = (p) => (p / 100).toFixed(2);
const yes = (v) => str(v).toLowerCase() === 'true';
const csv = (v) => str(v).split(',').map((x) => x.trim()).filter(Boolean);

async function timedFetch(url, init = {}, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}
async function jsonOf(res) {
  try { return await res.json(); } catch { return {}; }
}

/* ---------------- Provider configuration ---------------- */

/* Method ids shown on /pay. Logos are drawn by the page for these ids only. */
const STRIPE_METHODS = ['card', 'apple_pay', 'google_pay', 'alipay', 'wechat_pay', 'klarna', 'afterpay_clearpay', 'pay_by_bank'];

let squareReadyCache = { at: 0, ok: false, key: '' };
async function squareState(env) {
  const e = withSquareCredentials(env);
  if (!squareConfigured(e) || !squareWebhookConfigured(e) || !hasDb(e)) return { mode: 'disabled', env: e };
  if (squareEnvName(e) === 'production') {
    if (!yes(e.SQUARE_LIVE_PAYMENTS_APPROVED)) return { mode: 'disabled', env: e };
    const key = str(e.SQUARE_LOCATION_ID);
    if (squareReadyCache.key !== key || Date.now() - squareReadyCache.at > 300000) {
      squareReadyCache = { at: Date.now(), ok: await liveLocationReady(e), key };
    }
    return { mode: squareReadyCache.ok ? 'live' : 'disabled', env: e };
  }
  return { mode: 'test', env: e };
}

export function stripeState(env) {
  const liveKey = str(env.STRIPE_LIVE_SECRET_KEY);
  if (yes(env.STRIPE_LIVE_PAYMENTS_APPROVED) && /^(sk|rk)_live_/.test(liveKey) && str(env.STRIPE_LIVE_WEBHOOK_SECRET).startsWith('whsec_')) {
    return { mode: 'live', key: liveKey, secret: str(env.STRIPE_LIVE_WEBHOOK_SECRET) };
  }
  const testKey = str(env.STRIPE_SECRET_KEY);
  if (yes(env.AIVA_PAY_TEST_MODE) && /^(sk|rk)_test_/.test(testKey) && str(env.STRIPE_WEBHOOK_SECRET).startsWith('whsec_')) {
    return { mode: 'test', key: testKey, secret: str(env.STRIPE_WEBHOOK_SECRET) };
  }
  return { mode: 'disabled' };
}
function stripeMethods(env) {
  const list = csv(env.STRIPE_PAY_METHODS || 'card').map((m) => m.toLowerCase()).filter((m) => STRIPE_METHODS.includes(m));
  return list.length ? list : ['card'];
}

export function paypalState(env) {
  const id = str(env.PAYPAL_CLIENT_ID), secret = str(env.PAYPAL_CLIENT_SECRET), hook = str(env.PAYPAL_WEBHOOK_ID);
  if (!id || !secret || !hook) return { mode: 'disabled' };
  const live = (str(env.PAYPAL_ENVIRONMENT) || 'live').toLowerCase() === 'live';
  if (live) return yes(env.PAYPAL_LIVE_PAYMENTS_APPROVED) ? { mode: 'live', id, secret, hook, base: 'https://api-m.paypal.com' } : { mode: 'disabled' };
  return yes(env.AIVA_PAY_TEST_MODE) ? { mode: 'test', id, secret, hook, base: 'https://api-m.sandbox.paypal.com' } : { mode: 'disabled' };
}

export function bitpayState(env) {
  const token = str(env.BITPAY_API_TOKEN);
  if (!token) return { mode: 'disabled' };
  const live = ['prod', 'production', 'live'].includes((str(env.BITPAY_ENVIRONMENT) || 'prod').toLowerCase());
  const currencies = (csv(env.BITPAY_CURRENCIES || 'BTC,ETH,USDC').map((c) => c.toUpperCase()).filter((c) => /^[A-Z0-9_]{2,12}$/.test(c))).slice(0, 20);
  if (live) return yes(env.BITPAY_LIVE_PAYMENTS_APPROVED) ? { mode: 'live', token, base: 'https://bitpay.com', currencies } : { mode: 'disabled' };
  return yes(env.AIVA_PAY_TEST_MODE) ? { mode: 'test', token, base: 'https://test.bitpay.com', currencies } : { mode: 'disabled' };
}

/* Bank transfer — free, from any UK bank. The customer pays in their own banking app using Aiva's account details and a
   unique reference shown on /pay, so no provider is involved and no fee is charged. Offered only when the owner has saved
   valid UK details (merchant dashboard, or Cloudflare variables which take precedence) and switched it on. A transfer is
   marked paid only when the owner confirms in the dashboard that it has arrived in the account.
   Private by the owner's choice (20 Dec 2026): the public /pay is unchanged and never shows bank transfer or the account
   details. They appear only on the owner's private page (/pay-private?k=…, shown as a QR from the merchant dashboard's
   "My private QR" tab), which the owner shows to customers in person; a new private QR stops the old one working. */
const digitsOf = (v) => str(v).replace(/[\s-]/g, '');
export function bankDetails(env) {
  const accountName = cleanText(env.AIVA_BANK_ACCOUNT_NAME, 70);
  const sort = digitsOf(env.AIVA_BANK_SORT_CODE), accountNumber = digitsOf(env.AIVA_BANK_ACCOUNT_NUMBER);
  if (accountName.length < 2 || !/^\d{6}$/.test(sort) || !/^\d{8}$/.test(accountNumber)) return null;
  return { accountName, sortCode: sort.replace(/^(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3'), accountNumber };
}
export function bankState(env) {
  const details = bankDetails(env);
  return { mode: details && yes(env.AIVA_BANK_TRANSFER_ENABLED) ? 'live' : 'disabled', details };
}
function newBankReference() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1: easy to read and type
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return 'AIVA' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
const PRIVATE_KEY = /^[a-z2-9]{22,64}$/;
function newPrivateKey() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 symbols, no l, o, 0 or 1; 22 symbols = 110 random bits
  const bytes = crypto.getRandomValues(new Uint8Array(22));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
/* True only for the owner's current private key (compared in constant time). */
export function privateAccess(env, key) {
  const want = str(env.AIVA_PRIVATE_PAY_KEY), got = str(key);
  if (!PRIVATE_KEY.test(want) || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/* Which payment methods /pay may show, and which provider takes each one. Square keeps cards and wallets
   (the existing, working integration); Stripe adds the methods Square does not offer. Free bank transfer is listed first,
   and only for someone who opened the owner's private link (opts.privateKey). */
export async function activeMethods(env, opts = {}) {
  const sq = await squareState(env);
  const st = stripeState(env), pp = paypalState(env), bp = bitpayState(env), bk = bankState(env);
  const methods = [];
  const add = (id, provider, mode) => {
    if (mode !== 'disabled' && !methods.some((m) => m.id === id)) methods.push({ id, provider, mode });
  };
  const sMethods = st.mode !== 'disabled' ? stripeMethods(env) : [];
  if (privateAccess(env, opts.privateKey)) add('bank_transfer', 'bank', bk.mode);
  add('card', 'square', sq.mode);
  if (sq.mode !== 'disabled' && yes(env.SQUARE_CLEARPAY_ENABLED)) add('afterpay_clearpay', 'square', sq.mode);
  for (const m of sMethods) {
    if ((m === 'apple_pay' || m === 'google_pay') && sq.mode !== 'disabled') continue; // shown inside Square's card checkout
    add(m === 'apple_pay' || m === 'google_pay' ? 'card' : m, 'stripe', st.mode);
  }
  add('paypal', 'paypal', pp.mode);
  add('crypto', 'bitpay', bp.mode);
  const wallets = (sq.mode !== 'disabled') || sMethods.includes('apple_pay') || sMethods.includes('google_pay');
  return {
    methods,
    wallets: wallets ? ['apple_pay', 'google_pay'] : [],
    cryptoCurrencies: bp.mode !== 'disabled' ? bp.currencies : [],
    states: { square: sq.mode, stripe: st.mode, paypal: pp.mode, bitpay: bp.mode, bank: bk.mode }
  };
}

/* ---------------- Payment requests (merchant-issued QR codes for orders/invoices) ---------------- */

const payReady = new WeakSet();
async function ensurePaySchema(env) {
  if (payReady.has(env.ORDERS_DB)) return;
  await ensureSchema(env);
  await env.ORDERS_DB.batch([
    env.ORDERS_DB.prepare('CREATE TABLE IF NOT EXISTS pay_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'),
    env.ORDERS_DB.prepare(`CREATE TABLE IF NOT EXISTS pay_requests (id TEXT PRIMARY KEY, amount INTEGER, currency TEXT NOT NULL DEFAULT 'GBP',
      reference TEXT, description TEXT, single_use INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open',
      paid_order_id TEXT, expires_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.ORDERS_DB.prepare(`CREATE TABLE IF NOT EXISTS pay_sessions (client_key TEXT PRIMARY KEY, order_id TEXT NOT NULL, method TEXT NOT NULL,
      amount INTEGER NOT NULL, url TEXT NOT NULL, created_at INTEGER NOT NULL)`)
  ]);
  payReady.add(env.ORDERS_DB);
}

/* Settings written by the merchant dashboard (webhook ids/secrets created through the provider APIs, go-live switches,
   methods confirmed active on the provider account). Cloudflare variables, when set, always take precedence. */
const BANK_DETAIL_KEYS = ['AIVA_BANK_ACCOUNT_NAME', 'AIVA_BANK_SORT_CODE', 'AIVA_BANK_ACCOUNT_NUMBER'];
const STORED_KEYS = ['STRIPE_LIVE_WEBHOOK_SECRET', 'STRIPE_PAY_METHODS', 'STRIPE_LIVE_PAYMENTS_APPROVED', 'PAYPAL_WEBHOOK_ID',
  'PAYPAL_LIVE_PAYMENTS_APPROVED', 'BITPAY_LIVE_PAYMENTS_APPROVED', 'BITPAY_CURRENCIES', 'SQUARE_CLEARPAY_ENABLED',
  ...BANK_DETAIL_KEYS, 'AIVA_BANK_TRANSFER_ENABLED', 'AIVA_BANK_UPDATED_AT', 'AIVA_PRIVATE_PAY_KEY'];
const bankDetailsFromCloudflare = (env) => BANK_DETAIL_KEYS.some((k) => str(env[k]));
export async function payEnv(env) {
  if (!hasDb(env)) return env;
  try {
    await ensurePaySchema(env);
    const { results } = await env.ORDERS_DB.prepare('SELECT key, value FROM pay_config').all();
    const out = { ...env };
    /* Bank details come as one set: if any of them is a Cloudflare variable, none is taken from the dashboard store. */
    const bankLocked = bankDetailsFromCloudflare(env);
    for (const r of results || []) {
      if (!STORED_KEYS.includes(r.key) || str(env[r.key])) continue;
      if (bankLocked && BANK_DETAIL_KEYS.includes(r.key)) continue;
      out[r.key] = r.value;
    }
    return out;
  } catch (e) {
    console.error('pay config', String(e));
    return env;
  }
}
async function setConfig(env, values) {
  const t = now();
  await env.ORDERS_DB.batch(Object.entries(values).map(([k, v]) =>
    env.ORDERS_DB.prepare('INSERT INTO pay_config (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').bind(k, String(v), t)));
}

function newRequestId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return 'AP' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function publicRequest(r) {
  const expired = r.expires_at && r.expires_at < now();
  return {
    id: r.id, amountPence: r.amount ?? null, currency: r.currency || 'GBP', reference: r.reference || '', description: r.description || '',
    singleUse: r.single_use === 1, status: r.status === 'open' && expired ? 'expired' : r.status, expiresAt: r.expires_at || null
  };
}

export async function handlePayRequest(request, env) {
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  if (!hasDb(env)) return respond({ error: 'Payments are not configured.' }, 503);
  const id = str(new URL(request.url).searchParams.get('id')).toUpperCase();
  if (!REQUEST_ID.test(id)) return respond({ error: 'Invalid payment request.' }, 400);
  await ensurePaySchema(env);
  const r = await env.ORDERS_DB.prepare('SELECT * FROM pay_requests WHERE id=?').bind(id).first();
  if (!r) return respond({ error: 'Payment request not found.' }, 404);
  return respond(publicRequest(r));
}

export async function handleAdminPayRequests(request, env) {
  if (!merchantAuthorised(request, env)) return respond({ error: 'Unauthorized.' }, 401);
  if (!hasDb(env)) return respond({ error: 'Order database not configured.' }, 503);
  await ensurePaySchema(env);
  const db = env.ORDERS_DB;
  if (request.method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM pay_requests ORDER BY created_at DESC LIMIT 200').all();
    return respond({ requests: (results || []).map((r) => ({ ...publicRequest(r), paidOrderId: r.paid_order_id || null, createdAt: r.created_at })) });
  }
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  let data;
  try { data = JSON.parse(await readLimitedText(request, 4096)); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  if (data?.action === 'cancel') {
    const id = str(data.id).toUpperCase();
    if (!REQUEST_ID.test(id)) return respond({ error: 'Invalid id.' }, 400);
    const r = await db.prepare(`UPDATE pay_requests SET status='cancelled', updated_at=? WHERE id=? AND status='open'`).bind(now(), id).run();
    return respond({ ok: !!r.meta?.changes });
  }
  const amount = data?.amountPence === null || data?.amountPence === undefined || data?.amountPence === '' ? null : data.amountPence;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < MIN_PENCE || amount > maxPence(env))) {
    return respond({ error: `Amount must be between £${pounds(MIN_PENCE)} and £${pounds(maxPence(env))}.` }, 400);
  }
  const reference = cleanReference(data?.reference);
  const description = cleanText(data?.description, 140);
  const days = data?.expiresInDays === undefined || data?.expiresInDays === null || data?.expiresInDays === '' ? null : Number(data.expiresInDays);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) return respond({ error: 'Expiry must be 1–365 days.' }, 400);
  const single = data?.singleUse === false ? 0 : 1;
  const t = now();
  for (let i = 0; i < 3; i++) {
    const id = newRequestId();
    const r = await db.prepare(`INSERT OR IGNORE INTO pay_requests (id, amount, currency, reference, description, single_use, status, expires_at, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id, amount, 'GBP', reference || null, description || null, single, 'open', days ? t + days * 86400 : null, t, t).run();
    if (r.meta?.changes) {
      const origin = new URL(request.url).origin;
      return respond({ ok: true, request: publicRequest({ id, amount, currency: 'GBP', reference, description, single_use: single, status: 'open', expires_at: days ? t + days * 86400 : null }), url: `${origin}/pay?r=${id}` });
    }
  }
  return respond({ error: 'Could not create a payment request.' }, 500);
}

/* ---------------- Methods endpoint ---------------- */

export async function handlePayMethods(request, env) {
  env = await payEnv(env);
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  try {
    const k = new URL(request.url).searchParams.get('k');
    const a = await activeMethods(env, { privateKey: k });
    return respond({
      ready: a.methods.length > 0, currency: 'GBP', minPence: MIN_PENCE, maxPence: maxPence(env),
      /* Only the private page sends ?k=: it learns whether the owner's QR is current. The public /pay never sends it. */
      ...(k != null ? { private: privateAccess(env, k) } : {}),
      ...(a.methods.some((m) => m.id === 'bank_transfer') ? { bankMaxPence: BANK_MAX_PENCE } : {}),
      methods: a.methods.map(({ id, mode }) => ({ id, test: mode === 'test' })), wallets: a.wallets, cryptoCurrencies: a.cryptoCurrencies
    });
  } catch (e) {
    console.error('pay methods', String(e));
    return respond({ ready: false, methods: [], wallets: [], cryptoCurrencies: [] });
  }
}

/* Indicative crypto amounts (the binding amount is fixed by BitPay's invoice at checkout). */
let rateCache = { at: 0, rates: {} };
export async function handleCryptoQuote(request, env) {
  env = await payEnv(env);
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  const bp = bitpayState(env);
  if (bp.mode === 'disabled') return respond({ error: 'Cryptocurrency payments are not enabled.' }, 503);
  const amount = Number(new URL(request.url).searchParams.get('amountPence'));
  if (!Number.isSafeInteger(amount) || amount < MIN_PENCE || amount > maxPence(env)) return respond({ error: 'Invalid amount.' }, 400);
  if (Date.now() - rateCache.at > 60000) {
    const rates = {};
    await Promise.all(bp.currencies.map(async (c) => {
      try {
        const r = await timedFetch(`${bp.base}/rates/${c}/GBP`, { headers: { 'X-Accept-Version': '2.0.0' } }, 6000);
        const rate = Number((await jsonOf(r))?.data?.rate);
        if (r.ok && rate > 0) rates[c] = rate;
      } catch { /* skip currency */ }
    }));
    rateCache = { at: Date.now(), rates };
  }
  const quotes = Object.entries(rateCache.rates).map(([c, rate]) => ({ currency: c, gbpPerUnit: rate, amount: Number((amount / 100 / rate).toPrecision(8)) }));
  return respond({ amountPence: amount, quotes, at: new Date(rateCache.at).toISOString(), indicative: true });
}

/* ---------------- Create a payment ---------------- */

async function createSquare(env, ctx) {
  const e = ctx.square.env;
  const body = {
    idempotency_key: 'aivapay_' + ctx.key,
    description: 'Aiva Pay ' + (ctx.reference || ''),
    order: {
      location_id: str(e.SQUARE_LOCATION_ID),
      reference_id: (ctx.reference || ORDER_SOURCE).slice(0, 40),
      line_items: [{ name: ctx.itemName.slice(0, 512), quantity: '1', item_type: 'ITEM', base_price_money: { amount: ctx.amount, currency: 'GBP' } }],
      metadata: { source: ORDER_SOURCE, channel: 'aiva-pay', ...(ctx.requestId ? { pay_request: ctx.requestId } : {}) }
    },
    checkout_options: {
      redirect_url: ctx.origin + '/pay-receipt.html',
      ask_for_shipping_address: false,
      merchant_support_email: str(e.MERCHANT_SUPPORT_EMAIL) || undefined,
      accepted_payment_methods: { apple_pay: true, google_pay: true, cash_app_pay: false, afterpay_clearpay: ctx.method === 'afterpay_clearpay' }
    },
    ...(ctx.email ? { pre_populated_data: { buyer_email: ctx.email } } : {}),
    payment_note: 'Aiva Pay ' + (ctx.reference || '')
  };
  const r = await squareFetch(e, '/v2/online-checkout/payment-links', { method: 'POST', body: JSON.stringify(body) });
  const link = r.data?.payment_link;
  const orderId = str(link?.order_id || r.data?.related_resources?.orders?.[0]?.id);
  if (!r.ok || !link?.url || !isTrustedCheckoutUrl(link.url) || !ORDER_ID.test(orderId)) {
    console.error('Square pay link failed', r.status, r.data?.errors?.[0]?.code);
    return null;
  }
  return { orderId, url: link.url, linkId: str(link.id) || null, providerRef: null };
}

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out); else out.append(key, String(v));
  }
  return out;
}
async function stripeApi(st, path, { method = 'GET', body, idem } = {}) {
  const res = await timedFetch('https://api.stripe.com' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + st.key,
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(idem ? { 'Idempotency-Key': idem } : {})
    },
    body: body ? form(body).toString() : undefined
  });
  return { ok: res.ok, status: res.status, data: await jsonOf(res) };
}
async function createStripe(env, ctx) {
  const st = stripeState(env);
  const configured = stripeMethods(env);
  /* A chosen non-card method opens Checkout on that method; "card" lets Checkout offer card + wallets. */
  const types = ctx.method === 'card' ? ['card'] : [ctx.method];
  const body = {
    mode: 'payment',
    client_reference_id: ctx.orderId,
    success_url: `${ctx.origin}/pay-receipt.html?id=${ctx.orderId}`,
    cancel_url: `${ctx.origin}/pay${ctx.requestId ? '?r=' + ctx.requestId : ''}`,
    line_items: { 0: { quantity: 1, price_data: { currency: 'gbp', unit_amount: ctx.amount, product_data: { name: ctx.itemName.slice(0, 250) } } } },
    payment_method_types: Object.fromEntries(types.map((t, i) => [i, t])),
    ...(types.includes('wechat_pay') ? { payment_method_options: { wechat_pay: { client: 'web' } } } : {}),
    adaptive_pricing: { enabled: false },
    ...(ctx.email ? { customer_email: ctx.email } : {}),
    expires_at: now() + 3600,
    metadata: { aiva_order_id: ctx.orderId, source: ORDER_SOURCE, ...(ctx.requestId ? { pay_request: ctx.requestId } : {}) },
    payment_intent_data: { description: ctx.itemName.slice(0, 250), metadata: { aiva_order_id: ctx.orderId }, ...(ctx.email ? { receipt_email: ctx.email } : {}) }
  };
  if (!configured.includes(ctx.method) && ctx.method !== 'card') return null;
  const r = await stripeApi(st, '/v1/checkout/sessions', { method: 'POST', body, idem: 'aivapay_' + ctx.key });
  if (!r.ok || !/^https:\/\/checkout\.stripe\.com\//.test(str(r.data?.url))) {
    console.error('Stripe session failed', r.status, r.data?.error?.code);
    return null;
  }
  return { orderId: ctx.orderId, url: r.data.url, linkId: str(r.data.id), providerRef: str(r.data.id) };
}

async function paypalToken(pp) {
  const res = await timedFetch(pp.base + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(pp.id + ':' + pp.secret), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  const d = await jsonOf(res);
  if (!res.ok || !d.access_token) throw Error('PAYPAL_AUTH');
  return d.access_token;
}
async function paypalApi(pp, path, { method = 'GET', body, requestId } = {}) {
  const token = await paypalToken(pp);
  const res = await timedFetch(pp.base + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(requestId ? { 'PayPal-Request-Id': requestId } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { ok: res.ok, status: res.status, data: await jsonOf(res) };
}
async function createPaypal(env, ctx) {
  const pp = paypalState(env);
  const r = await paypalApi(pp, '/v2/checkout/orders', {
    method: 'POST', requestId: 'aivapay_' + ctx.key,
    body: {
      intent: 'CAPTURE',
      purchase_units: [{
        reference_id: ctx.orderId, custom_id: ctx.orderId, invoice_id: ctx.orderId,
        description: ctx.itemName.slice(0, 127), amount: { currency_code: 'GBP', value: pounds(ctx.amount) }
      }],
      payment_source: { paypal: { experience_context: {
        brand_name: 'Aiva Trading Limited', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', locale: 'en-GB',
        return_url: `${ctx.origin}/api/paypal-return?id=${ctx.orderId}`, cancel_url: `${ctx.origin}/pay${ctx.requestId ? '?r=' + ctx.requestId : ''}`
      } } }
    }
  });
  const approve = (r.data?.links || []).find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
  if (!r.ok || !str(r.data?.id) || !/^https:\/\/www\.(sandbox\.)?paypal\.com\//.test(str(approve))) {
    console.error('PayPal order failed', r.status, r.data?.name);
    return null;
  }
  return { orderId: ctx.orderId, url: approve, linkId: null, providerRef: str(r.data.id) };
}

async function bitpayInvoice(bp, id) {
  const res = await timedFetch(`${bp.base}/invoices/${encodeURIComponent(id)}?token=${encodeURIComponent(bp.token)}`, {
    headers: { 'X-Accept-Version': '2.0.0', 'Content-Type': 'application/json' }
  });
  return { ok: res.ok, data: (await jsonOf(res))?.data };
}
async function createBitpay(env, ctx) {
  const bp = bitpayState(env);
  const res = await timedFetch(bp.base + '/invoices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Accept-Version': '2.0.0' },
    body: JSON.stringify({
      token: bp.token, price: Number(pounds(ctx.amount)), currency: 'GBP', orderId: ctx.orderId, itemDesc: ctx.itemName.slice(0, 100),
      notificationURL: ctx.origin + '/api/bitpay-ipn', extendedNotifications: true,
      redirectURL: `${ctx.origin}/pay-receipt.html?id=${ctx.orderId}`, closeURL: `${ctx.origin}/pay${ctx.requestId ? '?r=' + ctx.requestId : ''}`,
      autoRedirect: true, transactionSpeed: 'medium', paymentCurrencies: bp.currencies,
      ...(ctx.email ? { buyer: { email: ctx.email, notify: true } } : {}),
      posData: JSON.stringify({ aiva_order_id: ctx.orderId })
    })
  });
  const d = (await jsonOf(res))?.data;
  if (!res.ok || !str(d?.id) || !/^https:\/\/(test\.)?bitpay\.com\//.test(str(d?.url))) {
    console.error('BitPay invoice failed', res.status);
    return null;
  }
  return { orderId: ctx.orderId, url: d.url, linkId: null, providerRef: str(d.id) };
}

/* Bank transfer: nothing is sent to any provider. A unique reference lets the owner match the transfer in their account. */
async function createBank(env, db, ctx) {
  const bk = bankState(env);
  if (bk.mode === 'disabled') return null;
  for (let i = 0; i < 5; i++) {
    const ref = newBankReference();
    if (!(await db.prepare(`SELECT 1 FROM orders WHERE provider='bank' AND provider_order_ref=?`).bind(ref).first())) {
      return { orderId: ctx.orderId, url: `${ctx.origin}/pay-private-receipt.html?id=${ctx.orderId}`, linkId: null, providerRef: ref, bank: bk.details };
    }
  }
  return null;
}
async function bankPayload(env, db, orderId) {
  const row = await db.prepare('SELECT provider_order_ref, expected_total FROM orders WHERE session_id=?').bind(orderId).first();
  const d = bankDetails(env);
  return d && row && BANK_REF.test(str(row.provider_order_ref))
    ? { bank: { ...d, reference: row.provider_order_ref, amountPence: Number(row.expected_total) } } : {};
}

export async function handlePayCheckout(request, env) {
  env = await payEnv(env);
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const site = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== site.origin) return respond({ error: 'Untrusted request origin.' }, 403);
  if (!/application\/json/i.test(request.headers.get('Content-Type') || '')) return respond({ error: 'Send JSON.' }, 415);
  if (!hasDb(env)) return respond({ error: 'Payments are temporarily unavailable.' }, 503);
  let data;
  try { data = JSON.parse(await readLimitedText(request, 4096)); } catch (e) {
    return respond({ error: e instanceof BodyTooLarge ? 'Request too large.' : 'Invalid request.' }, e instanceof BodyTooLarge ? 413 : 400);
  }
  const method = str(data?.method);
  const key = str(data?.key);
  if (!CLIENT_KEY.test(key)) return respond({ error: 'Invalid payment session. Reload the page.' }, 400);
  const active = await activeMethods(env, { privateKey: data?.privateKey });
  const chosen = active.methods.find((m) => m.id === method);
  if (!chosen) return respond({ error: 'This payment method is not available.' }, 400);
  await ensurePaySchema(env);
  const db = env.ORDERS_DB;

  /* Amount: fixed by a payment request, or entered by the customer within limits. */
  let amount = data?.amountPence, reference = cleanReference(data?.reference), description = '', requestId = null;
  if (data?.requestId) {
    requestId = str(data.requestId).toUpperCase();
    if (!REQUEST_ID.test(requestId)) return respond({ error: 'Invalid payment request.' }, 400);
    const r = await db.prepare('SELECT * FROM pay_requests WHERE id=?').bind(requestId).first();
    const pr = r && publicRequest(r);
    if (!pr || pr.status !== 'open') return respond({ error: pr?.status === 'paid' ? 'This payment request has already been paid.' : 'This payment request is no longer available.' }, 409);
    if (pr.amountPence !== null) amount = pr.amountPence;
    reference = pr.reference || reference;
    description = pr.description;
    if (pr.singleUse) {
      const paid = await db.prepare(`SELECT 1 FROM orders WHERE payment_status IN ('paid','refunded') AND line_items_json LIKE ?`).bind(`%"requestId":"${requestId}"%`).first();
      if (paid) return respond({ error: 'This payment request has already been paid.' }, 409);
    }
  }
  const limit = chosen.provider === 'bank' ? BANK_MAX_PENCE : maxPence(env);
  if (!Number.isSafeInteger(amount) || amount < MIN_PENCE || amount > limit) {
    return respond({ error: `Enter an amount between £${pounds(MIN_PENCE)} and £${pounds(limit)}.` }, 400);
  }
  /* The owner's private page (/pay-private) has two parts: 1 customer payments (haircuts, Aiva app, online and physical jobs,
     orders) and 2 emergency payments (anyone, any amount). Only that page sends `part`; the public /pay is unchanged. */
  const fromPrivatePage = ['customer', 'emergency'].includes(str(data?.part));
  const part = str(data?.part) === 'emergency' && !requestId ? 'emergency' : 'customer';
  const purpose = fromPrivatePage && part === 'customer' && Object.hasOwn(PURPOSES, str(data?.purpose)) ? str(data.purpose) : null;
  /* The customer must explicitly confirm the exact amount and payee before a checkout is created. */
  if (data?.confirmed !== true || data?.confirmedAmountPence !== amount) {
    return respond({ error: `Please confirm that you are paying £${pounds(amount)} to Aiva Trading Limited.`, confirmAmountPence: amount }, 422);
  }
  const email = str(data?.email).toLowerCase();
  if (email && !validEmail(email)) return respond({ error: 'Enter a valid email address or leave it blank.' }, 400);

  /* Double-click / refresh protection: the same browser session and method returns the same checkout. */
  const existing = await db.prepare('SELECT s.*, o.payment_status FROM pay_sessions s LEFT JOIN orders o ON o.session_id=s.order_id WHERE s.client_key=?').bind(key).first();
  if (existing) {
    if (existing.payment_status === 'paid' || existing.payment_status === 'refunded') return respond({ error: 'This payment is already complete.', orderId: existing.order_id, paid: true }, 409);
    /* A bank transfer keeps its reference until it arrives, so it is shown again rather than issued twice. */
    const reusable = existing.method === method && existing.amount === amount && existing.payment_status === 'pending' &&
      (method === 'bank_transfer' || now() - existing.created_at < 1800);
    if (reusable) {
      return respond({ url: existing.url, orderId: existing.order_id, reused: true, ...(method === 'bank_transfer' ? await bankPayload(env, db, existing.order_id) : {}) });
    }
    return respond({ error: 'Payment details changed. Reload the page to start again.' }, 409);
  }

  const orderId = 'ap_' + crypto.randomUUID().replace(/-/g, '');
  const label = part === 'emergency' ? 'Emergency payment' : purpose ? PURPOSES[purpose] : '';
  const itemName = 'Aiva Pay' + (label ? ' — ' + label : '') + (reference ? ' — ' + reference : '') + (description ? ' — ' + description : '');
  const ctx = { origin: site.origin, amount, reference, description, requestId, email, method, key, orderId, itemName };
  let made = null;
  try {
    if (chosen.provider === 'square') made = await createSquare(env, { ...ctx, square: await squareState(env) });
    else if (chosen.provider === 'stripe') made = await createStripe(env, ctx);
    else if (chosen.provider === 'paypal') made = await createPaypal(env, ctx);
    else if (chosen.provider === 'bitpay') made = await createBitpay(env, ctx);
    else if (chosen.provider === 'bank') made = await createBank(env, db, ctx);
  } catch (e) {
    console.error('pay provider error', chosen.provider, String(e));
  }
  if (!made) return respond({ error: 'The secure payment page could not be opened. Please try again or choose another method.' }, 502);
  const t = now();

  const items = [{ kind: 'aiva-pay', name: itemName, reference, requestId, method, ...(fromPrivatePage ? { part, purpose } : {}), quantity: 1, unitPence: amount,
    amountSource: requestId && amount === (await db.prepare('SELECT amount FROM pay_requests WHERE id=?').bind(requestId).first())?.amount ? 'payment_request' : 'customer_entered',
    customerConfirmedAt: t }];
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO orders (session_id,last_event_id,payment_status,amount_total,expected_total,currency,customer_email,line_items_json,payment_link_id,mode,provider,provider_order_ref,test_order,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(made.orderId, 'aiva_pay_created', 'pending', amount, amount, 'gbp', email || null, JSON.stringify(items),
      made.linkId, chosen.mode, chosen.provider, made.providerRef, chosen.mode === 'test' ? 1 : 0, t, t),
    db.prepare('INSERT OR IGNORE INTO pay_sessions (client_key, order_id, method, amount, url, created_at) VALUES (?,?,?,?,?,?)').bind(key, made.orderId, method, amount, made.url, t)
  ]);
  return respond({ url: made.url, orderId: made.orderId, provider: chosen.provider, test: chosen.mode === 'test',
    ...(made.bank ? { bank: { ...made.bank, reference: made.providerRef, amountPence: amount } } : {}) });
}

/* ---------------- Shared settlement ---------------- */

async function claimEvent(db, eventId) {
  const r = await db.prepare('INSERT OR IGNORE INTO payment_events (event_id, processed_at) VALUES (?,?)').bind(eventId, now()).run();
  return !!r.meta?.changes;
}
const releaseEvent = (db, eventId) => db.prepare('DELETE FROM payment_events WHERE event_id=?').bind(eventId).run();

/* Marks an Aiva Pay order paid exactly once, only when provider, amount and currency match what was issued. */
export async function markPaid(env, orderId, p) {
  const db = env.ORDERS_DB;
  const row = await db.prepare('SELECT provider, expected_total, payment_status FROM orders WHERE session_id=?').bind(orderId).first();
  if (!row) return { ignored: 'unknown_order' };
  if (row.provider !== p.provider) return { ignored: 'provider_mismatch' };
  if (!Number.isSafeInteger(p.amount) || str(p.currency).toUpperCase() !== 'GBP' || p.amount !== Number(row.expected_total)) {
    await db.prepare(`UPDATE orders SET review_reason='amount_mismatch', last_event_id=?, updated_at=? WHERE session_id=? AND payment_status IN ('pending','failed')`)
      .bind(p.eventId, now(), orderId).run();
    return { ignored: 'amount_mismatch' };
  }
  const t = now();
  const r = await db.prepare(`UPDATE orders SET payment_status='paid', payment_id=?, amount_total=?, customer_email=COALESCE(NULLIF(?,''),customer_email),
      customer_name=COALESCE(NULLIF(?,''),customer_name), provider_order_ref=COALESCE(?,provider_order_ref), review_reason=?,
      last_event_id=?, paid_at=?, updated_at=?, stock_applied=1
    WHERE session_id=? AND payment_status IN ('pending','failed')`)
    .bind(str(p.paymentId), p.amount, str(p.email).slice(0, 320), str(p.name).slice(0, 160), p.providerRef || null, p.note || null, p.eventId, t, t, orderId).run();
  if (r.meta?.changes) { await settlePayRequest(db, orderId); return { paid: true }; }
  return { duplicate: true };
}
async function markFailed(env, orderId, provider, reason, eventId) {
  await env.ORDERS_DB.prepare(`UPDATE orders SET payment_status='failed', review_reason=?, last_event_id=?, updated_at=? WHERE session_id=? AND provider=? AND payment_status='pending'`)
    .bind(reason, eventId, now(), orderId, provider).run();
}
async function markNote(env, orderId, provider, note, eventId) {
  await env.ORDERS_DB.prepare(`UPDATE orders SET review_reason=?, last_event_id=?, updated_at=? WHERE session_id=? AND provider=? AND payment_status='pending'`)
    .bind(note, eventId, now(), orderId, provider).run();
}

/* ---------------- Stripe webhook ---------------- */

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export async function stripeSignature(secret, t, raw) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
}
async function verifyStripe(raw, header, secret) {
  const parts = str(header).split(',').map((s) => s.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!/^\d+$/.test(t || '') || Math.abs(now() - Number(t)) > 300 || !sigs.length) return false;
  const expected = await stripeSignature(secret, t, raw);
  return sigs.some((s) => timingSafeEqual(s, expected));
}
async function stripeSessionPaid(env, s, eventId) {
  const orderId = str(s?.metadata?.aiva_order_id || s?.client_reference_id);
  if (!ORDER_ID.test(orderId)) return { ignored: 'not_aiva_pay' };
  return markPaid(env, orderId, {
    provider: 'stripe', amount: Number(s.amount_total), currency: s.currency, paymentId: str(s.payment_intent?.id || s.payment_intent),
    email: str(s.customer_details?.email), name: str(s.customer_details?.name), providerRef: str(s.id),
    note: Array.isArray(s.payment_method_types) ? 'method:' + s.payment_method_types.join('+') : null, eventId
  });
}
export async function handleStripePayWebhook(request, env) {
  env = await payEnv(env);
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  if (!hasDb(env)) return respond({ error: 'Not configured.' }, 503);
  let raw;
  try { raw = await readLimitedText(request, 256000); } catch { return respond({ error: 'Payload too large.' }, 413); }
  const header = request.headers.get('Stripe-Signature');
  const secrets = [str(env.STRIPE_LIVE_WEBHOOK_SECRET), str(env.STRIPE_WEBHOOK_SECRET)].filter((s) => s.startsWith('whsec_'));
  let ok = false;
  for (const s of secrets) if (await verifyStripe(raw, header, s)) { ok = true; break; }
  if (!ok) return respond({ error: 'Invalid signature.' }, 401);
  let event;
  try { event = JSON.parse(raw); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const st = stripeState(env);
  if (st.mode === 'disabled' || (event.livemode === true) !== (st.mode === 'live')) return respond({ received: true, ignored: 'mode' });
  const eventId = 'stripe_' + str(event.id);
  if (eventId.length < 10 || eventId.length > 191) return respond({ error: 'Invalid event.' }, 400);
  await ensurePaySchema(env);
  const db = env.ORDERS_DB;
  if (!(await claimEvent(db, eventId))) return respond({ received: true, duplicate: true });
  try {
    const obj = event.data?.object || {};
    const orderId = str(obj?.metadata?.aiva_order_id || obj?.client_reference_id);
    switch (event.type) {
      case 'checkout.session.completed':
        if (obj.payment_status === 'paid') return respond({ received: true, ...(await stripeSessionPaid(env, obj, eventId)) });
        if (ORDER_ID.test(orderId)) await markNote(env, orderId, 'stripe', 'awaiting_bank_confirmation', eventId);
        return respond({ received: true });
      case 'checkout.session.async_payment_succeeded':
        return respond({ received: true, ...(await stripeSessionPaid(env, obj, eventId)) });
      case 'checkout.session.async_payment_failed':
        if (ORDER_ID.test(orderId)) await markFailed(env, orderId, 'stripe', 'payment_failed', eventId);
        return respond({ received: true });
      case 'checkout.session.expired':
        if (ORDER_ID.test(orderId)) await markFailed(env, orderId, 'stripe', 'expired', eventId);
        return respond({ received: true });
      case 'charge.refunded': {
        const pi = str(obj.payment_intent);
        const amt = Number(obj.amount_refunded);
        if (pi && Number.isSafeInteger(amt) && amt > 0) await recordRefund(db, 'stripe_total_' + str(obj.id), pi, amt, 'COMPLETED', true);
        return respond({ received: true });
      }
      default:
        return respond({ received: true });
    }
  } catch (e) {
    await releaseEvent(db, eventId);
    console.error('Stripe pay webhook failed', String(e));
    return respond({ error: 'Temporary processing error.' }, 500);
  }
}

/* ---------------- PayPal: return (capture) and webhook ---------------- */

async function capturePaypal(env, orderId, paypalOrderId, eventId) {
  const pp = paypalState(env);
  if (pp.mode === 'disabled') return { ignored: 'disabled' };
  let r = await paypalApi(pp, `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, { method: 'POST', requestId: 'cap_' + paypalOrderId, body: {} });
  if (!r.ok && r.data?.details?.[0]?.issue === 'ORDER_ALREADY_CAPTURED') r = await paypalApi(pp, `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`);
  const unit = r.data?.purchase_units?.[0];
  const cap = unit?.payments?.captures?.[0];
  if (!r.ok || !cap) return { ignored: 'capture_failed' };
  if (str(unit.custom_id || unit.reference_id) !== orderId) return { ignored: 'order_mismatch' };
  if (cap.status === 'COMPLETED') {
    return markPaid(env, orderId, {
      provider: 'paypal', amount: Math.round(Number(cap.amount?.value) * 100), currency: cap.amount?.currency_code, paymentId: str(cap.id),
      email: str(r.data?.payer?.email_address), name: str([r.data?.payer?.name?.given_name, r.data?.payer?.name?.surname].filter(Boolean).join(' ')),
      providerRef: paypalOrderId, eventId
    });
  }
  if (cap.status === 'PENDING') { await markNote(env, orderId, 'paypal', 'paypal_pending_review', eventId); return { pending: true }; }
  if (cap.status === 'DECLINED' || cap.status === 'FAILED') { await markFailed(env, orderId, 'paypal', 'declined', eventId); return { failed: true }; }
  return { pending: true };
}
export async function handlePaypalReturn(request, env) {
  env = await payEnv(env);
  const url = new URL(request.url);
  const orderId = str(url.searchParams.get('id'));
  const token = str(url.searchParams.get('token'));
  const receipt = (id) => Response.redirect(`${url.origin}/pay-receipt.html?id=${encodeURIComponent(id)}`, 303);
  if (!ORDER_ID.test(orderId) || !/^[A-Z0-9]{10,40}$/.test(token) || !hasDb(env)) return Response.redirect(url.origin + '/pay', 303);
  await ensurePaySchema(env);
  const row = await env.ORDERS_DB.prepare('SELECT provider, provider_order_ref FROM orders WHERE session_id=?').bind(orderId).first();
  if (!row || row.provider !== 'paypal' || row.provider_order_ref !== token) return Response.redirect(url.origin + '/pay', 303);
  try { await capturePaypal(env, orderId, token, 'paypal_return_' + token); } catch (e) { console.error('PayPal capture', String(e)); }
  return receipt(orderId);
}
export async function handlePaypalWebhook(request, env) {
  env = await payEnv(env);
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const pp = paypalState(env);
  if (pp.mode === 'disabled' || !hasDb(env)) return respond({ error: 'Not configured.' }, 503);
  let raw;
  try { raw = await readLimitedText(request, 256000); } catch { return respond({ error: 'Payload too large.' }, 413); }
  let event;
  try { event = JSON.parse(raw); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const h = (n) => str(request.headers.get(n));
  const v = await paypalApi(pp, '/v1/notifications/verify-webhook-signature', { method: 'POST', body: {
    auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'),
    transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'), webhook_id: pp.hook, webhook_event: event
  } });
  if (!v.ok || v.data?.verification_status !== 'SUCCESS') return respond({ error: 'Invalid signature.' }, 401);
  const eventId = 'paypal_' + str(event.id);
  await ensurePaySchema(env);
  const db = env.ORDERS_DB;
  if (!(await claimEvent(db, eventId))) return respond({ received: true, duplicate: true });
  try {
    const res = event.resource || {};
    if (event.event_type === 'CHECKOUT.ORDER.APPROVED') {
      const orderId = str(res.purchase_units?.[0]?.custom_id);
      if (ORDER_ID.test(orderId)) return respond({ received: true, ...(await capturePaypal(env, orderId, str(res.id), eventId)) });
    } else if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
      const orderId = str(res.custom_id);
      if (ORDER_ID.test(orderId)) {
        return respond({ received: true, ...(await markPaid(env, orderId, {
          provider: 'paypal', amount: Math.round(Number(res.amount?.value) * 100), currency: res.amount?.currency_code, paymentId: str(res.id),
          providerRef: str(res.supplementary_data?.related_ids?.order_id) || null, eventId
        })) });
      }
    } else if (event.event_type === 'PAYMENT.CAPTURE.DENIED' || event.event_type === 'PAYMENT.CAPTURE.DECLINED') {
      const orderId = str(res.custom_id);
      if (ORDER_ID.test(orderId)) await markFailed(env, orderId, 'paypal', 'declined', eventId);
    } else if (event.event_type === 'PAYMENT.CAPTURE.REFUNDED' || event.event_type === 'PAYMENT.CAPTURE.REVERSED') {
      const up = (res.links || []).find((l) => l.rel === 'up')?.href || '';
      const captureId = (up.match(/captures\/([A-Z0-9]+)/) || [])[1];
      const amt = Math.round(Number(res.amount?.value) * 100);
      if (captureId && Number.isSafeInteger(amt) && amt > 0) await recordRefund(db, 'paypal_' + str(res.id), captureId, amt, res.status === 'COMPLETED' || event.event_type.endsWith('REVERSED') ? 'COMPLETED' : 'PENDING', true);
    }
    return respond({ received: true });
  } catch (e) {
    await releaseEvent(db, eventId);
    console.error('PayPal webhook failed', String(e));
    return respond({ error: 'Temporary processing error.' }, 500);
  }
}

/* ---------------- BitPay IPN (unsigned by design: every notification is re-verified with BitPay's API) ---------------- */

async function applyBitpayInvoice(env, inv, eventId) {
  const orderId = str(inv?.orderId);
  if (!ORDER_ID.test(orderId)) return { ignored: 'not_aiva_pay' };
  const row = await env.ORDERS_DB.prepare('SELECT provider, provider_order_ref FROM orders WHERE session_id=?').bind(orderId).first();
  if (!row || row.provider !== 'bitpay' || row.provider_order_ref !== str(inv.id)) return { ignored: 'invoice_mismatch' };
  const status = str(inv.status), ex = str(inv.exceptionStatus);
  const paidCcy = str(inv.transactionCurrency);
  if (status === 'confirmed' || status === 'complete') {
    return markPaid(env, orderId, {
      provider: 'bitpay', amount: Math.round(Number(inv.price) * 100), currency: inv.currency, paymentId: str(inv.id),
      email: str(inv.buyer?.email || inv.buyerProvidedEmail), providerRef: str(inv.id),
      note: paidCcy ? `crypto:${paidCcy}` : null, eventId
    });
  }
  if (status === 'paid') { await markNote(env, orderId, 'bitpay', 'awaiting_confirmations' + (paidCcy ? ':' + paidCcy : ''), eventId); return { pending: true }; }
  if (status === 'expired') { await markFailed(env, orderId, 'bitpay', ex === 'paidPartial' ? 'underpaid_expired' : 'expired', eventId); return { expired: true }; }
  if (status === 'invalid' || status === 'declined') { await markFailed(env, orderId, 'bitpay', status, eventId); return { failed: true }; }
  if (ex === 'paidPartial') await markNote(env, orderId, 'bitpay', 'underpaid', eventId);
  return { pending: true };
}
export async function handleBitpayIpn(request, env) {
  env = await payEnv(env);
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const bp = bitpayState(env);
  if (bp.mode === 'disabled' || !hasDb(env)) return respond({ error: 'Not configured.' }, 503);
  let body;
  try { body = JSON.parse(await readLimitedText(request, 64000)); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const id = str(body?.data?.id || body?.id);
  if (!/^[A-Za-z0-9]{8,64}$/.test(id)) return respond({ error: 'Invalid invoice.' }, 400);
  const { ok, data } = await bitpayInvoice(bp, id);
  if (!ok || !data || str(data.id) !== id) return respond({ error: 'Invoice could not be verified.' }, 502);
  await ensurePaySchema(env);
  const eventId = `bitpay_${id}_${str(data.status)}`;
  const db = env.ORDERS_DB;
  if (!(await claimEvent(db, eventId))) return respond({ received: true, duplicate: true });
  try {
    return respond({ received: true, ...(await applyBitpayInvoice(env, data, eventId)) });
  } catch (e) {
    await releaseEvent(db, eventId);
    console.error('BitPay IPN failed', String(e));
    return respond({ error: 'Temporary processing error.' }, 500);
  }
}

/* ---------------- Status for the receipt page ---------------- */

export async function handlePayStatus(request, env) {
  env = await payEnv(env);
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  const params = new URL(request.url).searchParams;
  const id = str(params.get('id') || params.get('orderId'));
  if (!ORDER_ID.test(id)) return respond({ error: 'Invalid payment reference.' }, 400);
  if (!hasDb(env)) return respond({ error: 'Payments are not configured.' }, 503);
  await ensurePaySchema(env);
  const db = env.ORDERS_DB;
  const read = () => db.prepare('SELECT session_id, provider, provider_order_ref, payment_status, review_reason, amount_total, expected_total, refunded_total, line_items_json, mode, created_at, paid_at FROM orders WHERE session_id=?').bind(id).first();
  let row = await read();
  if (!row) return respond({ error: 'Payment not found.' }, 404);
  let items = [];
  try { items = JSON.parse(row.line_items_json || '[]'); } catch { items = []; }
  const pay = items.find((i) => i?.kind === 'aiva-pay');
  if (!pay) return respond({ error: 'Payment not found.' }, 404);
  let confirming = false;
  /* While a payment is pending, ask the provider directly (authenticated) so the receipt updates even if a webhook is delayed. */
  if (row.payment_status === 'pending') {
    try {
      if (row.provider === 'stripe' && row.provider_order_ref) {
        const st = stripeState(env);
        if (st.mode !== 'disabled') {
          const r = await stripeApi(st, '/v1/checkout/sessions/' + encodeURIComponent(row.provider_order_ref));
          if (r.ok && r.data?.payment_status === 'paid') await stripeSessionPaid(env, r.data, 'stripe_poll_' + row.provider_order_ref);
        }
      } else if (row.provider === 'bitpay' && row.provider_order_ref) {
        const bp = bitpayState(env);
        if (bp.mode !== 'disabled') {
          const r = await bitpayInvoice(bp, row.provider_order_ref);
          if (r.ok && r.data) await applyBitpayInvoice(env, r.data, `bitpay_poll_${row.provider_order_ref}_${str(r.data.status)}_${now()}`);
        }
      } else if (row.provider === 'square') {
        const sq = await squareState(env);
        if (sq.mode !== 'disabled') {
          const r = await squareFetch(sq.env, '/v2/orders/' + encodeURIComponent(id));
          const o = r.data?.order;
          confirming = !!(r.ok && o?.metadata?.source === ORDER_SOURCE && (o.state === 'COMPLETED' || (Array.isArray(o.tenders) && o.tenders.length)));
        }
      }
    } catch (e) { console.error('pay status provider check', String(e)); }
    row = await read();
  }
  const reason = str(row.review_reason);
  let status = row.payment_status;
  if (status === 'failed' && /expired/.test(reason)) status = 'expired';
  if (status === 'pending' && (confirming || /^awaiting|pending_review/.test(reason))) status = 'confirming';
  /* An unpaid bank transfer shows the details again, so the customer can still send it from this page. */
  const bankInfo = row.provider === 'bank' && status === 'pending' && BANK_REF.test(str(row.provider_order_ref)) ? bankDetails(env) : null;
  return respond({
    id: row.session_id, status, provider: row.provider, method: pay.method, reference: pay.reference || '', requestId: pay.requestId || null,
    ...(pay.part ? { part: pay.part, purpose: pay.purpose || null } : {}),
    amountPence: Number(row.expected_total), currency: 'GBP', refundedPence: Number(row.refunded_total) || 0, test: row.mode === 'test',
    createdAt: row.created_at, paidAt: row.paid_at || null, crypto: /crypto:|awaiting_confirmations:/.test(reason) ? reason.split(':')[1] : null,
    ...(bankInfo ? { bank: { ...bankInfo, reference: row.provider_order_ref, amountPence: Number(row.expected_total) } } : {})
  });
}

/* ---------------- Merchant activation: connect webhooks, verify accounts, go live ---------------- */

const STRIPE_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'checkout.session.expired', 'charge.refunded'];
const PAYPAL_EVENTS = ['CHECKOUT.ORDER.APPROVED', 'PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.DECLINED',
  'PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED'];
/* Stripe account capability → /pay method id. Only capabilities Stripe reports as "active" are offered. */
const STRIPE_CAPS = { card_payments: 'card', alipay_payments: 'alipay', wechat_pay_payments: 'wechat_pay', klarna_payments: 'klarna',
  afterpay_clearpay_payments: 'afterpay_clearpay', pay_by_bank_payments: 'pay_by_bank' };

function stripeLiveKey(env) {
  const k = str(env.STRIPE_LIVE_SECRET_KEY);
  return /^(sk|rk)_live_/.test(k) ? k : '';
}
async function stripeAccountCheck(key) {
  const r = await stripeApi({ key }, '/v1/account');
  if (!r.ok) return { ok: false, error: r.data?.error?.message || 'Stripe rejected the API key.' };
  const caps = r.data.capabilities || {};
  const methods = Object.entries(STRIPE_CAPS).filter(([c]) => caps[c] === 'active').map(([, m]) => m);
  if (methods.includes('card')) methods.push('apple_pay', 'google_pay');
  return { ok: true, chargesEnabled: r.data.charges_enabled === true, payoutsEnabled: r.data.payouts_enabled === true,
    country: r.data.country, methods, pending: Object.entries(STRIPE_CAPS).filter(([c]) => caps[c] && caps[c] !== 'active').map(([c, m]) => `${m}:${caps[c]}`) };
}

async function providerReport(env, origin, raw = env) {
  const sq = await squareState(env);
  const bk = bankState(env);
  const out = {
    /* The full account number is never sent back to the browser: the owner sees the last four digits. */
    bank: { mode: bk.mode, configured: !!bk.details, accountName: bk.details?.accountName || '', sortCode: bk.details?.sortCode || '',
      accountEnding: bk.details ? bk.details.accountNumber.slice(-4) : '', updatedAt: Number(env.AIVA_BANK_UPDATED_AT) || null,
      lockedByCloudflare: bankDetailsFromCloudflare(raw),
      /* The owner's private link: the only place bank transfer appears. Sent only to the merchant dashboard. */
      privateLink: PRIVATE_KEY.test(str(env.AIVA_PRIVATE_PAY_KEY)) ? `${origin}/pay-private?k=${env.AIVA_PRIVATE_PAY_KEY}` : null },
    square: { mode: sq.mode, credentials: squareConfigured(withSquareCredentials(env)), clearpay: yes(env.SQUARE_CLEARPAY_ENABLED) },
    stripe: { mode: stripeState(env).mode, credentials: !!stripeLiveKey(env), webhook: str(env.STRIPE_LIVE_WEBHOOK_SECRET).startsWith('whsec_'),
      approved: yes(env.STRIPE_LIVE_PAYMENTS_APPROVED), methods: csv(env.STRIPE_PAY_METHODS) },
    paypal: { mode: paypalState(env).mode, credentials: !!(str(env.PAYPAL_CLIENT_ID) && str(env.PAYPAL_CLIENT_SECRET)), webhook: !!str(env.PAYPAL_WEBHOOK_ID),
      approved: yes(env.PAYPAL_LIVE_PAYMENTS_APPROVED), environment: (str(env.PAYPAL_ENVIRONMENT) || 'live').toLowerCase() },
    bitpay: { mode: bitpayState(env).mode, credentials: !!str(env.BITPAY_API_TOKEN), approved: yes(env.BITPAY_LIVE_PAYMENTS_APPROVED),
      currencies: csv(env.BITPAY_CURRENCIES || 'BTC,ETH,USDC') },
    webhookUrls: { stripe: origin + '/api/stripe-pay-webhook', paypal: origin + '/api/paypal-webhook', bitpay: origin + '/api/bitpay-ipn', square: str(env.SQUARE_WEBHOOK_NOTIFICATION_URL) }
  };
  if (out.stripe.credentials) {
    try { out.stripe.account = await stripeAccountCheck(stripeLiveKey(env)); } catch { out.stripe.account = { ok: false, error: 'Stripe could not be reached.' }; }
  }
  return out;
}

async function connectStripe(env, origin) {
  const key = stripeLiveKey(env);
  if (!key) return { ok: false, error: 'Add STRIPE_LIVE_SECRET_KEY (sk_live_… or a restricted rk_live_… key) in Cloudflare first.' };
  const acct = await stripeAccountCheck(key);
  if (!acct.ok) return acct;
  if (!acct.chargesEnabled) return { ok: false, error: 'Stripe has not enabled live charges yet. Finish activation in the Stripe Dashboard.', account: acct };
  if (!acct.methods.length) return { ok: false, error: 'No Stripe payment method is active yet.', account: acct };
  const url = origin + '/api/stripe-pay-webhook';
  const st = { key };
  const list = await stripeApi(st, '/v1/webhook_endpoints?limit=100');
  /* A signing secret is only returned on creation, so an existing endpoint for this URL is replaced. */
  for (const w of list.data?.data || []) if (w.url === url) await stripeApi(st, '/v1/webhook_endpoints/' + w.id, { method: 'DELETE' });
  const created = await stripeApi(st, '/v1/webhook_endpoints', { method: 'POST', idem: 'aivapay_wh_' + crypto.randomUUID(),
    body: { url, description: 'Aiva Pay (aivatrading.uk/pay)', enabled_events: Object.fromEntries(STRIPE_EVENTS.map((e, i) => [i, e])) } });
  if (!created.ok || !str(created.data?.secret).startsWith('whsec_')) return { ok: false, error: 'Stripe webhook could not be created: ' + (created.data?.error?.message || created.status) };
  await setConfig(env, { STRIPE_LIVE_WEBHOOK_SECRET: created.data.secret, STRIPE_PAY_METHODS: acct.methods.join(',') });
  return { ok: true, methods: acct.methods, pending: acct.pending };
}

async function connectPaypal(env, origin) {
  if (!str(env.PAYPAL_CLIENT_ID) || !str(env.PAYPAL_CLIENT_SECRET)) return { ok: false, error: 'Add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in Cloudflare first.' };
  const live = (str(env.PAYPAL_ENVIRONMENT) || 'live').toLowerCase() === 'live';
  const pp = { id: str(env.PAYPAL_CLIENT_ID), secret: str(env.PAYPAL_CLIENT_SECRET), base: live ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com' };
  let list;
  try { list = await paypalApi(pp, '/v1/notifications/webhooks'); } catch { return { ok: false, error: 'PayPal rejected the client ID / secret (check they are the Live app credentials).' }; }
  const url = origin + '/api/paypal-webhook';
  let hook = (list.data?.webhooks || []).find((w) => w.url === url);
  if (!hook) {
    const c = await paypalApi(pp, '/v1/notifications/webhooks', { method: 'POST', body: { url, event_types: PAYPAL_EVENTS.map((name) => ({ name })) } });
    if (!c.ok || !c.data?.id) return { ok: false, error: 'PayPal webhook could not be created: ' + (c.data?.message || c.status) };
    hook = c.data;
  }
  await setConfig(env, { PAYPAL_WEBHOOK_ID: hook.id });
  return { ok: true, webhookId: hook.id, environment: live ? 'live' : 'sandbox' };
}

async function checkBitpay(env, origin) {
  const token = str(env.BITPAY_API_TOKEN);
  if (!token) return { ok: false, error: 'Add BITPAY_API_TOKEN (Point-of-Sale token) in Cloudflare first.' };
  const base = ['test', 'testnet', 'sandbox'].includes(str(env.BITPAY_ENVIRONMENT).toLowerCase()) ? 'https://test.bitpay.com' : 'https://bitpay.com';
  /* A £1 invoice proves the token can create invoices; it is never paid and expires by itself. */
  const res = await timedFetch(base + '/invoices', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Accept-Version': '2.0.0' },
    body: JSON.stringify({ token, price: 1, currency: 'GBP', orderId: 'aiva-pay-connection-check', itemDesc: 'Aiva Pay connection check (not payable)', notificationURL: origin + '/api/bitpay-ipn' }) });
  const d = (await jsonOf(res))?.data;
  if (!res.ok || !d?.id) return { ok: false, error: 'BitPay rejected the token. Use a Point-of-Sale (pos) facade token from an approved merchant account.' };
  return { ok: true };
}

/* Bank details are typed by the owner into the merchant dashboard (never sent through chat or committed to the repository). */
async function saveBank(env, raw, data) {
  if (bankDetailsFromCloudflare(raw)) {
    return { ok: false, error: 'Your bank details are set as Cloudflare variables, which take precedence. Change them in Cloudflare, or delete those variables to manage them here.' };
  }
  const accountName = cleanText(data?.accountName, 70);
  const sort = digitsOf(data?.sortCode), accountNumber = digitsOf(data?.accountNumber);
  if (accountName.length < 2) return { ok: false, error: 'Enter the account name exactly as your bank shows it.' };
  if (!/^\d{6}$/.test(sort)) return { ok: false, error: 'The sort code must be 6 digits, for example 12-34-56.' };
  if (!/^\d{8}$/.test(accountNumber)) return { ok: false, error: 'The account number must be 8 digits.' };
  await setConfig(env, { AIVA_BANK_ACCOUNT_NAME: accountName, AIVA_BANK_SORT_CODE: sort, AIVA_BANK_ACCOUNT_NUMBER: accountNumber,
    AIVA_BANK_TRANSFER_ENABLED: 'true', AIVA_BANK_UPDATED_AT: String(now()),
    ...(PRIVATE_KEY.test(str(env.AIVA_PRIVATE_PAY_KEY)) ? {} : { AIVA_PRIVATE_PAY_KEY: newPrivateKey() }) });
  return { ok: true };
}

export async function handleAdminPaySetup(request, env) {
  if (!merchantAuthorised(request, env)) return respond({ error: 'Unauthorized.' }, 401);
  if (!hasDb(env)) return respond({ error: 'Order database not configured.' }, 503);
  const origin = new URL(request.url).origin;
  const raw = env;
  env = await payEnv(env);
  if (request.method === 'GET') return respond(await providerReport(env, origin, raw));
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  let data;
  try { data = JSON.parse(await readLimitedText(request, 2048)); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const provider = str(data?.provider), action = str(data?.action);
  let result;
  try {
    if (provider === 'square' && action === 'clearpay') {
      await setConfig(env, { SQUARE_CLEARPAY_ENABLED: data.enabled === true ? 'true' : 'false' });
      result = { ok: true };
    } else if (provider === 'bank' && action === 'save') {
      result = await saveBank(env, raw, data);
    } else if (provider === 'bank' && action === 'activate') {
      result = bankDetails(env) ? { ok: true } : { ok: false, error: 'Save your bank details first.' };
      if (result.ok) await setConfig(env, { AIVA_BANK_TRANSFER_ENABLED: 'true', ...(PRIVATE_KEY.test(str(env.AIVA_PRIVATE_PAY_KEY)) ? {} : { AIVA_PRIVATE_PAY_KEY: newPrivateKey() }) });
    } else if (provider === 'bank' && action === 'new_private_link') {
      /* A new private QR: the old link stops showing bank transfer at once. */
      if (str(raw.AIVA_PRIVATE_PAY_KEY)) result = { ok: false, error: 'The private key is set as a Cloudflare variable (AIVA_PRIVATE_PAY_KEY). Change it there.' };
      else { await setConfig(env, { AIVA_PRIVATE_PAY_KEY: newPrivateKey() }); result = { ok: true }; }
    } else if (provider === 'bank' && action === 'deactivate') {
      await setConfig(env, { AIVA_BANK_TRANSFER_ENABLED: 'false' });
      result = { ok: true };
    } else if (action === 'deactivate' && ['stripe', 'paypal', 'bitpay'].includes(provider)) {
      await setConfig(env, { [provider.toUpperCase() + '_LIVE_PAYMENTS_APPROVED']: 'false' });
      result = { ok: true };
    } else if (action === 'activate' && provider === 'stripe') {
      result = await connectStripe(env, origin);
      if (result.ok) await setConfig(env, { STRIPE_LIVE_PAYMENTS_APPROVED: 'true' });
    } else if (action === 'activate' && provider === 'paypal') {
      result = await connectPaypal(env, origin);
      if (result.ok && result.environment === 'live') await setConfig(env, { PAYPAL_LIVE_PAYMENTS_APPROVED: 'true' });
    } else if (action === 'activate' && provider === 'bitpay') {
      result = await checkBitpay(env, origin);
      if (result.ok) await setConfig(env, { BITPAY_LIVE_PAYMENTS_APPROVED: 'true' });
    } else {
      return respond({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    console.error('pay setup', provider, String(e));
    result = { ok: false, error: 'The provider could not be reached. Try again.' };
  }
  /* Re-read the stored settings from the original environment so the report shows exactly what is now saved. */
  const report = await providerReport(await payEnv(raw), origin, raw);
  return respond({ ...result, report }, result.ok ? 200 : 409);
}

/* ---------------- Bank transfers: the owner confirms arrival from the merchant dashboard ---------------- */

export async function handleAdminBankTransfer(request, env) {
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  if (!merchantAuthorised(request, env)) return respond({ error: 'Unauthorized.' }, 401);
  if (!hasDb(env)) return respond({ error: 'Order database not configured.' }, 503);
  let data;
  try { data = JSON.parse(await readLimitedText(request, 2048)); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const orderId = str(data?.orderId), action = str(data?.action);
  if (!ORDER_ID.test(orderId)) return respond({ error: 'A valid orderId is required.' }, 400);
  await ensurePaySchema(env);
  const row = await env.ORDERS_DB.prepare('SELECT provider, provider_order_ref, expected_total, payment_status FROM orders WHERE session_id=?').bind(orderId).first();
  if (!row || row.provider !== 'bank' || !BANK_REF.test(str(row.provider_order_ref))) return respond({ error: 'Unknown bank transfer.' }, 404);
  if (action === 'received') {
    if (row.payment_status !== 'pending' && row.payment_status !== 'failed') return respond({ error: `This transfer is already ${row.payment_status}.` }, 409);
    const r = await markPaid(env, orderId, { provider: 'bank', amount: Number(row.expected_total), currency: 'GBP',
      paymentId: 'bank_' + row.provider_order_ref, providerRef: row.provider_order_ref, eventId: 'bank_received_' + orderId });
    return respond({ ok: !!r.paid, ...r }, r.paid ? 200 : 409);
  }
  if (action === 'not_received') {
    if (row.payment_status !== 'pending') return respond({ error: `This transfer is already ${row.payment_status}.` }, 409);
    await markFailed(env, orderId, 'bank', 'not_received', 'bank_not_received_' + orderId);
    return respond({ ok: true });
  }
  return respond({ error: 'Unknown action.' }, 400);
}

/* ---------------- Refunds from the merchant dashboard ---------------- */

export async function handlePayRefund(request, env, squareRefund) {
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  if (!merchantAuthorised(request, env)) return respond({ error: 'Unauthorized.' }, 401);
  if (!hasDb(env)) return respond({ error: 'Order database not configured.' }, 503);
  env = await payEnv(env);
  let raw, data;
  try { raw = await readLimitedText(request, 4096); data = JSON.parse(raw); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  const orderId = str(data?.orderId);
  if (!ORDER_ID.test(orderId)) return respond({ error: 'A valid orderId is required.' }, 400);
  const row = await env.ORDERS_DB.prepare('SELECT provider, payment_id, amount_total, refunded_total, payment_status FROM orders WHERE session_id=?').bind(orderId).first();
  if (!row) return respond({ error: 'Unknown payment.' }, 404);
  const prov = row.provider || 'square';
  if (prov === 'square') {
    return squareRefund(new Request(request.url, { method: 'POST', headers: request.headers, body: raw }), env);
  }
  if (row.payment_status !== 'paid' || !row.payment_id) return respond({ error: 'Only completed payments can be refunded.' }, 409);
  const remaining = Number(row.amount_total) - (Number(row.refunded_total) || 0);
  const amount = data?.amountPence === undefined ? remaining : data.amountPence;
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > remaining) return respond({ error: 'Invalid refund amount.' }, 400);
  const idem = `aivarefund_${orderId}_${Number(row.refunded_total) || 0}_${amount}`;
  if (prov === 'stripe') {
    const st = stripeState(env);
    if (st.mode === 'disabled') return respond({ error: 'Stripe is not connected.' }, 503);
    const r = await stripeApi(st, '/v1/refunds', { method: 'POST', idem, body: { payment_intent: row.payment_id, amount, reason: 'requested_by_customer', metadata: { aiva_order_id: orderId } } });
    if (!r.ok || !r.data?.id) return respond({ error: 'Stripe refund failed: ' + (r.data?.error?.message || r.status) }, 502);
    const ch = await stripeApi(st, '/v1/charges/' + encodeURIComponent(r.data.charge));
    const total = Number(ch.data?.amount_refunded);
    if (ch.ok && Number.isSafeInteger(total) && total > 0) {
      await recordRefund(env.ORDERS_DB, 'stripe_total_' + str(ch.data.id), row.payment_id, total, r.data.status === 'succeeded' ? 'COMPLETED' : 'PENDING', true);
    }
    return respond({ ok: true, refundId: r.data.id, status: r.data.status, amountPence: amount });
  }
  if (prov === 'paypal') {
    const pp = paypalState(env);
    if (pp.mode === 'disabled') return respond({ error: 'PayPal is not connected.' }, 503);
    const r = await paypalApi(pp, `/v2/payments/captures/${encodeURIComponent(row.payment_id)}/refund`, { method: 'POST', requestId: idem,
      body: { amount: { value: pounds(amount), currency_code: 'GBP' }, note_to_payer: 'Refund from Aiva Trading Limited' } });
    if (!r.ok || !r.data?.id) return respond({ error: 'PayPal refund failed: ' + (r.data?.details?.[0]?.issue || r.data?.message || r.status) }, 502);
    await recordRefund(env.ORDERS_DB, 'paypal_' + str(r.data.id), row.payment_id, amount, r.data.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING', true);
    return respond({ ok: true, refundId: r.data.id, status: r.data.status, amountPence: amount });
  }
  if (prov === 'bank') {
    /* A bank transfer is refunded by the owner from their banking app (the payer's details are on the bank statement).
       This records the refund the owner has already sent, so the history and receipt stay correct. */
    await recordRefund(env.ORDERS_DB, idem.replace('aivarefund_', 'bank_refund_'), row.payment_id, amount, 'COMPLETED', false);
    return respond({ ok: true, recorded: true, status: 'COMPLETED', amountPence: amount });
  }
  return respond({ error: 'Cryptocurrency refunds need the customer’s wallet address, so they are made in the BitPay dashboard (Payments → select invoice → Refund).' }, 409);
}
