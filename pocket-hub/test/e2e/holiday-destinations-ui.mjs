/* Aiva Holidays "Where to?" on a phone-sized page: suggestions from the first letter, worldwide places with or without
   accents, choosing by tap and by keyboard, smaller towns, the online lookup for villages, and the trip it builds.
   Usage: node test/e2e/holiday-destinations-ui.mjs <url serving pocket-hub/public>
   (PW_DIR = folder with playwright; PW_CHROME = a Chrome to use instead of Playwright's own; SHOTS = folder for screenshots) */
import { createRequire } from 'node:module';
const require = createRequire((process.env.PW_DIR || process.cwd()) + '/');
const { chromium } = require('playwright');
const BASE = process.argv[2].replace(/\/$/, ''), SHOTS = process.env.SHOTS || '';
const results = [];
const log = (name, ok, data = {}) => { results.push(ok); console.log(`HOLIDAY-UI ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };
const j = b => ({ contentType: 'application/json', body: JSON.stringify(b) });

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
const online = [];
await page.route(/^https:\/\/.*/, r => r.abort());
await page.route('**/api/travel/holiday-options', r => r.fulfill(j({ affiliate: '', seller: '', links: {} })));
/* Stand-in for /api/travel/destinations: Paleokastritsa found while typing; Agios Gordios only by "Search all places"
   (the typing lookup is down); nothing for nonsense. */
await page.route('**/api/travel/destinations?**', r => {
  const u = new URL(r.request().url()), q = u.searchParams.get('q'), asked = u.searchParams.get('search') === '1';
  online.push(q + (asked ? ' [search]' : ''));
  if (/agios gordios/i.test(q) && !asked) return r.fulfill({ status: 503, ...j({ error: 'Place search is not available right now.' }) });
  const results = /paleokastr/i.test(q) ? [{ name: 'Paleokastritsa', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Village' }]
    : /agios gordios/i.test(q) ? [{ name: 'Agios Gordios', area: 'Ionian Islands', country: 'Greece', cc: 'GR', kind: 'Village' }] : [];
  r.fulfill(j({ query: q, results, source: 'OpenStreetMap contributors' }));
});
await page.route('**/api/**', r => (/\/api\/travel\/(destinations|holiday-options)/.test(r.request().url()) ? r.fallback() : r.fulfill(j({}))));

const options = () => page.$$eval('#holSugg [role="option"]', os => os.map(o => ({ name: o.querySelector('b')?.textContent, sub: o.querySelector('small')?.textContent || '', tag: o.querySelector('.hol-kind')?.textContent || '' })));
const typeIn = async text => { await page.fill('#holDest', ''); await page.type('#holDest', text, { delay: 25 }); };
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await page.waitForTimeout(80); } return v; };

try {
  await page.goto(`${BASE}/?tickets=holidays#travel`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#holDest', { state: 'visible', timeout: 15000 });
  log('card shows the worldwide search box', await page.getAttribute('#holDest', 'role') === 'combobox' && !(await page.$('#asHolidays datalist')),
    { placeholder: await page.getAttribute('#holDest', 'placeholder') });

  await page.tap('#holDest');
  await typeIn('R');
  const r1 = await waitFor(async () => { const o = await options(); return o.length >= 5 && o; });
  log('one letter brings several places', !!r1 && ['Rome', 'Rio de Janeiro', 'Rhodes'].includes(r1[0].name), { r: r1 && r1.slice(0, 5).map(o => o.name) });
  log('list opens with the combobox expanded', await page.getAttribute('#holDest', 'aria-expanded') === 'true');

  await typeIn('Rio de Janeiro');
  const r2 = await waitFor(async () => { const o = await options(); return o[0]?.name === 'Rio de Janeiro' && o; });
  log('Rio de Janeiro is found', !!r2 && r2[0].sub === 'Brazil', { r: r2 && r2.slice(0, 3) });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/holiday-rio.png` });
  await page.tap('#holOpt0');
  const value = await page.inputValue('#holDest');
  log('tapping a suggestion fills the box', value === 'Rio de Janeiro, Brazil' && await page.isHidden('#holSuggBox'), { value });

  await page.click('.hol-go');
  const expedia = await waitFor(() => page.getAttribute('[data-hol-seller="expedia"] a', 'href').catch(() => ''));
  log('the trip goes to the seller with the destination', /Destination=Rio%20de%20Janeiro%2C%20Brazil/.test(expedia || ''), { expedia });

  await typeIn('sao paulo');
  const r3 = await waitFor(async () => { const o = await options(); return o[0]?.name === 'São Paulo' && o; });
  log('São Paulo is found without the accent', !!r3, { r: r3 && r3.slice(0, 3) });
  await page.keyboard.press('ArrowDown');
  const activeId = await page.getAttribute('#holDest', 'aria-activedescendant');
  await page.keyboard.press('Enter');
  log('keyboard: arrow and Enter choose', activeId === 'holOpt0' && await page.inputValue('#holDest') === 'São Paulo, Brazil',
    { activeId, value: await page.inputValue('#holDest') });
  const expedia2 = await waitFor(async () => { const h = await page.getAttribute('[data-hol-seller="expedia"] a', 'href'); return /S%C3%A3o%20Paulo/.test(h) && h; });
  log('an open result list follows the new choice', !!expedia2, { expedia2 });

  for (const [q, name, sub] of [['Tenerife', 'Tenerife', 'Canary Islands, Spain'], ['Brasil', 'Brazil', ''], ['oludeniz', 'Ölüdeniz', 'Muğla, Turkey'],
    ['Arraial do Cabo', 'Arraial do Cabo', 'Rio de Janeiro, Brazil'], ['هەولێر', 'Erbil', 'Iraq']]) {
    await typeIn(q);
    const r = await waitFor(async () => { const o = await options(); return o[0]?.name === name && o; });
    log(`"${q}" finds ${name}`, !!r && r[0].sub === sub, { r: r && r.slice(0, 2) });
  }

  await typeIn('Paleokastritsa');
  const r4 = await waitFor(async () => { const o = await options(); return o.some(x => x.name === 'Paleokastritsa' && x.tag === 'Village') && o; }, 8000);
  log('villages come from the online lookup', !!r4 && online.some(q => /Paleokastritsa/.test(q)), { r: r4, online });

  await typeIn('Agios Gordios');
  const more = await waitFor(async () => { const o = await options(); const i = o.findIndex(x => /^Search all places for “Agios Gordios”$/.test(x.name)); return i >= 0 && { i, o }; }, 8000);
  log('when the typing lookup is down, "Search all places" is offered', !!more, { more, online: online.slice(-2) });
  if (more) await page.tap(`#holOpt${more.i}`);
  const r5 = await waitFor(async () => { const o = await options(); return o.some(x => x.name === 'Agios Gordios' && x.tag === 'Village') && o; }, 8000);
  log('"Search all places" runs one full search', !!r5 && online.includes('Agios Gordios [search]'), { r: r5, online: online.slice(-3) });
  const gi = r5 ? r5.findIndex(x => x.name === 'Agios Gordios') : -1;
  if (gi >= 0) await page.tap(`#holOpt${gi}`);
  log('a village from the full search can be chosen', await page.inputValue('#holDest') === 'Agios Gordios, Greece', { value: await page.inputValue('#holDest') });

  const before = online.length;
  await typeIn('Qzxqzxq');
  const more2 = await waitFor(async () => { const o = await options(); const i = o.findIndex(x => /^Search all places for “Qzxqzxq”$/.test(x.name)); return i >= 0 && i; }, 8000);
  if (more2 !== undefined && more2 !== false) await page.tap(`#holOpt${more2}`);
  const msg = await waitFor(async () => { const t = await page.textContent('#holSuggMsg'); return /Nothing found/.test(t) && t; }, 8000);
  log('nothing found says the text can still be searched', !!msg, { msg, online: online.slice(before) });

  await typeIn('Ma');
  await waitFor(async () => (await options()).length >= 5);
  const box = await page.$eval('#holSuggBox', el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; });
  log('the list fits the phone screen', box.left >= 0 && box.right <= 390, box);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/holiday-ma.png` });
  await page.tap('.hol-lead');
  log('tapping elsewhere closes the list', await page.isHidden('#holSuggBox'));
  log('no page errors', errors.length === 0, { errors });
} catch (e) {
  log('run', false, { error: String(e).slice(0, 500), errors });
}
await browser.close();
const failed = results.filter(x => !x).length;
console.log(failed ? `HOLIDAY-UI ${failed} FAILED` : 'HOLIDAY-UI ALL PASSED');
process.exit(failed ? 1 : 0);
