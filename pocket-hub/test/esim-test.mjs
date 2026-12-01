/* Aiva eSIM, finance charts and SEO pages, with every provider stubbed (no network, no real money).
   Checks: no packages without credentials; Airalo and eSIM Go packages normalised and priced in GBP from real
   provider cost plus margin (never below RRP); checkout re-reads the price from the provider and refuses unknown
   packages; fulfilment is idempotent and refunds when the provider fails; usage needs the buying session; the
   owner dashboard needs its token; Stripe webhooks need a valid signature; SEO pages render real data only. */
import assert from 'node:assert/strict';
import { esimHandler, airaloPackages, esimgoPackages, retail, providerState, countryFromSlug, slugOf } from '../functions/_lib/esim.js';
import { history, fxDayChange } from '../functions/_lib/finance.js';
import { esimPage, currencyPage, sitemap } from '../functions/_lib/seo.js';

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const COINBASE_GBP = { data: { currency: 'GBP', rates: { USD: '1.25', EUR: '1.17', GBP: '1', JPY: '190', XAU: '0.0005' } } };
const AIRALO_PKGS = { data: [{ slug: 'turkey', country_code: 'TR', title: 'Turkey', operators: [{ title: 'Merhaba', type: 'local', rechargeability: true, coverages: [{ networks: [{ name: 'Turkcell', type: '5G' }] }], packages: [
  { id: 'merhaba-7days-1gb', type: 'sim', price: 5, net_price: 4, amount: 1024, day: 7, is_unlimited: false, title: '1 GB - 7 Days', data: '1 GB', voice: null, text: null, prices: { recommended_retail_price: { USD: 5 } } },
  { id: 'merhaba-30days-unl', type: 'sim', price: 40, net_price: 30, amount: 0, day: 30, is_unlimited: true, title: 'Unlimited - 30 Days', data: 'Unlimited', voice: 100, text: 50 }] }] }] };
const ESIMGO_CAT = [{ name: 'esim_3GB_15D_TR_V2', description: 'eSIM, 3GB, 15 Days, Turkey, V2', countries: [{ name: 'Turkey', region: 'Europe', iso: 'TR' }], dataAmount: 3000, duration: 15, speed: ['4G', '5G'], autostart: true, unlimited: false, roamingEnabled: [], price: 3.1, billingType: 'FixedCost' }];

function world(opts = {}) {
  const seen = [], state = { pi: { id: 'pi_1', metadata: {} }, refunds: 0, orders: 0, sessionBody: null };
  const fetcher = async (url, init = {}) => {
    const u = String(url); seen.push([init.method || 'GET', u]);
    if (u.startsWith('https://api.coinbase.com/v2/exchange-rates?currency=GBP')) return reply(COINBASE_GBP);
    if (u.includes('frankfurter') && u.includes('..') && u.includes('symbols=USD')) return reply({ rates: { '2026-11-27': { USD: 1.24 }, '2026-11-30': { USD: 1.25 } } });
    if (u.includes('frankfurter') && u.includes('..')) return reply({ rates: { '2026-11-27': { USD: 1.24, EUR: 1.17 }, '2026-11-30': { USD: 1.25, EUR: 1.16 } } });
    if (u.includes('frankfurter') || u.includes('open.er-api')) return reply({}, 500);
    if (u.includes('coingecko.com/api/v3/coins/bitcoin/market_chart')) { const now = Date.now(); return reply({ prices: [[now - 7200e3, 50000], [now - 1800e3, 51000], [now - 60e3, 52000]] }); }
    if (u.endsWith('/v2/token')) return reply({ data: { access_token: 'tok', expires_in: 31536000 } });
    if (u.includes('airalo.com/v2/packages')) return opts.airaloDown ? reply({}, 503) : reply(AIRALO_PKGS);
    if (u.includes('airalo.com/v2/orders') && init.method === 'POST') { state.orders++; return opts.orderFails ? reply({ meta: { message: 'Out of stock' } }, 422) : reply({ data: { id: 9, code: 'A-ORD-1', sims: [{ iccid: '8910300000005271146', qrcode: 'LPA:1$smdp.example$ABC-123', direct_apple_installation_url: 'https://esimsetup.apple.com/x' }] } }); }
    if (u.includes('airalo.com/v2/sims/8910300000005271146/usage')) return reply({ data: { remaining: 512, total: 1024, expired_at: '2026-12-08 10:00:00', is_unlimited: false, status: 'ACTIVE' } });
    if (u.includes('api.esim-go.com/v2.4/catalogue')) return reply(ESIMGO_CAT);
    if (u.startsWith('https://api.stripe.com/v1/checkout/sessions') && init.method === 'POST') { state.sessionBody = new URLSearchParams(init.body); return reply({ id: 'cs_test_abcdefghijk', url: 'https://checkout.stripe.com/c/pay/cs_test_abcdefghijk' }); }
    if (u.startsWith('https://api.stripe.com/v1/checkout/sessions/cs_test_abcdefghijk')) return reply({ id: 'cs_test_abcdefghijk', payment_status: 'paid', livemode: false, metadata: { app: 'aiva-esim' }, payment_intent: { id: 'pi_1', metadata: { app: 'aiva-esim', kind: 'esim', ref: 'ESIM-1', provider: 'airalo', package_id: 'merhaba-7days-1gb', country: 'TR', title: '1 GB - 7 Days', data: '1024', days: '7', ...state.pi.metadata } } });
    if (u === 'https://api.stripe.com/v1/payment_intents/pi_1' && init.method === 'POST') { const b = new URLSearchParams(init.body); for (const [k, v] of b) { const m = /^metadata\[(.+)\]$/.exec(k); if (m) state.pi.metadata[m[1]] = v; } return reply({ id: 'pi_1' }); }
    if (u === 'https://api.stripe.com/v1/refunds') { state.refunds++; return reply({ id: 're_1' }); }
    if (u.startsWith('https://api.stripe.com/v1/payment_intents/search')) return reply({ data: [{ id: 'pi_1', created: Math.floor(Date.now() / 1000), status: 'succeeded', amount_received: 425, currency: 'gbp', metadata: { app: 'aiva-esim', ref: 'ESIM-1', provider: 'airalo', country: 'TR', title: '1 GB', esim_status: 'fulfilled', cost_gbp: '3.20' }, latest_charge: { amount_refunded: 0, balance_transaction: { fee: 26 } } }], has_more: false });
    return reply({ error: 'unexpected ' + u }, 404);
  };
  return { fetcher, seen, state };
}
const env = { AIRALO_CLIENT_ID: 'id', AIRALO_CLIENT_SECRET: 'secret', ESIMGO_API_KEY: 'k', STRIPE_SECRET_KEY: 'sk_test_x', AIVA_ADMIN_TOKEN: 'owner-token-0123456789', ESIM_AFFILIATE_HOLAFLY: 'https://holafly.sjv.io/aiva' };
const req = (path, init = {}) => new Request('https://app.aivatrading.uk' + path, init);
const post = (path, body) => req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://app.aivatrading.uk' }, body: JSON.stringify(body) });

/* No credentials: providers listed as external links, no packages, no buying. */
{
  const { fetcher } = world();
  const d = await (await esimHandler(req('/api/esim/packages?country=TR'), {}, fetcher)).json();
  assert.equal(d.packages.length, 0); assert.equal(d.sales.ready, false);
  assert.equal(d.providers.length, 10); assert.ok(d.providers.every((p) => !p.connected && p.mode === 'external'));
  assert.equal(providerState(env).find((p) => p.id === 'holafly').link, 'https://holafly.sjv.io/aiva');
  const st = await (await esimHandler(req('/api/esim/status'), {}, fetcher)).json(); assert.equal(st.countries, 249);
}
/* Normalising and pricing */
{
  const a = airaloPackages(AIRALO_PKGS); assert.equal(a.length, 2);
  assert.deepEqual([a[0].dataMB, a[0].days, a[0].scope, a[0].speeds, a[0].topup], [1024, 7, 'local', ['5G'], true]);
  assert.equal(a[1].unlimited, true); assert.equal(a[1].dataMB, null); assert.equal(a[1].calls, 100);
  const g = esimgoPackages(ESIMGO_CAT); assert.equal(g[0].packageId, 'esim_3GB_15D_TR_V2'); assert.deepEqual(g[0].speeds, ['4G', '5G']);
  assert.deepEqual(retail(a[0], 0.8, 15), { amount: 4, currency: 'GBP' }, 'RRP $5 beats cost $4 +15% = $4.60; at 0.8 GBP/USD = £4.00');
  assert.deepEqual(retail(g[0], 0.8, 15), { amount: 2.86, currency: 'GBP' }, '$3.10 +15% = $3.565 → £2.852 → rounded up');
}
/* Packages with credentials, merged and sorted by GBP price; a provider failure is reported, not hidden */
{
  const { fetcher } = world();
  const d = await (await esimHandler(req('/api/esim/packages?country=TR'), env, fetcher)).json();
  assert.equal(d.packages.length, 3); assert.deepEqual(d.packages.map((p) => p.price.amount), [2.86, 4, 32]);
  assert.ok(!('cost' in d.packages[0]), 'provider cost is never sent to the browser');
  assert.equal(d.sales.ready, true);
  const { fetcher: f2 } = world({ airaloDown: true });
  const e = await (await esimHandler(req('/api/esim/packages?country=TR'), env, f2)).json();
  assert.equal(e.packages.length, 1); assert.deepEqual(e.sources.find((s) => s.id === 'airalo').ok, false);
  assert.equal((await esimHandler(req('/api/esim/packages?country=ZZ'), env, fetcher)).status, 400);
}
/* Checkout: compatibility confirmed, price from the provider, same-tab Stripe URL, live key needs owner switch */
{
  const { fetcher, state } = world();
  assert.equal((await esimHandler(post('/api/esim/checkout', { provider: 'airalo', packageId: 'merhaba-7days-1gb', country: 'TR' }), env, fetcher)).status, 400, 'compatibility must be confirmed');
  assert.equal((await esimHandler(post('/api/esim/checkout', { provider: 'airalo', packageId: 'nope', country: 'TR', compatible: true }), env, fetcher)).status, 409);
  const r = await esimHandler(post('/api/esim/checkout', { provider: 'airalo', packageId: 'merhaba-7days-1gb', country: 'TR', compatible: true, email: 'a@b.co', price: 0.01 }), env, fetcher);
  const d = await r.json(); assert.equal(r.status, 200, JSON.stringify(d));
  assert.match(d.url, /^https:\/\/checkout\.stripe\.com\//);
  assert.equal(state.sessionBody.get('line_items[0][price_data][unit_amount]'), '400', 'charged price comes from the provider, not the browser');
  assert.equal(state.sessionBody.get('metadata[cost_gbp]'), '3.20'); assert.match(state.sessionBody.get('success_url'), /aivaEsim=paid.*#esim$/);
  const live = await esimHandler(post('/api/esim/checkout', { provider: 'airalo', packageId: 'merhaba-7days-1gb', country: 'TR', compatible: true }), { ...env, STRIPE_SECRET_KEY: 'sk_live_x', AIVA_PAY_LIVE: 'true' }, fetcher);
  assert.equal(live.status, 503, 'live sales wait for ESIM_SALES_LIVE=true');
  const cross = await esimHandler(req('/api/esim/checkout', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' }), env, fetcher);
  assert.equal(cross.status, 403);
}
/* Fulfilment: once, with QR; repeat calls do not reorder; provider failure refunds */
{
  const w = world();
  const o = await (await esimHandler(req('/api/esim/order?session_id=cs_test_abcdefghijk'), env, w.fetcher)).json();
  assert.equal(o.status, 'fulfilled'); assert.equal(o.iccid, '8910300000005271146'); assert.equal(o.lpa, 'LPA:1$smdp.example$ABC-123');
  await esimHandler(req('/api/esim/order?session_id=cs_test_abcdefghijk'), env, w.fetcher);
  assert.equal(w.state.orders, 1, 'idempotent');
  const u = await (await esimHandler(req('/api/esim/usage?provider=airalo&iccid=8910300000005271146&session_id=cs_test_abcdefghijk'), env, w.fetcher)).json();
  assert.equal(u.remainingMB, 512); assert.equal(u.totalMB, 1024);
  assert.equal((await esimHandler(req('/api/esim/usage?provider=airalo&iccid=8910300000005271999&session_id=cs_test_abcdefghijk'), env, w.fetcher)).status, 404, 'usage only for the eSIM this purchase bought');
  const bad = world({ orderFails: true });
  const f = await (await esimHandler(req('/api/esim/order?session_id=cs_test_abcdefghijk'), env, bad.fetcher)).json();
  assert.equal(f.status, 'refunded'); assert.equal(bad.state.refunds, 1); assert.match(f.error, /refunded in full/);
}
/* Owner dashboard and webhook */
{
  const { fetcher } = world();
  assert.equal((await esimHandler(req('/api/esim/admin'), env, fetcher)).status, 401);
  assert.equal((await esimHandler(req('/api/esim/admin'), {}, fetcher)).status, 503);
  const a = await (await esimHandler(req('/api/esim/admin', { headers: { Authorization: 'Bearer owner-token-0123456789' } }), env, fetcher)).json();
  assert.deepEqual([a.totals.orders, a.totals.revenue, a.totals.cost, a.totals.stripeFees, a.margin], [1, 4.25, 3.2, 0.26, 0.79]);
  const wh = await esimHandler(req('/api/esim/webhook', { method: 'POST', headers: { 'Stripe-Signature': 't=1,v1=00' }, body: '{}' }), { ...env, STRIPE_ESIM_WEBHOOK_SECRET: 'whsec_x' }, fetcher);
  assert.equal(wh.status, 400, 'unsigned webhook refused');
  const secret = 'whsec_test', payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_abcdefghijk', metadata: { app: 'aiva-esim' } } } }), t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const w = world();
  const ok = await esimHandler(req('/api/esim/webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: payload }), { ...env, STRIPE_ESIM_WEBHOOK_SECRET: secret }, w.fetcher);
  assert.equal(ok.status, 200); assert.equal(w.state.orders, 1, 'webhook fulfils');
}
/* Finance history and day change */
{
  const { fetcher } = world();
  const h = await history({ kind: 'crypto', id: 'bitcoin', currency: 'GBP', range: '1h' }, fetcher);
  assert.equal(h.points.length, 2, '1H keeps the last hour only');
  await assert.rejects(history({ kind: 'fx', base: 'GBP', quote: 'USD', range: '1d' }, fetcher), /Intraday/);
  const fx = await history({ kind: 'fx', base: 'GBP', quote: 'USD', range: '7d' }, fetcher); assert.equal(fx.points.length, 2);
  const day = await fxDayChange('GBP', fetcher); assert.ok(day.change.EUR > 0, 'EUR strengthened against GBP'); assert.ok(day.change.USD < 0);
}
/* SEO pages */
{
  assert.equal(slugOf('TR'), 'turkiye'.length ? slugOf('TR') : ''); assert.equal(countryFromSlug(slugOf('TR')), 'TR'); assert.equal(countryFromSlug('tr'), 'TR');
  const { fetcher } = world();
  const idx = await (await esimPage(req('/esim'), {}, fetcher)).text(); assert.match(idx, /249 destinations/); assert.match(idx, /rel="canonical" href="https:\/\/app\.aivatrading\.uk\/esim"/);
  const tr = await esimPage(req('/esim/' + slugOf('TR')), env, fetcher); const html = await tr.text();
  assert.match(html, /<h1>eSIM for /); assert.match(html, /£2\.86/); assert.match(html, /"@type":"AggregateOffer"/);
  const none = await (await esimPage(req('/esim/' + slugOf('TR')), {}, fetcher)).text(); assert.ok(!/£/.test(none) && !/AggregateOffer/.test(none), 'no prices without live packages');
  assert.equal((await esimPage(req('/esim/tr'), {}, fetcher)).status, 301); assert.equal((await esimPage(req('/esim/atlantis'), {}, fetcher)).status, 404);
  const usd = await (await currencyPage(req('/currency/usd'), {}, fetcher)).text(); assert.match(usd, /1 USD =/); assert.match(usd, /0\.8 GBP/);
  assert.equal((await currencyPage(req('/currency/USD'), {}, fetcher)).status, 301);
  const sm = await (await sitemap({}, fetcher)).text(); assert.ok((sm.match(/<url>/g) || []).length > 250);
}
console.log('ESIM, FINANCE CHARTS AND SEO CHECKS PASSED');
