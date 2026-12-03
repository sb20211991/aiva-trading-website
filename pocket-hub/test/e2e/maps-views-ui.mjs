/* Aiva Maps views and route bar: browser test without network. The map engine is replaced by a recording stand-in, so
   this checks what Aiva asks the engine to draw (layers, sources, camera) and the phone interface, not pixels.
   Usage: node test/e2e/maps-views-ui.mjs <url serving pocket-hub/public>   (PW_DIR = folder with playwright installed) */
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DIR + '/');
const { chromium } = require("playwright");
const BASE = process.argv[2].replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const results = [];
const log = (name, ok, data = {}) => { results.push(ok); console.log(`VIEWS-UI ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };

const FAKE_ENGINE = `(() => {
  class Evented { constructor() { this.h = {}; } on(e, a, b) { (this.h[e] ||= []).push(b || a); return this; } once(e, f) { const g = (...x) => { this.h[e] = this.h[e].filter((y) => y !== g); f(...x); }; return this.on(e, g); } fire(e, x) { (this.h[e] || []).slice().forEach((f) => f(x)); } }
  class Map extends Evented {
    constructor(o) { super(); this.style = o.style; this.c = { lng: o.center[0], lat: o.center[1] }; this.z = o.zoom; this.p = 0; this.b = 0; this.camera = []; this.terrain = null; this.sky = null; this.extra = {};
      const c = document.createElement('canvas'); o.container.append(c); this.canvas = c; setTimeout(() => { this.fire('style.load'); this.fire('load'); }, 30); }
    addControl() {} getCanvas() { return this.canvas; } getCanvasContainer() { return this.canvas; } resize() {} remove() {}
    getCenter() { return this.c; } getZoom() { return this.z; } getPitch() { return this.p; } getBearing() { return this.b; }
    easeTo(o) { this.camera.push(o); if (o.pitch != null) this.p = o.pitch; if (o.bearing != null) this.b = o.bearing; if (o.zoom != null) this.z = o.zoom; } flyTo(o) { this.easeTo(o); } jumpTo(o) { this.easeTo(o); } fitBounds(b, o) { this.camera.push({ fit: true, ...o }); }
    setStyle(s) { this.style = s; setTimeout(() => this.fire('style.load'), 20); }
    getStyle() { return this.style; }
    addSource(id, s) { this.extra[id] = s; } getSource(id) { return this.extra[id] || this.style.sources[id] ? { setData() {} } : undefined; }
    getLayer(id) { return this.style.layers.find((l) => l.id === id) || this.extra['layer:' + id]; } addLayer(l) { this.extra['layer:' + l.id] = l; }
    setLayoutProperty(id, k, v) { const l = this.getLayer(id); if (l) l.layout = { ...(l.layout || {}), [k]: v }; }
    getBounds() { const c = this.c; return { getWest: () => c.lng - 0.01, getEast: () => c.lng + 0.01, getSouth: () => c.lat - 0.01, getNorth: () => c.lat + 0.01, toArray: () => [[c.lng - 0.01, c.lat - 0.01], [c.lng + 0.01, c.lat + 0.01]] }; } setTerrain(t) { this.terrain = t; } setSky(s) { this.sky = s; } areTilesLoaded() { return true; }
  }
  class Marker { constructor(o = {}) { this.el = o.element || document.createElement('div'); } setLngLat(p) { this.p = p; return this; } addTo() { return this; } remove() {} getElement() { return this.el; } setRotation() { return this; } }
  class LngLatBounds { extend() { return this; } }
  window.maplibregl = { Map, Marker, LngLatBounds, NavigationControl: class {}, ScaleControl: class {}, addProtocol() {}, getRTLTextPluginStatus: () => 'deferred', setRTLTextPlugin() {} };
})();`;
const STYLE = (dark) => ({
  version: 8, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }, sprite: 'https://tiles.openfreemap.org/sprites/x', glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': dark ? '#111' : '#f8f4f0' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: {} },
    { id: 'road', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: {} },
    { id: 'river', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway', paint: {} },
    { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', paint: {} },
    { id: 'label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}' }, paint: {} }
  ]
});
const ESRI = { imagery: { provider: 'esri', name: 'Esri World Imagery', tiles: ['https://ibasemaps-api.arcgis.com/x/{z}/{y}/{x}?token=t'], tileSize: 256, maxzoom: 19, attribution: 'Imagery: Esri' }, streetLevel: null, photorealistic: null };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const run = async (config, name) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', geolocation: { latitude: 51.5072, longitude: -0.1276 }, permissions: ['geolocation'], locale: 'en-GB', isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  /* Playwright tries the most recently added route first: the catch-all goes first. */
  await page.route(/^https:\/\/(?!127\.0\.0\.1|localhost).*/, (r) => r.abort());
  await page.route('**/vendor/maplibre/**', (r) => r.fulfill({ body: '' }));
  await page.route('**/vendor/maplibre/maplibre-gl.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_ENGINE }));
  await page.route('https://tiles.openfreemap.org/styles/liberty', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(STYLE(false)) }));
  await page.route(/tiles\.openfreemap\.org\/styles\/(bright|positron)$/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(STYLE(false)) }));
  await page.route('https://tiles.openfreemap.org/styles/dark', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(STYLE(true)) }));
  await page.route('**/api/maps/config', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(config) }));
  await page.route('**/api/maps/search**', (r) => { const q = new URL(r.request().url()).searchParams.get('q'); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ results: [{ name: q.includes('Bridge') ? 'London Bridge' : 'Charing Cross', label: 'London', lat: q.includes('Bridge') ? 51.5049 : 51.508, lon: q.includes('Bridge') ? -0.0864 : -0.1247 }] }) }); });
  await page.route('**/api/maps/reverse**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'Trafalgar Square', label: 'Westminster, London' }) }));
  await page.route('**/api/maps/route**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ routes: [{ profile: 'car', distance: 3200, duration: 600, coords: [[-0.1247, 51.508], [-0.0864, 51.5049]], steps: [{ type: 'depart', modifier: '', distance: 3200, location: [-0.1247, 51.508], name: 'Strand' }, { type: 'roundabout', exit: 2, distance: 0, location: [-0.09, 51.505], name: '', side: 'left' }, { type: 'arrive', distance: 0, location: [-0.0864, 51.5049] }] }], source: 'test' }) }));
  await page.goto(`${BASE}/#maps`);
  await page.evaluate(() => document.querySelector('[data-go="maps"]')?.click());
  await page.waitForFunction(() => document.getElementById('maps')?.dataset.mapReady === '1', null, { timeout: 20000 });
  return { ctx, page, errors };
};
const S = (page, f, arg) => page.evaluate(f, arg);
try {
  /* 1. Without licences: light by default even with the phone in dark mode; From/To visible on the main screen */
  let { ctx, page, errors } = await run({ imagery: null, streetLevel: null, photorealistic: null });
  const first = await S(page, () => ({ theme: AivaMaps._state.styleTheme, view: AivaMaps._state.set.view, from: !!document.getElementById('amFrom')?.offsetParent, to: !!document.getElementById('amQ')?.offsetParent, find: !!document.getElementById('amFind')?.offsetParent, modes: [...document.querySelectorAll('[data-top-mode]')].map((b) => b.dataset.topMode) }));
  log('light map by default with the phone in dark mode; From, To, modes and Find route visible', first.theme === 'day' && first.view === 'standard' && first.from && first.to && first.find && first.modes.join() === 'foot,car,bike,transit', first);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-main.png` });

  /* An old "Automatic" setting is moved to light once */
  await S(page, () => { localStorage.setItem('aiva-maps-settings', JSON.stringify({ theme: 'auto' })); localStorage.removeItem('aiva-maps-light-default-v1'); });
  await page.reload(); await page.evaluate(() => document.querySelector('[data-go="maps"]')?.click());
  await page.waitForFunction(() => document.getElementById('maps')?.dataset.mapReady === '1', null, { timeout: 20000 }).catch(async (e) => { console.log(errors, await page.evaluate(() => document.getElementById('maps').innerText.slice(0, 300))); throw e; });
  log('earlier automatic (dark at night) setting migrated to light', await S(page, () => AivaMaps._state.set.theme === 'day'));

  /* Map buttons stay usable on a phone while a panel is open (the taller route bar pushes them down) */
  await page.click('#amSet'); await page.waitForSelector('#amSheet select[data-k=mapLang]');
  const tap = await S(page, () => ['amLocate', 'amStyle', 'am3d', 'amOff', 'amSet', 'amFull'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [id, !!top && (top.id === id || !!top.closest('#' + id))]; }));
  log('map buttons not covered by an open panel', tap.every(([, ok]) => ok), { tap });
  await page.click('#amOff'); await page.waitForSelector('#amSheet #amDl', { timeout: 5000 }).catch(() => {});
  log('offline maps button opens downloads with settings open', await S(page, () => !!document.querySelector('#amSheet #amDl')));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1b-panel.png` });
  await page.click('#amSheet [data-close]');

  /* My location: labelled button, blue dot, address; offline it still finds you and explains the map */
  const meVisible = await S(page, () => { const b = document.getElementById('amMe'), r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top?.closest('#amMe') && b.innerText.includes('My location'); });
  await page.click('#amMe'); await page.waitForFunction(() => document.querySelector('#amSheet')?.innerText.includes('You are here'), null, { timeout: 8000 });
  const me = await S(page, () => ({ text: document.querySelector('#amSheet').innerText, dot: !!AivaMaps._state.hereMarker, here: AivaMaps._state.here }));
  log('My location button visible and shows you on the map with the address', meVisible && me.dot && /Trafalgar Square/.test(me.text) && Math.abs(me.here.lat - 51.5072) < 0.001, { text: me.text.slice(0, 90) });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1c-me.png` });
  await S(page, () => AivaMaps.show({ name: 'Savoy Hotel', icon: '🏨', lat: 51.5104, lon: -0.1204, label: 'Strand' })); await page.waitForTimeout(300);
  const hotel = await S(page, () => document.querySelector('#amSheet').innerText);
  log('choosing a hotel shows its distance and time from you', /Savoy Hotel/.test(hotel) && /from you/.test(hotel) && /min walk/.test(hotel), { hotel: hotel.slice(0, 120) });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1d-hotel.png` });
  await ctx.setOffline(true); await S(page, () => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); window.dispatchEvent(new Event('offline')); });
  await page.click('#amMe'); await page.waitForFunction(() => document.querySelector('#amSheet')?.innerText.includes('You are here'), null, { timeout: 8000 });
  const offTxt = await S(page, () => document.querySelector('#amSheet').innerText);
  log('My location with no internet: GPS position shown and the offline map explained', /GPS works without internet/.test(offTxt), { text: offTxt.slice(0, 160) });
  await ctx.setOffline(false); await S(page, () => { Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true }); window.dispatchEvent(new Event('online')); });
  await page.click('#amSheet [data-close]');

  /* 2. Style selector lists all eight views; satellite falls back honestly without a licence */
  await page.click('#amStyle');
  const views = await S(page, () => [...document.querySelectorAll('#amSheet [data-view]')].map((b) => b.dataset.view));
  log('style selector offers thirteen views', views.join() === 'standard,photo3d,satellite,hybrid,earth,globe,city3d,street,terrain,night,bright,minimal,dark', { views });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-styles.png` });
  await page.click('#amSheet [data-view=satellite]'); await page.waitForTimeout(150);
  const sat = await S(page, () => ({ drawn: AivaMaps._state.styleView, hasSat: !!AivaMaps._state.map.style.sources['am-sat'], note: document.querySelector('#amSheet .am-note')?.innerText || '' }));
  log('satellite without a licence: standard map and a clear note, no unlicensed imagery', sat.drawn === 'standard' && !sat.hasSat && /not switched on/.test(sat.note), sat);

  /* 3. Photorealistic 3D: real-height buildings, tilted camera, sky */
  await page.click('#amSheet [data-view=photo3d]'); await page.waitForTimeout(150);
  const p3 = await S(page, () => { const m = AivaMaps._state.map, b = m.style.layers.find((l) => l.id === 'am-3d'); return { view: AivaMaps._state.styleView, visible: b.layout.visibility, gradient: b.paint['fill-extrusion-vertical-gradient'], pitch: m.getPitch(), zoom: m.getZoom(), sky: !!m.sky }; });
  log('photorealistic 3D view: buildings with heights, 62° camera, sky', p3.view === 'photo3d' && p3.visible === 'visible' && p3.gradient === true && p3.pitch === 62 && p3.zoom >= 16 && p3.sky, p3);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-photo3d.png` });

  /* Free NASA views: Earth from space, 3D globe, Earth at night; Bright and Minimal styles */
  await page.click('#amStyle'); await page.click('#amSheet [data-view=globe]'); await page.waitForTimeout(200);
  const gl = await S(page, () => { const st = AivaMaps._state.map.style; return { proj: st.projection?.type, nasa: st.sources['am-nasa']?.tiles[0], zoom: AivaMaps._state.map.getZoom(), i: st.layers.findIndex((l) => l.id === 'am-nasa'), road: st.layers.findIndex((l) => l.id === 'road') }; });
  log('3D globe: round Earth with NASA imagery under the roads', gl.proj === 'globe' && /BlueMarble_NextGeneration/.test(gl.nasa) && gl.i >= 0 && gl.i < gl.road && gl.zoom <= 2, gl);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3b-styles-more.png` });
  await page.click('#amSheet [data-view=night]'); await page.waitForTimeout(200);
  const nt = await S(page, () => ({ theme: AivaMaps._state.styleTheme, nasa: AivaMaps._state.map.style.sources['am-nasa']?.tiles[0], proj: AivaMaps._state.map.style.projection?.type }));
  log('Earth at night: dark map with NASA city lights, flat map again', nt.theme === 'night' && /VIIRS_Black_Marble/.test(nt.nasa) && nt.proj === 'mercator', nt);
  await page.click('#amSheet [data-view=minimal]'); await page.waitForTimeout(200);
  log('minimal style loads its own map design in light', await S(page, () => AivaMaps._state.styleTheme === 'day' && !AivaMaps._state.map.style.sources['am-nasa']));
  await page.click('#amSheet [data-view=photo3d]'); await page.waitForTimeout(200);

  /* 4. From/To: suggestions, swap, Find route; navigation hides the bar and uses the 3D driver camera */
  await page.click('[data-close]');
  await page.fill('#amFrom', 'Charing'); await page.waitForSelector('#amSugg [data-sg]', { timeout: 5000 }); await page.click('#amSugg [data-sg]');
  await page.fill('#amQ', 'London Bridge'); await page.waitForSelector('#amSugg [data-sg]', { timeout: 5000 }); await page.click('#amSugg [data-sg]');
  await page.click('#amSwap');
  const swapped = await S(page, () => [document.getElementById('amFrom').value, document.getElementById('amQ').value]);
  await page.click('#amSwap');
  log('suggestions fill From and To; swap exchanges them', swapped[0] === 'London Bridge' && swapped[1] === 'Charing Cross', { swapped });
  await page.click('[data-top-mode=car]'); await page.click('#amFind'); await page.waitForSelector('#amGo', { timeout: 8000 });
  const routed = await S(page, () => ({ origin: AivaMaps._state.origin?.name, dest: AivaMaps._state.dest?.name, mode: AivaMaps._state.set.mode }));
  log('Find route plans Charing Cross → London Bridge by car', routed.origin === 'Charing Cross' && routed.dest === 'London Bridge' && routed.mode === 'car', routed);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-route.png` });
  await S(page, () => AivaMaps._startNav(true)); await page.waitForTimeout(300);
  const nav = await S(page, () => ({ hidden: getComputedStyle(document.querySelector('.am-top')).display === 'none', pitch: AivaMaps._state.map.getPitch() }));
  log('navigation: full-screen 3D driver view (65°), route bar out of the way', nav.hidden && nav.pitch === 65, nav);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-nav.png` });
  /* 4b. Manual camera during navigation: a gesture pauses GPS follow, GPS keeps updating the banner, Recenter resumes,
     View full route shows the whole route. Same code path online and offline (the camera never touches the network). */
  await page.waitForTimeout(200);
  const cam0 = await S(page, () => ({ follow: AivaMaps._state.camFollow, rc: document.getElementById('amRecenter').hidden, ov: document.getElementById('amOverview').hidden }));
  log('navigation starts following GPS; View full route shown, Recenter hidden', cam0.follow === true && cam0.rc === true && cam0.ov === false, cam0);
  const gestures = [];
  for (const ev of ['zoomstart', 'dragstart', 'rotatestart', 'pitchstart']) {
    const r = await S(page, (ev) => { const st = AivaMaps._state, m = st.map; st.camFollow = true; m.fire(ev, { originalEvent: new Event('touchmove') });
      const n = m.camera.length, dist = document.getElementById('amDist').textContent; AivaMaps._simulate(30); return new Promise((res) => setTimeout(() => res({ ev, follow: st.camFollow, moved: m.camera.length - n, rc: !document.getElementById('amRecenter').hidden, banner: dist !== document.getElementById('amDist').textContent || !!document.getElementById('amEta').textContent }), 250)); }, ev);
    await S(page, () => AivaMaps._simulate(1)); gestures.push(r);
  }
  log('pinch-zoom, drag, rotate and tilt each pause GPS follow; GPS never moves the camera afterwards; banner keeps updating', gestures.every((g) => !g.follow && g.moved === 0 && g.rc && g.banner), gestures);
  const code = await S(page, () => { const st = AivaMaps._state; st.camFollow = true; st.map.fire('movestart', {}); return st.camFollow; });
  log('Aiva’s own camera moves (no gesture) do not pause follow', code === true, { code });
  const ov = await S(page, () => { const m = AivaMaps._state.map; document.getElementById('amOverview').click(); const last = m.camera[m.camera.length - 1]; return { fit: !!last.fit, follow: AivaMaps._state.camFollow, rc: !document.getElementById('amRecenter').hidden, nav: !!AivaMaps._state.nav }; });
  log('View full route fits the whole route, keeps navigating, offers Recenter', ov.fit && ov.follow === false && ov.rc && ov.nav, ov);
  const rc = await S(page, () => { const m = AivaMaps._state.map, n = m.camera.length; document.getElementById('amRecenter').click(); return { follow: AivaMaps._state.camFollow, moved: m.camera.length > n, hidden: document.getElementById('amRecenter').hidden }; });
  log('Recenter resumes GPS follow and hides itself', rc.follow && rc.moved && rc.hidden, rc);
  const resumed = await S(page, () => { const m = AivaMaps._state.map, n = m.camera.length; AivaMaps._simulate(30); return new Promise((res) => setTimeout(() => res({ moved: m.camera.length - n }), 250)); });
  await S(page, () => AivaMaps._simulate(1));
  log('after Recenter, GPS drives the camera again', resumed.moved > 0, resumed);
  await S(page, () => AivaMaps._endNav());
  const after = await S(page, () => ({ shown: getComputedStyle(document.querySelector('.am-top')).display !== 'none', pitch: AivaMaps._state.map.getPitch() }));
  log('ending navigation brings the route bar back', after.shown && after.pitch === 62, after);

  /* 5. Filters: customer's categories present */
  const chips = await S(page, () => [...document.querySelectorAll('[data-cat]')].map((b) => b.dataset.cat));
  const want = ['hotel', 'restaurant', 'cafe', 'supermarket', 'mall', 'hospital', 'pharmacy', 'fuel', 'ev', 'parking', 'airport', 'rail', 'metro', 'tram', 'bus', 'attraction', 'toilets'];
  log('location filters include every requested category', want.every((c) => chips.includes(c)), { chips });

  /* 6. Dark is a choice, and Light comes back with Standard */
  await page.click('#amStyle'); await page.click('#amSheet [data-view=dark]'); await page.waitForTimeout(150);
  const dk = await S(page, () => AivaMaps._state.styleTheme);
  await page.click('#amSheet [data-view=standard]'); await page.waitForTimeout(150);
  log('dark mode optional; standard returns to light', dk === 'night' && (await S(page, () => AivaMaps._state.styleTheme)) === 'day', { dk });
  log('no page errors (without licences)', !errors.length, { errors });
  await ctx.close();

  /* 7. With a licensed imagery key configured: satellite and hybrid draw it, and say whose it is */
  ({ ctx, page, errors } = await run(ESRI));
  await page.click('#amStyle'); await page.click('#amSheet [data-view=hybrid]'); await page.waitForTimeout(200);
  const hy = await S(page, () => { const st = AivaMaps._state.map.style, v = (id) => st.layers.find((l) => l.id === id)?.layout?.visibility || 'visible'; return { view: AivaMaps._state.styleView, sat: st.sources['am-sat']?.attribution, road: v('road'), label: v('label'), water: v('water'), river: v('river'), order: st.layers.slice(0, 3).map((l) => l.id) }; });
  log('hybrid with a licensed key: imagery under roads and names', hy.view === 'hybrid' && hy.sat === 'Imagery: Esri' && hy.road === 'visible' && hy.label === 'visible' && hy.water === 'none' && hy.river === 'none' && hy.order[1] === 'am-sat', hy);
  await page.click('#amSheet [data-view=satellite]'); await page.waitForTimeout(200);
  const sa = await S(page, () => { const st = AivaMaps._state.map.style; return st.layers.filter((l) => !['background', 'am-sat', 'am-hillshade'].includes(l.id)).every((l) => l.layout?.visibility === 'none'); });
  log('satellite with a licensed key: imagery only', sa);
  await S(page, () => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); window.dispatchEvent(new Event('offline')); }); await page.waitForTimeout(250);
  log('satellite falls back to the standard (downloadable) map offline', await S(page, () => AivaMaps._state.styleView === 'standard'));
  log('no page errors (with licences)', !errors.length, { errors });
  await ctx.close();
} catch (e) { log('unexpected error', false, { error: String(e).slice(0, 400) }); }
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`VIEWS-UI ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
