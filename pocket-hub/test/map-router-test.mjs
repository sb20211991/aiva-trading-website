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

/* ---------- A test map in OSM OPL, as osmium writes it ---------- */
const esc = (s) => String(s).replace(/[^A-Za-z0-9_:.\-;|]/gu, (c) => `%${c.codePointAt(0).toString(16)}%`);
const lines = [], nodes = new Map();
const N = (id, lon, lat) => { nodes.set(id, [lon, lat]); };
const W = (id, tags, ids) => lines.push(`w${id} T${Object.entries(tags).map(([k, v]) => `${esc(k)}=${esc(v)}`).join(',')} N${ids.map((n) => 'n' + n).join(',')}`);
/* Town grid 5x5 near Thurrock, ~140 m blocks. id = 100 + 10*row + col (row 0 = south). */
const g = (r, c) => 100 + 10 * r + c, LON0 = 0.30, LAT0 = 51.46, DX = 0.002, DY = 0.0013;
for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) N(g(r, c), LON0 + c * DX, LAT0 + r * DY);
for (const r of [0, 1, 3, 4]) W(1000 + r, { highway: 'residential', name: `Row ${r} Street` }, [0, 1, 2, 3, 4].map((c) => g(r, c)));
W(1020, { highway: 'primary', name: 'High Street', maxspeed: '30 mph', oneway: 'no', 'turn:lanes:forward': 'left|through|through;right' }, [0, 1, 2, 3].map((c) => g(2, c)));
W(1021, { highway: 'primary', name: 'High Street', maxspeed: '30 mph' }, [g(2, 3), g(2, 4)]);
for (const c of [0, 2, 4]) W(1100 + c, { highway: 'residential', name: `Col ${c} Road`, maxspeed: '20 mph' }, [0, 1, 2, 3, 4].map((r) => g(r, c)));
W(1101, { highway: 'residential', name: 'Col 1 Road', oneway: 'yes' }, [0, 1, 2, 3, 4].map((r) => g(r, 1))); // northbound only
W(1103, { highway: 'residential', name: 'Col 3 Road' }, [0, 1, 2].map((r) => g(r, 3)));
W(1113, { highway: 'residential', name: 'Col 3 North' }, [2, 3, 4].map((r) => g(r, 3)));
/* Roundabout (clockwise, as in the UK): west, north, east, south, with four arms. */
const RC = [0.35, 51.47], RR = 0.0004;
N(201, RC[0] - RR, RC[1]); N(202, RC[0], RC[1] + RR * 0.65); N(203, RC[0] + RR, RC[1]); N(204, RC[0], RC[1] - RR * 0.65);
N(211, RC[0] - 0.003, RC[1]); N(212, RC[0], RC[1] + 0.002); N(213, RC[0] + 0.003, RC[1]); N(214, RC[0], RC[1] - 0.002);
W(2000, { highway: 'primary', junction: 'roundabout' }, [201, 202, 203, 204, 201]);
W(2001, { highway: 'primary', name: 'West Arm' }, [211, 201]); W(2002, { highway: 'primary', name: 'North Arm' }, [202, 212]);
W(2003, { highway: 'primary', name: 'East Arm' }, [203, 213]); W(2004, { highway: 'primary', name: 'South Arm' }, [204, 214]);
/* 120 km motorway (A-road alongside), joined by slip roads at both ends. */
const ML = 51.0, step = 0.0715; // ~5 km
for (let i = 0; i <= 24; i++) { N(3000 + i, 0 + i * step, ML); N(3100 + i, 0 + i * step, ML + 0.03); }
W(3200, { highway: 'motorway', ref: 'M99', maxspeed: '70 mph' }, Array.from({ length: 25 }, (_, i) => 3000 + i));
W(3201, { highway: 'unclassified', name: 'Old Road' }, Array.from({ length: 25 }, (_, i) => 3100 + i));
N(3300, 0.01, ML + 0.01); N(3301, 24 * step - 0.01, ML + 0.01);
W(3202, { highway: 'motorway_link' }, [3100, 3300, 3001]);
W(3203, { highway: 'motorway_link', destination: 'Dover' }, [3023, 3301, 3124]);
W(3204, { highway: 'unclassified', name: 'Back Lane' }, [3101, 3001]); // a second, minor way onto the motorway area (two-way)
const rel = [`r9001 Ttype=restriction,restriction=no_left_turn Mw1020@from,n${g(2, 3)}@via,w1113@to`, 'r9002 Ttype=restriction,restriction=no_u_turn,except=motorcar Mw1,n1@via,w2@to'];
const opl = [...[...nodes].sort((a, b) => a[0] - b[0]).map(([id, [x, y]]) => `n${id} T x${x.toFixed(7)} y${y.toFixed(7)}`), ...lines, ...rel];
async function* gen(ls) { for (const l of ls) yield l; }

const built = await buildGraph(gen(opl));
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
/* Errors and reuse. */
{
  await assert.rejects(G.route(P(10, 10), at(1, 1), 'car'), /No road found near the start/);
  await assert.rejects(G.route(at(1, 1), P(RC[0] + 0.0025, RC[1]), 'car'), /No route found/, 'separate networks');
  const a = await G.route(at(0, 0.5), at(4, 3.5), 'car'), b = await G.route(at(0, 0.5), at(4, 3.5), 'car');
  assert.equal(a.distance, b.distance, 'repeat searches give the same answer (state is reset)');
  assert.ok(a.coords.length > 3 && a.offline && a.graph);
}
console.log('map router tests passed');
