/* Aiva Finance: exchange rates and crypto prices. Offline: every provider reply is a local stub. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fxHandler, cryptoHandler, ratesFor, CURRENCIES, COINS, currencyName } from '../functions/_lib/finance.js';

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const stub = (routes) => async (url) => { for (const [k, v] of routes) if (String(url).includes(k)) return typeof v === 'function' ? v(url) : v.clone(); return reply({}, 404); };
const req = (q) => new Request('https://app.aivatrading.uk' + q);

// ECB rates win; currencies the ECB lacks (IQD) come from open.er-api.com and are labelled.
{
  const f = stub([['frankfurter', reply({ base: 'GBP', date: '2026-11-25', rates: { USD: 1.27, EUR: 1.18 } })],
    ['open.er-api', reply({ result: 'success', time_last_update_utc: 'Wed, 25 Nov 2026 00:02:31 +0000', rates: { GBP: 1, USD: 1.30, IQD: 1660.5 } })]]);
  const r = await fxHandler(req('/api/finance/fx?base=GBP&symbols=USD,IQD,XXX'), f, false);
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.rates.USD, 1.27); assert.equal(d.sources.USD, 'ecb');
  assert.equal(d.rates.IQD, 1660.5); assert.equal(d.sources.IQD, 'er');
  assert.deepEqual(d.missing, ['XXX']);
  assert.equal(d.date, '2026-11-25');
}
// One provider down still answers; both down is an honest 502, never invented rates.
{
  const r = await ratesFor('GBP', stub([['frankfurter', reply({}, 500)], ['open.er-api', reply({ result: 'success', rates: { USD: 1.3 } })]]));
  assert.equal(r.rates.USD, 1.3); assert.equal(r.rates.GBP, 1);
  const bad = await fxHandler(req('/api/finance/fx?base=GBP'), stub([]), false);
  assert.equal(bad.status, 502); assert.ok((await bad.json()).error);
  assert.equal((await fxHandler(req('/api/finance/fx?base=pounds'), stub([]), false)).status, 400);
}
// Crypto: CoinGecko first, with 24h change; zero or missing prices are dropped.
{
  const f = stub([['coingecko', reply({ bitcoin: { gbp: 71000, gbp_24h_change: -1.5, gbp_market_cap: 1.4e12, last_updated_at: 1764028800 }, ethereum: { gbp: 2600, gbp_24h_change: 2.1 }, tether: { gbp: 0 } })]]);
  const d = await (await cryptoHandler(req('/api/finance/crypto?currency=GBP'), f, false)).json();
  assert.equal(d.source, 'CoinGecko');
  assert.deepEqual(d.coins.map((c) => c.symbol), ['BTC', 'ETH']);
  assert.equal(d.coins[0].price, 71000); assert.equal(d.coins[0].change24h, -1.5);
  assert.match(d.note, /does not buy, sell/);
}
// CoinGecko refused (as it often is from shared cloud IPs): Coinbase's exchange-rate feed prices the wider list.
{
  const f = stub([['coingecko', reply({}, 429)], ['exchange-rates?currency=GBP', reply({ data: { currency: 'GBP', rates: { BTC: '0.0000200', ETH: '0.0005', SOL: '0.01', XRP: '0.5', GBP: '1' } } })]]);
  const d = await (await cryptoHandler(req('/api/finance/crypto?currency=GBP'), f, false)).json();
  assert.equal(d.source, 'Coinbase exchange rates');
  assert.deepEqual(d.coins.map((c) => [c.symbol, Math.round(c.price)]), [['BTC', 50000], ['ETH', 2000], ['SOL', 100], ['XRP', 2]]);
  assert.equal(d.coins[0].change24h, null);
  // An optional CoinGecko key is sent as a header, never in the URL.
  let seen = null;
  await cryptoHandler(req('/api/finance/crypto?currency=GBP'), async (u, init) => { seen = seen || { u: String(u), h: init?.headers }; return reply([]); }, false, { COINGECKO_API_KEY: 'k123' });
  assert.equal(seen.h['x-cg-demo-api-key'], 'k123'); assert.ok(!seen.u.includes('k123'));
}
// CoinGecko down: Coinbase spot for BTC and ETH. Everything down: 502.
{
  const f = stub([['coingecko', reply({}, 429)], ['BTC-EUR', reply({ data: { amount: '82000.12' } })], ['ETH-EUR', reply({ data: { amount: '3000.5' } })]]);
  const d = await (await cryptoHandler(req('/api/finance/crypto?currency=EUR'), f, false)).json();
  assert.equal(d.source, 'Coinbase spot price');
  assert.deepEqual(d.coins.map((c) => [c.symbol, c.price]), [['BTC', 82000.12], ['ETH', 3000.5]]);
  assert.equal((await cryptoHandler(req('/api/finance/crypto?currency=GBP'), stub([]), false)).status, 502);
}
// Live Coinbase rates win over the ECB for the same currency; crypto and metals in that feed are never shown as currencies.
{
  const f = stub([['exchange-rates?currency=GBP', reply({ data: { currency: 'GBP', rates: { USD: '1.2712', EUR: '1.1801', IQD: '1665.2', BTC: '0.0000141', XAU: '0.0004', JPY: '195.3' } } })],
    ['frankfurter', reply({ base: 'GBP', date: '2026-11-25', rates: { USD: 1.27, EUR: 1.18, JPY: 195 } })],
    ['open.er-api', reply({ result: 'success', rates: { GBP: 1, USD: 1.30, IQD: 1660.5, KMF: 560.2, JPY: 194 } })]]);
  const d = await (await fxHandler(req('/api/finance/fx?base=GBP'), f, false)).json();
  assert.equal(d.rates.USD, 1.2712); assert.equal(d.sources.USD, 'live');
  assert.equal(d.rates.IQD, 1665.2); assert.equal(d.sources.IQD, 'live');
  assert.equal(d.rates.KMF, 560.2); assert.equal(d.sources.KMF, 'er');
  // Metals and the largest coins in the same live feed are offered, but labelled: never mixed up with currencies.
  assert.equal(d.kinds.BTC, 'crypto'); assert.equal(d.kinds.XAU, 'metal'); assert.equal(d.kinds.USD, 'fiat');
  assert.equal(d.rates.BTC, 0.0000141); assert.equal(d.names.XAU, 'Gold (troy ounce)'); assert.match(d.names.BTC, /Bitcoin \(cryptocurrency\)/);
  assert.deepEqual(d.counts, { fiat: 6, metal: 1, crypto: 1 });
  assert.ok(d.live); assert.equal(d.count, Object.keys(d.rates).length);
  // Every returned currency has an English name, not only the curated list.
  assert.equal(d.names.KMF, currencyName('KMF')); assert.notEqual(d.names.KMF, 'KMF');
  // A live reply for a different base is ignored.
  const g = stub([['exchange-rates', reply({ data: { currency: 'USD', rates: { EUR: '0.9' } } })], ['frankfurter', reply({ base: 'GBP', rates: { EUR: 1.18 } })]]);
  assert.equal((await ratesFor('GBP', g)).sources.EUR, 'ecb');
}
// Crypto: the CoinGecko market list (top coins by market cap) is used when available.
{
  const f = stub([['coins/markets', reply([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 71000, price_change_percentage_24h: 1.2, market_cap: 1.4e12, market_cap_rank: 1 },
    { id: 'pepe', symbol: 'pepe', name: 'Pepe', current_price: 0.0000081, market_cap_rank: 30 }, { id: 'dead', symbol: 'ded', name: 'Dead', current_price: 0 }])]]);
  const d = await (await cryptoHandler(req('/api/finance/crypto?currency=GBP&limit=50'), f, false)).json();
  assert.deepEqual(d.coins.map((c) => c.symbol), ['BTC', 'PEPE']);
  assert.equal(d.coins[0].rank, 1);
}
// The Finance page offers multi-currency comparison, a swap button and a crypto converter.
{
  const js = readFileSync(new URL('../public/aiva-finance.js', import.meta.url), 'utf8');
  for (const id of ['fxSwap', 'afMulti', 'afCcFrom', 'afCcTo', 'afCcAmount', 'afCryptoSearch']) assert.ok(js.includes(id), id);
}
assert.ok(Object.keys(CURRENCIES).length >= 50 && CURRENCIES.IQD && CURRENCIES.TRY && CURRENCIES.CNY);
assert.deepEqual(COINS.slice(0, 2).map((c) => c.symbol), ['BTC', 'ETH']);
// The page loads the finance script before app.js, and app.js asks it for the indicative conversion.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.ok(html.indexOf('src="aiva-finance.js"') > -1 && html.indexOf('src="aiva-finance.js"') < html.indexOf('src="app.js"'));
assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /window\.aivaFxSuffix/);
assert.match(readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8'), /aiva-finance\.js/);
// 180 options: every world currency the feeds publish, four precious metals and ten cryptocurrencies, all live.
{
  const fiat = Intl.supportedValuesOf('currency').filter((c) => !/^X/.test(c) || ['XAF', 'XCD', 'XOF', 'XPF', 'XDR'].includes(c)).slice(0, 166);
  const live = Object.fromEntries(fiat.map((c, i) => [c, String(1 + i / 10)]));
  for (const c of ['XAU', 'XAG', 'XPT', 'XPD']) live[c] = '0.0004';
  for (const c of COINS) live[c.symbol] = '0.001';
  const er = Object.fromEntries(fiat.map((c) => [c, 2]));
  const f = stub([['exchange-rates?currency=GBP', reply({ data: { currency: 'GBP', rates: live } })], ['frankfurter', reply({}, 500)],
    ['open.er-api', reply({ result: 'success', rates: er })]]);
  const d = await (await fxHandler(req('/api/finance/fx?base=GBP'), f, false)).json();
  assert.equal(d.counts.metal, 4); assert.equal(d.counts.crypto, Math.max(10, 180 - d.counts.fiat - 4));
  assert.equal(d.count, Math.max(180, d.counts.fiat + 14)); assert.ok(d.count >= 180, String(d.count));
  assert.deepEqual(Object.keys(d.kinds).filter((c) => d.kinds[c] === 'crypto'), COINS.slice(0, d.counts.crypto).map((c) => c.symbol));
  // As live: no metals in the feed -> more live-priced coins fill the options up to 180.
  const live2 = Object.fromEntries(Object.keys(d.kinds).filter((c) => d.kinds[c] === 'fiat').map((c) => [c, '1.5']));
  const er2 = Object.fromEntries(Object.keys(live2).map((c) => [c, 2]));
  for (const c of COINS) live2[c.symbol] = '0.001';
  const g = stub([['exchange-rates?currency=GBP', reply({ data: { currency: 'GBP', rates: live2 } })], ['frankfurter', reply({}, 500)], ['open.er-api', reply({ result: 'success', rates: er2 })]]);
  const d2 = await (await fxHandler(req('/api/finance/fx?base=GBP'), g, false)).json();
  assert.equal(d2.counts.metal, 0); assert.equal(d2.count, d2.counts.fiat + d2.counts.crypto);
  assert.equal(d2.count, Math.max(180, d2.counts.fiat + 10));
  // Four- and five-letter coin codes can be asked for by symbol.
  const one = await (await fxHandler(req('/api/finance/fx?base=GBP&symbols=USDT,XAU'), f, false)).json();
  assert.deepEqual(Object.keys(one.rates).sort(), ['USDT', 'XAU']);
}
// ---------- CoinGecko: key handling, plans, rate limits, conversion, search, status ----------
{
  const { cg, cachedStale, newCgState } = await import('../functions/_lib/coingecko.js');
  const { cryptoSearchHandler, cryptoStatusHandler, chartHandler } = await import('../functions/_lib/finance.js');
  const SECRET = 'CG-test-secret-123';
  // A Pro key on the Demo root (error 10010) switches to pro-api with the pro header; the plan is remembered.
  {
    const st = newCgState(), seen = [];
    const f = async (u, init) => { seen.push([String(u), { ...init.headers }]); return String(u).startsWith('https://pro-api') ? reply({ gecko_says: '(V3) To the Moon!' }) : reply({ status: { error_code: 10010, error_message: 'If you are using Pro API key, please change your root URL from api.coingecko.com to pro-api.coingecko.com' } }, 400); };
    assert.ok((await cg('/ping', { COINGECKO_API_KEY: SECRET }, f, { state: st })).gecko_says);
    assert.equal(seen[0][1]['x-cg-demo-api-key'], SECRET); assert.equal(seen[1][1]['x-cg-pro-api-key'], SECRET);
    assert.equal(st.plan, 'pro');
    await cg('/ping', { COINGECKO_API_KEY: SECRET }, f, { state: st });
    assert.equal(seen.length, 3); assert.ok(seen[2][0].startsWith('https://pro-api.coingecko.com/api/v3/ping'));
    assert.ok(seen.every(([u]) => !u.includes(SECRET)), 'key never in a URL');
    // A pinned plan is used directly.
    const s2 = []; await cg('/ping', { COINGECKO_API_KEY: SECRET, COINGECKO_API_PLAN: 'pro' }, async (u, i) => { s2.push(String(u)); return reply({ gecko_says: 'ok' }); }, { state: newCgState() });
    assert.ok(s2[0].startsWith('https://pro-api'));
  }
  // 429: a cool-down starts and CoinGecko is not called again until it ends; monthly exhaustion pauses an hour.
  {
    const st = newCgState(); let calls = 0;
    const f = async () => { calls++; return new Response(JSON.stringify({ status: { error_code: 429, error_message: "You've exceeded the Rate Limit" } }), { status: 429, headers: { 'retry-after': '30' } }); };
    await assert.rejects(cg('/coins/markets?vs_currency=gbp', {}, f, { state: st }), (e) => e.status === 429);
    assert.ok(st.cooldownUntil - Date.now() > 55e3);
    await assert.rejects(cg('/ping', {}, f, { state: st }), (e) => e.cooldown);
    assert.equal(calls, 1);
    const m = newCgState();
    await assert.rejects(cg('/ping', {}, async () => reply({ status: { error_message: 'monthly rate limit exceeded' } }, 429), { state: m }));
    assert.ok(m.cooldownUntil - Date.now() > 3500e3); assert.match(m.cooldownReason, /monthly/);
    // A short Retry-After is waited out once and the call succeeds.
    let n = 0; const s3 = newCgState();
    const g = async () => (++n === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '1' } }) : reply({ gecko_says: 'ok' }));
    assert.equal((await cg('/ping', {}, g, { state: s3 })).gecko_says, 'ok'); assert.equal(s3.cooldownUntil, 0);
    // Identical requests in flight share one upstream call.
    let k = 0; const s4 = newCgState();
    const slow = async () => { k++; await new Promise((r) => setTimeout(r, 30)); return reply({ ok: 1 }); };
    await Promise.all([cg('/x', {}, slow, { state: s4 }), cg('/x', {}, slow, { state: s4 }), cg('/x', {}, slow, { state: s4 })]);
    assert.equal(k, 1);
  }
  // A failed refresh serves the last good reply, marked stale; with nothing cached the error is honest.
  {
    const st = newCgState();
    assert.deepEqual(await cachedStale('k', 60, 3600, async () => ({ v: 1 }), { state: st }), { v: 1 });
    st.mem.get('k').at -= 120e3;
    const d = await cachedStale('k', 60, 3600, async () => { throw Object.assign(new Error('x'), { status: 429 }); }, { state: st });
    assert.equal(d.v, 1); assert.equal(d.stale, true); assert.equal(d.staleReason, 'rate limited');
    await assert.rejects(cachedStale('none', 60, 3600, async () => { throw new Error('down'); }, { state: st }));
  }
  // IQD is not quoted by CoinGecko: US dollar prices converted at the live USD rate, labelled; money fields convert, % do not.
  {
    const mk = [{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 100000, market_cap: 2e12, high_24h: 101000, low_24h: 99000, total_volume: 5e10, market_cap_rank: 1, price_change_percentage_24h: 2.5, price_change_percentage_1h_in_currency: 0.1 }];
    const asked = [];
    const f = stub([['supported_vs_currencies', reply(['usd', 'gbp', 'eur', 'btc', 'try', 'aed'])],
      ['coins/markets', (u) => { asked.push(String(u)); return reply(mk); }],
      ['exchange-rates?currency=USD', reply({ data: { currency: 'USD', rates: { IQD: '1310', GBP: '0.79' } } })],
      ['frankfurter', reply({ base: 'USD', rates: { GBP: 0.79 } })], ['open.er-api', reply({ result: 'success', rates: { IQD: 1309, GBP: 0.79 } })]]);
    const d = await (await cryptoHandler(req('/api/finance/crypto?currency=IQD'), f, false)).json();
    assert.equal(d.source, 'CoinGecko'); assert.equal(d.currency, 'IQD');
    assert.ok(asked[0].includes('vs_currency=usd'));
    assert.equal(d.coins[0].price, 100000 * 1310); assert.equal(d.coins[0].marketCap, 2e12 * 1310); assert.equal(d.coins[0].change24h, 2.5);
    assert.equal(d.converted.from, 'USD'); assert.equal(d.converted.rate, 1310); assert.match(d.converted.note, /IQD/);
    // GBP, USD and EUR are quoted natively.
    asked.length = 0;
    for (const c of ['GBP', 'USD', 'EUR']) { const x = await (await cryptoHandler(req('/api/finance/crypto?currency=' + c), f, false)).json(); assert.equal(x.converted, undefined); }
    assert.deepEqual(asked.map((u) => u.match(/vs_currency=(\w+)/)[1]), ['gbp', 'usd', 'eur']);
    // Charts convert the same way.
    const g = stub([['supported_vs_currencies', reply(['usd', 'gbp'])], ['market_chart', reply({ prices: [[Date.now() - 7200e3, 100], [Date.now() - 60e3, 110]] })],
      ['exchange-rates?currency=USD', reply({ data: { currency: 'USD', rates: { IQD: '1310' } } })], ['frankfurter', reply({}, 500)], ['open.er-api', reply({}, 500)]]);
    const ch = await (await chartHandler(req('/api/finance/chart?kind=crypto&id=bitcoin&currency=IQD&range=1d'), g, false)).json();
    assert.deepEqual(ch.points.map((p) => p[1]), [131000, 144100]); assert.match(ch.source, /converted to IQD/);
  }
  // Search finds coins beyond the top 100 and prices them in the chosen currency; bad input is refused.
  {
    const f = stub([['/search?query=pengu', reply({ coins: [{ id: 'pudgy-penguins', symbol: 'PENGU', name: 'Pudgy Penguins', market_cap_rank: 120, large: 'https://coin-images.coingecko.com/coins/images/1/large/p.png' }, { id: 'pengu-x', symbol: 'PX', name: 'Pengu X', market_cap_rank: null, large: 'https://evil.example/x.png' }] })],
      ['supported_vs_currencies', reply(['usd', 'gbp', 'eur'])],
      ['ids=pudgy-penguins', reply([{ id: 'pudgy-penguins', symbol: 'pengu', name: 'Pudgy Penguins', current_price: 0.031, price_change_percentage_24h: -3.2, market_cap_rank: 120 }])]]);
    const r = await cryptoSearchHandler(req('/api/finance/crypto-search?q=pengu&currency=EUR'), f, false, { COINGECKO_API_KEY: SECRET });
    const d = await r.json(); assert.equal(r.status, 200);
    assert.deepEqual(d.coins.map((c) => [c.symbol, c.price]), [['PENGU', 0.031], ['PX', null]]);
    assert.equal(d.coins[0].change24h, -3.2); assert.equal(d.coins[1].image, null);
    assert.ok(!JSON.stringify(d).includes(SECRET));
    assert.equal((await cryptoSearchHandler(req('/api/finance/crypto-search?q=&currency=GBP'), f, false)).status, 400);
    assert.equal((await cryptoSearchHandler(req('/api/finance/crypto-search?q=btc&currency=pounds'), f, false)).status, 400);
    // CoinGecko down: the built-in leading coins are searched instead, priced from the fallback feeds.
    const down = stub([['coingecko', reply({}, 503)], ['exchange-rates?currency=GBP', reply({ data: { currency: 'GBP', rates: { BTC: '0.00002', ETH: '0.0005', SOL: '0.01' } } })]]);
    const l = await (await cryptoSearchHandler(req('/api/finance/crypto-search?q=sol&currency=GBP'), down, false)).json();
    assert.equal(l.limited, true); assert.equal(l.coins[0].symbol, 'SOL'); assert.equal(Math.round(l.coins[0].price), 100);
  }
  // Status: reports configuration, plan and connection, and never the key itself.
  {
    const f = stub([['/ping', reply({ gecko_says: '(V3) To the Moon!' })], ['supported_vs_currencies', reply(['usd', 'gbp', 'eur', 'btc', 'jpy', 'try', 'aed', 'sar', 'inr', 'cny', 'xau'])]]);
    const r = await cryptoStatusHandler(req('/api/finance/crypto-status'), f, false, { COINGECKO_API_KEY: SECRET });
    const txt = await r.text(), d = JSON.parse(txt);
    assert.equal(d.keyConfigured, true); assert.equal(d.connected, true); assert.equal(d.plan, 'demo'); assert.equal(d.currencies.coingecko, 9);
    assert.ok(!txt.includes(SECRET) && !txt.includes('CG-'), 'key never in a reply');
    const n = await (await cryptoStatusHandler(req('/api/finance/crypto-status'), f, false, {})).json();
    assert.equal(n.keyConfigured, false); assert.equal(n.plan, 'keyless');
  }
  // The key is never shipped to the browser: no public file mentions it.
  {
    const { readdirSync, statSync } = await import('node:fs');
    const walk = (d) => readdirSync(d).flatMap((n) => { const p = d + '/' + n; return statSync(p).isDirectory() ? walk(p) : [p]; });
    const pub = new URL('../public', import.meta.url).pathname;
    for (const p of walk(pub).filter((x) => /\.(js|html|json|webmanifest)$/.test(x))) assert.ok(!/COINGECKO_API_KEY|x-cg-(demo|pro)-api-key/.test(readFileSync(p, 'utf8')), p);
  }
}
{
  // Withdrawn currencies are not offered, and every code the runtime cannot name has a real name.
  const f = stub([['exchange-rates', reply({}, 503)], ['frankfurter', reply({}, 503)], ['er-api', reply({ result: 'success', rates: { GBP: 1, USD: 1.3, HRK: 9, SLL: 9, ZWL: 9, XDR: 0.9, GGP: 1, SLE: 30 } })]]);
  const g = await ratesFor('GBP', f);
  assert.deepEqual(Object.keys(g.rates).sort(), ['GBP', 'GGP', 'SLE', 'USD']);
  assert.equal(currencyName('GGP'), 'Guernsey pound'); assert.equal(currencyName('XCG'), 'Caribbean guilder');
  assert.equal((await fxHandler(req('/api/finance/fx?base=HRK'), f, false)).status, 400);
}
console.log('FINANCE CHECKS PASSED');
