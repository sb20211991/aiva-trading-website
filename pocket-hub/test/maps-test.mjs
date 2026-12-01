/* Aiva Maps: server API (search, reverse, routes with lanes), and the on-device core (vector tile decoder, offline
   router, instructions, sun position, categories, label languages, assistant intents). Offline: providers are stubs
   and vector tiles are encoded here from known geometry. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapsHandler, search, route, lanesOf, allowed } from '../functions/_lib/maps.js';
import { encodeTile } from './mvt-encode.mjs';
await import('../public/aiva-maps-core.js');
const C = globalThis.AivaMapsCore;

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const stub = (routes, seen = []) => async (url) => { seen.push(String(url)); for (const [m, r] of routes) if (String(url).includes(m)) return typeof r === 'function' ? r(String(url)) : r.clone(); return reply({}, 404); };
const req = (q, ip = '198.51.100.1') => new Request('https://app.aivatrading.uk' + q, { headers: { 'CF-Connecting-IP': ip } });

/* Simplified Chinese instructions work without a translation provider. */
{
  const chinese = C.CHINESE_VOICE['zh-CN'];
  for (const key of Object.keys(C.TEMPLATES)) assert.ok(chinese[key], `missing voice prompt: ${key}`);
  assert.equal(C.instruction({ type: 'roundabout', exit: 3, name: '中山路' }, chinese), '在环岛走第3个出口，驶入中山路');
  assert.equal(C.instruction({ type: 'turn', modifier: 'right', name: '和平路' }, chinese), '右转进入和平路');
}

/* ---------- Search: Photon first, Nominatim fallback, Chinese queries, honest failure ---------- */
{
  const canton = { features: [{ type: 'Feature', properties: { osm_type: 'W', osm_id: 584204634, osm_key: 'man_made', osm_value: 'tower', name: 'Canton Tower', street: 'Yuejiang West Road', district: 'Chigang', city: 'Guangzhou', state: 'Guangdong Province', country: 'China', countrycode: 'CN' }, geometry: { type: 'Point', coordinates: [113.3191477, 23.1090145] } }] };
  const seen = [];
  const r = await search('广州塔', { lang: 'zh-CN', fetcher: stub([['photon.komoot.io/api', reply(canton)]], seen) });
  assert.equal(r.results[0].name, 'Canton Tower'); assert.equal(r.results[0].cc, 'cn'); assert.equal(r.results[0].source, 'Photon (OpenStreetMap)');
  assert.ok(!seen[0].includes('lang=zh'), 'Photon only accepts en/de/fr; other languages search local names');
  assert.match(seen[0], /q=%E5%B9%BF%E5%B7%9E%E5%A1%94/);
  const nom = [{ lat: '51.5007', lon: '-0.1246', name: 'Big Ben', display_name: 'Big Ben, Westminster, London, England, United Kingdom', type: 'clock', class: 'tourism', osm_type: 'way', osm_id: 1, address: { country_code: 'gb' }, boundingbox: ['51.50', '51.51', '-0.13', '-0.12'] }];
  const f = await search('Big Ben', { lat: 51.5, lon: -0.12, fetcher: stub([['photon', reply({}, 502)], ['nominatim.openstreetmap.org/search', reply(nom)]]) });
  assert.equal(f.results[0].name, 'Big Ben'); assert.equal(f.results[0].source, 'Nominatim (OpenStreetMap)');
  assert.deepEqual(f.attempts.map((a) => [a.source, a.ok]), [['photon', false], ['nominatim', true]]);
  await assert.rejects(search('x y', { fetcher: stub([]) }), /not available/);
  const bad = await mapsHandler(req('/api/maps/search?q=a'), {}, stub([]), false); assert.equal(bad.status, 400);
}

/* ---------- Routes: shape, alternatives, lanes; errors; fair-use budget ---------- */
{
  const osrm = { code: 'Ok', routes: [{ distance: 5079.8, duration: 850, geometry: { coordinates: [[-0.127596, 51.507194], [-0.088557, 51.506079], [-0.087683, 51.504516]] },
    legs: [{ summary: 'Victoria Embankment, Southwark Street', steps: [
      { name: 'Charing Cross', distance: 113.7, duration: 22.4, mode: 'driving', maneuver: { type: 'depart', location: [-0.127596, 51.507194], bearing_after: 248 }, intersections: [{ location: [-0.127596, 51.507194] }] },
      { name: 'Duke Street Hill', ref: 'A200', distance: 162.2, duration: 30.9, mode: 'driving', maneuver: { type: 'turn', modifier: 'right', location: [-0.088557, 51.506079] },
        intersections: [{ lanes: [{ valid: false, indications: ['straight'] }, { valid: false, indications: ['straight'] }, { valid: true, indications: ['right'] }], location: [-0.088557, 51.506079] }] },
      { name: 'St. Thomas Street', distance: 0, duration: 0, maneuver: { type: 'arrive', location: [-0.087683, 51.504516] }, intersections: [{}] }] }] }] };
  const seen = [];
  const out = await route([{ lat: 51.5072, lon: -0.1276 }, { lat: 51.5045, lon: -0.0877 }], 'car', { fetcher: stub([['routed-car/route/v1/driving/-0.1276,51.5072;-0.0877,51.5045', reply(osrm)]], seen) });
  assert.match(seen[0], /overview=full/); assert.match(seen[0], /geometries=geojson/); assert.match(seen[0], /alternatives=2/); assert.match(seen[0], /steps=true/);
  const r0 = out.routes[0];
  assert.equal(r0.distance, 5080); assert.equal(r0.duration, 850); assert.equal(r0.coords.length, 3); assert.equal(r0.steps.length, 3);
  assert.deepEqual(r0.steps[1].lanes, [{ indications: ['straight'], valid: false }, { indications: ['straight'], valid: false }, { indications: ['right'], valid: true }]);
  assert.equal(C.instruction(r0.steps[1]), 'Turn right onto Duke Street Hill (A200)');
  assert.deepEqual(C.laneGlyphs(r0.steps[1].lanes).map((l) => l.glyph + (l.valid ? '*' : '')), ['↑', '↑', '↱*']);
  assert.equal(lanesOf({ intersections: [{}] }), null, 'no lane data is reported as unknown, never invented');
  await assert.rejects(route([{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }], 'car', { fetcher: stub([['routed-car', reply({ code: 'NoRoute' })]]) }), /No route/);
  await assert.rejects(route([{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }], 'plane', { fetcher: stub([]) }), /driving, cycling or walking/);
  const res = await mapsHandler(req('/api/maps/route?from=51.5072,-0.1276&to=51.5045,-0.0877&mode=foot'), {}, stub([['routed-foot', reply(osrm)]]), false);
  assert.equal(res.status, 200); assert.equal((await res.json()).routes[0].profile, 'foot');
  assert.equal((await mapsHandler(req('/api/maps/route?from=x&to=51,0'), {}, stub([]), false)).status, 400);
  const down = await mapsHandler(req('/api/maps/route?from=51.5,-0.1&to=51.6,-0.2'), {}, stub([]), false);
  assert.equal(down.status, 503); assert.match((await down.json()).error, /offline/);
  let ok = 0; for (let i = 0; i < 70; i++) if (allowed('route', '203.0.113.5', 1e12)) ok++;
  assert.equal(ok, 60); assert.ok(allowed('route', '203.0.113.5', 1e12 + 11 * 60000));
}

/* ---------- Vector tile decoder: encode a tile here, decode it back ---------- */
{
  const tile = encodeTile({ poi: [{ type: 1, props: { class: 'pharmacy', subclass: 'pharmacy', name: 'Boots', 'name:zh-Hans': '博姿' }, points: [[100, 200]] }],
    water: [{ type: 3, props: { class: 'lake' }, points: [[0, 0], [10, 0], [10, 10]] }] });
  const d = C.decodeTile(tile, ['poi']);
  assert.deepEqual(Object.keys(d), ['poi'], 'unwanted layers are skipped');
  assert.equal(d.poi.extent, 4096); assert.equal(d.poi.features[0].props.name, 'Boots'); assert.deepEqual(d.poi.features[0].parts, [[[100, 200]]]);
  assert.equal(C.nameIn(d.poi.features[0].props, 'zh-Hans'), '博姿'); assert.equal(C.nameIn(d.poi.features[0].props, 'ckb'), 'Boots', 'falls back to the local name');
  assert.ok(C.categoryMatches(C.CATEGORIES.find((c) => c.id === 'pharmacy'), d.poi.features[0].props));
  const ll = C.tileToLonLat(14, 8186, 5448, 4096)(0, 0), bb = C.tileBBox(14, 8186, 5448);
  assert.ok(Math.abs(ll[0] - bb[0]) < 1e-9 && Math.abs(ll[1] - bb[3]) < 1e-9);
}

/* ---------- On-device router across two tiles: connectivity at the tile edge, one-way streets, mode rules ---------- */
{
  /* Two neighbouring z14 tiles. A west-east primary road crosses the shared edge with only its own clipped ends near the
     edge (no common vertex), a north-south one-way minor street meets it at x=3000 in the west tile, and a footpath
     shortcut that cars may not use. */
  const z = 14, x = 8186, y = 5448;
  const west = encodeTile({ transportation: [
    { type: 2, props: { class: 'primary' }, points: [[200, 2048], [3000, 2048], [4096 + 64, 2048]] },
    { type: 2, props: { class: 'minor', oneway: 1 }, points: [[3000, 200], [3000, 2048]] },
    { type: 2, props: { class: 'path', subclass: 'footway' }, points: [[3000, 200], [200, 2048]] }] });
  const east = encodeTile({ transportation: [{ type: 2, props: { class: 'primary' }, points: [[-64, 2048], [3900, 2048]] }] });
  const tiles = [{ z, x, y, layers: C.decodeTile(west) }, { z, x: x + 1, y, layers: C.decodeTile(east) }];
  const ll = (tx, px, py) => C.tileToLonLat(z, tx, y, 4096)(px, py);
  const car = C.buildGraph(tiles, 'car');
  const a = C.nearestNode(car, ll(x, 200, 2048)).id, b = C.nearestNode(car, ll(x + 1, 3900, 2048)).id;
  const r = C.astar(car, a, b);
  assert.ok(r, 'route continues across the tile edge');
  const routeObj = C.pathToRoute(car, r.path, r.seconds);
  const expectM = C.haversine(ll(x, 200, 2048), ll(x + 1, 3900, 2048));
  assert.ok(Math.abs(routeObj.distance - expectM) < 15, `distance ${routeObj.distance} ≈ ${Math.round(expectM)}`);
  /* One-way: north end -> junction allowed, junction -> north end not allowed by car (path excluded for cars). */
  const north = C.nearestNode(car, ll(x, 3000, 200)).id, junction = C.nearestNode(car, ll(x, 3000, 2048)).id;
  assert.ok(C.astar(car, north, junction)); assert.equal(C.astar(car, junction, north), null, 'cars respect one-way streets');
  /* On foot the footpath and both directions are allowed. */
  const foot = C.buildGraph(tiles, 'foot');
  const fr = C.astar(foot, C.nearestNode(foot, ll(x, 200, 2048)).id, C.nearestNode(foot, ll(x, 3000, 200)).id);
  assert.ok(fr); const fRoute = C.pathToRoute(foot, fr.path, fr.seconds);
  assert.ok(Math.abs(fRoute.distance - C.haversine(ll(x, 200, 2048), ll(x, 3000, 200))) < 10, 'walkers take the footpath');
  /* Turn detection: a car comes south down the one-way street and turns left (east) onto the primary road, across the tile edge. */
  const t2 = C.astar(car, north, b);
  const steps = C.pathToRoute(car, t2.path, t2.seconds, () => 'Test Street').steps;
  assert.deepEqual(steps.map((s) => s.type), ['depart', 'turn', 'arrive']); assert.equal(steps[1].modifier, 'left');
  assert.equal(C.instruction(steps[1]), 'Turn left onto Test Street');
}

/* ---------- Geometry, units, sun, languages, intents ---------- */
{
  const line = [[0, 0], [0, 0.01], [0.01, 0.01]], cum = C.cumulative(line);
  const n = C.nearestOnLine(line, [0.0001, 0.005], cum);
  assert.equal(n.index, 0); assert.ok(Math.abs(n.dist - 11.1) < 0.5); assert.ok(Math.abs(n.along - 556) < 3);
  assert.equal(C.formatDistance(80), '80 metres'); assert.equal(C.formatDistance(2350), '2.4 kilometres'); assert.equal(C.formatDistance(1609.344 * 3, 'imperial'), '3 miles');
  assert.ok(C.sunAltitude(new Date('2026-06-21T12:00:00Z'), 51.5, 0) > 60); assert.equal(C.isNight(new Date('2026-11-30T23:00:00Z'), 51.5, -0.1), true);
  assert.equal(C.isNight(new Date('2026-11-30T04:00:00Z'), 23.1, 113.3), false, 'noon in Guangzhou is day');
  assert.deepEqual(C.labelExpression('zh-Hans', false), ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name']]);
  assert.equal(C.labelExpression('ar', true)[0], 'case', 'bilingual labels show both names');
  assert.deepEqual(C.LABEL_FIELDS.ckb.slice(0, 2), ['name:ckb', 'name:ku']);
  assert.deepEqual(C.parseIntent('Take me to Canton Tower on foot'), { type: 'route', place: 'canton tower', mode: 'foot' });
  assert.equal(C.parseIntent('nearest hospital').category, 'hospital'); assert.equal(C.parseIntent('where can I charge my EV').category, 'ev');
  assert.equal(C.parseIntent('hotels near me').category, 'hotel'); assert.equal(C.parseIntent('Find Oxford Street').place, 'oxford street');
  assert.equal(C.parseIntent('where am I?').type, 'whereami');
  assert.equal(C.instruction({ type: 'roundabout', exit: 2, name: 'High Street' }), 'At the roundabout, take the second exit onto High Street');
  assert.equal(C.instruction({ type: 'off ramp', modifier: 'slight left', destinations: 'A3: Guildford' }), 'Take the exit on the left towards Guildford');
  assert.equal(C.tileCount([-0.2, 51.45, 0, 51.56], 0, 14), C.tilesFor([-0.2, 51.45, 0, 51.56], 0, 14).length);
}

/* ---------- Wiring: the app, the panel, the build step ---------- */
{
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(html, /<section id="maps" class="panel"/); assert.match(html, /aiva-maps-core\.js/); assert.match(html, /aiva-maps-app\.js/);
  assert.match(app, /\['maps','🗺️','Aiva Maps'/);
  const js = readFileSync(new URL('../public/aiva-maps-app.js', import.meta.url), 'utf8');
  assert.match(js, /\/vendor\/maplibre\/maplibre-gl\.js/, 'the map engine is self-hosted, loaded only when Maps opens');
  assert.match(js, /addProtocol\('aivaofl'/, 'tiles go through the offline-aware protocol');
  assert.match(js, /© OpenStreetMap contributors/); assert.match(js, /OpenFreeMap/);
  assert.match(readFileSync(new URL('../scripts/vendor-maplibre.mjs', import.meta.url), 'utf8'), /integrity mismatch/);
}
/* ---------- Service worker: valid script, keeps downloaded maps, opens offline ---------- */
{
  const vm = await import('node:vm');
  const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new vm.Script(sw), 'service-worker.js must be valid JavaScript (a syntax error disables offline use entirely)');
  for (const f of ['aiva-maps-app.js', 'aiva-maps-core.js', 'app.js', 'aiva-weather.js']) assert.doesNotThrow(() => new vm.Script(readFileSync(new URL('../public/' + f, import.meta.url), 'utf8')), f);
  /* Run it: install caches the shell, activate removes only old app-shell caches, offline navigation falls back to index.html. */
  const handlers = {}, store = new Map([['aiva-pocket-hub-v1', new Map()], ['aiva-maps-offline-v1', new Map([['tile', 'x']])], ['other-app', new Map()]]);
  const cachesApi = { open: async (k) => { if (!store.has(k)) store.set(k, new Map()); const m = store.get(k); return { addAll: async (a) => a.forEach((u) => m.set(new URL(u, 'https://app.aivatrading.uk/').href, 'shell')), put: async (r, v) => m.set(r.url || r, v), keys: async () => [...m.keys()] }; },
    keys: async () => [...store.keys()], delete: async (k) => store.delete(k),
    match: async (r) => { const u = new URL(typeof r === 'string' ? r : r.url, 'https://app.aivatrading.uk/').href.split('#')[0]; for (const m of store.values()) if (m.has(u)) return m.get(u); return undefined; } };
  const self = { location: { origin: 'https://app.aivatrading.uk' }, addEventListener: (t, f) => (handlers[t] = f), skipWaiting() {}, clients: { claim() {} } };
  vm.runInNewContext(sw, { self, caches: cachesApi, fetch: async () => { throw new Error('offline'); }, URL, Promise });
  let wait; handlers.install({ waitUntil: (p) => (wait = p) }); await wait;
  handlers.activate({ waitUntil: (p) => (wait = p) }); await wait;
  assert.ok(store.has('aiva-maps-offline-v1'), 'downloaded offline maps survive an app update'); assert.ok(store.has('other-app'));
  assert.ok(!store.has('aiva-pocket-hub-v1'), 'old app-shell caches are removed');
  let resp; handlers.fetch({ request: { method: 'GET', url: 'https://app.aivatrading.uk/?aivaMap=51.5,-0.1', mode: 'navigate' }, respondWith: (p) => (resp = p) });
  assert.equal(await resp, 'shell', 'offline navigation (even with a query string) opens the app');
}
console.log('maps tests passed');

/* ---------- Map views: licensed providers stay off until configured; driving side; transport filters ---------- */
{
  const { mapConfig, shapeStep } = await import('../functions/_lib/maps.js');
  assert.deepEqual(mapConfig({}), { imagery: null, streetLevel: null, photorealistic: null });
  assert.equal(mapConfig({ MAPS_IMAGERY_PROVIDER: 'esri' }).imagery, null, 'no key, no imagery');
  assert.equal(mapConfig({ MAPS_IMAGERY_PROVIDER: 'unknown', MAPS_IMAGERY_KEY: 'k' }).imagery, null);
  const esri = mapConfig({ MAPS_IMAGERY_PROVIDER: 'ESRI', MAPS_IMAGERY_KEY: 'a b' }).imagery;
  assert.match(esri.tiles[0], /World_Imagery\/MapServer\/tile\/\{z\}\/\{y\}\/\{x\}\?token=a%20b$/); assert.match(esri.attribution, /Esri/);
  assert.match(mapConfig({ MAPS_IMAGERY_PROVIDER: 'maptiler', MAPS_IMAGERY_KEY: 'k' }).imagery.tiles[0], /satellite-v2/);
  assert.match(mapConfig({ MAPILLARY_TOKEN: 'MLY|1' }).streetLevel.tiles[0], /mly1_public.*access_token=MLY%7C1/);
  const res = await mapsHandler(req('/api/maps/config'), { MAPILLARY_TOKEN: 'MLY|1' }, stub([]), false);
  assert.equal(res.status, 200); assert.ok((await res.json()).streetLevel);
  assert.equal(shapeStep({ maneuver: { type: 'roundabout' }, driving_side: 'left' }).side, 'left');
  assert.equal(shapeStep({ maneuver: { type: 'turn' } }).side, '');
  assert.ok(C.drivesLeftAt(-0.12, 51.5), 'London'); assert.ok(C.drivesLeftAt(139.7, 35.7), 'Tokyo'); assert.ok(C.drivesLeftAt(114.17, 22.3), 'Hong Kong');
  assert.ok(!C.drivesLeftAt(2.35, 48.86), 'Paris'); assert.ok(!C.drivesLeftAt(113.32, 23.11), 'Guangzhou'); assert.ok(!C.drivesLeftAt(-74, 40.7), 'New York'); assert.ok(!C.drivesLeftAt(44.0, 36.19), 'Erbil');
  assert.equal(C.roundaboutGlyph('left'), '↻'); assert.equal(C.roundaboutGlyph('right'), '↺');
  for (const id of ['hotel', 'restaurant', 'cafe', 'supermarket', 'mall', 'hospital', 'pharmacy', 'fuel', 'ev', 'parking', 'airport', 'rail', 'metro', 'tram', 'bus', 'attraction', 'toilets']) assert.ok(C.CATEGORIES.some((c) => c.id === id), id);
  assert.equal(C.parseIntent('nearest metro station').category, 'metro');
  assert.equal(C.parseIntent('nearest train station').category, 'rail');
  assert.equal(C.parseIntent('tram stop near me').category, 'tram');
  assert.equal(C.parseIntent('will it rain tomorrow').type, 'weather');
  assert.equal(C.categoryMatches(C.CATEGORIES.find((c) => c.id === 'tram'), { class: 'railway', subclass: 'tram_stop' }), true);
}
console.log('map views ok');
