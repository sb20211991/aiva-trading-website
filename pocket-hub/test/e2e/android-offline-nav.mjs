/* Aiva Maps on Android (native test build) in an Android emulator: offline navigation in airplane mode and GPS that
   keeps working with the app in the background. Drives the app's WebView over the DevTools protocol through adb.
   1. Install and open the app (online), open Maps, download the Essex test package, save the map engine and styles.
   2. Airplane mode ON, force-stop and reopen the app: it must start, show Maps and read the downloaded map.
   3. Offline: place search, a long offline route (road graph), turn-by-turn navigation with native background GPS.
   4. Press Home (app in the background) and drive along the route with emulator GPS fixes: count fixes that reached
      navigation while backgrounded. Screenshots are saved to $OUT.
   Usage: node android-offline-nav.mjs <apk> <out dir>     (needs adb and a running emulator) */
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [APK, OUT = 'android-evidence'] = process.argv.slice(2);
const PKG = 'uk.aivatrading.nav';
mkdirSync(OUT, { recursive: true });
let failed = 0;
const log = (name, ok, data = {}) => { if (!ok) failed++; console.log(`ANDROID-E2E ${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => { try { writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); } catch {} };
const geo = (lat, lon) => adb('emu', 'geo', 'fix', String(lon), String(lat));

/* WebView DevTools over adb. */
let ws = null, seq = 0; const pending = new Map();
async function connect() {
  try { ws?.close(); } catch {}
  for (let i = 0; i < 90; i++) {
    const sock = execSync(`adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1 || true`, { encoding: 'utf8' }).trim();
    if (sock) {
      try { execSync(`adb forward --remove tcp:9333 >/dev/null 2>&1 || true; adb forward tcp:9333 localabstract:${sock}`);
        const pages = await (await fetch('http://127.0.0.1:9333/json')).json(), page = pages.find((p) => p.type === 'page' && /^https?:/.test(p.url));
        if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
          ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const [res, rej] = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } };
          return page.url; } } catch {}
    }
    await sleep(2000);
  }
  throw new Error('WebView did not appear');
}
const cdp = (method, params = {}, timeout = 30_000) => new Promise((res, rej) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); rej(new Error('timeout ' + method)); }, timeout);
  const done = (finish) => (value) => { clearTimeout(timer); finish(value); };
  pending.set(id, [done(res), done(rej)]);
  try { ws.send(JSON.stringify({ id, method, params })); }
  catch (e) { pending.delete(id); done(rej)(e); }
});
const js = async (expr, timeout) => { const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }, timeout); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (expr, ms = 120000) => { const deadline = Date.now() + ms; while (Date.now() < deadline) { try { if (await js(`return !!(${expr})`, Math.min(5000, deadline - Date.now()))) return true; } catch {} await sleep(1500); } return false; };
const launch = () => adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`);

const GRAYS = [51.4766, 0.3233], CHELMSFORD = [51.7356, 0.4685];
try {
  adb('install', '-r', '-g', APK);
  for (const p of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS']) { try { adb('shell', 'pm', 'grant', PKG, 'android.permission.' + p); } catch {} }
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable'); geo(...GRAYS);
  launch(); const url = await connect(); await cdp('Runtime.enable');
  const opened = await until('window.AivaMaps && window.AivaMapPacks && window.Capacitor', 180000);
  log('native app opens Aiva', opened, { url, native: await js('return !!window.Capacitor?.isNativePlatform?.()'), bgPlugin: await js('return !!window.Capacitor?.Plugins?.BackgroundGeolocation'), page: await js(`return { href: location.href, title: document.title, ready: document.readyState, maps: !!document.getElementById('maps'), scripts: [...document.scripts].length }`) });
  if (!opened) throw new Error('the app did not start');

  /* 1. Online: open Maps, download the Essex package, save the engine and map styles. */
  await js(`document.querySelector('[data-go="maps"]').click(); return true`);
  log('Maps opens with the map engine', await until(`document.getElementById('maps')?.dataset.mapReady === '1'`, 180000), {});
  const t0 = Date.now();
  const dl = await js(`const c = await AivaMapPacks.catalogue(true); const e = c.packs.find((p) => p.id === 'essex'); if (!e) return { error: 'no essex in catalogue', ids: c.packs.map((p) => p.id) }; const j = await AivaMapPacks.download(e); const saved = await AivaMaps._cacheStyleFiles(null); const st = await AivaMapPacks.storage(); return { state: j.state, error: j.error, mapMB: Math.round(e.bytes / 1048576), roadMB: Math.round((e.route?.bytes || 0) / 1048576), places: e.index?.places, savedFiles: saved, persisted: st.persisted, usedMB: Math.round(st.usage / 1048576) }`, 180_000);
  log('Essex test package downloaded and verified on the phone', dl.state === 'done', { ...dl, seconds: Math.round((Date.now() - t0) / 1000) });
  await js(`AivaMaps._state.map.jumpTo({ center: [${GRAYS[1]}, ${GRAYS[0]}], zoom: 14 }); return true`); await sleep(5000); shot('1-online-map-grays');

  /* 2. Airplane mode, then a cold start. */
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable'); await sleep(4000);
  adb('shell', 'am', 'force-stop', PKG); await sleep(1500); launch(); await connect(); await cdp('Runtime.enable');
  const cold = await until('window.AivaMaps && window.AivaMapPacks', 120000);
  log('airplane mode: app starts with no connection (network unreachable)', cold, { onLine: cold ? await js('return navigator.onLine') : null, reached: cold ? await js(`try { await fetch('https://app.aivatrading.uk/api/maps/packs', { cache: 'no-store' }); return true; } catch { return false; }`) : null });
  await js(`document.querySelector('[data-go="maps"]').click(); return true`);
  const mapOff = await until(`document.getElementById('maps')?.dataset.mapReady === '1'`, 120000);
  if (!mapOff) throw new Error('Offline map engine did not become ready');
  await js(`AivaMaps._state.map.jumpTo({ center: [${GRAYS[1]}, ${GRAYS[0]}], zoom: 15 }); return true`); await sleep(6000);
  const tiles = await js(`const r = await AivaMapPacks.tileResponse('https://tiles.openfreemap.org/planet/x/14/' + AivaMapsCore.lon2x(${GRAYS[1]}, 14) + '/' + AivaMapsCore.lat2y(${GRAYS[0]}, 14) + '.pbf'); return { status: r && r.status, src: r && r.headers.get('X-Aiva-Source'), installed: AivaMapPacks.installed().map((p) => p.id) }`);
  const badge = await js(`return document.getElementById('amBadge')?.textContent || ''`);
  log('airplane mode: map renders from the downloaded pack and says so', mapOff && tiles.status === 200 && /Offline/.test(badge), { mapReady: mapOff, ...tiles, badge });
  shot('2-airplane-map-grays');

  /* 3. Offline search, long route, navigation with native background GPS. */
  const search = await js(`const r = await AivaMaps._offlineSearch('Chelmsford', { lat: ${GRAYS[0]}, lon: ${GRAYS[1]} }); return r.slice(0, 3).map((x) => x.name + ' (' + x.kind + ')')`);
  log('airplane mode: place search finds the city first', search.length > 0 && /^Chelmsford \((city|town)\)$/.test(search[0]), { results: search });
  const route = await js(`const t = performance.now(); const r = (await AivaMaps._getRoutes({ lat: ${GRAYS[0]}, lon: ${GRAYS[1]} }, { lat: ${CHELMSFORD[0]}, lon: ${CHELMSFORD[1]} }, 'car'))[0]; return { graph: !!r.graph, km: +(r.distance / 1000).toFixed(1), min: Math.round(r.duration / 60), ms: Math.round(performance.now() - t), steps: r.steps.length, first: r.steps.slice(0, 4).map((s) => AivaMapsCore.instruction(s)), limits: r.limits.filter((l) => l.kmh).length }`);
  log('airplane mode: offline route Grays -> Chelmsford on the phone (road graph)', route.graph && route.km > 25 && route.km < 60, route);
  const bus = await js(`const d = new Date(); d.setHours(10, 0, 0, 0); if ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + (d.getDay() === 6 ? 2 : 1)); try { const r = await AivaMapPacks.journeys({ lat: ${GRAYS[0]}, lon: ${GRAYS[1]} }, { lat: 51.5761, lon: 0.4886 }, d); const b = await AivaMapPacks.departures({ lat: ${GRAYS[0]}, lon: ${GRAYS[1]} }, d); return r ? { journeys: r.journeys.length, first: r.journeys[0] && [r.journeys[0].departText, r.journeys[0].arriveText, r.journeys[0].legs.filter((l) => l.type === 'ride').map((l) => l.mode + ' ' + l.line + ' ' + l.from.name + ' -> ' + l.to.name)], board: b && b.stops.slice(0, 2).map((s) => s.name + ': ' + s.departures.slice(0, 3).map((x) => x.line + ' ' + x.depText).join(', ')), licence: r.licence } : { timetable: 'not in this pack' }; } catch (e) { return { error: e.message }; }`);
  console.log('ANDROID-E2E INFO airplane mode: buses Grays -> Basildon from the pack timetable ' + JSON.stringify(bus));
  await js(`await AivaMaps.directions({ lat: ${CHELMSFORD[0]}, lon: ${CHELMSFORD[1]}, name: 'Chelmsford' }, 'car'); await AivaMaps._startNav(false); return true`);
  await sleep(3000);
  const nav = await js(`return { gps: document.getElementById('maps').dataset.gps, offline: !!AivaMaps._state.route?.offline, banner: document.getElementById('amIns')?.textContent || '' }`);
  log('navigation starts with native background GPS', nav.gps === 'native-background' && nav.offline, nav); shot('3-airplane-navigation');

  /* 4. Background: Home button, then drive 40 GPS fixes along the route. */
  const coords = await js(`return AivaMaps._state.route.coords.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 40)) === 0).slice(0, 40)`);
  const before = await js(`return +(document.getElementById('maps').dataset.bgFixes || 0)`);
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(2500); shot('4-background-home-screen');
  for (const [lon, lat] of coords) { geo(lat, lon); await sleep(1200); }
  const notif = adb('shell', 'dumpsys', 'notification', '--noredact').includes(PKG);
  launch(); await sleep(2500);
  const after = await js(`const n = AivaMaps._state.nav; return { fixes: +(document.getElementById('maps').dataset.bgFixes || 0), lastIdx: n ? n.lastIdx : null, reroutes: +(document.getElementById('maps').dataset.reroutes || 0), banner: document.getElementById('amIns')?.textContent || '', remain: document.getElementById('amRemain')?.textContent || '' }`);
  log('GPS keeps reaching navigation while the app is in the background', after.fixes - before >= coords.length * 0.6 && after.lastIdx > 0, { fixesBefore: before, fixesAfter: after.fixes, sent: coords.length, foregroundNotification: notif, ...after });
  shot('5-back-in-app-after-background-drive');
  await js(`AivaMaps._endNav(); return true`);
} catch (e) { log('harness', false, { error: String(e.message || e).slice(0, 400) }); shot('error'); }
finally { try { adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable'); } catch {} try { ws?.close(); } catch {} }
console.log(failed ? `ANDROID-E2E ${failed} check(s) failed` : 'ANDROID-E2E all checks passed');
process.exit(failed ? 1 : 0);
