/* Aiva Maps offline router: whole-country driving, cycling and walking routes on the device, from the road graph that
   rides inside a map pack (built by scripts/map-route-graph.mjs from OpenStreetMap).
   - Junctions, links, lengths, access per mode and direction, routing speeds are held in memory; road shapes and names
     are read from storage only for the roads on the chosen route.
   - A* search with turn restrictions (no_* / only_*) checked at every junction. For long car trips, minor roads are
     only used within 20 km of the start and the destination (the way people drive), which keeps a country-wide
     search to a few hundred thousand junctions; if that finds nothing, the full network is searched.
   - Turn-by-turn steps in the same shape as the live router (type, modifier, name, ref, exit, lanes, destinations),
     posted speed limits along the route, and roundabout exit counting.
   Map data © OpenStreetMap contributors (ODbL). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AivaMapsRouter = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';
  const D2R = Math.PI / 180, RE = 6371008.8, E7 = 1e7;
  const hav = (lon1, lat1, lon2, lat2) => { const dLat = (lat2 - lat1) * D2R, dLon = (lon2 - lon1) * D2R; const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLon / 2) ** 2; return 2 * RE * Math.asin(Math.min(1, Math.sqrt(s))); };
  const bearing = (a, b) => { const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return (Math.atan2(y, x) / D2R + 360) % 360; };
  const turnAngle = (inB, outB) => ((outB - inB + 540) % 360) - 180;
  const TYPED = { i32: Int32Array, u32: Uint32Array, f32: Float32Array, u16: Uint16Array, u8: Uint8Array };
  const MODE = { car: [1, 2], bike: [4, 8], foot: [16, 16] };
  const copy = (b) => Uint8Array.prototype.slice.call(b);

  /* Routing cost factors per road class (1 motorway ... 14 steps). */
  const BIKE = { 1: 0, 2: 0.45, 3: 0.7, 4: 0.85, 5: 0.95, 6: 1, 7: 1, 8: 1, 9: 0.9, 10: 0.8, 11: 0.6, 12: 0.7, 13: 1.15, 14: 0.15 };
  const FOOT = { 1: 0, 2: 0.6, 3: 0.85, 4: 0.9, 5: 0.95, 6: 1, 7: 1, 8: 1.05, 9: 0.95, 10: 1, 11: 1.1, 12: 1.1, 13: 1, 14: 0.8 };

  /* Binary heap of (key, value) in typed arrays. */
  function Heap() { let k = new Float64Array(1024), v = new Int32Array(1024), n = 0; return {
    get size() { return n; },
    push(key, val) { if (n === k.length) { const k2 = new Float64Array(n * 2), v2 = new Int32Array(n * 2); k2.set(k); v2.set(v); k = k2; v = v2; } let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; },
    peekKey() { return k[0]; },
    pop() { const top = v[0], key = k[--n], val = v[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; return top; },
    clear() { n = 0; }
  }; }

  async function open(read) {
    const hl = new DataView(copy(await read(0, 4)).buffer).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(await read(4, hl)));
    if (h.format !== 'aiva-route' || h.version !== 2) throw new Error('This road data is from an older version. Update the map pack.');
    const S = {};
    for (const [key, [off, len, t]] of Object.entries(h.sections)) {
      if (h.lazy.includes(key)) continue;
      const T = TYPED[t]; S[key] = len ? new T(copy(await read(off, len * T.BYTES_PER_ELEMENT)).buffer) : new T(0);
    }
    return graph(h, S, read);
  }

  function graph(h, S, read) {
    const N = h.nodes, lon = (i) => S.nodeLon[i] / E7, lat = (i) => S.nodeLat[i] / E7;
    /* Junctions are stored in 0.01° cells (sorted): the cell table gives each cell's junction range. */
    const CELL = 0.01;
    const cellRange = (key) => { let lo = 0, hi = S.cellKeys.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = S.cellKeys[m]; if (v < key) lo = m + 1; else if (v > key) hi = m - 1; else return [S.cellStart[m], S.cellStart[m + 1]]; } return null; };
    function nodesNear(x, y, rings) { const cx = Math.floor((x + 180) / CELL), cy = Math.floor((y + 90) / CELL), out = []; for (let dx = -rings; dx <= rings; dx++) for (let dy = -rings; dy <= rings; dy++) { const r = cellRange((cx + dx) * 18000 + cy + dy); if (r) for (let i = r[0]; i < r[1]; i++) out.push(i); } return out; }

    /* Road names, signs, lanes and shapes stay in storage; read through a 16 KB page cache only for chosen roads. */
    const PAGE = 16384, pages = new Map(), fileEnd = Math.max(...Object.values(h.sections).map(([o, n, t]) => o + n * TYPED[t].BYTES_PER_ELEMENT));
    async function bytes(off, len) {
      const out = new Uint8Array(len); let w = 0;
      while (w < len) {
        const p = Math.floor((off + w) / PAGE); let pg = pages.get(p);
        if (!pg) { pg = copy(await read(p * PAGE, Math.min(PAGE, fileEnd - p * PAGE))); pages.set(p, pg); if (pages.size > 2048) pages.delete(pages.keys().next().value); }
        const at = off + w - p * PAGE, n = Math.min(len - w, pg.length - at); if (n <= 0) throw new Error('Road data is incomplete'); out.set(pg.subarray(at, at + n), w); w += n;
      }
      return out;
    }
    const u32 = async (k, i) => { const b = await bytes(h.sections[k][0] + i * 4, 4); return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0; };
    const [gOff] = h.sections.geom, [sOff] = h.sections.strData, shapes = new Map();
    async function shape(e) {
      if (shapes.has(e)) return shapes.get(e);
      const a = await u32('edgeGeom', e), b = await u32('edgeGeom', e + 1), raw = new Int32Array((await bytes(gOff + a * 8, (b - a) * 8)).buffer), pts = [];
      for (let i = 0; i < raw.length; i += 2) pts.push([raw[i] / E7, raw[i + 1] / E7]);
      shapes.set(e, pts); if (shapes.size > 4000) shapes.delete(shapes.keys().next().value); return pts;
    }
    const strCache = new Map();
    async function str(i) { if (!i) return ''; if (strCache.has(i)) return strCache.get(i); const a = await u32('strOff', i), b = await u32('strOff', i + 1), s = new TextDecoder().decode(await bytes(sOff + a, b - a)); strCache.set(i, s); if (strCache.size > 20000) strCache.delete(strCache.keys().next().value); return s; }

    const speedOf = (e, mode) => (mode === 'car' ? S.edgeSpeed[e] / 3.6 : mode === 'bike' ? (16 / 3.6) * (BIKE[S.edgeCls[e]] ?? 1) : (5 / 3.6) * (FOOT[S.edgeCls[e]] ?? 1));
    const costOf = (e, mode) => { const v = speedOf(e, mode); return v > 0 ? S.edgeLen[e] / v : Infinity; };
    const allowed = (raw, mode) => { const e = raw & 0x7fffffff, rev = raw >>> 31, [f, b] = MODE[mode]; return (S.edgeFlags[e] & (rev ? b : f)) !== 0 && speedOf(e, mode) > 0; };

    /* Nearest road usable by this mode: { e, i (segment), t (0..1 along the road by length), point, dist }. */
    function project(pts, p) {
      const k = Math.cos(p[1] * D2R) * D2R * RE, kl = D2R * RE; let best = null, along = 0, total = 0;
      for (let i = 1; i < pts.length; i++) total += hav(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0] * k, ay = pts[i - 1][1] * kl, bx = pts[i][0] * k, by = pts[i][1] * kl, px = p[0] * k, py = p[1] * kl;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
        const qx = ax + u * dx, qy = ay + u * dy, d = Math.hypot(px - qx, py - qy), seg = Math.sqrt(L);
        if (!best || d < best.dist) best = { i: i - 1, dist: d, point: [qx / k, qy / kl], alongM: along + u * seg };
        along += seg;
      }
      best.t = total ? best.alongM / total : 0; return best;
    }
    /* Junctions nearest first, widening until roads this mode may use are found (a station or a park can be
       surrounded by footpaths only), then the closest point on those roads. Each road's two junctions are kept. */
    async function snap(p, mode, maxM = 3000) {
      let cand = [];
      for (let rings = 1; rings <= 3 && cand.length < 30; rings++) cand = nodesNear(p[0], p[1], rings);
      const dist = (n) => hav(p[0], p[1], lon(n), lat(n));
      cand = cand.map((n) => [n, dist(n)]).sort((a, b) => a[1] - b[1]);
      const edges = new Map(); let firstD = -1;
      for (const [n, d] of cand.slice(0, 4000)) {
        if (d > maxM) break;
        if (firstD >= 0 && edges.size >= 6 && d > firstD * 1.5 + 60) break;
        for (let k = S.firstOut[n]; k < S.firstOut[n + 1]; k++) {
          const raw = S.arcEdge[k], e = raw & 0x7fffffff; if (edges.has(e)) continue;
          if (!allowed(raw, mode) && !allowed((raw ^ 0x80000000) >>> 0, mode)) continue;
          edges.set(e, raw >>> 31 ? [S.arcTo[k], n] : [n, S.arcTo[k]]); if (firstD < 0) firstD = d;
        }
      }
      let best = null;
      for (const [e, ends] of edges) { const pr = project(await shape(e), p); if (!best || pr.dist < best.dist) best = { ...pr, e, ends }; }
      return best && best.dist <= maxM ? best : null;
    }
    /* The junction an arc leaves from (arcs are grouped by junction). */
    const arcFrom = (k) => { let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.firstOut[m] <= k) lo = m; else hi = m - 1; } return lo; };

    const gArr = new Float32Array(N).fill(Infinity), prevArc = new Int32Array(N).fill(-1), done = new Uint8Array(N), touched = [];
    function reset() { for (const n of touched) { gArr[n] = Infinity; prevArc[n] = -1; done[n] = 0; } touched.length = 0; }
    const vmax = { car: Math.max(30, h.maxSpeed || 110) / 3.6, bike: (16 * 1.15) / 3.6, foot: (5 * 1.1) / 3.6 };
    /* Turn restrictions bind vehicles (cars and bicycles), not people on foot. */
    function restricted(u, inEdge, outEdge, mode) {
      if (mode === 'foot' || inEdge < 0 || !S.restrVia.length) return false;
      let lo = 0, hi = S.restrVia.length; while (lo < hi) { const m = (lo + hi) >> 1; if (S.restrVia[m] < u) lo = m + 1; else hi = m; }
      let only = -1;
      for (let i = lo; i < S.restrVia.length && S.restrVia[i] === u; i++) {
        if (S.restrFrom[i] !== inEdge) continue;
        if (S.restrOnly[i]) only = S.restrTo[i]; else if (S.restrTo[i] === outEdge) return true;
      }
      return only >= 0 && only !== outEdge;
    }

    async function route(from, to, mode = 'car', opts = {}) {
      const t0 = Date.now(); if (!MODE[mode]) throw new Error('Unknown travel mode');
      const src = await snap([from.lon, from.lat], mode), dst = await snap([to.lon, to.lat], mode);
      if (!src || !dst) throw Object.assign(new Error('No road found near the ' + (!src ? 'start' : 'destination') + ' in the downloaded map.'), { code: 'snap' });
      const [sa, sb] = src.ends, [ta, tb] = dst.ends;
      const straight = hav(from.lon, from.lat, to.lon, to.lat), prune = mode === 'car' && opts.prune !== false && straight > 45000 ? 20000 : 0;
      const tx = dst.point[0], ty = dst.point[1], sx = src.point[0], sy = src.point[1], v = vmax[mode];
      let attempt = await search(prune);
      if (!attempt && prune) attempt = await search(0);
      if (!attempt) throw Object.assign(new Error('No route found in the downloaded map.'), { code: 'noroute' });
      return assemble(attempt, src, dst, mode, Date.now() - t0);

      async function search(pruneM) {
        reset(); const heap = Heap(); let settled = 0, best = Infinity, bestEnd = null;
        const [F, B] = MODE[mode], ce = costOf(src.e, mode);
        /* Same road for start and destination. */
        if (src.e === dst.e) { const fw = dst.t >= src.t; if (S.edgeFlags[src.e] & (fw ? F : B)) { best = Math.abs(dst.t - src.t) * ce; bestEnd = { direct: true, forward: fw }; } }
        const seed = (n, g) => { if (n < 0 || !(g < gArr[n])) return; if (gArr[n] === Infinity) touched.push(n); gArr[n] = g; prevArc[n] = -1; heap.push(g + hav(lon(n), lat(n), tx, ty) / v, n); };
        if (S.edgeFlags[src.e] & F) seed(sb, (1 - src.t) * ce);
        if (S.edgeFlags[src.e] & B) seed(sa, src.t * ce);
        const cd = costOf(dst.e, mode), endCost = new Map();
        if (S.edgeFlags[dst.e] & F && ta >= 0) endCost.set(ta, [dst.t * cd, false]);
        if (S.edgeFlags[dst.e] & B && tb >= 0) { const c = (1 - dst.t) * cd; if (!endCost.has(tb) || endCost.get(tb)[0] > c) endCost.set(tb, [c, true]); }
        while (heap.size) {
          if (heap.peekKey() >= best) break;
          const u = heap.pop(); if (done[u]) continue; done[u] = 1; settled++;
          if (settled % 50000 === 0) await new Promise((r) => setTimeout(r, 0));
          const gu = gArr[u], inEdge = prevArc[u] >= 0 ? S.arcEdge[prevArc[u]] & 0x7fffffff : (u === sa || u === sb ? src.e : -1);
          if (endCost.has(u)) { const [c, rev] = endCost.get(u); const inE = inEdge; if (!restricted(u, inE, dst.e, mode) && gu + c < best) { best = gu + c; bestEnd = { node: u, rev }; } }
          const far = pruneM && hav(lon(u), lat(u), sx, sy) > pruneM && hav(lon(u), lat(u), tx, ty) > pruneM;
          for (let k = S.firstOut[u]; k < S.firstOut[u + 1]; k++) {
            const raw = S.arcEdge[k]; if (!allowed(raw, mode)) continue;
            const e = raw & 0x7fffffff; if (far && S.edgeCls[e] >= 6) continue;
            if (e === inEdge && S.edgeLen[e] > 0) continue; // no U-turn back along the same road
            if (restricted(u, inEdge, e, mode)) continue;
            const w = S.arcTo[k], g = gu + costOf(e, mode);
            if (g < gArr[w]) { if (gArr[w] === Infinity) touched.push(w); gArr[w] = g; prevArc[w] = k; heap.push(g + hav(lon(w), lat(w), tx, ty) / v, w); }
          }
        }
        if (!bestEnd) return null;
        const arcs = [];
        if (!bestEnd.direct) { let n = bestEnd.node; while (prevArc[n] >= 0) { const k = prevArc[n]; arcs.push(k); n = arcFrom(k); } arcs.reverse(); arcs.startNode = n; }
        return { arcs, cost: best, end: bestEnd, settled, pruned: !!pruneM };
      }
    }

    async function assemble(r, src, dst, mode, ms) {
      const legs = [];
      const srcPts = await shape(src.e), dstPts = await shape(dst.e);
      if (r.end.direct) {
        const pts = r.end.forward ? [src.point, ...srcPts.slice(src.i + 1, dst.i + 1), dst.point] : [src.point, ...srcPts.slice(dst.i + 1, src.i + 1).reverse(), dst.point];
        legs.push({ e: src.e, rev: !r.end.forward, pts });
      } else {
        const first = r.arcs.startNode, fromB = first === src.ends[1];
        legs.push({ e: src.e, rev: !fromB, pts: fromB ? [src.point, ...srcPts.slice(src.i + 1)] : [src.point, ...srcPts.slice(0, src.i + 1).reverse()], node: first });
        for (const k of r.arcs) { const raw = S.arcEdge[k], e = raw & 0x7fffffff, rev = raw >>> 31 === 1, p = await shape(e); legs.push({ e, rev, pts: rev ? [...p].reverse() : p, node: S.arcTo[k] }); }
        legs.push({ e: dst.e, rev: r.end.rev, pts: r.end.rev ? [...dstPts.slice(dst.i + 1).reverse(), dst.point] : [...dstPts.slice(0, dst.i + 1), dst.point] });
      }
      /* Coordinates and where each leg starts in them. */
      const coords = [], startIdx = [];
      for (const L of legs) { startIdx.push(Math.max(0, coords.length - 1)); for (const p of L.pts) { const q = coords[coords.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) coords.push(p); } }
      const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + hav(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]));
      for (const L of legs) { L.name = await str(await u32('edgeName', L.e)); L.ref = await str(await u32('edgeRef', L.e)); L.cls = S.edgeCls[L.e]; L.flags = S.edgeFlags[L.e]; L.limit = S.edgeLimit[L.e]; L.lanes = await str(await u32(L.rev ? 'edgeLanesB' : 'edgeLanesF', L.e)); L.dest = L.rev ? '' : await str(await u32('edgeDest', L.e)); }
      const steps = await buildSteps(legs, startIdx, coords, mode);
      for (let k = 0; k < steps.length; k++) { const end = k + 1 < steps.length ? steps[k + 1].index : steps[k].index; steps[k].distance = Math.round(cum[end] - cum[steps[k].index]); }
      const limits = []; legs.forEach((L, j) => { const kmh = L.limit || 0; if (!limits.length || limits[limits.length - 1].kmh !== kmh) limits.push({ index: startIdx[j], kmh }); });
      const duration = Math.round(r.cost), distance = Math.round(cum[cum.length - 1]);
      return { coords, distance, duration, steps, limits, profile: mode, offline: true, graph: true, stats: { ms, settled: r.settled, pruned: r.pruned, legs: legs.length } };
    }

    /* Turn-by-turn instructions from the legs. */
    function outOptions(node, inEdge, mode) { const out = []; if (node == null || node < 0) return out; for (let k = S.firstOut[node]; k < S.firstOut[node + 1]; k++) { const raw = S.arcEdge[k], e = raw & 0x7fffffff; if (e !== inEdge && allowed(raw, mode)) out.push(k); } return out; }
    const headPoint = (pts, fromEnd) => { const a = fromEnd ? pts[pts.length - 1] : pts[0]; let i = fromEnd ? pts.length - 2 : 1; while (i > 0 && i < pts.length - 1 && hav(a[0], a[1], pts[i][0], pts[i][1]) < 12) i += fromEnd ? -1 : 1; return [a, pts[Math.max(0, Math.min(pts.length - 1, i))]]; };
    const modifierOf = (ang) => { const s = ang > 0 ? 'right' : 'left', a = Math.abs(ang); return a < 25 ? 'straight' : a > 155 ? 'uturn' : a > 115 ? 'sharp ' + s : a > 50 ? s : 'slight ' + s; };
    const LANE = { through: 'straight', slight_left: 'slight left', sharp_left: 'sharp left', slight_right: 'slight right', sharp_right: 'sharp right', reverse: 'uturn', merge_to_left: 'merge to left', merge_to_right: 'merge to right' };
    function lanesFor(text, modifier) {
      if (!text) return null;
      const lanes = text.split('|').map((l) => ({ indications: l.split(';').map((x) => LANE[x.trim()] || x.trim()).filter((x) => x && x !== 'none'), valid: false }));
      const want = modifier === 'uturn' ? ['uturn'] : modifier.includes('left') ? [modifier, 'left', 'slight left', 'sharp left'] : modifier.includes('right') ? [modifier, 'right', 'slight right', 'sharp right'] : ['straight'];
      for (const w of want) { let any = false; for (const l of lanes) if (l.indications.includes(w)) { l.valid = true; any = true; } if (any) break; }
      if (!lanes.some((l) => l.valid)) for (const l of lanes) if (!l.indications.length && want[0] === 'straight') l.valid = true;
      return lanes.length > 1 ? lanes : null;
    }
    async function buildSteps(legs, startIdx, coords, mode) {
      const dirName = (b) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(b / 45) % 8];
      const b0 = bearing(coords[0], coords[Math.min(coords.length - 1, 1)]);
      const steps = [{ type: 'depart', modifier: '', location: coords[0], name: legs[0].name, ref: legs[0].ref, dir: dirName(b0), bearingAfter: Math.round(b0), index: 0, lanes: null, limit: legs[0].limit || null }];
      for (let j = 0; j < legs.length - 1; j++) {
        const A = legs[j], Bn = legs[j + 1], node = A.node, idx = startIdx[j + 1];
        if (!A.pts.length || !Bn.pts.length || Bn.pts.length < 2) continue;
        const [ia, ib] = headPoint(A.pts, true), [oa, ob] = headPoint(Bn.pts, false);
        const ang = turnAngle(bearing(ib, ia), bearing(oa, ob)), mod = modifierOf(ang), opts = outOptions(node, A.e, mode);
        const ring = (L) => (L.flags & 32) !== 0, link = (L) => (L.flags & 64) !== 0, major = (L) => L.cls <= 2;
        let step = null;
        if (!ring(A) && ring(Bn)) {
          let k = j + 1, exit = 0;
          while (k < legs.length && ring(legs[k])) { const opt = outOptions(legs[k].node, legs[k].e, mode).filter((a) => !(S.edgeFlags[S.arcEdge[a] & 0x7fffffff] & 32)); if (opt.length) exit++; k++; }
          const out = legs[Math.min(k, legs.length - 1)];
          step = { type: 'roundabout', modifier: mod, exit: Math.max(1, exit), name: out.name, ref: out.ref };
          steps.push({ ...step, location: Bn.pts[0], index: idx, lanes: lanesFor(A.lanes, 'straight'), limit: Bn.limit || null });
          j = k - 1; continue;
        }
        if (opts.length <= 1 && Math.abs(ang) < 60 && !(A.name !== Bn.name && Bn.name && link(A) !== link(Bn))) continue;
        if (major(A) && !link(A) && link(Bn)) step = { type: 'off ramp', modifier: ang < 0 ? 'slight left' : 'slight right', destinations: Bn.dest, name: Bn.name, ref: Bn.ref };
        else if (!link(A) && !major(A) && link(Bn) && (Bn.cls <= 2 || Bn.dest)) step = { type: 'on ramp', modifier: ang < 0 ? 'slight left' : 'slight right', name: Bn.name, ref: Bn.ref };
        else if (link(A) && major(Bn) && !link(Bn)) step = { type: 'merge', modifier: ang < 0 ? 'slight left' : 'slight right', name: Bn.name, ref: Bn.ref };
        else if (link(A) && link(Bn) && opts.length > 1 && Math.abs(ang) < 45) step = { type: 'fork', modifier: ang < 0 ? 'slight left' : 'slight right', destinations: Bn.dest, name: Bn.name, ref: Bn.ref };
        else if (mod !== 'straight') step = { type: opts.length > 1 || Math.abs(ang) >= 60 ? 'turn' : 'continue', modifier: mod, name: Bn.name, ref: Bn.ref };
        else if ((Bn.name || Bn.ref) && Bn.name !== A.name && (Bn.ref || '') !== (A.ref || '') && opts.length > 1) step = { type: 'new name', modifier: 'straight', name: Bn.name, ref: Bn.ref };
        if (step) steps.push({ ...step, location: Bn.pts[0], index: idx, lanes: lanesFor(A.lanes, step.modifier), limit: Bn.limit || null });
      }
      steps.push({ type: 'arrive', modifier: '', location: coords[coords.length - 1], name: '', index: coords.length - 1, lanes: null });
      return steps.filter((s, k) => !(k > 0 && s.type === 'new name' && k + 1 < steps.length && steps[k + 1].index - s.index < 2));
    }

    return { header: h, nodes: N, route, snap, lon, lat, memoryBytes: Object.values(S).reduce((a, x) => a + x.byteLength, 0) + N * 9 };
  }

  return { open, hav };
});
