/* Aiva Maps region packs in a real Chrome (no test framework: Chrome DevTools Protocol over WebSocket).
   A local server plays /api/maps/packs (the real handler, with an in-memory bucket) and serves public/. In the browser:
   catalogue -> download in verified pieces -> pause and resume (finished pieces are not fetched again) -> a corrupted
   piece is refused and never stored -> page reload (pack still installed) -> network OFF (Chrome offline mode, and the
   server is shut down): tiles, empty-sea tiles, search in English, Chinese and Kurdish, all from the device -> delete.
   Usage: node test/e2e/map-packs-browser.mjs [chrome-binary]. Prints PACKS-E2E lines; exits 1 on any failure. */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encodeTile } from '../mvt-encode.mjs';
import { writePmtiles } from '../pmtiles-write.mjs';
import { packsHandler } from '../../functions/_lib/map-packs.js';
import { build } from '../../scripts/map-pack-tools.mjs';
import { buildGraph, serialize } from '../../scripts/map-route-graph.mjs';
import { oplLines, ML, step, LON0, LAT0, DX, DY } from '../route-fixture.mjs';
import { writeGtfs } from '../gtfs-fixture.mjs';
import { buildTransit, serializeTransit } from '../../scripts/map-transit-pack.mjs';
await import('../../public/aiva-maps-core.js');
const C = globalThis.AivaMapsCore;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../public');
const CHROME = process.argv[2] || process.env.CHROME || 'google-chrome';
let failed = 0;
const log = (name, ok, data = {}) => { if (!ok) failed++; console.log(`PACKS-E2E ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };

/* A small real pack: 4x4 street-level tiles around central London, with names in several scripts. */
const work = await mkdtemp(path.join(tmpdir(), 'aiva-packs-e2e-'));
const z = 14, x0 = C.lon2x(-0.13, z), y0 = C.lat2y(51.51, z), tiles = [];
const noise = (n) => Array.from({ length: n }, (_, i) => ({ type: 1, props: { class: 'shop', subclass: 'convenience', name: `Shop ${i}` }, points: [[(i * 97) % 4096, (i * 389) % 4096]] }));
for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 4; dy++) tiles.push({ z, x: x0 + dx, y: y0 + dy, data: encodeTile({
  poi: [{ type: 1, props: { class: 'pharmacy', subclass: 'pharmacy', name: `Boots ${dx}${dy}`, 'name:zh-Hans': '博姿药房' }, points: [[512, 512]] }, ...noise(800)],
  transportation: [{ type: 2, props: { class: 'primary' }, points: [[0, 2048], [4096, 2048]] }],
  place: dx === 1 && dy === 1 ? [{ type: 1, props: { class: 'city', name: 'London', 'name:ckb': 'لەندەن', 'name:zh-Hans': '伦敦' }, points: [[2048, 2048]] }] : [] }) });
const tl = C.tileToLonLat(z, x0, y0, 4096)(0, 0), br = C.tileToLonLat(z, x0 + 4, y0 + 4, 4096)(0, 0);
await (await import('node:fs/promises')).writeFile(path.join(work, 'in.pmtiles'), writePmtiles(tiles, { leafSize: 5, bbox: [-0.2, 50.9, 1.85, 51.6], metadata: { 'planetiler:osm:osmosisreplicationtime': '2026-11-29T00:00:00Z' } }));
/* Road graph from the shared test network (town grid near Thurrock, a roundabout, a 120 km motorway). */
await (await import('node:fs/promises')).writeFile(path.join(work, 'roads.route.bin'), serialize(await buildGraph(oplLines())));
/* Timetable from the shared GTFS test feed (bus 100 + train), valid from today for 35 days. */
const gtfs = path.join(work, 'gtfs'); await (await import('node:fs/promises')).mkdir(gtfs); await writeGtfs(gtfs);
const today = new Date(); await (await import('node:fs/promises')).writeFile(path.join(work, 'tt.transit.bin'), serializeTransit(await buildTransit(gtfs, { bbox: [-0.2, 50.9, 1.85, 51.6], days: 35, start: new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) }), { source: 'test GTFS', licence: 'OGL v3' }));
const entry = await build({ in: path.join(work, 'in.pmtiles'), id: 'central-london', name: 'Central London', group: 'Europe', out: path.join(work, 'out'), chunk: String(16 * 1024), route: path.join(work, 'roads.route.bin'), transit: path.join(work, 'tt.transit.bin') });
const objects = new Map([['manifest.json', Buffer.from(JSON.stringify({ packs: [entry] }))], [entry.file, await readFile(path.join(work, 'out', entry.file))], [entry.index.file, await readFile(path.join(work, 'out', entry.index.file))], [entry.route.file, await readFile(path.join(work, 'out', entry.route.file))], [entry.transit.file, await readFile(path.join(work, 'out', entry.transit.file))]]);
const bucket = { async head(k) { const b = objects.get(k); return b && { size: b.length, httpEtag: '"t"' }; }, async get(k, o) { const b = objects.get(k); if (!b) return null; const s = o?.range ? b.subarray(o.range.offset, o.range.offset + o.range.length) : b; return { body: s, text: async () => s.toString() }; } };

/* Local server: the real packs handler plus static files. Knobs: slow pieces, one corrupted piece. */
const ranges = []; let slow = 0, corruptNext = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/maps/packs')) {
    if (req.headers.range) ranges.push(req.headers.range);
    if (slow) await new Promise((r) => setTimeout(r, slow));
    const r = await packsHandler(new Request(url, { method: req.method, headers: req.headers.range ? { Range: req.headers.range } : {} }), { MAP_PACKS: bucket });
    let body = Buffer.from(await r.arrayBuffer());
    if (corruptNext && r.status === 206) { corruptNext = false; body = Buffer.from(body); body[10] ^= 0xff; }
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(body);
  }
  if (url.pathname === '/harness.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><div id="box"></div><script src="/aiva-maps-packs.js"></script>'); }
  try { const f = path.join(ROOT, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname)); if (!f.startsWith(ROOT)) throw 0; const b = await readFile(f); const ext = path.extname(f); res.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

/* Chrome over the DevTools protocol. */
const profile = await mkdtemp(path.join(tmpdir(), 'aiva-chrome-'));
/* Chrome can be slow to start on a busy CI machine: up to 60 s, and one more try. */
let chrome, wsUrl;
for (let attempt = 1; attempt <= 2 && !wsUrl; attempt++) {
  chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try { wsUrl = await new Promise((res, rej) => { let buf = ''; chrome.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) res(m[1]); }); chrome.on('exit', () => rej(new Error('Chrome exited: ' + buf.slice(-400)))); setTimeout(() => rej(new Error('Chrome did not start within 60 s')), 60000); }); }
  catch (e) { console.log(`PACKS-E2E INFO Chrome start attempt ${attempt}: ${e.message}`); try { chrome.kill('SIGKILL'); } catch {} if (attempt === 2) throw e; }
}
const ws = new WebSocket(wsUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map();
const pageErrors = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') pageErrors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 300)); if (m.id && pending.has(m.id)) { const [res, rej] = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } });
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, [res, rej]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cmd = (m, p) => send(m, p, sessionId);
const js = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const load = async () => { await cmd('Page.navigate', { url: BASE + '/harness.html' }); for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 100)); try { if (await js('return !!window.AivaMapPacks && document.readyState === "complete"')) return; } catch {} } throw new Error('harness did not load'); };
await cmd('Page.enable'); await cmd('Network.enable'); await cmd('Runtime.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

try {
  await load();
  const cat = await js('const c = await AivaMapPacks.catalogue(); return { configured: c.configured, ids: c.packs.map((p) => p.id), pieces: c.packs[0].chunks.length }');
  log('catalogue from /api/maps/packs', cat.configured && cat.ids[0] === 'central-london', cat);

  /* Pause part-way, then resume: finished pieces are not fetched again. */
  slow = 150;
  const paused = await js(`const e = (await AivaMapPacks.catalogue()).packs[0]; const p = AivaMapPacks.download(e); await new Promise((r) => { const t = setInterval(() => { const j = AivaMapPacks.jobs.get(e.id); if (j && j.done >= 2) { clearInterval(t); r(); } }, 20); }); AivaMapPacks.pause(e.id); const j = await p; return { state: j.state, done: j.done, total: j.total }`);
  log('download pauses part-way', paused.state === 'paused' && paused.done >= 2 && paused.done < paused.total, paused);
  slow = 0; const before = ranges.length; corruptNext = true;
  const bad = await js(`const e = (await AivaMapPacks.catalogue()).packs[0]; const j = await AivaMapPacks.download(e); return { state: j.state, error: j.error, done: j.done, installed: AivaMapPacks.installed().length }`);
  log('a corrupted piece is refused, never stored', bad.state === 'error' && /integrity/.test(bad.error) && bad.installed === 0, bad);
  const t0 = Date.now(), r0 = ranges.length;
  const done = await js(`const e = (await AivaMapPacks.catalogue()).packs[0]; const j = await AivaMapPacks.download(e); return { state: j.state, error: j.error, done: j.done, total: j.total, installed: AivaMapPacks.installed().map((p) => p.id) }`);
  const fetched = ranges.length - r0, firstRun = before;
  log('resume completes; finished pieces are not downloaded again', done.state === 'done' && done.installed[0] === 'central-london' && fetched > 0 && fetched < entry.chunks.length - paused.done + 1, { ...done, piecesFetchedOnResume: fetched, piecesBeforePause: paused.done, rangeRequestsBefore: firstRun, ms: Date.now() - t0 });

  /* Reload: still installed (IndexedDB), then cut the network and stop the server. */
  await load();
  const after = await js('await AivaMapPacks.ready; return AivaMapPacks.installed().map((p) => ({ id: p.id, bytes: p.bytes, places: p.places }))');
  log('pack survives a page reload', after.length === 1 && after[0].bytes === entry.bytes, after[0]);
  /* From here on: the real Aiva app page (index.html with every app script), as a phone would have it. */
  await cmd('Page.navigate', { url: BASE + '/index.html' });
  for (let i = 0; i < 150 && !(await js('return !!(window.AivaMaps && window.AivaMapPacks && document.readyState === "complete")').catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
  if (!(await js('return !!window.AivaMaps'))) throw new Error('AivaMaps did not start on index.html: ' + JSON.stringify(await js('return { core: typeof AivaMapsCore, packs: typeof AivaMapPacks, panel: !!document.getElementById("maps"), ready: document.readyState }')));
  const app = await js(`await AivaMapPacks.ready; AivaMaps._state.tileTemplate = 'https://tiles.openfreemap.org/planet/20261126_001001_pt/{z}/{x}/{y}.pbf'; return { maps: !!AivaMaps._offlineRoute, packs: AivaMapPacks.installed().length, scriptOrder: [...document.scripts].map((s) => s.getAttribute('src')).filter((s) => /maps/.test(s || '')) }`);
  log('real app page loads Aiva Maps with the pack installed', app.maps && app.packs === 1, { ...app, pageErrors: pageErrors.filter((x) => /maps/i.test(x)) });
  await cmd('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await new Promise((r) => server.close(r)); server.closeAllConnections?.();
  const net = await js(`let reached = true; try { await fetch('/api/maps/packs', { cache: 'no-store' }); } catch { reached = false; } return { onLine: navigator.onLine, reached }`);
  log('network is really off (Chrome offline + server stopped)', !net.onLine && !net.reached, net);
  const off = await js(`
    const t = performance.now();
    const res = await AivaMapPacks.tileResponse('https://tiles.openfreemap.org/planet/20261126_001001_pt/${z}/${x0 + 1}/${y0 + 1}.pbf');
    const bytes = new Uint8Array(await res.arrayBuffer()); const ms = Math.round(performance.now() - t);
    const sea = await AivaMapPacks.tileResponse('https://tiles.openfreemap.org/planet/x/${z}/${x0 + 4}/${y0}.pbf');
    const outside = await AivaMapPacks.tileResponse('https://tiles.openfreemap.org/planet/x/${z}/1/1.pbf');
    const s1 = await AivaMapPacks.search('london', { lat: 51.51, lon: -0.13 }), s2 = await AivaMapPacks.search('伦敦'), s3 = await AivaMapPacks.search('لەندەن'), s4 = await AivaMapPacks.search('博姿药房');
    /* 16 pharmacies are in the pack; search answers the 12 best, as the app shows. */
    return { tile: res.status, source: res.headers.get('X-Aiva-Source'), bytes: bytes.length, ms, sea: sea && sea.status, outside, en: s1[0] && s1[0].name, zh: s2[0] && s2[0].name, ckb: s3[0] && s3[0].name, pharmacies: s4.length, covering: !!AivaMapPacks.covering(-0.12, 51.505) }`);
  log('offline: street-level tile read from the device', off.tile === 200 && off.bytes > 1000 && off.source === 'pack:central-london', { status: off.tile, bytes: off.bytes, ms: off.ms });
  log('offline: empty area inside the pack is blank, outside it is not covered', off.sea === 204 && off.outside === null, { sea: off.sea, outside: off.outside });
  log('offline: search in English, Chinese and Kurdish', off.en === 'London' && off.zh === 'London' && off.ckb === 'London' && off.pharmacies === 12, { en: off.en, zh: off.zh, ckb: off.ckb, pharmacies: off.pharmacies });
  log('offline: map knows the place is covered', off.covering, {});
  const mgr = await js(`const box = document.getElementById('box') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'box' })); await AivaMapPacks.manager(box); const t = document.getElementById('box').innerText; return { title: t.includes('Countries and regions'), installed: t.includes('Central London') && t.includes('Downloaded'), offlineNote: t.includes('Connect to the internet'), cachedCatalogue: t.includes('Central London') && !t.includes('Connect to the internet') }`);
  log('download manager shows the downloaded pack offline', mgr.title && mgr.installed, mgr);
  /* The app's own offline router and search, reading the pack through the hooks in aiva-maps-app.js. */
  const ll = (tx, px) => C.tileToLonLat(z, tx, y0 + 1, 4096)(px, 2048);
  const [a, b] = [ll(x0, 300), ll(x0 + 3, 3800)];
  const route = await js(`const t = performance.now(); try { const r = (await AivaMaps._offlineRoute({ lat: ${a[1]}, lon: ${a[0]} }, { lat: ${b[1]}, lon: ${b[0]} }, 'car'))[0]; return { ok: true, offline: r.offline, km: r.distance / 1000, min: r.duration / 60, steps: r.steps.length, ms: Math.round(performance.now() - t), source: r.source.slice(0, 60) }; } catch (e) { return { ok: false, error: e.message }; }`);
  /* The router snaps to the street's nodes (the ends of each tile's segment), so the route is the street's length. */
  const expectKm = C.haversine(ll(x0, 0), ll(x0 + 4, 0)) / 1000;
  log('offline: driving route calculated on the device from the pack', route.ok && route.offline && Math.abs(route.km - expectKm) < 0.1, { ...route, streetKm: +expectKm.toFixed(2) });
  /* Whole-pack road graph: 120 km by motorway and a town trip with a banned turn, through the app's own getRoutes. */
  const long = await js(`const t = performance.now(); try { const r = (await AivaMaps._getRoutes({ lat: ${ML + 0.03}, lon: 0.002 }, { lat: ${ML + 0.03}, lon: ${24 * step - 0.002} }, 'car'))[0]; return { ok: true, graph: !!r.graph, km: +(r.distance / 1000).toFixed(1), min: Math.round(r.duration / 60), steps: r.steps.map((s) => s.type), limits: r.limits.map((l) => l.kmh), ms: Math.round(performance.now() - t), source: r.source }; } catch (e) { return { ok: false, error: e.message }; }`);
  log('offline: 124 km motorway route from the pack road graph (no distance limit)', long.ok && long.graph && long.km > 115 && long.steps.includes('off ramp') && long.limits.includes(113), long);
  const town = await js(`const r = (await AivaMaps._getRoutes({ lat: ${LAT0 + 2 * DY}, lon: ${LON0 + 0.2 * DX} }, { lat: ${LAT0 + 2.6 * DY}, lon: ${LON0 + 2 * DX} }, 'car'))[0]; await import('/aiva-maps-core.js').catch(() => {}); return { graph: !!r.graph, text: r.steps.map((s) => AivaMapsCore.instruction(s)), lanes: (r.steps.find((s) => s.lanes) || {}).lanes, limits: r.limits.map((l) => l.kmh) }`);
  log('offline: turn-by-turn with lane guidance and speed limits', town.graph && town.text.includes('Turn left onto Col 2 Road') && town.lanes?.[0]?.valid === true && town.limits.join() === '48,32', town);
  /* Offline public transport from the pack timetable: next weekday at 07:55, bus 100 then the train. */
  const tt = await js(`const d = new Date(); do { d.setDate(d.getDate() + 1); } while ([0, 6].includes(d.getDay()) || (d.getMonth() === 11 && d.getDate() === 25)); d.setHours(7, 55, 0, 0);
    const r = await AivaMapPacks.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, d), dep = await AivaMapPacks.departures({ lat: 51.4761, lon: 0.3221 }, new Date(d.getTime() + 15 * 60000));
    const j = r.journeys[0]; return { journeys: r.journeys.length, depart: j && j.departText, arrive: j && j.arriveText, changes: j && j.changes, rides: j && j.legs.filter((l) => l.type === 'ride').map((l) => l.mode + ' ' + l.line + ' ' + l.depText + ' ' + l.from.name + ' -> ' + l.to.name), board: dep.stops[0] && dep.stops[0].name + ': ' + dep.stops[0].departures.map((x) => x.line + ' ' + x.depText).join(', '), licence: r.licence }`);
  log('offline: public transport journey (bus, walk, train) and departure board from the pack timetable', tt.journeys === 1 && tt.changes === 1 && tt.rides?.[0] === 'bus 100 08:00 Grays Station -> Lakeside Bus Station' && /Grays Station: 100 08:30/.test(tt.board || ''), tt);
  const appSearch = await js(`const r = await AivaMaps._offlineSearch('伦敦', { lat: 51.51, lon: -0.12 }); return r.slice(0, 2).map((x) => [x.name, x.offline])`);
  log("offline: the app's own search finds pack places", appSearch[0]?.[0] === 'London' && appSearch[0][1] === true, appSearch);
  const del = await js(`await AivaMapPacks.remove('central-london'); const est = await navigator.storage.estimate(); return { installed: AivaMapPacks.installed().length, tile: await AivaMapPacks.tileResponse('https://tiles.openfreemap.org/planet/x/${z}/${x0}/${y0}.pbf'), usageMB: Math.round(est.usage / 1048576) }`);
  log('delete removes the pack', del.installed === 0 && del.tile === null, del);
} catch (e) { log('harness', false, { error: String(e.message || e).slice(0, 300), pageErrors }); }
finally { try { ws.close(); } catch {} chrome.kill('SIGKILL'); server.close(); await rm(work, { recursive: true, force: true }); await rm(profile, { recursive: true, force: true }).catch(() => {}); }
console.log(failed ? `PACKS-E2E ${failed} check(s) failed` : 'PACKS-E2E all checks passed');
process.exit(failed ? 1 : 0);
