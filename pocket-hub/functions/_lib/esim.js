/* Aiva eSIM: a worldwide eSIM marketplace for app.aivatrading.uk.
   Aiva never invents a package, price or availability. Packages come only from providers whose reseller API is
   connected with Aiva's own credentials; every other provider is offered as a link to its own site (an affiliate
   link once the programme approves Aiva), opened in the same tab.

   Reseller APIs (packages, orders, QR codes, usage, top-ups):
     Airalo Partner API v2   AIRALO_CLIENT_ID, AIRALO_CLIENT_SECRET, AIRALO_ENV=sandbox|production (default sandbox)
     eSIM Go API v2.4        ESIMGO_API_KEY, ESIMGO_CURRENCY (organisation currency, default USD)
   Selling: Stripe Checkout through the existing Aiva Pay account (STRIPE_SECRET_KEY). A live key also needs
   ESIM_SALES_LIVE=true. Retail price = provider cost × (1 + ESIM_MARGIN_PERCENT/100), default 15 %, never below the
   provider's recommended retail price when it publishes one. Charged in GBP at the live rate (Aiva Finance).
   Fulfilment: on return from Stripe and by webhook (STRIPE_ESIM_WEBHOOK_SECRET), idempotent through the
   PaymentIntent's metadata; a failed provider order is refunded automatically.
   Affiliates: ESIM_AFFILIATE_<PROVIDER> = the tracking URL each programme issues (e.g. ESIM_AFFILIATE_HOLAFLY).
   Admin: AIVA_ADMIN_TOKEN (Bearer) for /api/esim/admin. */
import { json, fetchJSON, cached } from './emergency.js';
import { stripe, stripeState, sameSite } from './payments.js';
import { ratesFor } from './finance.js';

const str = (v) => (v == null ? '' : String(v)).trim();
export const AIRALO = { sandbox: 'https://sandbox-partners-api.airalo.com/v2', production: 'https://partners-api.airalo.com/v2' };
export const ESIMGO = 'https://api.esim-go.com/v2.4';

/* Providers the owner asked for. `api` marks those with a public reseller API that Aiva integrates directly. */
export const PROVIDERS = [
  { id: 'airalo', name: 'Airalo', site: 'https://www.airalo.com', api: 'airalo', apply: 'https://partners.airalo.com' },
  { id: 'esimgo', name: 'eSIM Go', site: 'https://www.esim-go.com', api: 'esimgo', apply: 'https://sso.esim-go.com/login' },
  { id: 'holafly', name: 'Holafly', site: 'https://esim.holafly.com' },
  { id: 'nomad', name: 'Nomad', site: 'https://www.getnomad.app' },
  { id: 'saily', name: 'Saily', site: 'https://saily.com' },
  { id: 'ubigi', name: 'Ubigi', site: 'https://cellulardata.ubigi.com' },
  { id: 'yesim', name: 'Yesim', site: 'https://yesim.app' },
  { id: 'gigsky', name: 'GigSky', site: 'https://www.gigsky.com' },
  { id: 'alosim', name: 'aloSIM', site: 'https://www.alosim.com' },
  { id: 'maya', name: 'Maya Mobile', site: 'https://maya.net' }
];

/* ISO 3166-1 alpha-2 codes (249). Names come from the runtime's Intl data. */
export const COUNTRIES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');
let RN = null; try { RN = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {}
export const countryName = (c) => { try { return (RN && RN.of(c)) || c; } catch { return c; } };
export const slugOf = (c) => countryName(c).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const countryFromSlug = (s) => { const v = str(s).toLowerCase(); if (/^[a-z]{2}$/.test(v) && COUNTRIES.includes(v.toUpperCase())) return v.toUpperCase(); return COUNTRIES.find((c) => slugOf(c) === v) || ''; };

export function providerState(env = {}) {
  const airalo = !!(str(env.AIRALO_CLIENT_ID) && str(env.AIRALO_CLIENT_SECRET)), esimgo = !!str(env.ESIMGO_API_KEY);
  return PROVIDERS.map((p) => {
    const affiliate = str(env['ESIM_AFFILIATE_' + p.id.toUpperCase()]);
    const connected = p.api === 'airalo' ? airalo : p.api === 'esimgo' ? esimgo : false;
    return { id: p.id, name: p.name, site: p.site, link: /^https:\/\//.test(affiliate) ? affiliate : p.site, affiliate: /^https:\/\//.test(affiliate),
      api: !!p.api, connected, mode: connected ? 'in-app' : 'external', ...(p.api === 'airalo' ? { sandbox: str(env.AIRALO_ENV) !== 'production' } : {}) };
  });
}
export function salesState(env = {}) {
  const st = stripeState(env), live = /^(sk|rk)_live_/.test(str(env.STRIPE_SECRET_KEY));
  if (!st.ready) return { ready: false, reason: 'Payments are not connected yet' };
  if (live && str(env.ESIM_SALES_LIVE).toLowerCase() !== 'true') return { ready: false, reason: 'eSIM sales are waiting for the owner to switch them on' };
  return { ready: true, testMode: st.testMode };
}
export const marginPct = (env = {}) => { const raw = str(env.ESIM_MARGIN_PERCENT); if (!raw) return 15; const m = Number(raw); return Number.isFinite(m) && m >= 0 && m <= 200 ? m : 15; };

/* ---------- Airalo ---------- */
const airaloBase = (env) => AIRALO[str(env.AIRALO_ENV) === 'production' ? 'production' : 'sandbox'];
async function airaloToken(env, fetcher) {
  const get = async () => {
    const body = new FormData();
    body.set('client_id', str(env.AIRALO_CLIENT_ID)); body.set('client_secret', str(env.AIRALO_CLIENT_SECRET)); body.set('grant_type', 'client_credentials');
    const r = await fetcher(`${airaloBase(env)}/token`, { method: 'POST', headers: { Accept: 'application/json' }, body, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d?.data?.access_token) throw Object.assign(new Error('Airalo did not accept Aiva\'s partner credentials'), { status: 502 });
    return { token: d.data.access_token };
  };
  /* Airalo allows five token requests a minute and tokens last a long time: keep one for a day. */
  return (await cached(`airalo-token-${str(env.AIRALO_ENV) || 'sandbox'}-${str(env.AIRALO_CLIENT_ID).slice(-6)}`, 86400, get)).token;
}
async function airalo(env, method, path, body, fetcher = fetch) {
  const token = await airaloToken(env, fetcher);
  let payload;
  if (body) { payload = new FormData(); for (const [k, v] of Object.entries(body)) payload.set(k, String(v)); }
  const r = await fetcher(`${airaloBase(env)}${path}`, { method, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Accept-Language': 'en' }, body: payload, signal: AbortSignal.timeout(30000) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(str(d?.meta?.message || d?.message) || `Airalo error ${r.status}`), { status: r.status >= 500 ? 502 : r.status });
  return d;
}
const yesNo = (v) => (v === true || v === 1 || v === '1' ? true : v === false || v === 0 || v === '0' ? false : null);
export function airaloPackages(d) {
  const out = [];
  for (const c of Array.isArray(d?.data) ? d.data : []) {
    for (const op of c.operators || []) {
      const countries = (op.countries || []).map((x) => str(x.country_code).toUpperCase()).filter(Boolean);
      const cc = str(c.country_code).toUpperCase();
      const scope = op.type === 'global' || c.slug === 'world' || /global/i.test(c.slug) ? 'global' : cc && countries.length <= 1 ? 'local' : 'regional';
      const nets = (op.coverages || []).flatMap((cv) => (cv.networks || []).map((n) => str(n.type)));
      for (const p of op.packages || []) {
        const net = Number(p.net_price ?? p.prices?.net_price?.USD ?? p.price), rrp = Number(p.prices?.recommended_retail_price?.USD ?? p.price);
        if (!p.id || !Number.isFinite(net) || net <= 0) continue;
        const unlimited = !!p.is_unlimited;
        out.push({ provider: 'airalo', packageId: String(p.id), title: str(p.title) || `${op.title} ${p.data}`, operator: str(op.title),
          countries: countries.length ? countries : cc ? [cc] : [], scope, region: scope === 'local' ? '' : str(c.title),
          dataMB: unlimited ? null : Number(p.amount) || null, unlimited, days: Number(p.day) || null,
          cost: { amount: net, currency: 'USD' }, rrp: Number.isFinite(rrp) && rrp > 0 ? { amount: rrp, currency: 'USD' } : null,
          speeds: [...new Set(nets.map((n) => (/5G/i.test(n) ? '5G' : /4G|LTE/i.test(n) ? '4G' : '')).filter(Boolean))],
          calls: Number(p.voice) > 0 ? Number(p.voice) : null, sms: Number(p.text) > 0 ? Number(p.text) : null,
          hotspot: null, topup: yesNo(op.rechargeability), kyc: yesNo(op.is_kyc_verify), activation: str(op.activation_policy) || null });
      }
    }
  }
  return out;
}
/* ---------- eSIM Go ---------- */
async function esimgo(env, method, path, body, fetcher = fetch) {
  const r = await fetcher(`${ESIMGO}${path}`, { method, headers: { 'X-API-Key': str(env.ESIMGO_API_KEY), Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(str(d?.message) || `eSIM Go error ${r.status}`), { status: r.status >= 500 ? 502 : r.status });
  return d;
}
export function esimgoPackages(d, currency = 'USD') {
  const list = Array.isArray(d) ? d : Array.isArray(d?.bundles) ? d.bundles : [];
  return list.filter((b) => b && b.name && Number(b.price) > 0).map((b) => {
    const countries = (b.countries || []).map((x) => str(x.iso).toUpperCase()).filter(Boolean);
    const roam = (b.roamingEnabled || []).map((x) => str(x.iso).toUpperCase()).filter(Boolean);
    const all = [...new Set([...countries, ...roam])], unlimited = !!b.unlimited || Number(b.dataAmount) < 0;
    return { provider: 'esimgo', packageId: str(b.name), title: str(b.description) || str(b.name), operator: '',
      countries: all, scope: all.length > 40 ? 'global' : all.length > 1 ? 'regional' : 'local', region: all.length > 1 ? str(b.countries?.[0]?.region) : '',
      dataMB: unlimited ? null : Number(b.dataAmount) || null, unlimited, days: Number(b.duration) || null,
      cost: { amount: Number(b.price), currency }, rrp: null,
      speeds: (b.speed || []).map((s) => str(s).toUpperCase()).filter((s) => /^[2-5]G$/.test(s)),
      calls: null, sms: null, hotspot: null, topup: true, kyc: null, activation: b.autostart ? 'auto-start' : null };
  });
}

/* ---------- Pricing ---------- */
export function retail(pkg, gbpPerUnit, m) {
  const base = pkg.cost.amount * (1 + m / 100), floor = pkg.rrp && pkg.rrp.currency === pkg.cost.currency ? pkg.rrp.amount : 0;
  const amount = Math.max(base, floor) * gbpPerUnit;
  return { amount: Math.ceil(amount * 100 - 1e-6) / 100, currency: 'GBP' };
}
async function gbpRates(fetcher) { return cached('aiva-fx-v3-GBP', 300, () => ratesFor('GBP', fetcher)); }
/* GBP for one unit of `c` (rates are units of c per 1 GBP). */
const gbpPer = (rates, c) => (c === 'GBP' ? 1 : rates?.rates?.[c] > 0 ? 1 / rates.rates[c] : null);

export async function packagesFor(env, { country = '', scope = '' }, fetcher = fetch, useCache = true) {
  const st = providerState(env), on = (id) => st.find((p) => p.id === id)?.connected;
  const jobs = [];
  const qs = (o) => new URLSearchParams(o).toString();
  if (on('airalo')) {
    const q = { limit: '1000', page: '1', include: 'topup', ...(country ? { 'filter[country]': country } : {}), ...(scope === 'global' ? { 'filter[type]': 'global' } : {}) };
    jobs.push(['airalo', () => airalo(env, 'GET', `/packages?${qs(q)}`, null, fetcher).then(airaloPackages)]);
  }
  if (on('esimgo')) {
    const q = { perPage: '500', page: '1', ...(country ? { countries: country } : {}) };
    jobs.push(['esimgo', () => esimgo(env, 'GET', `/catalogue?${qs(q)}`, null, fetcher).then((d) => esimgoPackages(d, str(env.ESIMGO_CURRENCY).toUpperCase() || 'USD'))]);
  }
  const results = await Promise.all(jobs.map(async ([id, fn]) => {
    try { return { id, ok: true, list: useCache ? await cached(`esim-pk-${id}-${country || scope || 'all'}`, 900, fn) : await fn() }; }
    catch (e) { return { id, ok: false, error: e.message, list: [] }; }
  }));
  let rates = null; try { rates = await gbpRates(fetcher); } catch {}
  const m = marginPct(env), packages = [];
  for (const r of results) for (const p of r.list) {
    if (country && !p.countries.includes(country) && p.scope === 'local') continue;
    const per = gbpPer(rates, p.cost.currency);
    if (!per) continue; /* never show a package without a real price */
    const { cost, rrp, ...pub } = p;
    packages.push({ ...pub, id: `${p.provider}:${p.packageId}`, price: retail(p, per, m) });
  }
  packages.sort((a, b) => a.price.amount - b.price.amount);
  return { country, countryName: country ? countryName(country) : '', packages, providers: st, sources: results.map(({ id, ok, error }) => ({ id, ok, ...(error ? { error } : {}) })),
    rate: rates ? { live: rates.live, sources: 'Aiva Finance (Coinbase / ECB)' } : null, sales: salesState(env), updated: new Date().toISOString() };
}

/* Re-reads one package from its provider at checkout, so the price charged is never taken from the browser. */
async function freshPackage(env, provider, packageId, country, fetcher) {
  const d = await packagesFor(env, { country }, fetcher, false);
  return d.packages.find((p) => p.provider === provider && p.packageId === packageId) || null;
}
async function costOf(env, provider, packageId, country, fetcher) {
  const list = provider === 'airalo'
    ? airaloPackages(await airalo(env, 'GET', `/packages?${new URLSearchParams({ limit: '1000', page: '1', ...(country ? { 'filter[country]': country } : {}) })}`, null, fetcher))
    : esimgoPackages(await esimgo(env, 'GET', `/catalogue?${new URLSearchParams({ perPage: '500', ...(country ? { countries: country } : {}) })}`, null, fetcher), str(env.ESIMGO_CURRENCY).toUpperCase() || 'USD');
  return list.find((p) => p.packageId === packageId)?.cost || null;
}

/* ---------- Checkout (Stripe, same tab) ---------- */
export async function checkoutHandler(request, env, fetcher = fetch) {
  if (!sameSite(request)) return json({ error: 'Origin not allowed' }, 403);
  let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON' }, 400); }
  const sales = salesState(env); if (!sales.ready) return json({ error: sales.reason }, 503);
  const provider = str(b?.provider), packageId = str(b?.packageId).slice(0, 120), country = str(b?.country).toUpperCase();
  const topupIccid = /^\d{18,22}$/.test(str(b?.iccid)) ? str(b.iccid) : '';
  if (!['airalo', 'esimgo'].includes(provider) || !packageId) return json({ error: 'Choose a package' }, 400);
  if (country && !COUNTRIES.includes(country)) return json({ error: 'Unknown country' }, 400);
  if (b?.compatible !== true) return json({ error: 'Please confirm your phone supports eSIM and is not carrier-locked' }, 400);
  let pkg; try { pkg = topupIccid ? await topupPackage(env, provider, topupIccid, packageId, fetcher) : await freshPackage(env, provider, packageId, country, fetcher); } catch (e) { return json({ error: e.message }, e.status || 502); }
  if (!pkg) return json({ error: 'This package is no longer available. Refresh the list.' }, 409);
  let cost = null; try { cost = topupIccid ? pkg.cost : await costOf(env, provider, packageId, country, fetcher); } catch {}
  const email = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(str(b?.email)) ? str(b.email) : '';
  const origin = new URL(request.url).origin, ref = `ESIM-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const unit = Math.round(pkg.price.amount * 100);
  let rates = null; try { rates = await gbpRates(fetcher); } catch {}
  const costGbp = cost && gbpPer(rates, cost.currency) ? (cost.amount * gbpPer(rates, cost.currency)).toFixed(2) : '';
  const meta = { app: 'aiva-esim', kind: topupIccid ? 'topup' : 'esim', ref, provider, package_id: packageId, country, title: str(pkg.title).slice(0, 200),
    data: pkg.unlimited ? 'unlimited' : String(pkg.dataMB || ''), days: String(pkg.days || ''), ...(topupIccid ? { iccid: topupIccid } : {}),
    cost: cost ? `${cost.amount} ${cost.currency}` : '', cost_gbp: costGbp, margin_pct: String(marginPct(env)) };
  const body = {
    mode: 'payment', client_reference_id: ref, locale: 'auto', payment_method_types: ['card'],
    line_items: [{ quantity: 1, price_data: { currency: 'gbp', unit_amount: unit, product_data: { name: `${topupIccid ? 'Top-up: ' : 'eSIM: '}${pkg.title}`.slice(0, 250), description: `${pkg.unlimited ? 'Unlimited data' : `${fmtData(pkg.dataMB)} data`} · ${pkg.days} days · ${PROVIDERS.find((p) => p.id === provider).name}`.slice(0, 300) } } }],
    ...(email ? { customer_email: email } : {}),
    success_url: `${origin}/?aivaEsim=paid&session_id={CHECKOUT_SESSION_ID}#esim`, cancel_url: `${origin}/?aivaEsim=cancelled#esim`,
    metadata: meta, payment_intent_data: { description: `Aiva eSIM ${ref}: ${pkg.title}`.slice(0, 200), metadata: meta }
  };
  try {
    const s = await stripe(env, 'POST', '/checkout/sessions', body, fetcher, ref);
    if (!s?.url) return json({ error: 'Stripe did not return a payment page' }, 502);
    return json({ url: s.url, ref, total: pkg.price, testMode: sales.testMode });
  } catch (e) { return json({ error: e.message || 'Payment could not start' }, e.status || 502); }
}
export const fmtData = (mb) => (mb == null ? 'Unlimited' : mb >= 1024 ? `${+(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB` : `${mb} MB`);

/* ---------- Fulfilment (idempotent; refunds if the provider cannot issue the eSIM) ---------- */
const lpaOf = (smdp, code) => (smdp && code ? `LPA:1$${smdp}$${code}` : '');
async function placeOrder(env, meta, fetcher) {
  if (meta.provider === 'airalo') {
    const d = meta.kind === 'topup'
      ? await airalo(env, 'POST', '/orders/topups', { package_id: meta.package_id, iccid: meta.iccid, description: meta.ref }, fetcher)
      : await airalo(env, 'POST', '/orders', { package_id: meta.package_id, quantity: 1, type: 'sim', description: meta.ref }, fetcher);
    const o = d?.data || {}, sim = (o.sims || [])[0] || {};
    return { order: str(o.code || o.id), iccid: str(sim.iccid || meta.iccid), lpa: str(sim.qrcode || sim.lpa), apple: str(sim.direct_apple_installation_url), smdp: '', code: str(sim.matching_id) };
  }
  const item = { type: 'bundle', quantity: 1, item: meta.package_id, ...(meta.kind === 'topup' ? { iccids: [meta.iccid], allowReassign: false } : {}) };
  const d = await esimgo(env, 'POST', '/orders', { type: 'transaction', assign: true, order: [item] }, fetcher);
  const e = (d?.order?.[0]?.esims || [])[0] || {};
  return { order: str(d?.orderReference), iccid: str(e.iccid || meta.iccid), lpa: lpaOf(str(e.smdpAddress), str(e.matchingId)), apple: '', smdp: str(e.smdpAddress), code: str(e.matchingId) };
}
export async function fulfil(env, sessionId, fetcher = fetch) {
  const s = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`, null, fetcher);
  if (s?.metadata?.app !== 'aiva-esim') throw Object.assign(new Error('Unknown order'), { status: 404 });
  const pi = s.payment_intent, meta = { ...(pi?.metadata || s.metadata) };
  const view = (m) => ({ ref: m.ref, kind: m.kind, status: m.esim_status || 'pending', provider: m.provider, title: m.title, country: m.country, data: m.data, days: m.days,
    iccid: m.iccid || '', lpa: m.lpa || '', apple: m.apple || '', order: m.order || '', paid: s.payment_status === 'paid', testMode: !s.livemode });
  if (s.payment_status !== 'paid' || !pi?.id) return view(meta);
  if (meta.esim_status === 'fulfilled' || meta.esim_status === 'refunded') return view(meta);
  if (meta.esim_status === 'processing' && Date.now() - Number(meta.esim_started || 0) < 120000) return view(meta);
  await stripe(env, 'POST', `/payment_intents/${pi.id}`, { metadata: { esim_status: 'processing', esim_started: String(Date.now()) } }, fetcher);
  try {
    const r = await placeOrder(env, meta, fetcher);
    const done = { esim_status: 'fulfilled', order: r.order, iccid: r.iccid, lpa: r.lpa.slice(0, 480), apple: r.apple.slice(0, 480) };
    await stripe(env, 'POST', `/payment_intents/${pi.id}`, { metadata: done }, fetcher);
    return view({ ...meta, ...done });
  } catch (e) {
    let refunded = false;
    try { await stripe(env, 'POST', '/refunds', { payment_intent: pi.id, reason: 'requested_by_customer', metadata: { app: 'aiva-esim', reason: 'provider_failed' } }, fetcher, `refund-${pi.id}`); refunded = true; } catch {}
    const st = { esim_status: refunded ? 'refunded' : 'failed', esim_error: str(e.message).slice(0, 300) };
    try { await stripe(env, 'POST', `/payment_intents/${pi.id}`, { metadata: st }, fetcher); } catch {}
    return { ...view({ ...meta, ...st }), error: refunded ? 'The provider could not issue this eSIM, so your payment has been refunded in full.' : 'The provider could not issue this eSIM. Our team has been notified and will refund you.' };
  }
}

/* Usage and top-ups: allowed only with the Stripe session that bought the eSIM (kept on the customer's phone). */
async function ownedEsim(env, sessionId, iccid, fetcher) {
  const s = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`, null, fetcher);
  const m = s?.payment_intent?.metadata || {};
  if (s?.metadata?.app !== 'aiva-esim' || m.iccid !== iccid || m.esim_status !== 'fulfilled') throw Object.assign(new Error('This eSIM was not found for this purchase'), { status: 404 });
  return m;
}
export async function usage(env, provider, iccid, fetcher = fetch) {
  if (provider === 'airalo') {
    const d = (await airalo(env, 'GET', `/sims/${iccid}/usage`, null, fetcher))?.data || {};
    return { remainingMB: d.is_unlimited ? null : Number(d.remaining), totalMB: d.is_unlimited ? null : Number(d.total), unlimited: !!d.is_unlimited, expires: str(d.expired_at) || null, status: str(d.status) || null, minutes: d.remaining_voice ?? null, texts: d.remaining_text ?? null, source: 'Airalo (updates about every 20 minutes)' };
  }
  const d = await esimgo(env, 'GET', `/esims/${iccid}/bundles`, null, fetcher);
  const a = (d?.bundles || []).flatMap((b) => b.assignments || []).find((x) => /active|queued/i.test(str(x.bundleState))) || (d?.bundles?.[0]?.assignments || [])[0] || {};
  const mb = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) / 1048576) : null);
  return { remainingMB: a.unlimited ? null : mb(a.remainingQuantity), totalMB: a.unlimited ? null : mb(a.initialQuantity), unlimited: !!a.unlimited, expires: str(a.endTime) || null, status: str(a.bundleState) || null, source: 'eSIM Go' };
}
async function topupPackage(env, provider, iccid, packageId, fetcher) {
  const list = await topups(env, provider, iccid, fetcher);
  return list.find((p) => p.packageId === packageId) || null;
}
export async function topups(env, provider, iccid, fetcher = fetch) {
  let rates = null; try { rates = await gbpRates(fetcher); } catch {}
  const m = marginPct(env);
  let raw = [];
  if (provider === 'airalo') {
    const d = await airalo(env, 'GET', `/sims/${iccid}/topups`, null, fetcher);
    raw = (d?.data || []).map((p) => ({ provider, packageId: str(p.id), title: str(p.title), dataMB: p.is_unlimited ? null : Number(p.amount) || null, unlimited: !!p.is_unlimited, days: Number(p.day) || null, cost: { amount: Number(p.net_price ?? p.price), currency: 'USD' }, rrp: Number(p.price) > 0 ? { amount: Number(p.price), currency: 'USD' } : null }));
  } else {
    /* eSIM Go: any catalogue bundle for the eSIM's countries can be applied to it. */
    const d = await esimgo(env, 'GET', `/esims/${iccid}/bundles`, null, fetcher);
    const iso = str(d?.bundles?.[0]?.name).split('_')[3] || '';
    raw = iso ? esimgoPackages(await esimgo(env, 'GET', `/catalogue?${new URLSearchParams({ perPage: '200', countries: iso })}`, null, fetcher), str(env.ESIMGO_CURRENCY).toUpperCase() || 'USD') : [];
  }
  return raw.filter((p) => p.cost.amount > 0 && gbpPer(rates, p.cost.currency)).map((p) => ({ ...p, price: retail(p, gbpPer(rates, p.cost.currency), m), cost: p.cost })).map(({ rrp, ...p }) => p);
}

/* ---------- Stripe webhook (fulfils even if the customer never returns) ---------- */
async function verifyStripe(secret, header, payload) {
  const parts = Object.fromEntries(str(header).split(',').map((kv) => kv.split('=')).filter((x) => x.length === 2));
  if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts.t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.length === parts.v1.length && [...hex].reduce((a, c, i) => a | (c.charCodeAt(0) ^ parts.v1.charCodeAt(i)), 0) === 0;
}
export async function webhookHandler(request, env, fetcher = fetch) {
  const secret = str(env.STRIPE_ESIM_WEBHOOK_SECRET); if (!secret) return json({ error: 'Webhook not configured' }, 503);
  const payload = await request.text();
  if (!(await verifyStripe(secret, request.headers.get('Stripe-Signature'), payload))) return json({ error: 'Bad signature' }, 400);
  let ev; try { ev = JSON.parse(payload); } catch { return json({ error: 'Bad JSON' }, 400); }
  const s = ev?.data?.object;
  if (ev?.type === 'checkout.session.completed' && s?.metadata?.app === 'aiva-esim') { try { await fulfil(env, s.id, fetcher); } catch {} }
  return json({ received: true });
}

/* ---------- Owner dashboard: sales, costs, margin and Stripe fees, read from Stripe itself ---------- */
export async function adminHandler(request, env, fetcher = fetch) {
  const tok = str(env.AIVA_ADMIN_TOKEN), auth = str(request.headers.get('Authorization')).replace(/^Bearer\s+/i, '');
  if (!tok || tok.length < 16) return json({ error: 'Set AIVA_ADMIN_TOKEN (at least 16 characters) to open the dashboard' }, 503);
  if (auth !== tok) return json({ error: 'Not authorised' }, 401);
  const days = Math.min(366, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 30)), since = Math.floor(Date.now() / 1000) - days * 86400;
  const st = stripeState(env), orders = [];
  if (st.ready) {
    let page = null;
    for (let i = 0; i < 10; i++) {
      const q = new URLSearchParams({ query: `metadata['app']:'aiva-esim' AND created>${since}`, limit: '100', 'expand[]': 'data.latest_charge.balance_transaction', ...(page ? { page } : {}) });
      const d = await stripe(env, 'GET', `/payment_intents/search?${q}`, null, fetcher);
      for (const pi of d?.data || []) {
        const m = pi.metadata || {}, bt = pi.latest_charge?.balance_transaction;
        orders.push({ ref: m.ref, created: new Date(pi.created * 1000).toISOString(), status: pi.status, esim: m.esim_status || 'pending', provider: m.provider, country: m.country, title: m.title, kind: m.kind,
          revenue: (pi.amount_received || 0) / 100, cost: Number(m.cost_gbp) || 0, fee: bt?.fee ? bt.fee / 100 : 0, refunded: (pi.latest_charge?.amount_refunded || 0) / 100, currency: String(pi.currency || 'gbp').toUpperCase() });
      }
      if (!d?.has_more || !d.next_page) break; page = d.next_page;
    }
  }
  const sum = (f) => Math.round(orders.reduce((a, o) => a + f(o), 0) * 100) / 100;
  const sold = orders.filter((o) => o.esim === 'fulfilled');
  const by = (k) => Object.values(sold.reduce((a, o) => { const g = (a[o[k] || '—'] ||= { key: o[k] || '—', orders: 0, revenue: 0, cost: 0 }); g.orders++; g.revenue += o.revenue - o.refunded; g.cost += o.cost; return a; }, {})).map((g) => ({ ...g, revenue: +g.revenue.toFixed(2), cost: +g.cost.toFixed(2), margin: +(g.revenue - g.cost).toFixed(2) })).sort((a, b) => b.revenue - a.revenue);
  return json({ days, currency: 'GBP', payments: st.ready ? (st.testMode ? 'test' : 'live') : 'not connected',
    totals: { orders: sold.length, revenue: sum((o) => (o.esim === 'fulfilled' ? o.revenue - o.refunded : 0)), cost: sum((o) => (o.esim === 'fulfilled' ? o.cost : 0)), stripeFees: sum((o) => o.fee), refunds: sum((o) => o.refunded) },
    margin: +(sum((o) => (o.esim === 'fulfilled' ? o.revenue - o.refunded - o.cost : 0)) - sum((o) => o.fee)).toFixed(2),
    byProvider: by('provider'), byCountry: by('country'), recent: orders.slice(0, 50), providers: providerState(env), marginPercent: marginPct(env),
    affiliates: 'Affiliate commissions are paid and reported by each programme (Impact, CJ, PartnerStack or the provider). Their dashboards are linked under providers.' });
}

/* ---------- Router: /api/esim/* ---------- */
export async function esimHandler(request, env = {}, fetcher = fetch) {
  const u = new URL(request.url), action = u.pathname.replace(/^\/api\/esim\/?/, '').split('/')[0];
  try {
    if (request.method === 'POST' && action === 'checkout') return checkoutHandler(request, env, fetcher);
    if (request.method === 'POST' && action === 'webhook') return webhookHandler(request, env, fetcher);
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    if (action === 'status' || action === '') return json({ providers: providerState(env), sales: salesState(env), marginPercent: marginPct(env), countries: COUNTRIES.length }, 200, 60);
    if (action === 'countries') return json({ countries: COUNTRIES.map((c) => ({ code: c, name: countryName(c), slug: slugOf(c) })).sort((a, b) => a.name.localeCompare(b.name)) }, 200, 86400);
    if (action === 'packages') {
      const country = str(u.searchParams.get('country')).toUpperCase(), scope = str(u.searchParams.get('scope'));
      if (country && !COUNTRIES.includes(country)) return json({ error: 'Unknown country' }, 400);
      return json(await packagesFor(env, { country, scope: ['global', 'regional'].includes(scope) ? scope : '' }, fetcher), 200, 300);
    }
    if (action === 'order') {
      const sid = str(u.searchParams.get('session_id'));
      if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sid)) return json({ error: 'Missing purchase reference' }, 400);
      if (!stripeState(env).ready) return json({ error: 'Payments are not connected' }, 503);
      return json(await fulfil(env, sid, fetcher));
    }
    if (action === 'usage' || action === 'topups') {
      const sid = str(u.searchParams.get('session_id')), iccid = str(u.searchParams.get('iccid')), provider = str(u.searchParams.get('provider'));
      if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sid) || !/^\d{18,22}$/.test(iccid) || !['airalo', 'esimgo'].includes(provider)) return json({ error: 'Missing eSIM details' }, 400);
      await ownedEsim(env, sid, iccid, fetcher);
      return json(action === 'usage' ? await usage(env, provider, iccid, fetcher) : { topups: await topups(env, provider, iccid, fetcher) });
    }
    if (action === 'admin') return adminHandler(request, env, fetcher);
    return json({ error: 'Unknown eSIM request' }, 404);
  } catch (e) { return json({ error: e.message || 'eSIM service unavailable' }, e.status || 502); }
}
