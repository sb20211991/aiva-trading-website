#!/usr/bin/env node
/* Aiva Maps offline public transport: a GTFS timetable (buses, trams, trains, metro, ferries) -> a compact timetable
   file that rides inside a map pack, read on the phone by public/aiva-maps-transit.js.
     node map-transit-pack.mjs --gtfs dir/[,dir2/...] --bbox w,s,e,n --out region.transit.bin [--days 35] [--start 2026-12-01]
   Several feeds are merged (each feed's ids are kept apart); a stop served by two feeds appears once per feed.
   Only stops inside the pack area are kept (with whole trips cut to them); calendars are expanded into one bit per day
   for the coming --days days, so the phone needs no calendar logic. Times are minutes after midnight of the service
   day (trips after midnight keep times beyond 24:00, as GTFS does). Source licences travel with the pack. */
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import readline from 'node:readline';
import path from 'node:path';

export function csvRow(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
async function* rows(file) {
  let head = null;
  const rl = readline.createInterface({ input: createReadStream(file, { highWaterMark: 1 << 22 }), crlfDelay: Infinity });
  for await (let line of rl) {
    if (!line) continue;
    if (!head) { head = csvRow(line.replace(/^﻿/, '')).map((h) => h.trim()); continue; }
    const v = csvRow(line), o = {}; for (let i = 0; i < head.length; i++) o[head[i]] = (v[i] ?? '').trim(); yield o;
  }
}
const exists = async (f) => { try { await (await open(f, 'r')).close(); return true; } catch { return false; } };
const minutes = (t) => { const m = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] + (+m[3] >= 30 ? 1 : 0) : -1; };
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

export async function buildTransit(dirs, { bbox, days = 35, start = new Date() } = {}) {
  const feeds = (Array.isArray(dirs) ? dirs : String(dirs).split(',')).filter(Boolean);
  let dir = feeds[0], P = '';
  const f = (n) => path.join(dir, n);
  const day0 = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const dates = Array.from({ length: days }, (_, i) => ymd(new Date(day0.getTime() + i * 86400000)));
  const inBox = (lon, lat) => !bbox || (lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3]);
  const stopIdx = new Map(), stops = [], svc = new Map(), wd = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const bits = (id) => { if (!svc.has(id)) svc.set(id, new Uint8Array(Math.ceil(days / 8))); return svc.get(id); };
  const routes = [], routeIdx = new Map(), trips = new Map(), allAgencies = []; let total = 0;
  for (let fi = 0; fi < feeds.length; fi++) {
    dir = feeds[fi]; P = feeds.length > 1 ? `f${fi}:` : '';
    /* Stops (inside the area only). */
    for await (const s of rows(f('stops.txt'))) {
      const lat = +s.stop_lat, lon = +s.stop_lon; if (!Number.isFinite(lat) || !Number.isFinite(lon) || s.location_type === '1' || !inBox(lon, lat)) continue;
      stopIdx.set(P + s.stop_id, stops.length); stops.push({ name: s.stop_name || '', code: s.stop_code || s.platform_code || '', lat, lon });
    }
    /* Services -> one bit per day. */
    if (await exists(f('calendar.txt'))) for await (const c of rows(f('calendar.txt'))) {
      const b = bits(P + c.service_id);
      dates.forEach((d, i) => { const dow = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay(); if (d >= c.start_date && d <= c.end_date && c[wd[dow]] === '1') b[i >> 3] |= 1 << (i & 7); });
    }
    if (await exists(f('calendar_dates.txt'))) for await (const c of rows(f('calendar_dates.txt'))) {
      const i = dates.indexOf(c.date); if (i < 0) { bits(P + c.service_id); continue; } const b = bits(P + c.service_id);
      if (c.exception_type === '1') b[i >> 3] |= 1 << (i & 7); else if (c.exception_type === '2') b[i >> 3] &= ~(1 << (i & 7));
    }
    /* Routes and agencies. */
    const agencies = new Map(); if (await exists(f('agency.txt'))) for await (const a of rows(f('agency.txt'))) { agencies.set(a.agency_id || '', a.agency_name || ''); allAgencies.push(a.agency_name || ''); }
    for await (const r of rows(f('routes.txt'))) { routeIdx.set(P + r.route_id, routes.length); routes.push({ short: r.route_short_name || '', long: r.route_long_name || '', type: +r.route_type || 3, color: r.route_color || '', agency: agencies.get(r.agency_id || '') || [...agencies.values()][0] || '' }); }
    for await (const t of rows(f('trips.txt'))) { if (!svc.has(P + t.service_id) || !svc.get(P + t.service_id).some((x) => x) || !routeIdx.has(P + t.route_id)) continue; trips.set(P + t.trip_id, { route: routeIdx.get(P + t.route_id), service: P + t.service_id, head: t.trip_headsign || '', st: [] }); }
    /* Stop times (only stops in the area). */
    for await (const s of rows(f('stop_times.txt'))) {
      const t = trips.get(P + s.trip_id); if (!t) continue; const k = stopIdx.get(P + s.stop_id); if (k == null) continue;
      let arr = minutes(s.arrival_time), dep = minutes(s.departure_time); if (arr < 0 && dep < 0) continue; if (arr < 0) arr = dep; if (dep < 0) dep = arr;
      t.st.push([+s.stop_sequence, k, arr, dep, s.pickup_type === '1' ? 1 : 0, s.drop_off_type === '1' ? 1 : 0]); total++;
    }
  }
  const svcIds = [...svc.keys()].filter((k) => svc.get(k).some((x) => x)), svcIdx = new Map(svcIds.map((k, i) => [k, i]));
  for (const t of trips.values()) t.service = svcIdx.get(t.service);
  /* Strings and arrays. */
  const strings = [''], sIdx = new Map([['', 0]]), sid = (x) => { if (!x) return 0; let i = sIdx.get(x); if (i == null) { i = strings.length; strings.push(x); sIdx.set(x, i); } return i; };
  const kept = [...trips.values()].filter((t) => t.st.length >= 2).map((t) => { t.st.sort((a, b) => a[0] - b[0]); return t; });
  const T = kept.length, n = kept.reduce((a, t) => a + t.st.length, 0);
  const tripRoute = new Uint32Array(T), tripService = new Uint32Array(T), tripHead = new Uint32Array(T), tripFirst = new Uint32Array(T + 1);
  const stStop = new Uint32Array(n), stArr = new Uint16Array(n), stDep = new Uint16Array(n), stFlags = new Uint8Array(n);
  let w = 0;
  kept.forEach((t, i) => { tripRoute[i] = t.route; tripService[i] = t.service; tripHead[i] = sid(t.head); tripFirst[i] = w; for (const [, k, a, d, np, nd] of t.st) { stStop[w] = k; stArr[w] = Math.min(65535, a); stDep[w] = Math.min(65535, d); stFlags[w] = np | (nd << 1); w++; } });
  tripFirst[T] = w;
  const S = stops.length, stopLon = new Int32Array(S), stopLat = new Int32Array(S), stopName = new Uint32Array(S), stopCode = new Uint32Array(S);
  stops.forEach((s, i) => { stopLon[i] = Math.round(s.lon * 1e7); stopLat[i] = Math.round(s.lat * 1e7); stopName[i] = sid(s.name); stopCode[i] = sid(s.code); });
  const R = routes.length, routeShort = new Uint32Array(R), routeLong = new Uint32Array(R), routeType = new Uint16Array(R), routeColor = new Uint32Array(R), routeAgency = new Uint32Array(R);
  routes.forEach((r, i) => { routeShort[i] = sid(r.short); routeLong[i] = sid(r.long); routeType[i] = r.type; routeColor[i] = sid(r.color); routeAgency[i] = sid(r.agency); });
  const svcBits = new Uint8Array(svcIds.length * Math.ceil(days / 8)); svcIds.forEach((k, i) => svcBits.set(svc.get(k), i * Math.ceil(days / 8)));
  const enc = new TextEncoder(), sb = strings.map((x) => enc.encode(x)), strOff = new Uint32Array(strings.length + 1); for (let i = 0; i < sb.length; i++) strOff[i + 1] = strOff[i] + sb[i].length;
  const strData = new Uint8Array(strOff[strings.length]); sb.forEach((b, i) => strData.set(b, strOff[i]));
  const sections = { stopLon, stopLat, stopName, stopCode, routeShort, routeLong, routeType, routeColor, routeAgency, tripRoute, tripService, tripHead, tripFirst, stStop, stArr, stDep, stFlags, svcBits, strOff, strData };
  const stats = { stops: S, routes: R, trips: T, stopTimes: n, stopTimesInData: total, services: svcIds.length, days, start: dates[0], agencies: [...new Set(routes.map((r) => r.agency))].slice(0, 40) };
  return { sections, stats };
}

const TYPES = { Int32Array: 'i32', Uint32Array: 'u32', Uint16Array: 'u16', Uint8Array: 'u8' };
export function serializeTransit({ sections, stats }, meta = {}) {
  const header = { format: 'aiva-transit', version: 1, ...stats, ...meta, sections: {} }; let json, off;
  for (let pass = 0; pass < 2; pass++) { json = new TextEncoder().encode(JSON.stringify(header)); off = Math.ceil((4 + json.length + 64) / 8) * 8; for (const [k, a] of Object.entries(sections)) { header.sections[k] = [off, a.length, TYPES[a.constructor.name]]; off = Math.ceil((off + a.byteLength) / 8) * 8; } }
  json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(off); new DataView(out.buffer).setUint32(0, json.length, true); out.set(json, 4);
  for (const [k, a] of Object.entries(sections)) out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), header.sections[k][0]);
  return out;
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith('--') ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
  const t0 = Date.now(), g = await buildTransit(a.gtfs, { bbox: a.bbox ? a.bbox.split(',').map(Number) : null, days: +(a.days || 35), start: a.start ? new Date(a.start + 'T00:00:00Z') : new Date() });
  const bin = serializeTransit(g, { source: a.source || '', licence: a.licence || '' });
  const fh = await open(a.out, 'w'); await fh.write(bin); await fh.close();
  console.log(`transit: ${g.stats.stops} stops, ${g.stats.routes} routes, ${g.stats.trips} trips, ${g.stats.stopTimes} stop times (${g.stats.services} services over ${g.stats.days} days from ${g.stats.start}), ${(bin.length / 1048576).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s; operators: ${g.stats.agencies.slice(0, 8).join(', ')}`);
}
