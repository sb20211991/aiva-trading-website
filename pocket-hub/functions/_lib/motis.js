/* Journeys between two places from Transitous, a public MOTIS instance that aggregates open GTFS and
   GTFS-realtime feeds (Germany/DELFI, Switzerland, Netherlands, Belgium, France, Italy, Spain, Nordics,
   Great Britain, Poland, Czechia and more). Keyless and official-friendly.
   Everything returned here comes from those feeds: real departure and arrival times, real-time delays,
   platforms, agencies and walking legs. No fare is invented — MOTIS does not publish ticket prices. */
import { fetchJSON, validTz, json } from './emergency.js';

export const TRANSITOUS = 'https://api.transitous.org/api/v1';

/* Aiva mode names -> MOTIS transit modes. WALK is not a transit mode: it is used for access/egress legs. */
export const GROUPS = {
  train: ['RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'SUBURBAN'],
  metro: ['SUBWAY'],
  tram: ['TRAM'],
  bus: ['BUS', 'COACH'],
  ferry: ['FERRY']
};
export const ALL_MODES = [...GROUPS.train, ...GROUPS.metro, ...GROUPS.tram, ...GROUPS.bus, ...GROUPS.ferry];

const KIND = {
  BUS: 'bus', COACH: 'bus', TROLLEYBUS: 'bus', RAIL_REPLACEMENT_BUS: 'bus', TRAM: 'tram', SUBWAY: 'metro', METRO: 'metro',
  FUNICULAR: 'train', CABLE_CAR: 'train', AERIAL_LIFT: 'train', FERRY: 'ferry', AIRPLANE: 'flight',
  WALK: 'walk', BIKE: 'bike', RENTAL: 'bike', CAR: 'car'
};
export const kindOf = (m) => KIND[m] || (/RAIL|SUBURBAN|LONG_DISTANCE/i.test(String(m || '')) ? 'train' : 'bus');

const name = (n) => (!n || n === 'START' ? 'Start' : n === 'END' ? 'Destination' : String(n));
const iso = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };

/* Every MOTIS place carries its own IANA zone, so a cross-border train shows the real clock at each stop. */
export function clockIn(value, tz) {
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: validTz(tz) ? tz : 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(new Date(t));
  } catch { return ''; }
}

export function normalise(itinerary) {
  const legs = (itinerary.legs || []).map((l) => {
    const a = l.from || {}, b = l.to || {}, walk = l.mode === 'WALK';
    const start = a.departure || l.startTime, end = b.arrival || l.endTime;
    return {
      kind: kindOf(l.mode), mode: String(l.mode || ''),
      line: walk ? '' : (l.routeShortName || l.routeLongName || ''),
      direction: walk ? '' : (l.headsign || ''),
      operator: l.agencyName || '',
      from: name(a.name), to: name(b.name),
      lat: Number.isFinite(a.lat) ? a.lat : null, lon: Number.isFinite(a.lon) ? a.lon : null,
      departs: iso(start), arrives: iso(end),
      departure: clockIn(start, a.tz), arrival: clockIn(end, b.tz),
      tzFrom: a.tz || '', tzTo: b.tz || '',
      platform: a.track || a.scheduledTrack || '', arrivalPlatform: b.track || b.scheduledTrack || '',
      minutes: Math.max(1, Math.round((l.duration || 0) / 60)),
      distance: walk ? Math.round(l.distance || 0) : null,
      stops: Array.isArray(l.intermediateStops) ? l.intermediateStops.length : null,
      realtime: !!l.realTime, cancelled: !!(l.cancelled || a.cancelled || b.cancelled),
      /* GTFS bikes_allowed: MOTIS sends true only when the operator publishes that bikes are allowed. false covers
         both "not allowed" and "no information", so it is never shown as a ban. */
      bikes: walk ? null : l.bikesAllowed === true
    };
  });
  const ride = legs.filter((l) => l.kind !== 'walk');
  return {
    id: itinerary.id || '',
    departs: iso(itinerary.startTime), arrives: iso(itinerary.endTime),
    minutes: Math.max(1, Math.round((itinerary.duration || 0) / 60)),
    transfers: Number.isFinite(itinerary.transfers) ? itinerary.transfers : Math.max(0, ride.length - 1),
    modes: [...new Set(ride.map((l) => l.kind))],
    realtime: legs.some((l) => l.realtime),
    cancelled: legs.some((l) => l.cancelled),
    legs
  };
}

/* Transitous is a community service: an occasional request times out or drops while the next one answers at once.
   One quick retry on a timeout, a dropped connection, 429 or 5xx keeps a single blip from blanking the timetables.
   Real answers (including 4xx such as a bad request) are never retried. */
export const transientError = (e) => !e?.status || e.status === 429 || (Number(e.status) >= 500 && Number(e.status) <= 599);
export async function planWithRetry(url, fetcher, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  try {
    return await fetchJSON(url, {}, fetcher, 10000);
  } catch (e) {
    if (!transientError(e)) throw e;
    /* A rate limit needs a real pause: as long as the service asks (up to 5 s), spread out so that the parallel
       searches of one page do not come back at the same instant. Other blips retry quickly. */
    await wait(e?.status === 429 ? Math.min(5000, Math.max(1500, (e.retryAfter || 0) * 1000)) + Math.random() * 700 : 600);
    return fetchJSON(url, {}, fetcher, 12000);
  }
}

/* Edge cache for journey plans, so the same search (by one traveller or many) reaches Transitous once.
   A plan leaving in more than two hours is timetable data: reused for 10 minutes, and kept for 6 hours to answer when
   Transitous is rate limited or down. A plan leaving sooner carries live delays: reused for 30 seconds only and never
   served late. Real answers such as a bad request are always passed on. */
const SOON_MS = 2 * 3600e3, KEEP_S = 6 * 3600;
export async function cachedPlan(url, departs, produce, { cache = globalThis.caches?.default, now = Date.now() } = {}) {
  if (!cache) return produce();
  const timetable = Number.isFinite(departs) && departs - now > SOON_MS;
  const key = new Request('https://aiva-transit-cache.internal/v1?u=' + encodeURIComponent(url));
  let held = null;
  try { held = await (await cache.match(key))?.json(); } catch { /* unreadable entry: plan again */ }
  const age = held ? now - held.at : Infinity;
  if (held && age < (timetable ? 600e3 : 30e3)) return held.data;
  let data;
  try { data = await produce(); } catch (e) {
    if (timetable && held && age < KEEP_S * 1000 && transientError(e)) return held.data;
    throw e;
  }
  if (!data?.error) { try { await cache.put(key, json({ at: now, data }, 200, timetable ? KEEP_S : 30)); } catch { /* cache unavailable */ } }
  return data;
}

export async function motisPlan(from, to, { fetcher = fetch, time, arriveBy = false, modes = [], numItineraries = 5, maxTransfers = 4, directOnly = false, requireBikes = false } = {}) {
  const transit = directOnly ? [] : modes.length ? [...new Set(modes.flatMap((m) => GROUPS[m] || []))] : ALL_MODES;
  const q = new URLSearchParams({
    fromPlace: `${from.lat},${from.lon}`, toPlace: `${to.lat},${to.lon}`,
    numItineraries: String(Math.min(8, Math.max(1, numItineraries))), maxTransfers: String(maxTransfers),
    arriveBy: arriveBy ? 'true' : 'false'
  });
  const t = Date.parse(time || '');
  if (requireBikes) q.set('requireBikeTransport', 'true');
  if (Number.isFinite(t)) q.set('time', new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  if (transit.length) q.set('transitModes', transit.join(','));
  /* Walking-only request: an empty transitModes tells MOTIS to consider no transit at all, so the whole
     journey is walked. Without it MOTIS falls back to every mode and returns train/bus itineraries. */
  else { q.set('transitModes', ''); q.set('directModes', 'WALK'); }
  const url = `${TRANSITOUS}/plan?${q}`;
  const data = await cachedPlan(url, t, () => planWithRetry(url, fetcher));
  if (data?.error) throw Object.assign(new Error(String(data.error).slice(0, 140)), { status: 'motis-error' });
  const raw = [...(data?.itineraries || []), ...(transit.length ? [] : data?.direct || [])];
  return raw.map(normalise).filter((i) => i.legs.length).sort((a, b) => Date.parse(a.departs) - Date.parse(b.departs));
}

/* Route shape used by the airport-transfer comparison (train / metro / tram / bus / walk). */
export function asRoutes(itineraries) {
  return itineraries
    .filter((i) => i.legs.some((l) => l.kind !== 'walk'))
    .map((i) => ({
      minutes: i.minutes,
      distance: i.legs.reduce((n, l) => n + (l.distance || 0), 0),
      fare: null,
      steps: i.legs
        .filter((l) => l.kind !== 'walk' || l.minutes >= 2)
        .map((l) => ({
          kind: l.kind === 'walk' ? 'walk' : l.kind,
          line: l.kind === 'walk' ? `Walk ${l.minutes} min` : (l.line || l.operator || l.kind),
          operator: l.kind === 'walk' ? '' : l.operator,
          headsign: l.direction, from: l.from, to: l.to,
          departs: l.departure, arrives: l.arrival, stops: l.stops || 0
        }))
    }));
}

/* Airport / city transfer planning for every country with an open feed. Throws when nothing is found,
   so the caller can fall back to "timetables not available here" instead of claiming a route does not exist. */
export async function motisJourneys(from, to, { fetcher = fetch, time, late = false, numItineraries = 4 } = {}) {
  const list = await motisPlan(from, to, { fetcher, time, numItineraries: late ? 6 : numItineraries, maxTransfers: late ? 4 : 3 });
  const routes = asRoutes(list);
  if (!routes.length) throw Object.assign(new Error('No journey found'), { status: 'no-journey' });
  return { provider: 'Transitous', routes };
}
