#!/usr/bin/env node
/* Offline router benchmark on a real road graph (e.g. all of Great Britain), compared with the live FOSSGIS OSRM router.
     node route-benchmark.mjs --graph gb.route.bin [--compare]  (--compare makes one request per trip to FOSSGIS)
   Prints one ROUTE-BENCH line per trip: offline distance/time, compute time, junctions searched, and the live result.
   Map data © OpenStreetMap contributors (ODbL). */
import { open } from 'node:fs/promises';
await import('../public/aiva-maps-router.js');
await import('../public/aiva-maps-core.js');
const RT = globalThis.AivaMapsRouter, C = globalThis.AivaMapsCore;
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith('--') ? [...acc, [v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const TRIPS = [
  ['Lakeside Thurrock -> Edinburgh Waverley', [51.4872, 0.2831], [55.9521, -3.1893], 'car'],
  ['Lakeside Thurrock -> Cardiff', [51.4872, 0.2831], [51.4816, -3.1791], 'car'],
  ["Land's End -> John o' Groats", [50.0662, -5.7147], [58.6438, -3.0700], 'car'],
  ['Charing Cross -> Manchester Piccadilly', [51.5072, -0.1276], [53.4774, -2.2309], 'car'],
  ['Southend -> Chelmsford', [51.5383, 0.7110], [51.7356, 0.4685], 'car'],
  ['Grays -> Tilbury Fort (walk)', [51.4766, 0.3233], [51.4535, 0.3713], 'foot'],
  ['Basildon -> Southend (bike)', [51.5761, 0.4886], [51.5383, 0.7110], 'bike']
];
const fh = await open(a.graph, 'r'), size = (await fh.stat()).size;
const read = async (o, l) => { const b = Buffer.alloc(l); await fh.read(b, 0, l, o); return new Uint8Array(b.buffer, b.byteOffset, l); };
let t = Date.now(); const G = await RT.open(read);
console.log(`ROUTE-BENCH graph ${(size / 1048576).toFixed(0)} MB file, ${G.nodes} junctions, ${G.header.edges} road sections, ${G.header.restrictions} turn restrictions, in memory ~${(G.memoryBytes / 1048576).toFixed(0)} MB, opened in ${Date.now() - t} ms`);
const OSRM = { car: 'routed-car', bike: 'routed-bike', foot: 'routed-foot' };
let worst = 0;
for (const [name, [la1, lo1], [la2, lo2], mode] of TRIPS) {
  if (Math.min(la1, la2) < G.header.bbox[1] - 0.1 || Math.max(la1, la2) > G.header.bbox[3] + 0.1 || Math.min(lo1, lo2) < G.header.bbox[0] - 0.1 || Math.max(lo1, lo2) > G.header.bbox[2] + 0.1) continue;
  t = Date.now();
  let r; try { r = await G.route({ lat: la1, lon: lo1 }, { lat: la2, lon: lo2 }, mode); } catch (e) { console.log(`ROUTE-BENCH FAIL ${name}: ${e.message}`); worst = 1; continue; }
  const ms = Date.now() - t, turns = r.steps.filter((s) => !['depart', 'arrive'].includes(s.type)).length, lanes = r.steps.filter((s) => s.lanes).length;
  const lim = r.limits.filter((l) => l.kmh).length, roundabouts = r.steps.filter((s) => s.type === 'roundabout').length;
  let live = '';
  if (a.compare) {
    try {
      const res = await fetch(`https://routing.openstreetmap.de/${OSRM[mode]}/route/v1/driving/${lo1},${la1};${lo2},${la2}?overview=false`, { headers: { 'User-Agent': 'AivaPocketHub/1.2 (+https://app.aivatrading.uk; offline router check)' }, signal: AbortSignal.timeout(60000) });
      const d = await res.json(), o = d.routes?.[0];
      if (o) { const dd = (r.distance - o.distance) / o.distance * 100; live = ` | live OSRM ${(o.distance / 1000).toFixed(1)} km ${Math.round(o.duration / 60)} min (distance ${dd >= 0 ? '+' : ''}${dd.toFixed(1)}%)`; }
      await new Promise((res) => setTimeout(res, 1500));
    } catch (e) { live = ` | live OSRM unavailable (${e.message})`; }
  }
  console.log(`ROUTE-BENCH ${name}: ${(r.distance / 1000).toFixed(1)} km, ${Math.round(r.duration / 60)} min offline | ${ms} ms, ${r.stats.settled} junctions searched${r.stats.pruned ? ' (minor roads skipped mid-trip)' : ''}, ${r.steps.length} steps (${turns} manoeuvres, ${roundabouts} roundabouts, ${lanes} with lane arrows), ${lim} speed-limit sections${live}`);
  if (a.steps) console.log(r.steps.slice(0, 12).map((s) => '    ' + C.instruction(s) + (s.lanes ? ' [' + s.lanes.map((l) => l.indications.join('/') + (l.valid ? '*' : '')).join(' ') + ']' : '') + ` (${s.distance} m)`).join('\n'));
}
await fh.close();
process.exit(worst);
