/* Aiva Finance markets board and Aiva eSIM in a phone-sized browser, with the APIs answered by fixtures.
   Usage: node test/e2e/finance-esim-ui.mjs <url serving pocket-hub/public>   (PW_DIR = folder with playwright) */
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DIR + '/');
const { chromium } = require('playwright');
const BASE = process.argv[2].replace(/\/$/, ''), SHOTS = process.env.SHOTS || '';
const results = [];
const log = (name, ok, data = {}) => { results.push(ok); console.log(`FIN-ESIM-UI ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };
const j = (b) => ({ contentType: 'application/json', body: JSON.stringify(b) });

let tick = 0;
const coins = () => Array.from({ length: 100 }, (_, i) => ({ id: i === 0 ? 'bitcoin' : i === 1 ? 'ethereum' : `coin-${i}`, symbol: i === 0 ? 'BTC' : i === 1 ? 'ETH' : `C${i}`, name: i === 0 ? 'Bitcoin' : i === 1 ? 'Ethereum' : `Coin ${i}`, rank: i + 1,
  price: (i === 0 ? 70000 + tick * 150 : 100 - i * 0.5), change1h: i % 2 ? -0.4 : 0.3, change24h: i === 5 ? 12.5 : i === 7 ? -9.1 : (i % 3) - 1, change7d: 2, marketCap: 1e9 * (100 - i), volume: 1e8, high24h: 71000, low24h: 69000, updated: new Date().toISOString() }));
const PKGS = { country: 'TR', countryName: 'Türkiye', packages: [
  { id: 'airalo:a1', provider: 'airalo', packageId: 'a1', title: '1 GB - 7 Days', operator: 'Merhaba', countries: ['TR'], scope: 'local', region: '', dataMB: 1024, unlimited: false, days: 7, speeds: ['5G'], calls: null, sms: null, hotspot: null, topup: true, price: { amount: 4, currency: 'GBP' } },
  { id: 'esimgo:g1', provider: 'esimgo', packageId: 'g1', title: '3GB 15 Days', operator: '', countries: ['TR'], scope: 'local', region: '', dataMB: 3000, unlimited: false, days: 15, speeds: ['4G'], calls: null, sms: null, hotspot: null, topup: true, price: { amount: 2.86, currency: 'GBP' } },
  { id: 'airalo:a2', provider: 'airalo', packageId: 'a2', title: 'Unlimited - 30 Days', operator: 'Merhaba', countries: ['TR'], scope: 'local', region: '', dataMB: null, unlimited: true, days: 30, speeds: ['5G'], calls: 100, sms: 50, hotspot: null, topup: true, price: { amount: 32, currency: 'GBP' } }],
  providers: [{ id: 'airalo', name: 'Airalo', connected: true, link: 'https://www.airalo.com', sandbox: true }, { id: 'esimgo', name: 'eSIM Go', connected: true, link: 'https://www.esim-go.com' }, { id: 'holafly', name: 'Holafly', connected: false, link: 'https://holafly.example/aff', affiliate: true }],
  sources: [{ id: 'airalo', ok: true }, { id: 'esimgo', ok: true }], rate: { live: new Date().toISOString() }, sales: { ready: true, testMode: true }, updated: new Date().toISOString() };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
let checkoutBody = null, orderCalls = 0;
await page.route(/^https:\/\/.*/, (r) => r.abort());
let searchQ = null;
await page.route('**/api/finance/crypto-search**', (r) => { searchQ = new URL(r.request().url()).searchParams.get('q'); r.fulfill(j({ query: searchQ, currency: 'GBP', source: 'CoinGecko', coins: [{ id: 'pudgy-penguins', symbol: 'PENGU', name: 'Pudgy Penguins', rank: 120, price: 0.0241, change1h: 0.2, change24h: -3.2, change7d: 5, marketCap: 1.5e9, updated: new Date().toISOString() }] })); });
await page.route(/\/api\/finance\/crypto\?/, (r) => r.fulfill(j({ currency: 'GBP', coins: coins(), source: 'CoinGecko' })));
await page.route('**/api/finance/fx?**', (r) => r.fulfill(j({ base: 'GBP', rates: { GBP: 1, USD: 1.25 + tick * 0.01, EUR: 1.17, JPY: 190, XAU: 0.0005, XAG: 0.04, BTC: 0.000014 }, sources: { USD: 'live', EUR: 'live', JPY: 'live', XAU: 'live', XAG: 'live', BTC: 'live' }, kinds: { GBP: 'fiat', USD: 'fiat', EUR: 'fiat', JPY: 'fiat', XAU: 'metal', XAG: 'metal', BTC: 'crypto' }, names: { USD: 'US dollar', EUR: 'Euro', JPY: 'Japanese yen', GBP: 'British pound', XAU: 'Gold (troy ounce)', XAG: 'Silver (troy ounce)', BTC: 'Bitcoin' }, live: new Date().toISOString(), counts: { fiat: 4, metal: 2, crypto: 1 } })));
await page.route('**/api/finance/fxchange**', (r) => r.fulfill(j({ base: 'GBP', from: '2026-11-27', to: '2026-11-30', change: { USD: -0.8, EUR: 0.4, JPY: 1.1 } })));
await page.route('**/api/finance/chart**', (r) => { const now = Date.now(); r.fulfill(j({ points: [[now - 86400e3, 68000], [now - 43200e3, 69500], [now - 60e3, 70150]], source: 'CoinGecko', interval: '5 minutes' })); });
await page.route('**/api/esim/status', (r) => r.fulfill(j({ providers: PKGS.providers, sales: PKGS.sales, marginPercent: 15, countries: 249 })));
await page.route('**/api/esim/countries', (r) => r.fulfill(j({ countries: [{ code: 'TR', name: 'Türkiye', slug: 'turkiye' }, { code: 'JP', name: 'Japan', slug: 'japan' }] })));
await page.route('**/api/esim/packages**', (r) => r.fulfill(j(PKGS)));
await page.route('**/api/esim/checkout', (r) => { checkoutBody = JSON.parse(r.request().postData()); r.fulfill(j({ url: `${BASE}/?aivaEsim=paid&session_id=cs_test_abcdefghijk#esim`, ref: 'ESIM-1' })); });
await page.route('**/api/esim/order**', (r) => { orderCalls++; r.fulfill(j(orderCalls < 2 ? { status: 'processing', ref: 'ESIM-1' } : { status: 'fulfilled', ref: 'ESIM-1', kind: 'esim', provider: 'airalo', title: '1 GB - 7 Days', country: 'TR', data: '1024', days: '7', iccid: '8910300000005271146', lpa: 'LPA:1$smdp.example$ABC-123', apple: '', paid: true })); });
await page.route('**/api/esim/usage**', (r) => r.fulfill(j({ remainingMB: 512, totalMB: 1024, unlimited: false, expires: '2026-12-08T10:00:00Z', status: 'ACTIVE', source: 'Airalo' })));
await page.route('**/api/**', (r) => (r.request().url().match(/\/api\/(finance|esim)\//) ? r.fallback() : r.fulfill(j({}))));
const S = (f, a) => page.evaluate(f, a);
try {
  /* Dashboard tiles */
  await page.goto(`${BASE}/#home`);
  const tiles = await S(() => [...document.querySelectorAll('#homeTiles [data-go]')].map((b) => b.dataset.go));
  log('dashboard shows Aiva eSIM and Aiva Finance tiles', tiles.includes('esim') && tiles.includes('finance'), { tiles });

  /* Markets */
  await page.click('#homeTiles [data-go=finance]'); await page.waitForSelector('#mkList .mk-row', { timeout: 10000 });
  const m1 = await S(() => ({ rows: document.querySelectorAll('#mkList .mk-row').length, state: document.getElementById('mkState').textContent, first: document.querySelector('#mkList .mk-row b').innerText }));
  log('100 cryptocurrencies ranked, live status with time', m1.rows === 100 && /Live · \d\d:\d\d:\d\d/.test(m1.state), m1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/f1-markets.png` });
  tick = 1; await S(() => window.AivaMarkets && 0); await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 50)); });
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('aiva:currency'))); await page.waitForTimeout(400);
  tick = 2; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(400);
  const flash = await S(() => !!document.querySelector('#mkList [data-key="crypto:bitcoin"] .flash-up'));
  log('a rising price flashes green', flash);
  const colours = await S(() => [...document.querySelectorAll('#mkList .mk-ch.up')].length > 0 && [...document.querySelectorAll('#mkList .mk-ch.down')].length > 0);
  log('rises in green, falls in red', colours);
  await page.click('[data-tab=gainers]'); const g = await S(() => document.querySelector('#mkList .mk-row')?.dataset.key);
  await page.click('[data-tab=losers]'); const l = await S(() => document.querySelector('#mkList .mk-row')?.dataset.key);
  log('top gainers and losers', g === 'crypto:coin-5' && l === 'crypto:coin-7', { g, l });
  await page.click('[data-tab=metal]'); const metals = await S(() => [...document.querySelectorAll('#mkList .mk-row')].map((r) => r.innerText.replace(/\s+/g, ' ')));
  log('gold and silver priced per troy ounce in GBP', metals.some((t) => /XAU.*Gold.*£2,000/.test(t)) && metals.some((t) => /XAG.*Silver.*£25/.test(t)), { metals });
  await page.click('[data-tab=fx]'); const usd = await S(() => document.querySelector('#mkList [data-key="fx:USD"]')?.innerText.replace(/\s+/g, ' '));
  log('currencies with 24-hour change', /USD.*US dollar.*£0\.\d+.*0\.80%/.test(usd || ''), { usd });
  await page.click('[data-tab=crypto]'); await page.click('#mkList [data-fav="crypto:coin-3"]'); await page.click('[data-tab=fav]');
  const favs = await S(() => [...document.querySelectorAll('#mkList .mk-row')].map((r) => r.dataset.key));
  log('favourites kept', favs.includes('crypto:coin-3') && favs.includes('crypto:bitcoin'), { favs });
  await page.click('#mkList [data-key="crypto:bitcoin"] .mk-name'); await page.waitForSelector('#mkChart svg', { timeout: 8000 });
  const ranges = await S(() => [...document.querySelectorAll('#mkRanges button')].map((b) => b.textContent).join());
  log('chart with 1H, 1D, 1W, 1M, 1Y', ranges === '1H,1D,1W,1M,1Y', { ranges });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/f2-chart.png` });
  await page.fill('#mkAlertForm input[name=value]', '70100'); await page.selectOption('#mkAlertForm select', 'above'); await page.click('#mkAlertForm button[type=submit]');
  const alerts = await S(() => AivaMarkets._state.alerts.length);
  await page.click('#mkDlg [data-close]');
  tick = 3; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(600);
  const fired = await S(() => document.querySelector('.mk-banner')?.textContent || '');
  log('price alert fires and is removed', alerts === 1 && /BTC is above/.test(fired) && (await S(() => AivaMarkets._state.alerts.length)) === 0, { fired });
  /* Search beyond the top 100: CoinGecko's full coin list through the server, priced in the display currency. */
  await page.fill('#mkQ', 'pengu'); await page.waitForSelector('#mkList [data-key="crypto:pudgy-penguins"]', { timeout: 8000 });
  const found = await S(() => document.querySelector('#mkList [data-key="crypto:pudgy-penguins"]')?.innerText.replace(/\s+/g, ' '));
  log('search finds coins beyond the top 100, with price and 24h change', searchQ === 'pengu' && /PENGU.*Pudgy Penguins.*£0\.0241.*3\.20%/.test(found || ''), { found });
  await page.click('#mkList [data-key="crypto:pudgy-penguins"] .mk-name'); await page.waitForSelector('#mkChart svg', { timeout: 8000 });
  log('a searched coin opens its chart', true); await page.click('#mkDlg [data-close]');
  await page.fill('#mkQ', ''); await page.waitForTimeout(100);
  log('search results leave the ranked list when cleared', (await S(() => document.querySelectorAll('#mkList .mk-row').length)) === 100);
  await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await page.waitForTimeout(200);
  log('offline: last saved prices labelled Offline', /Offline/.test(await S(() => document.getElementById('mkState').textContent)) && /Offline: showing the last prices/.test(await S(() => document.getElementById('mkSrc').innerText)));
  await ctx.setOffline(false);

  /* eSIM */
  await page.evaluate(() => document.querySelector('[data-go=esim]').click());
  await page.waitForSelector('#esCountry', { timeout: 10000 });
  await page.fill('#esCountry', 'Türkiye'); await page.click('#esForm button[type=submit]'); await page.waitForSelector('.es-pk', { timeout: 8000 });
  const prices = await S(() => [...document.querySelectorAll('.es-pk .price')].map((p) => p.firstChild.textContent));
  log('eSIM packages for Türkiye from two providers, cheapest first', prices.join() === '£2.86,£4.00,£32.00', { prices });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/e1-packages.png` });
  await page.selectOption('#esData', 'unl'); const unl = await S(() => document.querySelectorAll('.es-pk').length);
  await page.selectOption('#esData', ''); await page.check('[data-chk=g5]'); const g5 = await S(() => document.querySelectorAll('.es-pk').length);
  await page.uncheck('[data-chk=g5]'); await page.selectOption('#esProv', 'esimgo'); const prov = await S(() => document.querySelectorAll('.es-pk').length);
  await page.selectOption('#esProv', ''); await page.selectOption('#esDays', '8-15'); const days = await S(() => document.querySelectorAll('.es-pk').length);
  await page.selectOption('#esDays', '');
  log('filters: unlimited, 5G, provider, validity', unl === 1 && g5 === 2 && prov === 1 && days === 1, { unl, g5, prov, days });
  const ext = await S(() => { const a = document.querySelector('[data-ext=holafly]'); return a && { href: a.href, target: a.target, rel: a.rel }; });
  log('other providers open in the same tab (affiliate link)', ext && ext.href === 'https://holafly.example/aff' && !ext.target && /sponsored/.test(ext.rel), ext);
  await page.click('.es-pk [data-buy]'); await page.waitForSelector('#esBuyForm');
  const compat = await S(() => /\*#06#/.test(document.getElementById('esSheet').innerText));
  await page.fill('#esEmail', 'traveller@example.com'); await page.check('#esCompat'); await page.click('#esBuyForm button[type=submit]');
  await page.waitForURL(/aivaEsim=paid|#esim/, { timeout: 8000 });
  await page.waitForFunction(() => /Install/.test(document.getElementById('esSheet')?.innerText || ''), null, { timeout: 15000 });
  const inst = await S(() => ({ qr: !!document.querySelector('#esSheet .es-qr svg'), smdp: document.getElementById('esSheet').innerText.includes('smdp.example'), mine: JSON.parse(localStorage.getItem('aiva-esim-mine') || '[]').length }));
  log('checkout in the same tab, back to a QR code and manual codes; saved in My eSIMs', checkoutBody?.compatible === true && checkoutBody.packageId === 'g1' && inst.qr && inst.smdp && inst.mine === 1, { checkoutBody, inst, orderCalls });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/e2-installed.png` });
  await page.click('#esUseBtn'); await page.waitForSelector('#esUse .es-bar', { timeout: 8000 });
  log('remaining data and expiry', /512 MB left of 1 GB/.test(await S(() => document.getElementById('esUse').innerText)));
  log('no page errors', !errors.length, { errors });
} catch (e) { log('unexpected error', false, { error: String(e).slice(0, 400), errors }); }
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`FIN-ESIM-UI ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
