/* GET /api/rail/search?from=<lat,lon>&to=<lat,lon>&fromName=&toName=&mode=train|tram|metro&time=<ISO>&arriveBy=1&pax=1
   Live train or tram journeys between any two points, with nearby stations at both ends, real platforms,
   real-time delays and cancellations, and fares only when an authorised distributor is connected.
   Open feeds publish a few weeks ahead; an empty result says so instead of guessing a route or a price. */
import { json, cached } from '../../_lib/emergency.js';
import { planRail, findStations, networkCoverage, coverageNote, SOURCE } from '../../_lib/rail.js';
import { salesStatus, quoteFares } from '../../_lib/rail-sales.js';

const point = (v) => {
  const m = /^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(String(v || '').trim());
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
};
const name = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80);

export async function onRequestGet({ request, env }, fetcher = fetch) {
  const u = new URL(request.url).searchParams;
  const from = point(u.get('from')), to = point(u.get('to'));
  if (!from || !to) return json({ error: 'Choose a starting point and a destination.' }, 400);
  if (Math.abs(from.lat - to.lat) < 1e-5 && Math.abs(from.lon - to.lon) < 1e-5) return json({ error: 'Starting point and destination are the same.' }, 400);
  const mode = ['tram', 'metro', 'urban'].includes(u.get('mode')) ? u.get('mode') : 'train';
  const arriveBy = u.get('arriveBy') === '1' || u.get('arriveBy') === 'true';
  const pax = Math.min(9, Math.max(1, Number(u.get('pax')) || 1));
  const bike = u.get('bike') === '1';
  const at = Date.parse(u.get('time') || '');
  const time = Number.isFinite(at) ? new Date(at).toISOString() : new Date(Date.now() + 30 * 60000).toISOString();
  const fromName = name(u.get('fromName')), toName = name(u.get('toName'));
  const key = `rail-${mode}-${from.lat},${from.lon}-${to.lat},${to.lon}-${time}-${arriveBy ? 1 : 0}-${pax}-${bike ? 'bike' : ''}`;
  try {
    const result = await cached(key, 20, async () => {
      const itineraries = await planRail({ from, to, mode, time, arriveBy, fetcher, results: 6, requireBikes: bike });
      /* Nearby stations make it obvious where the journey actually starts and ends. A station lookup failure
         must never blank the journey itself. */
      const [fromStations, toStations] = await Promise.all([
        findStations({ near: from, radius: mode === 'train' ? 5000 : 4000, mode, limit: 4, fetcher }).catch(() => []),
        findStations({ near: to, radius: mode === 'train' ? 5000 : 4000, mode, limit: 4, fetcher }).catch(() => [])
      ]);
      const sales = salesStatus(env);
      let fares = [], fareError = '';
      if (sales.available && itineraries.length) {
        try {
          fares = await quoteFares(env, { mode, from: fromName || 'Origin', to: toName || 'Destination', depart: time, passengers: pax,
            itineraries: itineraries.map((i) => i.id) }, fetcher);
        } catch (e) { fareError = e.message || 'Fares are temporarily unavailable.'; }
      }
      /* An empty tram or metro search explains itself: no network there, or a network without open timetables. */
      const coverage = !itineraries.length && mode !== 'train'
        ? coverageNote(mode, await networkCoverage(from, to, { fetcher }), { from: fromStations, to: toStations }, { from: fromName, to: toName }) : null;
      return { mode, provider: 'transitous', itineraries, coverage, stations: { from: fromStations, to: toStations },
        sales: { ...sales, fares, fareError }, timeZone: fromStations[0]?.tz || '', source: SOURCE, retrieved: new Date().toISOString(),
        note: itineraries.length ? '' : bike ? `No ${mode} journey was found where every operator publishes that bikes are allowed. Many operators do not publish bike rules in open timetable data, so untick “Travelling with a bike” to see all ${mode}s and check bike rules with the operator.` : coverage?.text || `No ${mode} journey was found for this route at this time in the open timetable feeds. Open feeds usually cover the next few weeks, so try a closer date. Nothing is estimated.` };
    });
    return json({ ...result, live: result.itineraries.some((i) => i.realtime) }, 200, 20);
  } catch (e) {
    return json({ error: `${{ tram: 'Tram', metro: 'Metro', urban: 'Tram and metro', train: 'Train' }[mode]} search is temporarily unavailable for this route.`, upstream: e?.status || e?.name || 'error' }, 503);
  }
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
