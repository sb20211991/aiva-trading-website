/* Lost passport embassy finder on a phone-sized page, with the live API answered by fixtures.
   Usage: PW_DIR=<folder with playwright> node test/e2e/embassy-ui.mjs <url serving pocket-hub/public> */
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PW_DIR + '/')(process.env.PW_PKG || 'playwright');
const BASE = process.argv[2].replace(/\/$/, ''), SHOTS = process.env.SHOTS || '', bad = [];
const ok = (n, v, d = '') => { if (!v) bad.push(n); console.log(`EMBASSY-UI ${v ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB', geolocation: { latitude: 51.5, longitude: -0.12 }, permissions: ['geolocation'] });
const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
let mode = 'live';
const j = (b, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
await page.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
await page.route('**/api/**', (r) => r.fulfill(j({}, 503)));
await page.route('**/api/emergency/geocode**', (r) => r.fulfill(j({ lat: 51.5, lon: -0.12, label: 'London', countryCode: 'gb' })));
await page.route('**/api/emergency/embassies**', (r) => (mode === 'down' ? r.fulfill(j({}, 503)) : r.fulfill(j({ osm: /in=GB/.test(r.request().url()) ? [{ osm: 11152038, type: 'embassy', name: 'Embassy of Iraq', city: 'London', lat: 51.49933, lon: -0.1804, address: '1 Test Street, London', phone: '+44 20 0000 0000', emergency: '', email: 'test@example.org', web: 'https://example.org/', hours: 'Mo-Fr 09:00-15:00' }] : [], wikidata: [], live: { osm: true, wikidata: false }, retrieved: new Date().toISOString() }))));
const find = async (nat, host) => { await page.selectOption('#embNat', nat); await page.selectOption('#embHost', host); await page.click('#embFind'); await page.waitForFunction(() => document.getElementById('embSource').textContent && !/Checking|Finding|جارٍ|پشکنینی|گەڕان/.test(document.getElementById('embStatus').textContent)); return [await page.textContent('#embStatus'), await page.textContent('#embList')]; };
await page.goto(BASE + '/'); await page.evaluate(() => go('emergency')); await page.waitForFunction(() => document.querySelectorAll('#embNat option').length > 200);
let [s, l] = await find('IQ', 'GB');
ok('live phone and email', /\+44 20 0000 0000/.test(l) && /test@example\.org/.test(l), s);
ok('call and mail links', await page.locator('#embList a[href="tel:%2B442000000000"]').count() === 1 && await page.locator('#embList a[href^="mailto:test@example.org?subject=Lost"]').count() === 1);
ok('map or directions on every office', await page.locator('#embList .item').count() === await page.locator('#embList .item').filter({ hasText: /Map|Directions/i }).count());
await page.waitForTimeout(900);
ok('answer is on screen after the search', await page.evaluate(() => { const r = document.getElementById('embStatus').getBoundingClientRect(), i = document.querySelector('#embList .item').getBoundingClientRect(); return r.top >= 0 && i.top < innerHeight - 200; }));
ok('lost wallet card', await page.locator('#walSteps li').count() === 5 && await page.locator('#walActions .btn').count() === 5 && /does not hold, lend or send money/.test(await page.textContent('#walNote')));
if (SHOTS) { await page.screenshot({ path: SHOTS + '/after-search.png' }); await page.locator('#walletCard').screenshot({ path: SHOTS + '/wallet-en.png' }); }
if (SHOTS) await page.locator('#embassyCard').screenshot({ path: SHOTS + '/embassy-live-en.png' });
// Arabic (RTL) on iPhone viewport
await page.click('#embLangBar [data-emb-lang="ar"]');
ok('Arabic RTL direction & title', await page.getAttribute('#embassyCard', 'dir') === 'rtl' && /سفارتك/.test(await page.textContent('#embTitle')));
ok('Arabic result card & no sideways scroll', /سفارة/.test(await page.textContent('#embList')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
if (SHOTS) await page.locator('#embassyCard').screenshot({ path: SHOTS + '/embassy-live-ar.png' });
// Kurdish Sorani (RTL) on iPhone viewport
await page.click('#embLangBar [data-emb-lang="ckb"]');
ok('Kurdish Sorani RTL direction & title', await page.getAttribute('#embassyCard', 'dir') === 'rtl' && /باڵیۆزخانەکەت/.test(await page.textContent('#embTitle')));
ok('Kurdish Sorani result card & no sideways scroll', /باڵیۆزخانە/.test(await page.textContent('#embList')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
if (SHOTS) await page.locator('#embassyCard').screenshot({ path: SHOTS + '/embassy-live-ckb.png' });
// Switch back to English for remaining checks
await page.click('#embLangBar [data-emb-lang="en"]');
mode = 'down'; [s, l] = await find('AF', 'BE'); ok('saved list when live check is down', /live check is not available/.test(await page.textContent('#embSource')) && /Afghanistan/.test(l), s);
[s, l] = await find('IQ', 'IE'); ok('embassy responsible from another country', /responsible/.test(s) && /London/.test(l), s);
[s, l] = await find('BT', 'IS'); ok('nearest abroad', /nearest|foreign ministry/.test(s), s);
await page.selectOption('#embNat', 'GB'); await page.selectOption('#embHost', 'GB'); await page.click('#embFind'); ok('own country', /own passport office/.test(await page.textContent('#embStatus')));
[s, l] = await find('GI', 'ES'); ok('territory uses its state', /Embassy of United Kingdom/.test(l), s);
mode = 'live'; await page.selectOption('#embNat', 'IQ'); await page.click('#embLocate'); await page.waitForFunction(() => /in United Kingdom/.test(document.getElementById('embStatus').textContent)); await page.waitForTimeout(500);
ok('location fills the country and shows distance', await page.inputValue('#embHost') === 'GB' && /km away/.test(await page.textContent('#embList')));
ok('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); ok('no script errors', !errors.length, errors.join(' | '));
await browser.close(); process.exit(bad.length ? 1 : 0);
