/* Aiva Tram / Aiva Metro: an empty search says whether there is no network, or a network without open timetables;
   metro is a search mode of its own. Overpass and Transitous are mocked. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { networkCoverage, coverageNote } = await import('../functions/_lib/rail.js');
const { onRequestGet: railSearch } = await import('../functions/api/rail/search.js');
let q;
const counts = (...n) => async (url, init) => { q = init?.body ? new URLSearchParams(init.body).get('data') : ''; return new Response(JSON.stringify({ elements: n.map((t) => ({ type: 'count', tags: { total: String(t) } })) })); };
const net = await networkCoverage({ lat: 52.37, lon: 4.89 }, { lat: 52.31, lon: 4.76 }, { fetcher: counts(12, 0, 3, 2) });
assert.deepEqual(net, { tram: { from: true, to: false }, metro: { from: true, to: true } });
assert.match(q, /\);\)->\.s0;\.s0 out count;/, 'each set is closed before it is named'); assert.doesNotMatch(q, /\bway\b|nwr/, 'points only: track ways time out');
assert.match(q, /railway=tram_stop/); assert.match(q, /station=subway/); assert.equal((q.match(/out count;/g) || []).length, 4);
assert.equal(await networkCoverage({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, { fetcher: async () => { throw new Error('down'); } }), null);
assert.equal(await networkCoverage({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, { fetcher: counts(1, 2) }), null, 'a partial answer is not trusted');
{ // A day's cache per place pair: answers are kept, failures never are.
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } } };
  const A = { lat: 40.4168, lon: -3.7038 }, B = { lat: 40.45, lon: -3.69 };
  assert.equal(await networkCoverage(A, B, { fetcher: async () => { throw new Error('busy'); } }), null);
  assert.equal(store.size, 0, 'a failure is not cached');
  assert.deepEqual(await networkCoverage(A, B, { fetcher: counts(0, 0, 5, 7) }), { tram: { from: false, to: false }, metro: { from: true, to: true } });
  assert.equal(store.size, 1);
  assert.deepEqual(await networkCoverage(A, B, { fetcher: async () => { throw new Error('must use the cache'); } }), { tram: { from: false, to: false }, metro: { from: true, to: true } });
  delete globalThis.caches;
}
const st = [{ id: 'x' }];
let c = coverageNote('tram', { tram: { from: false, to: false }, metro: { from: false, to: false } }, { from: [], to: [] }, { from: 'Leeds', to: 'York' });
assert.equal(c.from, 'none'); assert.match(c.text, /no tram network near Leeds or York/); assert.equal(c.suggest, '');
c = coverageNote('tram', { tram: { from: true, to: true }, metro: { from: true, to: true } }, { from: [], to: st }, { from: 'A', to: 'B' });
assert.equal(c.from, 'no-data'); assert.match(c.text, /does not publish open timetables/); assert.equal(c.suggest, 'metro');
c = coverageNote('tram', { tram: { from: true, to: true }, metro: { from: false, to: false } }, { from: st, to: st });
assert.match(c.text, /no tram journey connects them/); assert.equal(c.suggest, '');
c = coverageNote('metro', { tram: { from: true, to: true }, metro: { from: false, to: true } }, { from: [], to: st }, { from: 'Nice', to: 'Paris' });
assert.match(c.text, /no metro network near Nice/); assert.equal(c.suggest, 'tram');
assert.equal(coverageNote('train', net, {}), null); assert.equal(coverageNote('tram', null, {}), null);

const seen = [];
const fx = async (url) => {
  const u = String(url); seen.push(u);
  if (/interpreter|overpass/.test(u)) return new Response(JSON.stringify({ elements: [0, 0, 1, 1].map((t) => ({ type: 'count', tags: { total: String(t) } })) }));
  if (/\/plan/.test(u)) return new Response(JSON.stringify({ itineraries: [] }));
  return new Response(JSON.stringify([]));
};
let r = await railSearch({ request: new Request('https://app.aivatrading.uk/api/rail/search?from=48.86,2.35&to=48.85,2.30&mode=tram&fromName=Louvre&toName=Eiffel%20Tower&time=2026-12-12T08:00:00Z'), env: {} }, fx);
let d = await r.json();
assert.equal(r.status, 200); assert.equal(d.itineraries.length, 0);
assert.equal(d.coverage.from, 'none'); assert.equal(d.coverage.suggest, 'metro');
assert.match(d.note, /no tram network near Louvre or Eiffel Tower/); assert.match(d.note, /search the metro instead/);
r = await railSearch({ request: new Request('https://app.aivatrading.uk/api/rail/search?from=48.86,2.35&to=48.85,2.30&mode=metro&time=2026-12-12T08:01:00Z'), env: {} }, fx);
d = await r.json(); assert.equal(d.mode, 'metro');
assert.ok(seen.some((u) => /SUBWAY/.test(decodeURIComponent(u))), 'metro plans with SUBWAY');
r = await railSearch({ request: new Request('https://app.aivatrading.uk/api/rail/search?from=48.86,2.35&to=48.85,2.30&mode=tram&bike=1&time=2026-12-12T08:02:00Z'), env: {} }, fx);
d = await r.json(); assert.match(d.note, /bikes are allowed/, 'the bike explanation still wins when bike is ticked');
assert.match(readFileSync(new URL('../public/aiva-rail.js', import.meta.url), 'utf8'), /data-rail-alt=/);
assert.match(readFileSync(new URL('../public/aiva-rail.js', import.meta.url), 'utf8'), /data-rail-submode="urban"/);
const ticketsJs = readFileSync(new URL('../public/aiva-tickets.js', import.meta.url), 'utf8');
assert.match(ticketsJs, /Wiener Linien/); assert.match(ticketsJs, /Tokyo Metro/); assert.match(ticketsJs, /Yarra Trams/); assert.match(ticketsJs, /MTA/);
console.log('TRAM AND METRO COVERAGE CHECKS PASSED');
