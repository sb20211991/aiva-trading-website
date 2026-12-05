/* Aiva Finance: exchange rates and cryptocurrency prices for app.aivatrading.uk.
   Every rate and price comes from a public provider reply, with its source and time; nothing is invented.
   Currencies: live mid-market rates from Coinbase's public exchange-rate feed (refreshed every few minutes) for every
   world currency it publishes; then Frankfurter (European Central Bank daily reference rates); then the open.er-api.com
   daily feed (160+ currencies, including IQD, AED, SAR) for anything else. Each rate is labelled with its source.
   Crypto: CoinGecko market list (top coins by market cap), then CoinGecko simple prices, then Coinbase spot for BTC/ETH.
   Indicative only: no currency exchange, transfer or crypto purchase happens here. */
import { json, fetchJSON, cached } from './emergency.js';

export const FRANKFURTER = 'https://api.frankfurter.dev/v1';
export const ER_API = 'https://open.er-api.com/v6/latest';
export const COINGECKO = 'https://api.coingecko.com/api/v3';
export const COINBASE = 'https://api.coinbase.com/v2';

/* English names for every ISO 4217 code, from the runtime's own Intl data; the curated list above wins. */
let DN = null;
try { DN = new Intl.DisplayNames(['en'], { type: 'currency' }); } catch {}
const dn = (c) => { try { return DN ? DN.of(c) : ''; } catch { return ''; } };
export const currencyName = (c) => CURRENCIES[c] || dn(c) || c;
export const unitName = (c, kind) => kind === 'metal' ? METALS[c] || c
  : kind === 'crypto' ? `${COINS.find((x) => x.symbol === c)?.name || c} (cryptocurrency)` : currencyName(c);
let ISO = null;
try { ISO = new Set(Intl.supportedValuesOf('currency')); } catch {}
/* Codes Coinbase lists that are not national currencies (crypto, metals, special drawing rights). */
const NOT_FIAT = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'XDR', 'BTC', 'ETH', 'USDC', 'USDT']);
const isFiat = (c) => isCurrency(c) && !NOT_FIAT.has(c) && (!ISO || ISO.has(c));

/* Display currencies offered in the app: major world currencies plus those Aiva customers use most. */
export const CURRENCIES = {
  GBP: 'British pound', EUR: 'Euro', USD: 'US dollar', IQD: 'Iraqi dinar', TRY: 'Turkish lira', CNY: 'Chinese yuan',
  AED: 'UAE dirham', SAR: 'Saudi riyal', QAR: 'Qatari riyal', KWD: 'Kuwaiti dinar', BHD: 'Bahraini dinar', OMR: 'Omani rial',
  JOD: 'Jordanian dinar', EGP: 'Egyptian pound', IRR: 'Iranian rial', ILS: 'Israeli shekel', JPY: 'Japanese yen',
  KRW: 'South Korean won', INR: 'Indian rupee', PKR: 'Pakistani rupee', BDT: 'Bangladeshi taka', HKD: 'Hong Kong dollar',
  SGD: 'Singapore dollar', MYR: 'Malaysian ringgit', THB: 'Thai baht', IDR: 'Indonesian rupiah', PHP: 'Philippine peso',
  VND: 'Vietnamese dong', AUD: 'Australian dollar', NZD: 'New Zealand dollar', CAD: 'Canadian dollar', MXN: 'Mexican peso',
  BRL: 'Brazilian real', ARS: 'Argentine peso', CLP: 'Chilean peso', COP: 'Colombian peso', ZAR: 'South African rand',
  NGN: 'Nigerian naira', KES: 'Kenyan shilling', MAD: 'Moroccan dirham', CHF: 'Swiss franc', SEK: 'Swedish krona',
  NOK: 'Norwegian krone', DKK: 'Danish krone', PLN: 'Polish zloty', CZK: 'Czech koruna', HUF: 'Hungarian forint',
  RON: 'Romanian leu', BGN: 'Bulgarian lev', ISK: 'Icelandic krona', UAH: 'Ukrainian hryvnia', RUB: 'Russian rouble',
  GEL: 'Georgian lari', AZN: 'Azerbaijani manat', KZT: 'Kazakhstani tenge'
};
export const isCurrency = (c) => /^[A-Z]{3}$/.test(c || '');

/* Beyond the world's national currencies (about 160 are in circulation, and every one the feeds publish is offered),
   Aiva Finance offers the four ISO 4217 precious-metal units and the ten largest cryptocurrencies, so the converter
   reaches 180 options (where the feed lacks a metal, a further live-priced coin takes its place). Both come from the same live Coinbase exchange-rate reply as the currencies; nothing is
   estimated. Each code is tagged in `kinds` ('fiat', 'metal' or 'crypto') so the app can label it. */
export const METALS = { XAU: 'Gold (troy ounce)', XAG: 'Silver (troy ounce)', XPT: 'Platinum (troy ounce)', XPD: 'Palladium (troy ounce)' };
export const CRYPTO_UNITS = 10;
export const TARGET_OPTIONS = 180;
export const isUnit = (c) => isCurrency(c) || /^[A-Z0-9]{2,6}$/.test(c || '');

export const COINS = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'tether', symbol: 'USDT', name: 'Tether' },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' },
  { id: 'usd-coin', symbol: 'USDC', name: 'USD Coin' },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
  { id: 'litecoin', symbol: 'LTC', name: 'Litecoin' },
  { id: 'tron', symbol: 'TRX', name: 'TRON' },
  { id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche' },
  { id: 'chainlink', symbol: 'LINK', name: 'Chainlink' },
  { id: 'polkadot', symbol: 'DOT', name: 'Polkadot' },
  { id: 'shiba-inu', symbol: 'SHIB', name: 'Shiba Inu' },
  { id: 'bitcoin-cash', symbol: 'BCH', name: 'Bitcoin Cash' },
  { id: 'stellar', symbol: 'XLM', name: 'Stellar' },
  { id: 'uniswap', symbol: 'UNI', name: 'Uniswap' },
  { id: 'near', symbol: 'NEAR', name: 'NEAR Protocol' },
  { id: 'aptos', symbol: 'APT', name: 'Aptos' },
  { id: 'sui', symbol: 'SUI', name: 'Sui' },
  { id: 'internet-computer', symbol: 'ICP', name: 'Internet Computer' },
  { id: 'ethereum-classic', symbol: 'ETC', name: 'Ethereum Classic' },
  { id: 'hedera-hashgraph', symbol: 'HBAR', name: 'Hedera' },
  { id: 'cosmos', symbol: 'ATOM', name: 'Cosmos' },
  { id: 'filecoin', symbol: 'FIL', name: 'Filecoin' },
  { id: 'arbitrum', symbol: 'ARB', name: 'Arbitrum' },
  { id: 'optimism', symbol: 'OP', name: 'Optimism' },
  { id: 'aave', symbol: 'AAVE', name: 'Aave' },
  { id: 'pepe', symbol: 'PEPE', name: 'Pepe' },
  { id: 'render-token', symbol: 'RENDER', name: 'Render' },
  { id: 'algorand', symbol: 'ALGO', name: 'Algorand' },
  { id: 'tezos', symbol: 'XTZ', name: 'Tezos' },
  { id: 'dai', symbol: 'DAI', name: 'Dai' }
];

const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/* All rates against `base`. Live Coinbase mid-market rates are preferred; currencies it lacks come from the ECB
   (Frankfurter), then open.er-api.com. Every rate says which source it came from: 'live', 'ecb' or 'er'. */
export async function ratesFor(base, fetcher = fetch) {
  const out = { base, rates: {}, sources: {}, date: null, updated: null, live: null };
  const [live, ecb, er] = await Promise.all([
    fetchJSON(`${COINBASE}/exchange-rates?currency=${base}`, {}, fetcher, 8000).catch(() => null),
    fetchJSON(`${FRANKFURTER}/latest?base=${base}`, {}, fetcher, 10000).catch(() => null),
    fetchJSON(`${ER_API}/${base}`, {}, fetcher, 10000).catch(() => null)
  ]);
  const erOk = er?.result === 'success' && er.rates;
  const known = new Set([...Object.keys(ecb?.rates || {}), ...Object.keys(erOk ? er.rates : {})]);
  const lr = live?.data?.currency === base ? live.data.rates : null;
  if (lr) {
    for (const [c, v] of Object.entries(lr)) {
      const r = Number(v);
      if (finite(r) && (known.has(c) || (!known.size && isFiat(c))) && isFiat(c)) { out.rates[c] = r; out.sources[c] = 'live'; }
    }
    if (Object.keys(out.rates).length) out.live = new Date().toISOString();
  }
  if (ecb?.rates) {
    out.date = ecb.date || null;
    for (const [c, r] of Object.entries(ecb.rates)) if (finite(r) && !(c in out.rates)) { out.rates[c] = r; out.sources[c] = 'ecb'; }
  }
  if (erOk) {
    out.updated = er.time_last_update_utc || null;
    for (const [c, r] of Object.entries(er.rates)) if (finite(r) && !(c in out.rates)) { out.rates[c] = r; out.sources[c] = 'er'; }
  }
  if (!Object.keys(out.rates).length) throw Object.assign(new Error(`No exchange rates are available for ${base} right now`), { status: 502 });
  out.rates[base] = 1; out.sources[base] = 'base';
  out.kinds = Object.fromEntries(Object.keys(out.rates).map((c) => [c, 'fiat']));
  /* Precious metals and the largest cryptocurrencies, only as the live feed prices them (units per 1 `base`). */
  if (lr) {
    for (const c of Object.keys(METALS)) {
      const r = Number(lr[c]);
      if (finite(r) && !(c in out.rates)) { out.rates[c] = r; out.sources[c] = 'live'; out.kinds[c] = 'metal'; }
    }
    /* At least the ten largest coins; where the feed lacks metals, further priced coins fill up to 180 options. */
    const want = Math.max(CRYPTO_UNITS, TARGET_OPTIONS - Object.keys(out.rates).length);
    let n = 0;
    for (const coin of COINS) {
      if (n >= want) break;
      const r = Number(lr[coin.symbol]);
      if (finite(r) && !(coin.symbol in out.rates)) { out.rates[coin.symbol] = r; out.sources[coin.symbol] = 'live'; out.kinds[coin.symbol] = 'crypto'; n++; }
    }
  }
  return out;
}

export async function fxHandler(request, fetcher = fetch, useCache = true) {
  const url = new URL(request.url);
  const base = (url.searchParams.get('base') || 'GBP').toUpperCase();
  if (!isCurrency(base)) return json({ error: 'Choose a three-letter currency code, for example GBP' }, 400);
  const symbols = (url.searchParams.get('symbols') || '').toUpperCase().split(',').filter(isUnit);
  try {
    const all = useCache ? await cached(`aiva-fx-v3-${base}`, 60, () => ratesFor(base, fetcher)) : await ratesFor(base, fetcher);
    const pick = symbols.length ? symbols : Object.keys(all.rates);
    const rates = {}, sources = {}, kinds = {};
    for (const c of pick) if (c in all.rates) { rates[c] = all.rates[c]; sources[c] = all.sources[c]; kinds[c] = all.kinds?.[c] || 'fiat'; }
    const missing = pick.filter((c) => !(c in rates));
    const names = Object.fromEntries(Object.keys(all.rates).sort().map((c) => [c, unitName(c, all.kinds?.[c])]));
    const tally = (k) => Object.values(all.kinds || {}).filter((v) => v === k).length;
    return json({ base, rates, sources, kinds, missing, date: all.date, updated: all.updated, live: all.live, names, count: Object.keys(all.rates).length,
      counts: { fiat: tally('fiat'), metal: tally('metal'), crypto: tally('crypto') },
      source: 'Live mid-market rates from Coinbase; European Central Bank reference rates via Frankfurter and open.er-api.com (ExchangeRate-API) for the rest. Indicative, not a dealing rate.' }, 200, 120);
  } catch (err) {
    return json({ error: err.message || 'Exchange rates are unavailable right now' }, err.status || 502);
  }
}

/* Crypto prices in the chosen fiat currency. CoinGecko first; Coinbase spot for BTC and ETH if CoinGecko fails. */
export async function cryptoPrices(vs, fetcher = fetch, limit = 50, key = '') {
  const v = vs.toLowerCase(), cg = key ? { headers: { 'x-cg-demo-api-key': key } } : {};
  try {
    const m = await fetchJSON(`${COINGECKO}/coins/markets?vs_currency=${v}&order=market_cap_desc&per_page=${limit}&page=1&price_change_percentage=1h,24h,7d`, cg, fetcher, 10000);
    const coins = (Array.isArray(m) ? m : []).filter((c) => finite(c?.current_price) && c.id && c.symbol).map((c) => ({
      id: String(c.id).slice(0, 60), symbol: String(c.symbol).toUpperCase().slice(0, 12), name: String(c.name || c.symbol).slice(0, 60),
      price: c.current_price, change24h: Number.isFinite(c.price_change_percentage_24h) ? c.price_change_percentage_24h : null,
      marketCap: finite(c.market_cap) ? c.market_cap : null, rank: Number.isFinite(c.market_cap_rank) ? c.market_cap_rank : null,
      change1h: Number.isFinite(c.price_change_percentage_1h_in_currency) ? c.price_change_percentage_1h_in_currency : null,
      change7d: Number.isFinite(c.price_change_percentage_7d_in_currency) ? c.price_change_percentage_7d_in_currency : null,
      high24h: finite(c.high_24h) ? c.high_24h : null, low24h: finite(c.low_24h) ? c.low_24h : null, volume: finite(c.total_volume) ? c.total_volume : null,
      image: /^https:\/\/(coin-images|assets)\.coingecko\.com\//.test(c.image || '') ? c.image : null,
      updated: c.last_updated || null }));
    if (coins.length) return { currency: vs, coins, source: 'CoinGecko' };
  } catch {}
  try {
    const d = await fetchJSON(`${COINGECKO}/simple/price?ids=${COINS.map((c) => c.id).join(',')}&vs_currencies=${v}&include_24hr_change=true&include_market_cap=true&include_last_updated_at=true`, cg, fetcher, 10000);
    const coins = COINS.filter((c) => finite(d?.[c.id]?.[v])).map((c) => ({
      ...c, price: d[c.id][v],
      change24h: Number.isFinite(d[c.id][`${v}_24h_change`]) ? d[c.id][`${v}_24h_change`] : null,
      marketCap: finite(d[c.id][`${v}_market_cap`]) ? d[c.id][`${v}_market_cap`] : null,
      updated: d[c.id].last_updated_at ? new Date(d[c.id].last_updated_at * 1000).toISOString() : null
    }));
    if (coins.length) return { currency: vs, coins, source: 'CoinGecko' };
  } catch {}
  /* Coinbase's public exchange-rate feed lists crypto against every fiat currency (units per 1 `vs`), so one call
     prices the whole fallback list. No 24h change or market cap is available from it, and none is shown. */
  try {
    const d = await fetchJSON(`${COINBASE}/exchange-rates?currency=${vs}`, {}, fetcher, 8000);
    const r = d?.data?.currency === vs ? d.data.rates || {} : {};
    const now = new Date().toISOString();
    const coins = COINS.filter((c) => finite(Number(r[c.symbol]))).map((c) => ({ ...c, price: 1 / Number(r[c.symbol]), change24h: null, marketCap: null, rank: null, updated: now }));
    if (coins.length >= 3) return { currency: vs, coins, source: 'Coinbase exchange rates' };
  } catch {}
  const coins = [];
  for (const c of COINS.slice(0, 2)) {
    try {
      const d = await fetchJSON(`${COINBASE}/prices/${c.symbol}-${vs}/spot`, {}, fetcher, 8000);
      const price = Number(d?.data?.amount);
      if (finite(price)) coins.push({ ...c, price, change24h: null, marketCap: null, updated: new Date().toISOString() });
    } catch {}
  }
  if (coins.length) return { currency: vs, coins, source: 'Coinbase spot price' };
  throw Object.assign(new Error(`Crypto prices in ${vs} are unavailable right now`), { status: 502 });
}

export async function cryptoHandler(request, fetcher = fetch, useCache = true, env = {}) {
  const u = new URL(request.url), vs = (u.searchParams.get('currency') || 'GBP').toUpperCase();
  const limit = Math.min(100, Math.max(10, Number(u.searchParams.get('limit')) || 50));
  if (!isCurrency(vs)) return json({ error: 'Choose a three-letter currency code, for example GBP' }, 400);
  try {
    const data = useCache ? await cached(`aiva-crypto-v3-${vs}-${limit}`, 20, () => cryptoPrices(vs, fetcher, limit, env.COINGECKO_API_KEY)) : await cryptoPrices(vs, fetcher, limit, env.COINGECKO_API_KEY);
    return json({ ...data, note: 'Indicative market prices. Aiva does not buy, sell, hold or exchange cryptocurrency.' }, 200, 15);
  } catch (err) {
    return json({ error: err.message || 'Crypto prices are unavailable right now' }, err.status || 502);
  }
}

/* ---------- Price history for charts ----------
   Crypto: CoinGecko market_chart (5-minute points for a day, hourly for up to 90 days, daily beyond).
   Currencies: European Central Bank daily reference rates (Frankfurter) for a week, a month or a year; free feeds
   publish no intraday currency history, so 1H and 1D are not offered for currencies (the app says so). */
export const RANGES = { '1h': 1, '1d': 1, '7d': 7, '30d': 30, '1y': 365 };
export async function history({ kind, id, base, quote, currency, range }, fetcher = fetch, key = '') {
  if (!RANGES[range]) throw Object.assign(new Error('Choose 1h, 1d, 7d, 30d or 1y'), { status: 400 });
  if (kind === 'crypto') {
    if (!/^[a-z0-9-]{2,60}$/.test(id || '') || !isCurrency(currency)) throw Object.assign(new Error('Choose a coin and a currency'), { status: 400 });
    const cg = key ? { headers: { 'x-cg-demo-api-key': key } } : {};
    const d = await fetchJSON(`${COINGECKO}/coins/${id}/market_chart?vs_currency=${currency.toLowerCase()}&days=${RANGES[range]}`, cg, fetcher, 12000);
    let pts = (d?.prices || []).filter((p) => Array.isArray(p) && finite(p[1])).map(([t, v]) => [Math.round(t), v]);
    if (range === '1h') { const cut = Date.now() - 3600e3; pts = pts.filter(([t]) => t >= cut); }
    if (pts.length < 2) throw Object.assign(new Error('No price history for this coin'), { status: 404 });
    return { kind, id, currency, range, points: pts, source: 'CoinGecko', interval: range === '1h' || range === '1d' ? '5 minutes' : range === '1y' ? '1 day' : '1 hour' };
  }
  if (kind === 'fx') {
    if (!isCurrency(base) || !isCurrency(quote)) throw Object.assign(new Error('Choose two currencies'), { status: 400 });
    if (range === '1h' || range === '1d') throw Object.assign(new Error('Intraday history is not published for currencies by the free reference feeds; choose 1W, 1M or 1Y'), { status: 422 });
    const end = new Date(), start = new Date(end.getTime() - RANGES[range] * 86400e3), day = (x) => x.toISOString().slice(0, 10);
    const d = await fetchJSON(`${FRANKFURTER}/${day(start)}..${day(end)}?base=${base}&symbols=${quote}`, {}, fetcher, 12000);
    const pts = Object.entries(d?.rates || {}).map(([dt, r]) => [Date.parse(dt + 'T16:00:00Z'), Number(r?.[quote])]).filter(([, v]) => finite(v)).sort((a, b) => a[0] - b[0]);
    if (pts.length < 2) throw Object.assign(new Error(`The European Central Bank does not publish ${base}/${quote}`), { status: 404 });
    return { kind, base, quote, range, points: pts, source: 'European Central Bank reference rates (Frankfurter)', interval: '1 working day' };
  }
  throw Object.assign(new Error('Charts are available for cryptocurrencies and currencies'), { status: 400 });
}
export async function chartHandler(request, fetcher = fetch, useCache = true, env = {}) {
  const u = new URL(request.url), g = (k) => (u.searchParams.get(k) || '').trim();
  const q = { kind: g('kind'), id: g('id').toLowerCase(), base: g('base').toUpperCase(), quote: g('quote').toUpperCase(), currency: (g('currency') || 'GBP').toUpperCase(), range: g('range') || '1d' };
  const ttl = { '1h': 60, '1d': 120, '7d': 900, '30d': 3600, '1y': 21600 }[q.range] || 300;
  try {
    const key = `aiva-chart-v1-${q.kind}-${q.id || q.base + q.quote}-${q.currency}-${q.range}`;
    const d = useCache ? await cached(key, ttl, () => history(q, fetcher, env.COINGECKO_API_KEY)) : await history(q, fetcher, env.COINGECKO_API_KEY);
    return json(d, 200, Math.min(ttl, 300));
  } catch (err) { return json({ error: err.message || 'History unavailable' }, err.status || 502); }
}

/* Day-on-day change of the ECB reference rates against `base` (about 30 currencies), for gainers and losers. */
export async function fxDayChange(base, fetcher = fetch) {
  const end = new Date(), start = new Date(end.getTime() - 8 * 86400e3), day = (x) => x.toISOString().slice(0, 10);
  const d = await fetchJSON(`${FRANKFURTER}/${day(start)}..${day(end)}?base=${base}`, {}, fetcher, 12000);
  const dates = Object.keys(d?.rates || {}).sort();
  if (dates.length < 2) throw Object.assign(new Error('No reference rates'), { status: 502 });
  const a = d.rates[dates[dates.length - 2]], b = d.rates[dates[dates.length - 1]], change = {};
  /* Percent change in the value of each currency measured in `base` (rates are units per 1 base, so invert). */
  for (const c of Object.keys(b)) if (finite(a[c]) && finite(b[c])) change[c] = ((a[c] / b[c]) - 1) * 100;
  return { base, from: dates[dates.length - 2], to: dates[dates.length - 1], change, source: 'European Central Bank reference rates (Frankfurter)' };
}
export async function fxChangeHandler(request, fetcher = fetch, useCache = true) {
  const base = (new URL(request.url).searchParams.get('base') || 'GBP').toUpperCase();
  if (!isCurrency(base)) return json({ error: 'Choose a three-letter currency code' }, 400);
  try { return json(useCache ? await cached(`aiva-fxday-v1-${base}`, 1800, () => fxDayChange(base, fetcher)) : await fxDayChange(base, fetcher), 200, 900); }
  catch (err) { return json({ error: err.message || 'Unavailable' }, err.status || 502); }
}
