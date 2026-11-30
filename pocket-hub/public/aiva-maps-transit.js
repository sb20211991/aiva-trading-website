/* Aiva Maps offline public transport: journeys and departure boards from the timetable inside a map pack (built by
   scripts/map-transit-pack.mjs from open GTFS data), with no connection.
   - Journeys: RAPTOR (round-based search; up to 2 changes), walking to/from stops and between nearby stops, the
     operators' own timetables for the chosen day. Returns the fastest journey for each number of changes.
   - Departures: the next services from the stops nearest a place.
   Timetables only: no live delays or cancellations offline. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AivaMapsTransit = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';
  const D2R = Math.PI / 180, RE = 6371008.8, INF = 0x7fffffff;
  const hav = (lon1, lat1, lon2, lat2) => { const a = Math.sin((lat2 - lat1) * D2R / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin((lon2 - lon1) * D2R / 2) ** 2; return 2 * RE * Math.asin(Math.min(1, Math.sqrt(a))); };
  const TYPED = { i32: Int32Array, u32: Uint32Array, u16: Uint16Array, u8: Uint8Array };
  const copy = (b) => Uint8Array.prototype.slice.call(b);
  const WALK = 75; // metres per minute (4.5 km/h), on 1.25 x the straight line
  const walkMin = (m) => Math.ceil((m * 1.25) / WALK);
  const MODE = { 0: 'tram', 1: 'metro', 2: 'train', 3: 'bus', 4: 'ferry', 5: 'cable car', 6: 'gondola', 7: 'funicular', 11: 'trolleybus', 12: 'monorail' };
  const modeOf = (t) => MODE[t] || (t >= 100 && t < 200 ? 'train' : t >= 200 && t < 300 ? 'coach' : t >= 400 && t < 500 ? 'metro' : t >= 700 && t < 800 ? 'bus' : t >= 900 && t < 1000 ? 'tram' : t >= 1000 && t < 1300 ? 'ferry' : 'bus');

  async function open(read) {
    const hl = new DataView(copy(await read(0, 4)).buffer).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(await read(4, hl)));
    if (h.format !== 'aiva-transit' || h.version !== 1) throw new Error('Unsupported timetable data');
    const S = {};
    for (const [k, [off, len, t]] of Object.entries(h.sections)) { const T = TYPED[t]; S[k] = len ? new T(copy(await read(off, len * T.BYTES_PER_ELEMENT)).buffer) : new T(0); }
    return timetable(h, S);
  }

  function timetable(h, S) {
    const dec = new TextDecoder(), strs = new Map();
    const str = (i) => { if (!i) return ''; let s = strs.get(i); if (s == null) { s = dec.decode(S.strData.subarray(S.strOff[i], S.strOff[i + 1])); strs.set(i, s); } return s; };
    const NS = h.stops, NT = h.trips, lon = (s) => S.stopLon[s] / 1e7, lat = (s) => S.stopLat[s] / 1e7, bytesPerSvc = Math.ceil(h.days / 8);
    /* Patterns: trips with the same stop sequence, sorted by departure. */
    const patKey = new Map(), patterns = [];
    for (let t = 0; t < NT; t++) {
      const a = S.tripFirst[t], b = S.tripFirst[t + 1], key = Array.prototype.join.call(S.stStop.subarray(a, b), ',');
      let p = patKey.get(key); if (p == null) { p = patterns.length; patKey.set(key, p); patterns.push({ stops: S.stStop.subarray(a, b), trips: [] }); }
      patterns[p].trips.push(t);
    }
    for (const p of patterns) p.trips.sort((x, y) => S.stDep[S.tripFirst[x]] - S.stDep[S.tripFirst[y]]);
    const stopPat = Array.from({ length: NS }, () => []);
    patterns.forEach((p, pi) => p.stops.forEach((s, pos) => stopPat[s].push(pi, pos)));
    /* Nearby stops (spatial grid) and walking links between stops within 300 m. */
    const CELL = 0.005, grid = new Map(), cell = (x, y) => Math.floor(x / CELL) * 100000 + Math.floor(y / CELL);
    for (let s = 0; s < NS; s++) { const k = cell(lon(s), lat(s)); (grid.get(k) || grid.set(k, []).get(k)).push(s); }
    function near(x, y, m) {
      const r = Math.ceil(m / 111000 / CELL / Math.max(0.2, Math.cos(y * D2R))) + 1, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), out = [];
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (const s of grid.get((cx + dx) * 100000 + cy + dy) || []) { const d = hav(x, y, lon(s), lat(s)); if (d <= m) out.push([s, d]); }
      return out.sort((a, b) => a[1] - b[1]);
    }
    const foot = Array.from({ length: NS }, (_, s) => near(lon(s), lat(s), 300).filter(([n]) => n !== s).map(([n, d]) => [n, walkMin(d)]));
    const dayIndex = (date) => { const d = new Date(date), s = h.start; const t0 = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - t0) / 86400000); };
    const runs = (t, day) => day >= 0 && day < h.days && (S.svcBits[S.tripService[t] * bytesPerSvc + (day >> 3)] >> (day & 7)) & 1;
    const route = (t) => { const r = S.tripRoute[t]; return { line: str(S.routeShort[r]) || str(S.routeLong[r]), name: str(S.routeLong[r]), mode: modeOf(S.routeType[r]), color: str(S.routeColor[r]), operator: str(S.routeAgency[r]), headsign: str(S.tripHead[t]) }; };
    const stop = (s) => ({ name: str(S.stopName[s]), code: str(S.stopCode[s]), lat: lat(s), lon: lon(s) });
    const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    /* RAPTOR. from/to {lat, lon}; when: Date. Returns journeys, fastest for each number of changes (0..2). */
    function journeys(from, to, when = new Date(), opts = {}) {
      const day = dayIndex(when), dep = when.getHours() * 60 + when.getMinutes(), K = (opts.maxChanges ?? 2) + 1, reach = opts.walkM ?? 1000;
      if (day < 0 || day >= h.days) throw Object.assign(new Error('The downloaded timetable does not cover this date. Update the map pack.'), { code: 'date' });
      const origins = near(from.lon, from.lat, reach), dests = near(to.lon, to.lat, reach);
      if (!origins.length || !dests.length) throw Object.assign(new Error('No public transport stops within walking distance in the downloaded timetable.'), { code: 'stops' });
      const destWalk = new Map(dests.map(([s, d]) => [s, walkMin(d)]));
      const tau = [new Int32Array(NS).fill(INF)], best = new Int32Array(NS).fill(INF), parent = [new Array(NS)];
      let marked = new Set();
      for (const [s, d] of origins) { const a = dep + walkMin(d); if (a < tau[0][s]) { tau[0][s] = a; best[s] = a; parent[0][s] = { walkFrom: true, m: d }; marked.add(s); } }
      const results = []; let bestArr = INF;
      const directWalk = hav(from.lon, from.lat, to.lon, to.lat);
      for (let k = 1; k <= K; k++) {
        tau.push(Int32Array.from(tau[k - 1])); parent.push(new Array(NS)); const cur = tau[k], prev = tau[k - 1], par = parent[k];
        const queue = new Map();
        for (const s of marked) { const sp = stopPat[s]; for (let i = 0; i < sp.length; i += 2) { const p = sp[i], pos = sp[i + 1]; if (!queue.has(p) || queue.get(p) > pos) queue.set(p, pos); } }
        const next = new Set(), change = k > 1 ? 1 : 0;
        for (const [pi, pos0] of queue) {
          const P = patterns[pi]; let trip = -1, board = -1;
          for (let pos = pos0; pos < P.stops.length; pos++) {
            const s = P.stops[pos];
            if (trip >= 0) { const w = S.tripFirst[trip] + pos, arr = S.stArr[w]; if (!(S.stFlags[w] & 2) && arr < Math.min(best[s], bestArr)) { cur[s] = arr; best[s] = arr; par[s] = { trip, board, alight: pos, pattern: pi }; next.add(s); } }
            const ready = prev[s] === INF ? INF : prev[s] + change;
            if (ready === INF) continue;
            if (trip >= 0 && S.stDep[S.tripFirst[trip] + pos] < ready) continue;
            for (const t of P.trips) { const w = S.tripFirst[t] + pos; if (S.stDep[w] >= ready && !(S.stFlags[w] & 1) && runs(t, day) && (trip < 0 || S.stDep[w] < S.stDep[S.tripFirst[trip] + pos])) { trip = t; board = pos; break; } }
          }
        }
        for (const s of [...next]) for (const [n, m] of foot[s]) { const a = cur[s] + m; if (a < cur[n] && a < best[n]) { cur[n] = a; best[n] = a; par[n] = { footFrom: s, m }; next.add(n); } }
        let bestK = INF, at = -1;
        for (const [s, w] of destWalk) if (cur[s] !== INF && cur[s] + w < bestK) { bestK = cur[s] + w; at = s; }
        if (at >= 0 && bestK < bestArr) { bestArr = bestK; results.push(reconstruct(k, at, destWalk.get(at), bestK)); }
        marked = next; if (!marked.size) break;
      }
      function reconstruct(k, s, endWalk, arrival) {
        const legs = [{ type: 'walk', minutes: endWalk, to: { name: '', lat: to.lat, lon: to.lon }, from: stop(s) }];
        let kk = k, cur = s;
        while (kk >= 0) {
          const p = parent[kk][cur]; if (!p) { kk--; continue; }
          if (p.walkFrom) { legs.push({ type: 'walk', minutes: walkMin(p.m), from: { name: '', lat: from.lat, lon: from.lon }, to: stop(cur) }); break; }
          if (p.footFrom != null) { legs.push({ type: 'walk', minutes: p.m, from: stop(p.footFrom), to: stop(cur) }); cur = p.footFrom; continue; }
          const w = S.tripFirst[p.trip], P = patterns[p.pattern], path = [];
          for (let i = p.board; i <= p.alight; i++) path.push([lon(P.stops[i]), lat(P.stops[i])]);
          legs.push({ type: 'ride', ...route(p.trip), from: stop(P.stops[p.board]), to: stop(P.stops[p.alight]), dep: S.stDep[w + p.board], arr: S.stArr[w + p.alight], depText: hhmm(S.stDep[w + p.board]), arrText: hhmm(S.stArr[w + p.alight]), stops: p.alight - p.board, path });
          cur = P.stops[p.board]; kk--;
        }
        legs.reverse();
        const rides = legs.filter((l) => l.type === 'ride'), first = rides[0], walkBefore = legs[0].type === 'walk' ? legs[0].minutes : 0;
        const leave = first ? first.dep - walkBefore : dep;
        return { depart: leave, arrive: arrival, departText: hhmm(leave), arriveText: hhmm(arrival), minutes: arrival - leave, changes: Math.max(0, rides.length - 1), legs: legs.filter((l) => l.type === 'ride' || l.minutes > 0) };
      }
      return { journeys: results, walk: directWalk < 2500 ? { minutes: walkMin(directWalk), metres: Math.round(directWalk * 1.25) } : null, date: hhmm(dep), source: h.source, licence: h.licence, offline: true };
    }

    /* Next departures from the stops nearest a place. */
    function departures(place, when = new Date(), { stops: maxStops = 4, limit = 8, within = 600 } = {}) {
      const day = dayIndex(when), now = when.getHours() * 60 + when.getMinutes(), out = [];
      for (const [s, d] of near(place.lon, place.lat, within).slice(0, maxStops)) {
        const list = [], sp = stopPat[s];
        for (let i = 0; i < sp.length; i += 2) { const P = patterns[sp[i]], pos = sp[i + 1]; if (pos === P.stops.length - 1) continue; for (const t of P.trips) { const w = S.tripFirst[t] + pos; if (S.stDep[w] >= now && !(S.stFlags[w] & 1) && runs(t, day)) list.push({ ...route(t), dep: S.stDep[w], depText: hhmm(S.stDep[w]), inMin: S.stDep[w] - now }); } }
        list.sort((a, b) => a.dep - b.dep);
        out.push({ ...stop(s), metres: Math.round(d), departures: list.slice(0, limit) });
      }
      return { stops: out, source: h.source, licence: h.licence, offline: true };
    }
    return { header: h, stops: NS, trips: NT, patterns: patterns.length, journeys, departures, dayIndex };
  }
  return { open };
});
