/* Aiva Maps live browser test (CI, preview deployments only). Real internet, real providers: OpenFreeMap tiles,
   Photon search and FOSSGIS OSRM routes through the preview's /api/maps, then a downloaded area used with the
   network switched off (Chrome offline mode, the closest a CI machine gets to airplane mode).
   Prints one MAPS-E2E line per check with measured numbers; exits non-zero if any check fails.
   Usage: node test/e2e/maps-live.mjs <preview-url>   (needs PW_DIR = folder where playwright is installed) */
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DIR + '/');
const { chromium } = require('playwright');
const BASE = process.argv[2].replace(/\/$/, '');
const results = [];
const log = (name, ok, data = {}) => { results.push(ok); console.log(`MAPS-E2E ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };
const since = (t) => Math.round(performance.now() - t);
const PIXELS = `new Promise((res) => { const m = AivaMaps._state.map; m.once('render', () => { const c = m.getCanvas(), o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 211) seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); res(seen.size); }); m.triggerRepaint(); })`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude: 51.5072, longitude: -0.1276 }, permissions: ['geolocation'], locale: 'en-GB' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
let tiles = 0; page.on('requestfinished', (r) => { if (/tiles\.openfreemap\.org\/planet\/.+\.pbf/.test(r.url())) tiles++; });
const ready = () => page.waitForFunction(() => document.getElementById('maps')?.dataset.mapReady === '1', null, { timeout: 45000 });
const sheet = () => page.locator('#amSheet').innerText();
try {
  /* 1. Map loads with real tiles */
  let t = performance.now();
  await page.goto(`${BASE}/#maps`); await ready(); await page.waitForFunction(() => AivaMaps._state.map.areTilesLoaded(), null, { timeout: 45000 });
  log('map ready with London tiles loaded', true, { ms: since(t), tiles, colours: await page.evaluate(PIXELS) });

  /* 1b. Free NASA imagery used by the Earth, Globe and Night views answers with real images */
  const gibs = await page.evaluate(async () => Promise.all(['BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/2/1/2.jpeg', 'VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/2/1/2.png'].map(async (f) => { try { const r = await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' + f); return [r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]; } catch (e) { return [0, String(e).slice(0, 60), 0]; } })));
  log('NASA Blue Marble and Black Marble tiles load (Earth, Globe, Night views)', gibs.every(([st, ct, n]) => st === 200 && /image/.test(ct || '') && n > 1000), { gibs });

  /* 2. Search: English and Chinese, measured */
  for (const [q, lat, lon] of [['Big Ben', 51.5007, -0.1246], ['Canton Tower', 23.109, 113.319], ['广州塔', 23.109, 113.319], ['Erbil Citadel', 36.191, 44.009]]) {
    t = performance.now();
    /* As the app does: biased towards the map centre (here the place's own region, as a local user would be). */
    const r = await page.evaluate(async ([q, la, lo]) => { const res = await fetch('/api/maps/search?' + new URLSearchParams({ q, lang: 'en', lat: la.toFixed(1), lon: lo.toFixed(1) })); return { status: res.status, body: await res.json() }; }, [q, lat + 0.3, lon - 0.3]);
    const top = r.body.results?.[0]; const off = top ? Math.round(Math.hypot((top.lat - lat) * 111000, (top.lon - lon) * 111000 * Math.cos(lat * Math.PI / 180))) : null;
    log(`search "${q}"`, r.status === 200 && off !== null && off < 1500, { ms: since(t), top: top && `${top.name} (${top.label})`, metresFromExpected: off, source: top?.source });
  }

  /* 3. Live route with lanes: Charing Cross -> London Bridge station */
  t = performance.now();
  const rt = await page.evaluate(async () => { const r = await fetch('/api/maps/route?from=51.5072,-0.1276&to=51.5049,-0.0864&mode=car'); return { status: r.status, body: await r.json() }; });
  const r0 = rt.body.routes?.[0];
  log('live driving route with steps and lanes', rt.status === 200 && r0?.distance > 2000 && r0.distance < 9000 && r0.steps.length > 4, { ms: since(t), km: r0 && (r0.distance / 1000).toFixed(2), min: r0 && Math.round(r0.duration / 60), steps: r0?.steps.length, stepsWithLanes: r0?.steps.filter((s) => s.lanes).length, alternatives: rt.body.routes?.length });
  for (const mode of ['foot', 'bike']) {
    const x = await page.evaluate(async (mode) => { const r = await fetch(`/api/maps/route?from=51.5072,-0.1276&to=51.5049,-0.0864&mode=${mode}`); return { status: r.status, body: await r.json() }; }, mode);
    log(`live ${mode} route`, x.status === 200, { km: x.body.routes && (x.body.routes[0].distance / 1000).toFixed(2), min: x.body.routes && Math.round(x.body.routes[0].duration / 60) });
  }

  /* 4. UI: nearby, assistant, directions sheet, simulated navigation to arrival */
  t = performance.now(); await page.click('[data-cat=pharmacy]'); await page.waitForFunction(() => document.querySelector('#amSheet')?.innerText.includes('Nearby'), null, { timeout: 30000 });
  const near = await page.locator('#amSheet .am-li').count(); log('nearby pharmacies from map data (London)', near > 0, { ms: since(t), found: near });
  t = performance.now(); await page.fill('#amQ', 'take me to London Bridge station on foot'); await page.press('#amQ', 'Enter'); await page.waitForSelector('#amGo', { timeout: 30000 });
  log('assistant: "take me to London Bridge station on foot"', (await sheet()).includes('Live route'), { ms: since(t), sheet: (await sheet()).slice(0, 120) });
  /* Walking 3–4 km at 40× took 58–64 s, right at the 60 s limit, so the result depended on which London Bridge the search picked. */
  await page.evaluate(() => AivaMaps._simulate(80)); await page.click('#amSim');
  await page.waitForFunction(() => document.getElementById('maps').dataset.arrived === '1', null, { timeout: 60000 });
  log('turn-by-turn preview reaches the destination', true, { banner: (await page.locator('#amNav').innerText()).slice(0, 80) });
  await page.waitForTimeout(3000);

  /* 4b. Route planner as a customer uses it: Home -> Plan a route -> My location -> search destination -> Walk -> Find route */
  t = performance.now();
  await page.goto(`${BASE}/`); await page.click('[data-am-home=plan]'); await page.waitForSelector('[data-find-route]', { timeout: 45000 });
  await page.click('[data-use-gps]'); await page.waitForFunction(() => document.querySelector('[data-endpoint=from] input')?.value === 'My location', null, { timeout: 20000 });
  await page.fill('[data-endpoint=to] input', 'London Bridge station'); await page.waitForSelector('[data-results=to] .am-li', { timeout: 20000 });
  await page.click('[data-results=to] .am-li'); await page.click('[data-route-pick=foot]'); await page.click('[data-find-route]'); await page.waitForSelector('#amGo', { timeout: 30000 });
  log('planner from Home: My location -> searched destination, Walk, Find route', (await sheet()).includes('Live route') && (await page.getAttribute('[data-mode=foot]', 'aria-pressed')) === 'true', { ms: since(t), hash: await page.evaluate(() => location.hash), sheet: (await sheet()).slice(0, 100) });
  await page.click('#amOffChip'); await page.waitForFunction(() => document.querySelector('#amSheet')?.innerText.includes('Works without internet'), null, { timeout: 20000 });
  log('Offline maps chip opens downloads with the works-offline list', true, {});
  await page.locator('#amSheet [data-close]').click().catch(() => {});

  /* 5. Guangzhou renders (China coverage from OpenStreetMap) with Chinese labels */
  await page.click('#amSet'); await page.selectOption('select[data-k=mapLang]', 'zh-Hans'); await page.waitForTimeout(1500);
  tiles = 0; t = performance.now();
  await page.evaluate(() => AivaMaps._state.map.jumpTo({ center: [113.3245, 23.1065], zoom: 15 }));
  await page.waitForFunction(() => AivaMaps._state.map.areTilesLoaded(), null, { timeout: 45000 });
  const zh = await page.evaluate(() => AivaMaps._state.map.queryRenderedFeatures().filter((f) => f.properties?.['name:zh-Hans'] || /[一-鿿]/.test(f.properties?.name || '')).length);
  log('Guangzhou map with Chinese names (from outside China)', zh > 0, { ms: since(t), tiles, chineseNamedFeatures: zh, colours: await page.evaluate(PIXELS) });

  /* 6. Download an area, then airplane mode: reload the app with no network */
  await page.evaluate(() => AivaMaps._state.map.jumpTo({ center: [-0.1250, 51.5079], zoom: 14.6 }));
  await page.waitForTimeout(1500);
  t = performance.now();
  await page.click('#amOff'); await page.waitForSelector('#amDl', { timeout: 20000 }); await page.click('#amDl');
  await page.waitForFunction(() => document.getElementById('maps').dataset.lastDownload, null, { timeout: 240000 });
  const dl = JSON.parse(await page.evaluate(() => document.getElementById('maps').dataset.lastDownload));
  log('offline area download (central London)', dl.tiles >= 15 && dl.places > 50, { ...dl, mb: (dl.bytes / 1048576).toFixed(1), wallMs: since(t) });

  /* The app shell must be controlled by its service worker before the network goes away. */
  const sw = await page.evaluate(async () => { const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r({ active: null }), 15000))]); for (let i = 0; i < 20 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 250));
    const keys = await caches.keys(); const shell = []; for (const k of keys) { const c = await caches.open(k); const reqs = await c.keys(); shell.push(`${k}:${reqs.length}`); }
    return { active: !!reg.active, controlled: !!navigator.serviceWorker.controller, caches: shell, vendorCached: !!(await caches.match('/vendor/maplibre/maplibre-gl.js')), rootCached: !!(await caches.match('/')) }; });
  console.log('MAPS-E2E INFO service worker before airplane mode ' + JSON.stringify(sw));
  if (!sw.controlled) { await page.reload(); await page.evaluate(() => document.querySelector('[data-go=maps]')?.click()); await ready(); }
  await ctx.setOffline(true);
  t = performance.now();
  let reloaded = true;
  try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); await page.evaluate(() => document.querySelector('[data-go=maps]')?.click()); await ready(); }
  catch (e) { reloaded = false; log('airplane mode: app reloads from the device', false, { error: String(e).slice(0, 160) }); }
  if (reloaded) {
    await page.waitForTimeout(3000);
    const colours = await page.evaluate(PIXELS);
    log('airplane mode: app reloads and map renders from the device', (await page.locator('#amBadge').innerText()).includes('Offline') && colours > 3, { ms: since(t), colours, theme: await page.evaluate(() => AivaMaps._state.styleTheme), badge: await page.locator('#amBadge').innerText() });
    t = performance.now(); await page.fill('#amQ', 'Charing Cross'); await page.press('#amQ', 'Enter'); await page.waitForSelector('#amSheet .am-li', { timeout: 20000 });
    log('airplane mode: place search', (await sheet()).includes('Offline search'), { ms: since(t), first: (await page.locator('#amSheet .am-li').first().innerText()).slice(0, 80) });
    for (const mode of ['car', 'foot']) {
      const r = await page.evaluate((mode) => AivaMaps._offlineRoute({ lat: 51.5074, lon: -0.1278 }, { lat: 51.5101, lon: -0.1196 }, mode).then((x) => ({ km: (x[0].distance / 1000).toFixed(2), min: Math.round(x[0].duration / 60), steps: x[0].steps.length, named: x[0].steps.filter((s) => s.name).length, ms: x[0].computeMs })).catch((e) => ({ err: e.message })), mode);
      log(`airplane mode: on-device ${mode} route (Charing Cross -> Covent Garden)`, !r.err && +r.km > 0.5 && +r.km < 3, r);
    }
    t = performance.now(); await page.click('[data-cat=pharmacy]'); await page.waitForFunction(() => document.querySelector('#amSheet')?.innerText.includes('Nearby'), null, { timeout: 20000 });
    log('airplane mode: nearby pharmacies', (await page.locator('#amSheet .am-li').count()) > 0, { ms: since(t), found: await page.locator('#amSheet .am-li').count() });
    /* The planner offline: typed start and destination (best match taken), Cycle, Find route, all on the device. */
    await page.locator('#amSheet [data-close]').click().catch(() => {});
    t = performance.now(); await page.click('#amPlan'); await page.waitForSelector('[data-find-route]', { timeout: 10000 });
    await page.fill('[data-endpoint=from] input', 'Charing Cross'); await page.fill('[data-endpoint=to] input', 'Covent Garden');
    await page.click('[data-route-pick=bike]'); await page.click('[data-find-route]'); await page.waitForSelector('#amGo', { timeout: 30000 });
    log('airplane mode: planner (typed From and To, Cycle, Find route)', /Offline route/.test(await sheet()), { ms: since(t), sheet: (await sheet()).slice(0, 120) });
    /* Night style offline too (both styles must read the downloaded tiles). */
    await page.locator('#amSheet [data-close]').click().catch(() => {});
    await page.click('#amSet'); await page.selectOption('select[data-k=theme]', 'night'); await page.waitForTimeout(3000);
    const nightColours = await page.evaluate(PIXELS);
    await page.selectOption('select[data-k=theme]', 'day'); await page.waitForTimeout(3000);
    log('airplane mode: day and night maps both render', nightColours > 3 && (await page.evaluate(PIXELS)) > 3, { nightColours });
  }
  await ctx.setOffline(false);
} catch (e) { log('unexpected failure', false, { error: String(e).slice(0, 300) }); }
log('no page script errors', errors.length === 0, { errors: errors.slice(0, 4) });
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`MAPS-E2E SUMMARY passed ${results.length - failed} / ${results.length}`);
process.exit(failed ? 1 : 0);
