/* Aiva Maps offline public transport: GTFS -> pack timetable -> journeys (with a change and a walk between stops),
   departure boards, service days (weekdays, a removed date), pick-up/drop-off rules and dates outside the timetable. */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildTransit, serializeTransit, csvRow } from '../scripts/map-transit-pack.mjs';
await import('../public/aiva-maps-transit.js');
const TR = globalThis.AivaMapsTransit;

assert.deepEqual(csvRow('a,"b, c",,"d ""q"""'), ['a', 'b, c', '', 'd "q"']);
const dir = await mkdtemp(path.join(tmpdir(), 'aiva-gtfs-'));
import { writeGtfs } from './gtfs-fixture.mjs';
await writeGtfs(dir);
try {
  const built = await buildTransit(dir, { bbox: [0, 51, 1, 52], days: 35, start: new Date('2026-12-01T00:00:00Z') });
  assert.equal(built.stats.stops, 5, 'stops outside the pack area are dropped'); assert.equal(built.stats.trips, 5); assert.equal(built.stats.start, '20261201');
  const bin = serializeTransit(built, { source: 'test GTFS', licence: 'OGL v3' });
  const T = await TR.open(async (o, l) => bin.subarray(o, o + l));
  assert.equal(T.stops, 5); assert.equal(T.patterns, 2);
  const at = (d, hh, mm) => new Date(2026, 11, d, hh, mm);
  /* Tuesday 1 Dec, 07:55 near Grays: bus 100 at 08:00 to Lakeside, walk to the rail halt, train 08:40 to Basildon. */
  const r = T.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, at(1, 7, 55));
  assert.equal(r.journeys.length, 1, 'only a journey with one change exists'); const j = r.journeys[0];
  assert.equal(j.changes, 1); assert.equal(j.arriveText.slice(0, 5), '09:0' + j.arriveText[4]); assert.ok(j.arrive >= 9 * 60 && j.arrive <= 9 * 60 + 3);
  const rides = j.legs.filter((l) => l.type === 'ride');
  assert.deepEqual(rides.map((l) => [l.line, l.mode, l.operator, l.depText, l.from.name, l.to.name]), [['100', 'bus', 'First Essex', '08:00', 'Grays Station', 'Lakeside Bus Station'], ['Lakeside - Basildon', 'train', 'Greater Anglia', '08:40', 'Lakeside, Rail Halt', 'Basildon']]);
  assert.ok(j.legs.some((l) => l.type === 'walk' && l.from.name === 'Lakeside Bus Station' && l.to.name === 'Lakeside, Rail Halt'), 'walk between the two stops');
  assert.equal(rides[0].path.length, 3, 'ride geometry through its stops');
  assert.equal(r.licence, 'OGL v3'); assert.ok(r.offline);
  /* Missed the 08:00 bus: 08:30 bus, then the 09:10 train. */
  const late = T.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, at(1, 8, 5)).journeys[0];
  assert.equal(late.legs.find((l) => l.type === 'ride').depText, '08:30'); assert.equal(late.legs.filter((l) => l.type === 'ride').at(-1).arrText, '09:30'); assert.equal(late.arriveText, '09:31', 'plus the walk from the station');
  /* Christmas Day: weekday service removed, the Sunday train added; no bus, so no journey from Grays. */
  assert.equal(T.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, at(25, 7, 0)).journeys.length, 0);
  const xmas = T.journeys({ lat: 51.4886, lon: 0.2841 }, { lat: 51.5682, lon: 0.4572 }, at(25, 7, 0)).journeys[0];
  assert.equal(xmas.legs.find((l) => l.type === 'ride').depText, '10:00', 'special Sunday-service train on 25 Dec');
  /* Departure board. */
  const d = T.departures({ lat: 51.4761, lon: 0.3221 }, at(1, 8, 10));
  assert.equal(d.stops[0].name, 'Grays Station'); assert.deepEqual(d.stops[0].departures.map((x) => [x.line, x.depText, x.headsign, x.inMin]), [['100', '08:30', 'Lakeside', 20]]);
  assert.equal(T.departures({ lat: 51.4886, lon: 0.2841 }, at(1, 8, 0)).stops.find((s) => s.name === 'Lakeside Bus Station').departures.length, 0, 'last stop of a route shows no departures');
  /* Outside the timetable window, and no stops nearby. */
  assert.throws(() => T.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, new Date(2027, 5, 1, 8, 0)), /does not cover this date/);
  assert.throws(() => T.journeys({ lat: 52.9, lon: 0.9 }, { lat: 51.5682, lon: 0.4572 }, at(1, 8, 0)), /No public transport stops/);
} finally { await rm(dir, { recursive: true, force: true }); }
console.log('map transit tests passed');
/* Two feeds merged (ids kept apart): everything doubles, journeys still work. */
{
  const { mkdtemp, rm, mkdir } = await import('node:fs/promises');
  const base = await mkdtemp(path.join(tmpdir(), 'aiva-gtfs2-')); await mkdir(path.join(base, 'a')); await mkdir(path.join(base, 'b'));
  await writeGtfs(path.join(base, 'a')); await writeGtfs(path.join(base, 'b'));
  const two = await buildTransit(`${path.join(base, 'a')},${path.join(base, 'b')}`, { bbox: [0, 51, 1, 52], days: 35, start: new Date('2026-12-01T00:00:00Z') });
  assert.equal(two.stats.stops, 10); assert.equal(two.stats.trips, 10); assert.equal(two.stats.routes, 4);
  const T2 = await TR.open(async (o, l) => serializeTransit(two).subarray(o, o + l));
  assert.equal(T2.journeys({ lat: 51.4762, lon: 0.3225 }, { lat: 51.5682, lon: 0.4572 }, new Date(2026, 11, 1, 7, 55)).journeys[0].changes, 1);
  await rm(base, { recursive: true, force: true });
  console.log('merged feeds checks passed');
}
