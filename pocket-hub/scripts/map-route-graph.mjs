#!/usr/bin/env node
/* Aiva Maps offline road graph: OpenStreetMap roads -> a compact routing graph that rides inside a map pack, so the
   phone can route a whole country with no connection (public/aiva-maps-router.js reads it).
     node map-route-graph.mjs --in roads.opl --out region.route.bin
   Input: osmium OPL text without metadata, as made by
     osmium tags-filter region.osm.pbf w/highway r/type=restriction -o roads.osm.pbf
     osmium cat roads.osm.pbf -f opl,add_metadata=false -o roads.opl
   (nodes first, sorted by id, then ways, then relations: osmium's normal order).
   Kept per road: cars / bicycles / pedestrians allowed in each direction, one-way rules, road class, the posted speed
   limit (maxspeed) and a routing speed, name, ref, destination signs on slip roads, turn:lanes per direction, and
   roundabouts. Turn restrictions (no_* / only_*) are kept per junction.
   Map data © OpenStreetMap contributors (ODbL). */
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import readline from 'node:readline';

/* ---------- Growable typed arrays ---------- */
class Grow {
  constructor(T, n = 1 << 16) { this.T = T; this.a = new T(n); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  get view() { return this.a.subarray(0, this.n); }
}

/* ---------- Road rules ---------- */
export const CLASS = { motorway: 1, motorway_link: 1, trunk: 2, trunk_link: 2, primary: 3, primary_link: 3, secondary: 4, secondary_link: 4, tertiary: 5, tertiary_link: 5,
  unclassified: 6, residential: 7, living_street: 8, service: 9, road: 7, track: 10, pedestrian: 11, footway: 12, path: 12, cycleway: 13, bridleway: 12, steps: 14, busway: 0 };
const DEFAULT_KMH = { 1: 110, 2: 85, 3: 65, 4: 55, 5: 45, 6: 40, 7: 30, 8: 10, 9: 15, 10: 12 };
const CAR = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'road', 'track']);
const NO = new Set(['no', 'private', 'agricultural', 'forestry', 'delivery', 'customers', 'emergency', 'military']);
const YES = new Set(['yes', 'designated', 'permissive', 'official', 'destination']);
/* maxspeed -> km/h (0 = unknown). Numbers, "30 mph", "50 km/h", knots, and the common country zone codes. */
const ZONES = { 'GB:nsl_single': 96, 'GB:nsl_dual': 112, 'GB:motorway': 112, 'UK:nsl_single': 96, 'UK:nsl_dual': 112, 'UK:motorway': 112, 'GB:nsl_restricted': 48,
  'DE:urban': 50, 'DE:rural': 100, 'DE:motorway': 130, 'FR:urban': 50, 'FR:rural': 80, 'FR:motorway': 130, 'IT:urban': 50, 'IT:rural': 90, 'IT:motorway': 130,
  'ES:urban': 50, 'ES:rural': 90, 'ES:motorway': 120, 'NL:urban': 50, 'NL:rural': 80, 'NL:motorway': 100, 'TR:urban': 50, 'TR:rural': 90, 'TR:motorway': 120,
  'RU:urban': 60, 'RU:rural': 90, 'RU:motorway': 110, 'IQ:urban': 60, 'IQ:rural': 100, 'CN:urban': 50, 'CN:rural': 70, 'CN:motorway': 120, walk: 6, living_street: 10 };
export function parseMaxspeed(v, cls) {
  if (!v) return 0;
  v = String(v).trim();
  if (v === 'none' || v === 'signals' || v === 'variable') return cls === 1 ? 130 : 0;
  if (ZONES[v]) return ZONES[v];
  const z = /^[A-Z]{2}:(urban|rural|motorway|trunk|nsl_single|nsl_dual)$/i.exec(v); if (z) return { urban: 50, rural: 90, motorway: 120, trunk: 100, nsl_single: 96, nsl_dual: 112 }[z[1].toLowerCase()];
  const m = /^(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh|knots)?$/i.exec(v.split(';')[0].trim()); if (!m) return 0;
  const n = +m[1], u = (m[2] || '').toLowerCase();
  const kmh = u === 'mph' ? n * 1.609344 : u === 'knots' ? n * 1.852 : n;
  return kmh > 0 && kmh < 255 ? Math.round(kmh) : 0;
}
/* One way's rules, or null when no mode may use it. flags: 1 car fwd, 2 car back, 4 bike fwd, 8 bike back, 16 foot, 32 roundabout, 64 link, 128 toll. */
export function wayRule(tag) {
  const hw = tag.highway; if (!hw || !(hw in CLASS) || tag.area === 'yes') return null;
  const cls = CLASS[hw] || 7, access = tag.access || '';
  if (['construction', 'proposed', 'abandoned', 'platform', 'raceway', 'bus_guideway'].includes(hw)) return null;
  const blocked = (v) => v != null && NO.has(v);
  let car = CAR.has(hw) && !blocked(access) && !blocked(tag.vehicle) && !blocked(tag.motor_vehicle) && !blocked(tag.motorcar) && hw !== 'track' && !(hw === 'service' && ['emergency_access'].includes(tag.service));
  if (hw === 'track' && (YES.has(tag.motorcar) || YES.has(tag.motor_vehicle))) car = true;
  let bike = !['motorway', 'motorway_link', 'steps'].includes(hw) && !blocked(tag.bicycle) && !(blocked(access) && !YES.has(tag.bicycle)) && !(['footway', 'pedestrian'].includes(hw) && !YES.has(tag.bicycle));
  if (tag.motorroad === 'yes' && !YES.has(tag.bicycle)) bike = false;
  let foot = !['motorway', 'motorway_link'].includes(hw) && !blocked(tag.foot) && !(blocked(access) && !YES.has(tag.foot)) && tag.motorroad !== 'yes';
  if (['trunk', 'trunk_link'].includes(hw) && (tag.foot === 'no' || tag.sidewalk === 'no' && tag.foot !== 'yes')) foot = false;
  if (!car && !bike && !foot) return null;
  const roundabout = tag.junction === 'roundabout' || tag.junction === 'circular';
  let ow = tag.oneway; if (ow === 'true' || ow === '1') ow = 'yes';
  const implied = roundabout || hw === 'motorway' || hw === 'motorway_link';
  const carDir = ow === 'yes' ? 1 : ow === '-1' ? -1 : ow === 'no' ? 0 : implied ? 1 : 0;
  const bikeDir = tag['oneway:bicycle'] === 'no' || /^opposite/.test(tag.cycleway || '') || /^opposite/.test(tag['cycleway:left'] || '') || /^opposite/.test(tag['cycleway:right'] || '') ? 0 : tag['oneway:bicycle'] === 'yes' ? 1 : carDir;
  let flags = 0;
  if (car) flags |= carDir === -1 ? 2 : carDir === 1 ? 1 : 3;
  if (bike) flags |= bikeDir === -1 ? 8 : bikeDir === 1 ? 4 : 12;
  if (foot) flags |= 16;
  if (roundabout) flags |= 32;
  if (/_link$/.test(hw)) flags |= 64;
  if (tag.toll === 'yes') flags |= 128;
  const limit = parseMaxspeed(tag.maxspeed, cls) || (hw === 'living_street' ? 10 : 0);
  const base = DEFAULT_KMH[cls] || 20;
  let speed = limit ? Math.min(limit * 0.9, base * 1.25) : base;
  if (/_link$/.test(hw)) speed = Math.min(speed, limit ? limit * 0.8 : 50);
  if (hw === 'service' && ['parking_aisle', 'driveway', 'drive-through'].includes(tag.service)) speed = 8;
  if (tag.surface && /unpaved|gravel|dirt|ground|grass|sand|mud/.test(tag.surface)) speed = Math.min(speed, 25);
  /* turn:lanes without :forward/:backward only has a clear direction on one-way roads. */
  const lanesF = tag['turn:lanes:forward'] || (carDir === 1 ? tag['turn:lanes'] : '');
  const lanesB = tag['turn:lanes:backward'] || (carDir === -1 ? tag['turn:lanes'] : '');
  return { cls, flags, speed: Math.max(4, Math.min(250, Math.round(speed))), limit, name: tag.name || '', ref: tag.ref || '', dest: tag.destination || tag['destination:ref'] || '', lanesF: lanesF || '', lanesB: lanesB || '' };
}

/* ---------- OPL ---------- */
const unesc = (s) => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
function tagsOf(tok) { const t = {}; if (tok.length <= 1) return t; for (const kv of tok.slice(1).split(',')) { const i = kv.indexOf('='); if (i > 0) t[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1)); } return t; }

export async function buildGraph(oplLines) {
  const nodeId = new Grow(Float64Array), nodeLon = new Grow(Int32Array), nodeLat = new Grow(Int32Array);
  const wayRefs = new Grow(Int32Array), wayStart = new Grow(Uint32Array), wayRules = [], wayIds = new Grow(Float64Array);
  const restr = [];
  let lastNode = -Infinity, sorted = true;
  const find = (id) => { const a = nodeId.a; let lo = 0, hi = nodeId.n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = a[m]; if (v < id) lo = m + 1; else if (v > id) hi = m - 1; else return m; } return -1; };
  for await (const line of oplLines) {
    const c = line.charCodeAt(0);
    if (c === 110) { // n
      let x = NaN, y = NaN; const sp = line.indexOf(' '), id = +line.slice(1, sp);
      for (const tok of line.slice(sp + 1).split(' ')) { if (tok[0] === 'x') x = +tok.slice(1); else if (tok[0] === 'y') y = +tok.slice(1); }
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (id < lastNode) sorted = false; lastNode = id;
      nodeId.push(id); nodeLon.push(Math.round(x * 1e7)); nodeLat.push(Math.round(y * 1e7));
    } else if (c === 119) { // w
      const sp = line.indexOf(' '), id = +line.slice(1, sp); let tags = {}, refs = '';
      for (const tok of line.slice(sp + 1).split(' ')) { if (tok[0] === 'T') tags = tagsOf(tok); else if (tok[0] === 'N') refs = tok.slice(1); }
      const rule = wayRule(tags); if (!rule || !refs) continue;
      if (!sorted) throw new Error('OPL nodes are not sorted by id');
      const start = wayRefs.n; let prev = -2;
      for (const r of refs.split(',')) { const k = find(+r.slice(1).split('x')[0]); if (k >= 0 && k !== prev) { wayRefs.push(k); prev = k; } }
      if (wayRefs.n - start < 2) { wayRefs.n = start; continue; }
      wayStart.push(start); wayRules.push(rule); wayIds.push(id);
    } else if (c === 114) { // r
      let tags = {}, mem = '';
      for (const tok of line.slice(line.indexOf(' ') + 1).split(' ')) { if (tok[0] === 'T') tags = tagsOf(tok); else if (tok[0] === 'M') mem = tok.slice(1); }
      const kind = tags['restriction:motorcar'] || tags.restriction; if (tags.type !== 'restriction' || !kind || !/^(no|only)_/.test(kind) || tags.except && /motorcar/.test(tags.except)) continue;
      let from = null, via = null, to = null, bad = false;
      for (const m of mem.split(',')) { const at = m.indexOf('@'), role = m.slice(at + 1), ref = m.slice(0, at); if (role === 'from') { if (from || ref[0] !== 'w') bad = true; from = +ref.slice(1); } else if (role === 'to') { if (to || ref[0] !== 'w') bad = true; to = +ref.slice(1); } else if (role === 'via') { if (via || ref[0] !== 'n') bad = true; via = +ref.slice(1); } }
      if (!bad && from && via && to) restr.push({ from, via, to, only: kind.startsWith('only_') });
    }
  }
  wayStart.push(wayRefs.n);
  const N0 = nodeId.n, refs = wayRefs.view, starts = wayStart.view, W = wayRules.length;
  /* Junctions: shared nodes, way ends and restriction via nodes. */
  const use = new Uint8Array(N0);
  for (let w = 0; w < W; w++) { for (let i = starts[w]; i < starts[w + 1]; i++) if (use[refs[i]] < 3) use[refs[i]]++; use[refs[starts[w]]] = 3; use[refs[starts[w + 1] - 1]] = 3; }
  for (const r of restr) { const k = find(r.via); if (k >= 0) use[k] = 3; }
  const junction = new Int32Array(N0).fill(-1); let N = 0;
  for (let i = 0; i < N0; i++) if (use[i] >= 2) junction[i] = N++;
  /* Junctions are numbered in 0.01° cells (sorted), so the phone finds the nearest roads from a small cell table
     instead of building a spatial index, and nearby junctions sit together in memory and in storage. */
  const cellOf = (x, y) => Math.floor((x / 1e7 + 180) / 0.01) * 18000 + Math.floor((y / 1e7 + 90) / 0.01);
  const M = 33554432; let minKey = Infinity, maxKey = -Infinity;
  for (let i = 0; i < N0; i++) if (junction[i] >= 0) { const k = cellOf(nodeLon.a[i], nodeLat.a[i]); if (k < minKey) minKey = k; if (k > maxKey) maxKey = k; }
  if (N >= M || (maxKey - minKey + 1) * M > Number.MAX_SAFE_INTEGER) throw new Error('Region too large for one road graph: build it as smaller regions');
  const packed = new Float64Array(N); { let j = 0; for (let i = 0; i < N0; i++) if (junction[i] >= 0) packed[j++] = (cellOf(nodeLon.a[i], nodeLat.a[i]) - minKey) * M + junction[i]; }
  packed.sort();
  const rank = new Int32Array(N), lon = new Int32Array(N), lat = new Int32Array(N), cellKeys = new Grow(Uint32Array), cellStart = new Grow(Uint32Array);
  for (let r = 0; r < N; r++) { const kr = Math.floor(packed[r] / M), old = packed[r] - kr * M, key = kr + minKey; rank[old] = r; if (!cellKeys.n || cellKeys.a[cellKeys.n - 1] !== key) { cellKeys.push(key); cellStart.push(r); } }
  cellStart.push(N);
  for (let i = 0; i < N0; i++) if (junction[i] >= 0) { const r = rank[junction[i]]; junction[i] = r; lon[r] = nodeLon.a[i]; lat[r] = nodeLat.a[i]; }
  /* Strings. */
  const strings = [''], strIdx = new Map([['', 0]]); const sid = (s) => { if (!s) return 0; let i = strIdx.get(s); if (i == null) { i = strings.length; strings.push(s); strIdx.set(s, i); } return i; };
  /* Edges between consecutive junctions of each way. */
  const eA = new Grow(Uint32Array), eB = new Grow(Uint32Array), eLen = new Grow(Float32Array), eFlags = new Grow(Uint16Array), eCls = new Grow(Uint8Array), eSpeed = new Grow(Uint8Array), eLimit = new Grow(Uint8Array);
  const eName = new Grow(Uint32Array), eRef = new Grow(Uint32Array), eDest = new Grow(Uint32Array), eLanesF = new Grow(Uint32Array), eLanesB = new Grow(Uint32Array), eGeom = new Grow(Uint32Array), geom = new Grow(Int32Array);
  const wayEdges = new Map(); // way id -> [edge ids]
  const R = 6371008.8, D2R = Math.PI / 180;
  const dist = (i, j) => { const la1 = nodeLat.a[i] / 1e7 * D2R, la2 = nodeLat.a[j] / 1e7 * D2R, dl = (nodeLon.a[j] - nodeLon.a[i]) / 1e7 * D2R; const s = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))); };
  for (let w = 0; w < W; w++) {
    const r = wayRules[w], name = sid(r.name), ref = sid(r.ref), dest = sid(r.dest), lf = sid(r.lanesF), lb = sid(r.lanesB), ids = [];
    let s = starts[w];
    for (let i = s + 1; i < starts[w + 1]; i++) {
      if (junction[refs[i]] < 0 && i < starts[w + 1] - 1) continue;
      let len = 0; eGeom.push(geom.n / 2);
      for (let k = s; k <= i; k++) { geom.push(nodeLon.a[refs[k]]); geom.push(nodeLat.a[refs[k]]); if (k > s) len += dist(refs[k - 1], refs[k]); }
      ids.push(eA.n);
      eA.push(junction[refs[s]]); eB.push(junction[refs[i]]); eLen.push(len); eFlags.push(r.flags); eCls.push(r.cls); eSpeed.push(r.speed); eLimit.push(r.limit);
      eName.push(name); eRef.push(ref); eDest.push(dest); eLanesF.push(lf); eLanesB.push(lb);
      s = i;
    }
    wayEdges.set(wayIds.a[w], ids);
  }
  eGeom.push(geom.n / 2);
  const E = eA.n;
  /* Arcs (CSR): a->b when any mode may go forward, b->a when any may go back. Bit 31 of arcEdge = against the geometry. */
  const deg = new Uint32Array(N + 1);
  for (let e = 0; e < E; e++) { const f = eFlags.a[e]; if (f & (1 | 4 | 16)) deg[eA.a[e]]++; if (f & (2 | 8 | 16)) deg[eB.a[e]]++; }
  const firstOut = new Uint32Array(N + 1); for (let i = 0; i < N; i++) firstOut[i + 1] = firstOut[i] + deg[i];
  const A = firstOut[N], arcTo = new Uint32Array(A), arcEdge = new Uint32Array(A), fill = firstOut.slice(0, N);
  for (let e = 0; e < E; e++) {
    const f = eFlags.a[e], a = eA.a[e], b = eB.a[e];
    if (f & (1 | 4 | 16)) { const k = fill[a]++; arcTo[k] = b; arcEdge[k] = e; }
    if (f & (2 | 8 | 16)) { const k = fill[b]++; arcTo[k] = a; arcEdge[k] = (e | 0x80000000) >>> 0; }
  }
  /* Turn restrictions -> (via junction, from edge, to edge), sorted by via. */
  const rs = [];
  for (const r of restr) {
    const vk = find(r.via); if (vk < 0 || junction[vk] < 0) continue; const via = junction[vk];
    const touching = (wid) => (wayEdges.get(wid) || []).filter((e) => eA.a[e] === via || eB.a[e] === via);
    const fe = touching(r.from), te = touching(r.to); if (fe.length !== 1 || te.length !== 1) continue;
    rs.push([via, fe[0], te[0], r.only ? 1 : 0]);
  }
  rs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let maxSpeed = 0; for (let e = 0; e < E; e++) if ((eFlags.a[e] & 3) && eSpeed.a[e] > maxSpeed) maxSpeed = eSpeed.a[e];
  let w = 180e7, s = 90e7, ea = -180e7, n = -90e7; for (let i = 0; i < N; i++) { if (lon[i] < w) w = lon[i]; if (lon[i] > ea) ea = lon[i]; if (lat[i] < s) s = lat[i]; if (lat[i] > n) n = lat[i]; }
  const enc = new TextEncoder(), strBytes = strings.map((x) => enc.encode(x)), strOff = new Uint32Array(strings.length + 1);
  for (let i = 0; i < strings.length; i++) strOff[i + 1] = strOff[i] + strBytes[i].length;
  const strData = new Uint8Array(strOff[strings.length]); strBytes.forEach((b, i) => strData.set(b, strOff[i]));
  const sections = {
    nodeLon: lon, nodeLat: lat, cellKeys: cellKeys.view, cellStart: cellStart.view, firstOut, arcTo, arcEdge, edgeLen: eLen.view, edgeFlags: eFlags.view, edgeCls: eCls.view, edgeSpeed: eSpeed.view, edgeLimit: eLimit.view,
    edgeName: eName.view, edgeRef: eRef.view, edgeDest: eDest.view, edgeLanesF: eLanesF.view, edgeLanesB: eLanesB.view, edgeGeom: eGeom.view, strOff,
    restrVia: Uint32Array.from(rs, (r) => r[0]), restrFrom: Uint32Array.from(rs, (r) => r[1]), restrTo: Uint32Array.from(rs, (r) => r[2]), restrOnly: Uint8Array.from(rs, (r) => r[3]),
    geom: geom.view, strData
  };
  const stats = { nodes: N, arcs: A, edges: E, restrictions: rs.length, restrictionsInData: restr.length, points: geom.n / 2, names: strings.length, ways: W, maxSpeed, bbox: [w / 1e7, s / 1e7, ea / 1e7, n / 1e7] };
  return { sections, stats };
}

/* File: u32 header length, JSON header, then each section 8-byte aligned. Lazily read sections are listed in "lazy". */
const TYPES = { Int32Array: 'i32', Uint32Array: 'u32', Float32Array: 'f32', Uint16Array: 'u16', Uint8Array: 'u8' };
export function serialize({ sections, stats }) {
  /* Lazy sections stay in storage and are read for the roads on the chosen route only (names, lanes, signs, shapes). */
  const order = Object.keys(sections), header = { format: 'aiva-route', version: 2, ...stats, lazy: ['edgeName', 'edgeRef', 'edgeDest', 'edgeLanesF', 'edgeLanesB', 'edgeGeom', 'strOff', 'geom', 'strData'], sections: {} };
  let json, off;
  for (let pass = 0; pass < 2; pass++) {
    json = new TextEncoder().encode(JSON.stringify(header)); off = Math.ceil((4 + json.length + 64) / 8) * 8;
    for (const k of order) { const a = sections[k]; header.sections[k] = [off, a.length, TYPES[a.constructor.name]]; off = Math.ceil((off + a.byteLength) / 8) * 8; }
  }
  json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(off); new DataView(out.buffer).setUint32(0, json.length, true); out.set(json, 4);
  for (const k of order) { const a = sections[k]; out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), header.sections[k][0]); }
  return out;
}

export async function* oplFile(file) { const rl = readline.createInterface({ input: createReadStream(file, { highWaterMark: 1 << 22 }), crlfDelay: Infinity }); for await (const l of rl) yield l; }

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith('--') ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
  const t0 = Date.now(), g = await buildGraph(oplFile(a.in)), bin = serialize(g);
  const fh = await open(a.out, 'w'); await fh.write(bin); await fh.close();
  console.log(`route graph: ${g.stats.nodes} junctions, ${g.stats.edges} road sections, ${g.stats.arcs} directed links, ${g.stats.restrictions}/${g.stats.restrictionsInData} turn restrictions, ${g.stats.points} shape points, ${(bin.length / 1048576).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
