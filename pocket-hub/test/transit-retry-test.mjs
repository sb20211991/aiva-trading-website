// Transitous (MOTIS) journey planner: one quick retry on a transient failure, never on a real answer.
import assert from 'node:assert/strict';
import { planWithRetry, transientError } from '../functions/_lib/motis.js';

const ok = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const noWait = async () => {};
let calls = 0;

// Timeout / dropped connection, then success: the journey still arrives.
calls = 0;
let d = await planWithRetry('https://api.transitous.org/api/v1/plan?x', async () => { if (calls++ === 0) throw new DOMException('timed out', 'TimeoutError'); return ok({ itineraries: [1] }); }, noWait);
assert.deepEqual([calls, d.itineraries.length], [2, 1]);

// 503 then success.
calls = 0;
d = await planWithRetry('u', async () => (calls++ === 0 ? new Response('', { status: 503 }) : ok({ itineraries: [] })), noWait);
assert.equal(calls, 2);

// A real 4xx answer is not retried, and two failures in a row are still reported.
calls = 0;
await assert.rejects(planWithRetry('u', async () => { calls++; return new Response('', { status: 400 }); }, noWait), (e) => e.status === 400);
assert.equal(calls, 1);
calls = 0;
await assert.rejects(planWithRetry('u', async () => { calls++; throw new TypeError('network'); }, noWait));
assert.equal(calls, 2);
assert.equal(transientError({ status: 429 }), true); assert.equal(transientError({ status: 404 }), false); assert.equal(transientError(new Error('x')), true);
{
  /* Every mode Aiva asks the planner for must come back as the group it was asked for. LONG_DISTANCE once fell through
     to "bus", so train searches threw away direct intercity trains (London to Manchester showed no journeys). */
  const { GROUPS, kindOf } = await import('../functions/_lib/motis.js');
  const { modeOf: boardMode } = await import('../functions/_lib/transitous.js');
  const { modeOf: railMode, planRail } = await import('../functions/_lib/rail.js');
  for (const [group, modes] of Object.entries(GROUPS)) for (const m of modes) {
    assert.equal(kindOf(m), group, `planner ${m}`); assert.equal(boardMode(m), group, `stop board ${m}`); assert.equal(railMode(m), group, `station board ${m}`);
  }
  const at = '2027-01-06T09:12:00Z', to = '2027-01-06T11:20:00Z';
  const leg = { mode: 'LONG_DISTANCE', duration: 7680, routeShortName: 'Avanti', agencyName: 'Avanti West Coast', startTime: at, endTime: to,
    from: { name: 'London Euston', lat: 51.528, lon: -0.134, departure: at }, to: { name: 'Manchester Piccadilly', lat: 53.477, lon: -2.231, arrival: to } };
  const found = await planRail({ from: { lat: 51.528, lon: -0.134 }, to: { lat: 53.477, lon: -2.231 }, mode: 'train', time: at,
    fetcher: async () => new Response(JSON.stringify({ itineraries: [{ startTime: at, endTime: to, duration: 7680, transfers: 0, legs: [leg] }] })) });
  assert.equal(found.length, 1); assert.equal(found[0].legs[0].kind, 'train');
}
console.log('transit-retry-test: all passed');

// A rate limit waits as long as the service asks (within reason), and at least 1.5 s; other blips retry quickly.
{
  const waits = [], wait = async (ms) => { waits.push(ms); };
  const limited = (after) => { let n = 0; return async () => (n++ === 0 ? new Response('', { status: 429, headers: after ? { 'Retry-After': after } : {} }) : ok({ itineraries: [] })); };
  await planWithRetry('u', limited('3'), wait); await planWithRetry('u', limited(''), wait); await planWithRetry('u', limited('600'), wait);
  assert.ok(waits[0] >= 3000 && waits[0] < 3700, 'Retry-After honoured'); assert.ok(waits[1] >= 1500 && waits[1] < 2200); assert.ok(waits[2] <= 5700, 'never waits minutes');
}
// Plans are shared through the edge cache, and a timetable plan still answers while Transitous is rate limited.
{
  const { cachedPlan } = await import('../functions/_lib/motis.js');
  const store = new Map(), cache = { match: async (r) => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } };
  const now = Date.parse('2026-12-25T10:00:00Z'), later = now + 48 * 3600e3, soon = now + 600e3;
  let made = 0;
  const good = async () => ({ itineraries: [++made] }), limited = async () => { throw Object.assign(new Error('HTTP 429'), { status: 429 }); };
  await cachedPlan('a', later, good, { cache, now });
  assert.deepEqual((await cachedPlan('a', later, good, { cache, now: now + 300e3 })).itineraries, [1], 'reused within 10 minutes');
  assert.deepEqual((await cachedPlan('a', later, limited, { cache, now: now + 3600e3 })).itineraries, [1], 'kept timetable answers during a rate limit');
  assert.deepEqual((await cachedPlan('a', later, good, { cache, now: now + 3600e3 })).itineraries, [2], 'refreshed when the service answers');
  await assert.rejects(cachedPlan('a', later, async () => { throw Object.assign(new Error('HTTP 400'), { status: 400 }); }, { cache, now: now + 9000e3 }), (e) => e.status === 400);
  await assert.rejects(cachedPlan('a', later, limited, { cache, now: now + 12 * 3600e3 }), (e) => e.status === 429, 'nothing older than 6 hours');
  await cachedPlan('b', soon, good, { cache, now });
  await assert.rejects(cachedPlan('b', soon, limited, { cache, now: now + 60e3 }), (e) => e.status === 429, 'live departures are never served late');
}
console.log('transit-retry-test: rate limits and shared plans passed');
