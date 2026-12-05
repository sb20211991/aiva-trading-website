/* Aiva Maps offline road graph and router: OSM rules (access, one-way, speed limits, lanes, destinations), the graph
   builder and file format, and routing on known networks: one-way streets, a turn restriction, a roundabout exit count,
   lane guidance, speed limits, a 120 km motorway trip (long-distance search with minor roads pruned in the middle,
   checked against a full search) and walking/cycling rules. */
import assert from 'node:assert/strict';
import { buildGraph, serialize, wayRule, parseMaxspeed } from '../scripts/map-route-graph.mjs';
await import('../public/aiva-maps-router.js');
const RT = globalThis.AivaMapsRouter;

/* ---------- OSM rules ---------- */
assert.equal(parseMaxspeed('30 mph'), 48); assert.equal(parseMaxspeed('50'), 50); assert.equal(parseMaxspeed('GB:nsl_single'), 96); assert.equal(parseMaxspeed('GB:motorway'), 112);
assert.equal(parseMaxspeed('none', 1), 130); assert.equal(parseMaxspeed('RU:urban'), 60); assert.equal(parseMaxspeed('fast'), 0); assert.equal(parseMaxspeed('20 knots'), 37);
assert.equal(wayRule({ highway: 'motorway' }).flags & 31, 1, 'motorway: cars only, one-way by default');
assert.equal(wayRule({ highway: 'residential', oneway: 'yes', 'oneway:bicycle': 'no' }).flags & 31, 1 | 12 | 16, 'contraflow cycling, walking both ways');
assert.equal(wayRule({ highway: 'footway' }).flags & 31, 16); assert.equal(wayRule({ highway: 'footway', bicycle: 'yes' }).flags & 31, 12 | 16);
assert.equal(wayRule({ highway: 'service', access: 'private' }), null); assert.equal(wayRule({ highway: 'proposed' }), null); assert.equal(wayRule({ building: 'yes' }), null);
assert.equal(wayRule({ highway: 'primary', oneway: '-1' }).flags & 3, 2);
assert.equal(wayRule({ highway: 'primary', junction: 'roundabout' }).flags & (1 | 32), 33);
assert.equal(wayRule({ highway: 'primary', maxspeed: '40 mph' }).limit, 64);
assert.equal(wayRule({ highway: 'trunk', oneway: 'yes', 'turn:lanes': 'left|through' }).lanesF, 'left|through');
assert.equal(wayRule({ highway: 'primary', 'turn:lanes': 'left|through' }).lanesF, '', 'two-way road: plain turn:lanes has no clear direction');

import { oplLines, g, LON0, LAT0, DX, DY, RC, ML, step, ST } from './route-fixture.mjs';
const built = await buildGraph(oplLines());
assert.equal(built.stats.restrictions, 1, 'the no-left-turn is kept; the except=motorcar one is ignored');
const bin = serialize(built);
const read = async (o, l) => bin.subarray(o, o + l);
const G = await RT.open(read);
assert.equal(G.nodes, built.stats.nodes); assert.ok(G.memoryBytes > 0);
const P = (lon, lat) => ({ lon, lat }), at = (r, c, dx = 0, dy = 0) => P(LON0 + c * DX + dx, LAT0 + r * DY + dy);
const km = (r) => r.distance / 1000;

/* One-way: Col 1 northbound only. Cars going south avoid it; walkers use it. */
{
  const down = await G.route(at(3.5, 1), at(0.5, 1), 'car'), walk = await G.route(at(3.5, 1), at(0.5, 1), 'foot');
  assert.ok(down.distance > walk.distance + 200, `car detours around the one-way street (${down.distance} vs ${walk.distance} m)`);
  assert.ok(Math.abs(walk.distance - 3 * 145) < 30, 'walking goes straight down Col 1');
  const up = await G.route(at(0.5, 1), at(3.5, 1), 'car'); assert.ok(Math.abs(up.distance - 3 * 145) < 30, 'cars may go north on Col 1');
}
/* Turn restriction: no left from eastbound High Street into Col 3 North. */
{
  const r = await G.route(at(2, 2.5), at(3.5, 3), 'car');
  const turnedLeftAtCol3 = r.steps.some((s) => s.type !== 'depart' && Math.abs(s.location[0] - (LON0 + 3 * DX)) < 1e-6 && Math.abs(s.location[1] - (LAT0 + 2 * DY)) < 1e-6 && /left/.test(s.modifier));
  assert.ok(!turnedLeftAtCol3, 'the banned left turn is not taken');
  const walk = await G.route(at(2, 2.5), at(3.5, 3), 'foot');
  assert.ok(r.distance > walk.distance + 100, `car takes a longer legal way (${r.distance} m) than a walker (${walk.distance} m)`);
  const w = r.steps.find((s) => s.lanes); assert.ok(!w || w.lanes.length === 3);
}
/* Lanes and speed limits on High Street. */
{
  const r = await G.route(at(2, 0.2), at(2.6, 2), 'car'); // east on High Street, then left up Col 2
  const left = r.steps.find((s) => s.type === 'turn' && s.modifier === 'left');
  assert.ok(left, 'left turn into Col 2 Road: ' + JSON.stringify(r.steps.map((s) => [s.type, s.modifier, s.name])));
  assert.equal(left.name, 'Col 2 Road');
  assert.deepEqual(left.lanes, [{ indications: ['left'], valid: true }, { indications: ['straight'], valid: false }, { indications: ['straight', 'right'], valid: false }], 'lane guidance from turn:lanes');
  assert.deepEqual(r.limits.map((l) => l.kmh), [48, 32], 'posted limits along the route: 30 mph then 20 mph');
  assert.equal(r.steps[0].type, 'depart'); assert.equal(r.steps[0].name, 'High Street'); assert.equal(r.steps.at(-1).type, 'arrive');
}
/* Roundabout: west arm to east arm is the 2nd exit (north is the 1st). */
{
  const r = await G.route(P(RC[0] - 0.0025, RC[1]), P(RC[0] + 0.0025, RC[1]), 'car');
  const ra = r.steps.find((s) => s.type === 'roundabout');
  assert.ok(ra, JSON.stringify(r.steps.map((s) => s.type))); assert.equal(ra.exit, 2); assert.equal(ra.name, 'East Arm');
  const s = await G.route(P(RC[0] - 0.0025, RC[1]), P(RC[0], RC[1] - 0.0015), 'car');
  assert.equal(s.steps.find((x) => x.type === 'roundabout').exit, 3, 'south arm is the 3rd exit clockwise');
}
/* Long distance: 120 km by motorway, pruned search equals the full search, with slip-road steps. */
{
  const from = P(0.002, ML + 0.03), to = P(24 * step - 0.002, ML + 0.03);
  const r = await G.route(from, to, 'car'), full = await G.route(from, to, 'car', { prune: false });
  assert.ok(km(r) > 115 && km(r) < 130, `long route ${km(r)} km`);
  assert.equal(r.duration, full.duration, 'pruning minor roads mid-trip gives the same answer here');
  assert.ok(r.stats.pruned); assert.ok(r.duration < 120 * 60 * 0.9, `motorway speed used (${Math.round(r.duration / 60)} min)`);
  const types = r.steps.map((s) => s.type);
  assert.ok(types.includes('on ramp') && types.includes('merge') && types.includes('off ramp'), types.join(',')); assert.equal(r.steps.find((s) => s.type === 'off ramp').destinations, 'Dover');
  assert.ok(r.limits.some((l) => l.kmh === 113), 'motorway limit 70 mph');
  const bike = await G.route(from, to, 'bike'); assert.ok(bike.coords.every(([, y]) => y > ML + 0.005), 'cycles never use the motorway');
}
/* A destination inside a station forecourt of footpaths: cars are taken to the nearest road, walkers inside. */
{
  const car = await G.route(P(ST[0] - 0.005, ST[1] - 0.0027), P(ST[0], ST[1]), 'car');
  assert.ok(car.coords.at(-1)[1] < ST[1] - 0.002, 'car route ends on Station Approach');
  const walk = await G.route(P(ST[0] - 0.005, ST[1] - 0.0027), P(ST[0], ST[1]), 'foot');
  assert.ok(Math.abs(walk.coords.at(-1)[1] - ST[1]) < 0.0003, 'walking route ends in the forecourt');
}
/* Errors and reuse. */
{
  await assert.rejects(G.route(P(10, 10), at(1, 1), 'car'), /No road found near the start/);
  await assert.rejects(G.route(at(1, 1), P(RC[0] + 0.0025, RC[1]), 'car'), /No route found/, 'separate networks');
  const a = await G.route(at(0, 0.5), at(4, 3.5), 'car'), b = await G.route(at(0, 0.5), at(4, 3.5), 'car');
  assert.equal(a.distance, b.distance, 'repeat searches give the same answer (state is reset)');
  assert.ok(a.coords.length > 3 && a.offline && a.graph);
}
console.log('map router tests passed');
