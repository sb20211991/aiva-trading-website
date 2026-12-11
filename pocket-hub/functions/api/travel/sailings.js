/* Dedicated ferry search. A schedule is never proof of inventory. Only compare a
   published transit fare if every vehicle on that journey is a ferry. */
import { json, point, isDate, localToUTC, googleRoutes } from '../../_lib/travel.js';
import { timezoneFor } from '../../_lib/weather.js';
import { motisPlan } from '../../_lib/motis.js';

function dateAt(iso, tz) {
  if (!Number.isFinite(Date.parse(iso))) return '';
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: tz || 'UTC' }).format(new Date(iso));
  } catch { return ''; }
}

export async function onRequestGet({ request, env }, fetcher = fetch) {
  const q = new URL(request.url).searchParams, day = q.get('day');
  const from = point(q.get('from')), to = point(q.get('to'));
  if (!from || !to || (from.lat === to.lat && from.lon === to.lon) ||
      !isDate(day) || new Date(day).toISOString().slice(0, 10) !== day) {
    return json({ error: 'Choose two different ports and a valid sailing date.' }, 400);
  }
  const { tz, source } = timezoneFor(from.lat, from.lon, q.get('cc'), q.get('tz'));
  // A midnight departure can have an access walk starting on the previous day.
  // Widen the window further when only a longitude estimate is available.
  const start = localToUTC(day + 'T00:00:00', tz, from.lon);
  const lookback = (source === 'longitude-estimate' ? 4 : 2) * 36e5;
  const time = new Date(Math.max(Date.now(), Date.parse(start) - lookback)).toISOString();
  // Providers cap each response. If the lookback includes yesterday's journeys,
  // query the requested day too. Keep any accessible midnight services from the first pass.
  async function schedule(search, departure) {
    const early = await search(time);
    if (time >= start || !early.some(r => Date.parse(departure(r)) < Date.parse(start))) return early;
    const current = await search(start).catch(() => null);
    if (current) return [...early, ...current];
    if (early.some(r => Date.parse(departure(r)) >= Date.parse(start))) return early;
    throw new Error('Could not load the selected day');
  }
  const [open, google] = await Promise.allSettled([
    schedule(at => motisPlan(from, to, { fetcher, time: at, modes: ['ferry'], numItineraries: 8, maxTransfers: 2 }),
      it => it.legs.find(l => l.kind === 'ferry')?.departs || it.departs),
    env?.GOOGLE_MAPS_API_KEY ? schedule(at => googleRoutes(from, to, 'TRANSIT', env, fetcher, at, true),
      r => r.steps.find(s => s.kind === 'ferry')?.start || r.steps[0]?.start) : []
  ]);
  if (open.status === 'rejected' && (!env?.GOOGLE_MAPS_API_KEY || google.status === 'rejected')) {
    return json({ error: 'Could not load public sailing times.' }, 503);
  }
  const routes = new Map();
  function add(steps, minutes, source, fare = null) {
    if (!steps.length || !minutes || steps.some(s => s.kind !== 'ferry' || s.cancelled)) return;
    const first = steps[0], last = steps.at(-1);
    if (dateAt(first.start, first.zone || tz) !== day || Date.parse(first.start) < Date.now()) return;
    const key = [first.start, last.end, first.operator || first.line, first.from, last.to].join('|');
    const price = Number.isFinite(fare?.amount) && fare.amount > 0 && /^[A-Z]{3}$/.test(fare.currency) ? fare : null;
    if (!routes.has(key) || price) routes.set(key, { steps, minutes, source, fare: price });
  }
  for (const it of open.value || []) {
    if (it.cancelled) continue;
    add(it.legs.filter(l => l.kind !== 'walk').map(l => ({
      kind: l.kind, operator: l.operator, line: l.line, from: l.from, to: l.to,
      start: l.departs, end: l.arrives, zone: l.tzFrom, departs: l.departure, arrives: l.arrival,
      arrivalDay: dateAt(l.arrives, l.tzTo)
    })), it.minutes, 'Transitous');
  }
  for (const r of google.value || []) {
    add(r.steps.map(s => ({ ...s, arrivalDay: dateAt(s.end, s.endZone) })), r.minutes, 'Google Maps', r.fare);
  }
  return json({ routes: [...routes.values()].sort((a, b) => Date.parse(a.steps[0].start) - Date.parse(b.steps[0].start)) });
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
