/* Aiva Maps core: pure functions shared by the app and the tests (no DOM, no network).
   - Tile maths and a Mapbox Vector Tile (MVT) decoder, so downloaded map tiles can be read on the device.
   - An on-device road router (A*) built from the OpenMapTiles "transportation" layer of downloaded tiles.
   - Turn-by-turn instruction text, lane arrows, sun position (day/night), place categories, label languages. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AivaMapsCore = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';
  const R = 6371008.8, D2R = Math.PI / 180;

  /* ---------- Geometry ---------- */
  function haversine(a, b) { // [lon, lat]
    const dLat = (b[1] - a[1]) * D2R, dLon = (b[0] - a[0]) * D2R;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R);
    const x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R);
    return (Math.atan2(y, x) / D2R + 360) % 360;
  }
  const turnAngle = (inB, outB) => ((outB - inB + 540) % 360) - 180; // -180..180, + = right
  /* Local equirectangular projection around a point, metres. */
  function projector(lat0) { const k = Math.cos(lat0 * D2R) * D2R * R, kl = D2R * R; return (p) => [p[0] * k, p[1] * kl]; }
  function cumulative(coords) { const c = [0]; for (let i = 1; i < coords.length; i++) c.push(c[i - 1] + haversine(coords[i - 1], coords[i])); return c; }
  /* Closest point of a polyline to p: segment index, distance (m), distance along the line (m), the point. */
  function nearestOnLine(coords, p, cum = null, from = 0, to = coords.length - 1) {
    const prj = projector(p[1]), P = prj(p); cum = cum || cumulative(coords);
    let best = { index: from, dist: Infinity, along: 0, point: coords[from] };
    for (let i = Math.max(0, from); i < Math.min(to, coords.length - 1); i++) {
      const A = prj(coords[i]), B = prj(coords[i + 1]), dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy;
      let t = L ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      const X = A[0] + t * dx, Y = A[1] + t * dy, d = Math.hypot(P[0] - X, P[1] - Y);
      if (d < best.dist) {
        const pt = [coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), coords[i][1] + t * (coords[i + 1][1] - coords[i][1])];
        best = { index: i, dist: d, along: cum[i] + t * (cum[i + 1] - cum[i]), point: pt };
      }
    }
    return best;
  }
  function pointAlong(coords, cum, s) {
    if (s <= 0) return coords[0];
    for (let i = 1; i < coords.length; i++) if (cum[i] >= s) { const t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])]; }
    return coords[coords.length - 1];
  }

  /* ---------- Tiles ---------- */
  const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const lat2y = (lat, z) => { const r = Math.max(-85.0511, Math.min(85.0511, lat)) * D2R; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
  const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
  const y2lat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return Math.atan(Math.sinh(n)) / D2R; };
  function tileRange(bbox, z) { // bbox [w,s,e,n]
    const n = 2 ** z;
    return { z, x0: Math.max(0, lon2x(bbox[0], z)), x1: Math.min(n - 1, lon2x(bbox[2], z)), y0: Math.max(0, lat2y(bbox[3], z)), y1: Math.min(n - 1, lat2y(bbox[1], z)) };
  }
  function tilesFor(bbox, zmin, zmax) { const out = []; for (let z = zmin; z <= zmax; z++) { const r = tileRange(bbox, z); for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) out.push([z, x, y]); } return out; }
  function tileCount(bbox, zmin, zmax) { let n = 0; for (let z = zmin; z <= zmax; z++) { const r = tileRange(bbox, z); n += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1); } return n; }
  const tileBBox = (z, x, y) => [x2lon(x, z), y2lat(y + 1, z), x2lon(x + 1, z), y2lat(y, z)];

  /* ---------- Mapbox Vector Tile decoder (spec 2.1) ---------- */
  function Pbf(buf) { this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf); this.pos = 0; this.end = this.buf.length; }
  Pbf.prototype.varint = function () {
    const b = this.buf; let val = 0, shift = 0, byte;
    do { byte = b[this.pos++]; if (shift < 28) val |= (byte & 0x7f) << shift; else val += (byte & 0x7f) * 2 ** shift; shift += 7; } while (byte >= 0x80 && this.pos < this.end);
    return val;
  };
  Pbf.prototype.svarint = function () { const n = this.varint(); return n % 2 === 1 ? (n + 1) / -2 : n / 2; };
  Pbf.prototype.bytes = function () { const len = this.varint(), s = this.pos; this.pos += len; return this.buf.subarray(s, s + len); };
  Pbf.prototype.string = function () { return new TextDecoder().decode(this.bytes()); };
  Pbf.prototype.skip = function (wire) { if (wire === 0) this.varint(); else if (wire === 1) this.pos += 8; else if (wire === 2) this.pos += this.varint(); else if (wire === 5) this.pos += 4; else throw new Error('Unknown wire type ' + wire); };
  function readValue(bytes) {
    const p = new Pbf(bytes); let v = null;
    while (p.pos < p.end) {
      const tag = p.varint(), f = tag >> 3, w = tag & 7;
      if (f === 1) v = p.string();
      else if (f === 2) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 4).getFloat32(0, true); p.pos += 4; }
      else if (f === 3) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 8).getFloat64(0, true); p.pos += 8; }
      else if (f === 4 || f === 5) v = p.varint();
      else if (f === 6) v = p.svarint();
      else if (f === 7) v = !!p.varint();
      else p.skip(w);
    }
    return v;
  }
  function packed(bytes) { const p = new Pbf(bytes), out = []; while (p.pos < p.end) out.push(p.varint()); return out; }
  function decodeGeometry(cmds) {
    const parts = []; let x = 0, y = 0, cur = null, i = 0;
    while (i < cmds.length) {
      const c = cmds[i++], id = c & 7, n = c >> 3;
      if (id === 1 || id === 2) {
        for (let k = 0; k < n; k++) {
          const dx = cmds[i++], dy = cmds[i++];
          x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
          if (id === 1) { cur = [[x, y]]; parts.push(cur); } else cur.push([x, y]);
        }
      } else if (id === 7) { if (cur && cur.length) cur.push(cur[0].slice()); }
    }
    return parts;
  }
  /* Returns { layerName: { extent, features: [{ type, props, parts }] } } for the wanted layers only. */
  function decodeTile(buf, wanted = null) {
    const p = new Pbf(buf), layers = {};
    while (p.pos < p.end) {
      const tag = p.varint();
      if (tag >> 3 !== 3) { p.skip(tag & 7); continue; }
      const lb = p.bytes(), l = new Pbf(lb);
      let name = '', extent = 4096; const feats = [], keys = [], vals = [];
      while (l.pos < l.end) {
        const t = l.varint(), f = t >> 3, w = t & 7;
        if (f === 1) { name = l.string(); if (wanted && !wanted.includes(name)) break; }
        else if (f === 2) feats.push(l.bytes());
        else if (f === 3) keys.push(l.string());
        else if (f === 4) vals.push(readValue(l.bytes()));
        else if (f === 5) extent = l.varint();
        else l.skip(w);
      }
      if (!name || (wanted && !wanted.includes(name))) continue;
      layers[name] = {
        extent, features: feats.map((fb) => {
          const fp = new Pbf(fb); let type = 0, tags = [], geom = [];
          while (fp.pos < fp.end) {
            const t = fp.varint(), f = t >> 3, w = t & 7;
            if (f === 2) tags = packed(fp.bytes()); else if (f === 3) type = fp.varint(); else if (f === 4) geom = packed(fp.bytes()); else fp.skip(w);
          }
          const props = {};
          for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
          return { type, props, parts: decodeGeometry(geom) };
        })
      };
    }
    return layers;
  }
  /* Tile pixel -> [lon, lat] */
  function tileToLonLat(z, x, y, extent) {
    const n = 2 ** z;
    return (px, py) => { const lon = ((x + px / extent) / n) * 360 - 180, yy = Math.PI * (1 - (2 * (y + py / extent)) / n); return [lon, Math.atan(Math.sinh(yy)) / D2R]; };
  }

  /* ---------- On-device router ---------- */
  const CAR_KMH = { motorway: 100, trunk: 80, primary: 60, secondary: 50, tertiary: 40, minor: 30, service: 15, track: 12 };
  function edgeRule(mode, pr) {
    const cls = pr.class, sub = pr.subclass || '', access = pr.access;
    if (['rail', 'transit', 'aerialway', 'raceway', 'bus_guideway', 'busway', 'ferry', 'pier'].includes(cls)) return null;
    if (mode === 'car') {
      if (access === 'no') return null;
      if (cls === 'service' && sub === 'parking_aisle') return { kmh: 8, oneway: pr.oneway || 0 };
      if (!CAR_KMH[cls] || cls === 'track') return null;
      return { kmh: pr.ramp ? Math.min(60, CAR_KMH[cls]) : CAR_KMH[cls], oneway: pr.oneway || 0 };
    }
    if (mode === 'bike') {
      if (cls === 'motorway' || pr.bicycle === 'no' || (cls === 'path' && !['cycleway', 'path', 'bridleway', 'track'].includes(sub) && pr.bicycle !== 'yes' && pr.bicycle !== 'designated')) return null;
      return { kmh: cls === 'path' || cls === 'track' ? 13 : cls === 'trunk' || cls === 'primary' ? 15 : 16, oneway: pr.oneway || 0, penalty: cls === 'trunk' ? 2 : cls === 'primary' ? 1.3 : 1 };
    }
    if (cls === 'motorway' || pr.foot === 'no' || (cls === 'trunk' && pr.expressway)) return null;
    return { kmh: sub === 'steps' ? 2.5 : 4.8, oneway: 0, penalty: cls === 'trunk' || cls === 'primary' ? 1.2 : 1 };
  }
  /* Builds a routable graph from decoded tiles: [{ z, x, y, layers }] using their transportation layer. */
  function buildGraph(tiles, mode) {
    const CELL = 1e-5, nodes = [], adj = [], cells = new Map(), segs = [];
    const keyOf = (cx, cy) => cx * 73856093 ^ cy * 19349663;
    function node(pt) {
      const cx = Math.round(pt[0] / CELL), cy = Math.round(pt[1] / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const list = cells.get(keyOf(cx + dx, cy + dy));
        if (list) for (const id of list) if (haversine(nodes[id], pt) < 1.5) return id;
      }
      const id = nodes.length; nodes.push(pt); adj.push([]);
      const k = keyOf(cx, cy); (cells.get(k) || cells.set(k, []).get(k)).push(id);
      return id;
    }
    function link(a, b, rule, cls) {
      if (a === b) return;
      const d = haversine(nodes[a], nodes[b]), cost = (d / (rule.kmh / 3.6)) * (rule.penalty || 1);
      if (rule.oneway !== -1) adj[a].push({ to: b, cost, d, cls });
      if (rule.oneway !== 1) adj[b].push({ to: a, cost, d, cls });
    }
    for (const t of tiles) {
      const tr = t.layers.transportation; if (!tr) continue;
      const toLL = tileToLonLat(t.z, t.x, t.y, tr.extent);
      for (const f of tr.features) {
        if (f.type !== 2) continue;
        const rule = edgeRule(mode, f.props); if (!rule) continue;
        for (const part of f.parts) {
          let prev = null;
          for (const [px, py] of part) {
            const id = node(toLL(px, py));
            if (prev !== null && prev !== id) { link(prev, id, rule, f.props.class); segs.push([prev, id, rule, f.props.class]); }
            prev = id;
          }
        }
      }
    }
    /* Tile edges: a road clipped at a tile edge ends in a point that is not a real junction. Join any such loose end to
       the closest road segment within 3 m, so routes continue across tiles. */
    const original = nodes.length, nbr = Array.from({ length: original }, () => new Set());
    for (let i = 0; i < original; i++) for (const e of adj[i]) { nbr[i].add(e.to); nbr[e.to].add(i); }
    const segCell = new Map(), SC = 2e-4;
    segs.forEach((s, i) => {
      const a = nodes[s[0]], b = nodes[s[1]];
      for (let cx = Math.floor(Math.min(a[0], b[0]) / SC); cx <= Math.floor(Math.max(a[0], b[0]) / SC); cx++)
        for (let cy = Math.floor(Math.min(a[1], b[1]) / SC); cy <= Math.floor(Math.max(a[1], b[1]) / SC); cy++) { const k = keyOf(cx, cy); (segCell.get(k) || segCell.set(k, []).get(k)).push(i); }
    });
    for (let id = 0; id < original; id++) {
      if (nbr[id].size !== 1) continue; // only loose ends
      const p = nodes[id], k = keyOf(Math.floor(p[0] / SC), Math.floor(p[1] / SC));
      let best = null;
      for (const si of segCell.get(k) || []) {
        const s = segs[si]; if (s[0] === id || s[1] === id || nbr[id].has(s[0]) && nbr[id].has(s[1])) continue;
        const n = nearestOnLine([nodes[s[0]], nodes[s[1]]], p);
        if (n.dist < 3 && (!best || n.dist < best.dist)) best = { si, dist: n.dist, point: n.point };
      }
      if (best) {
        const s = segs[best.si], mid = nodes.length; nodes.push(best.point); adj.push([]);
        link(s[0], mid, s[2], s[3]); link(mid, s[1], s[2], s[3]);
        const joint = { kmh: 5, oneway: 0 }; link(id, mid, joint, s[3]);
      }
    }
    return { nodes, adj, mode };
  }
  function nearestNode(g, p, maxM = 400) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < g.nodes.length; i++) { if (!g.adj[i].length) continue; const d = haversine(g.nodes[i], p); if (d < bd) { bd = d; best = i; } }
    return bd <= maxM ? { id: best, dist: bd } : null;
  }
  function astar(g, s, t, maxKmh = 110) {
    const n = g.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const v = maxKmh / 3.6, h = (i) => haversine(g.nodes[i], g.nodes[t]) / v;
    const heap = [[h(s), s]]; dist[s] = 0;
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    let visited = 0;
    while (heap.length) {
      const [, u] = pop(); if (done[u]) continue; done[u] = 1; visited++;
      if (u === t) break;
      for (const e of g.adj[u]) { const nd = dist[u] + e.cost; if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; push([nd + h(e.to), e.to]); } }
    }
    if (!Number.isFinite(dist[t])) return null;
    const path = []; for (let u = t; u !== -1; u = prev[u]) path.push(u);
    path.reverse();
    return { path, seconds: dist[t], visited };
  }
  /* Turns a node path into a route with steps; names(pt) may return the street name near a point. */
  function pathToRoute(g, path, seconds, names = () => '') {
    const coords = path.map((i) => g.nodes[i]), cum = cumulative(coords), steps = [];
    const dirName = (b) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(b / 45) % 8];
    steps.push({ type: 'depart', modifier: '', location: coords[0], name: names(coords[0], coords[Math.min(1, coords.length - 1)]), bearingAfter: Math.round(bearing(coords[0], coords[Math.min(1, coords.length - 1)])), dir: dirName(bearing(coords[0], coords[Math.min(1, coords.length - 1)])), index: 0 });
    let lastIdx = 0;
    for (let i = 1; i < coords.length - 1; i++) {
      if (cum[i] - cum[lastIdx] < 25) continue;
      let a = i - 1; while (a > 0 && haversine(coords[a], coords[i]) < 12) a--;
      let b = i + 1; while (b < coords.length - 1 && haversine(coords[i], coords[b]) < 12) b++;
      const ang = turnAngle(bearing(coords[a], coords[i]), bearing(coords[i], coords[b])), abs = Math.abs(ang);
      const junction = g.adj[path[i]].length > 2;
      if (abs < 30 || (!junction && abs < 70)) continue;
      const side = ang > 0 ? 'right' : 'left';
      const modifier = abs > 150 ? 'uturn' : abs > 110 ? 'sharp ' + side : abs > 45 ? side : 'slight ' + side;
      steps.push({ type: 'turn', modifier, location: coords[i], name: names(coords[i], coords[b]), index: i });
      lastIdx = i;
    }
    steps.push({ type: 'arrive', modifier: '', location: coords[coords.length - 1], name: '', index: coords.length - 1 });
    for (let k = 0; k < steps.length; k++) {
      const end = k + 1 < steps.length ? steps[k + 1].index : steps[k].index;
      steps[k].distance = Math.round(cum[end] - cum[steps[k].index]);
      steps[k].lanes = null;
    }
    /* Drop turns that keep the same street name within 40 m of the previous turn (map wiggles). */
    const clean = steps.filter((s, k) => k === 0 || s.type === 'arrive' || !(s.distance < 15 && s.name && s.name === steps[k - 1].name));
    return { coords, distance: Math.round(cum[cum.length - 1]), duration: Math.round(seconds), steps: clean };
  }

  /* ---------- Instructions ---------- */
  const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  /* Returns { key, vars } so the sentence can be translated once per template and filled with names afterwards. */
  function instructionParts(st) {
    const name = st.name && st.ref && !st.name.includes(st.ref) ? `${st.name} (${st.ref})` : st.name || st.ref || '';
    const onto = name ? '_onto' : '', mod = st.modifier || 'straight', dest = st.destinations ? String(st.destinations).split(':').pop().split(',')[0].trim() : '';
    switch (st.type) {
      case 'depart': return { key: `depart${name ? '_on' : ''}`, vars: { name, dir: st.dir || '' } };
      case 'arrive': return { key: st.modifier === 'left' ? 'arrive_left' : st.modifier === 'right' ? 'arrive_right' : 'arrive', vars: {} };
      case 'roundabout': case 'rotary': return { key: `roundabout_exit${onto}`, vars: { name, n: ORD[st.exit] || String(st.exit || 1) } };
      case 'exit roundabout': case 'exit rotary': return { key: `roundabout_leave${onto}`, vars: { name } };
      case 'fork': return { key: `fork_${/left/.test(mod) ? 'left' : 'right'}${onto}`, vars: { name } };
      case 'merge': return { key: `merge${onto}`, vars: { name } };
      case 'on ramp': return { key: `ramp_${/left/.test(mod) ? 'left' : 'right'}${onto}`, vars: { name } };
      case 'off ramp': return { key: `exit_${/left/.test(mod) ? 'left' : 'right'}${dest ? '_towards' : ''}`, vars: { dest } };
      case 'end of road': return { key: `end_${/left/.test(mod) ? 'left' : 'right'}${onto}`, vars: { name } };
      case 'new name': case 'continue': if (mod === 'uturn') return { key: 'uturn', vars: {} }; return { key: `continue${onto}`, vars: { name } };
      default:
        if (mod === 'uturn') return { key: 'uturn', vars: {} };
        if (mod === 'straight') return { key: `straight${onto}`, vars: { name } };
        return { key: `turn_${mod.replace(' ', '_')}${onto}`, vars: { name } };
    }
  }
  const TEMPLATES = {
    depart: 'Head {dir}', depart_on: 'Head {dir} on {name}', arrive: 'You have arrived at your destination', arrive_left: 'Your destination is on the left', arrive_right: 'Your destination is on the right',
    roundabout_exit: 'At the roundabout, take the {n} exit', roundabout_exit_onto: 'At the roundabout, take the {n} exit onto {name}', roundabout_leave: 'Leave the roundabout', roundabout_leave_onto: 'Leave the roundabout onto {name}',
    fork_left: 'Keep left at the fork', fork_left_onto: 'Keep left at the fork onto {name}', fork_right: 'Keep right at the fork', fork_right_onto: 'Keep right at the fork onto {name}',
    merge: 'Merge', merge_onto: 'Merge onto {name}', ramp_left: 'Take the ramp on the left', ramp_left_onto: 'Take the ramp on the left onto {name}', ramp_right: 'Take the ramp on the right', ramp_right_onto: 'Take the ramp on the right onto {name}',
    exit_left: 'Take the exit on the left', exit_left_towards: 'Take the exit on the left towards {dest}', exit_right: 'Take the exit on the right', exit_right_towards: 'Take the exit on the right towards {dest}',
    end_left: 'At the end of the road, turn left', end_left_onto: 'At the end of the road, turn left onto {name}', end_right: 'At the end of the road, turn right', end_right_onto: 'At the end of the road, turn right onto {name}',
    continue: 'Continue', continue_onto: 'Continue onto {name}', uturn: 'Make a U-turn', straight: 'Go straight on', straight_onto: 'Go straight on onto {name}',
    turn_left: 'Turn left', turn_left_onto: 'Turn left onto {name}', turn_right: 'Turn right', turn_right_onto: 'Turn right onto {name}',
    turn_slight_left: 'Bear left', turn_slight_left_onto: 'Bear left onto {name}', turn_slight_right: 'Bear right', turn_slight_right_onto: 'Bear right onto {name}',
    turn_sharp_left: 'Turn sharp left', turn_sharp_left_onto: 'Turn sharp left onto {name}', turn_sharp_right: 'Turn sharp right', turn_sharp_right_onto: 'Turn sharp right onto {name}',
    in_dist: 'In {dist}, {instr}', then: 'Then {instr}', rerouting: 'Recalculating the route', offroute_offline: 'You are off the route. Calculating a new route offline'
  };
  const CHINESE_VOICE = { 'zh-CN': {
    depart: '开始导航', depart_on: '沿{name}出发', arrive: '已到达目的地', arrive_left: '目的地在左侧', arrive_right: '目的地在右侧',
    roundabout_exit: '在环岛走第{n}个出口', roundabout_exit_onto: '在环岛走第{n}个出口，驶入{name}',
    roundabout_leave: '驶出环岛', roundabout_leave_onto: '驶出环岛，进入{name}',
    fork_left: '在岔路口靠左', fork_left_onto: '在岔路口靠左，驶入{name}', fork_right: '在岔路口靠右', fork_right_onto: '在岔路口靠右，驶入{name}',
    merge: '汇入车流', merge_onto: '并入{name}', ramp_left: '驶入左侧匝道', ramp_left_onto: '经左侧匝道驶入{name}',
    ramp_right: '驶入右侧匝道', ramp_right_onto: '经右侧匝道驶入{name}',
    exit_left: '从左侧出口驶出', exit_left_towards: '从左侧出口驶向{dest}', exit_right: '从右侧出口驶出', exit_right_towards: '从右侧出口驶向{dest}',
    end_left: '在道路尽头左转', end_left_onto: '在道路尽头左转进入{name}', end_right: '在道路尽头右转', end_right_onto: '在道路尽头右转进入{name}',
    continue: '继续前行', continue_onto: '继续沿{name}前行', uturn: '掉头', straight: '直行', straight_onto: '直行进入{name}',
    turn_left: '左转', turn_left_onto: '左转进入{name}', turn_right: '右转', turn_right_onto: '右转进入{name}',
    turn_slight_left: '向左前方行驶', turn_slight_left_onto: '向左前方驶入{name}', turn_slight_right: '向右前方行驶', turn_slight_right_onto: '向右前方驶入{name}',
    turn_sharp_left: '向左急转', turn_sharp_left_onto: '向左急转进入{name}', turn_sharp_right: '向右急转', turn_sharp_right_onto: '向右急转进入{name}',
    in_dist: '{dist}后，{instr}', then: '随后，{instr}', rerouting: '正在重新规划路线', offroute_offline: '已偏离路线，正在离线重新规划',
    metres: '米', kilometres: '公里', miles: '英里', yards: '码'
  } };
  const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  function instruction(st, templates = TEMPLATES) { const { key, vars } = instructionParts(st); if (vars.n && templates === CHINESE_VOICE['zh-CN']) vars.n = st.exit || 1; return fill(templates[key] || TEMPLATES[key] || '', vars).replace(/\s+/g, ' ').trim(); }
  function formatDistance(m, units = 'metric') {
    if (units === 'imperial') { const yd = m / 0.9144; if (yd < 300) return `${Math.max(10, Math.round(yd / 10) * 10)} yards`; const mi = m / 1609.344; return mi < 10 ? `${mi.toFixed(1).replace(/\.0$/, '')} ${mi.toFixed(1) === '1.0' ? 'mile' : 'miles'}` : `${Math.round(mi)} miles`; }
    if (m < 1000) return `${Math.max(10, Math.round(m / (m < 200 ? 10 : 50)) * (m < 200 ? 10 : 50))} metres`;
    return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(/\.0$/, '')} kilometres`;
  }
  const formatDuration = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim(); };
  /* Lane arrows: each lane as text glyphs, marking the lanes to use. */
  const ARROW = { left: '↰', 'slight left': '↖', 'sharp left': '↙', straight: '↑', right: '↱', 'slight right': '↗', 'sharp right': '↘', uturn: '↶', merge_to_left: '↖', merge_to_right: '↗' };
  const laneGlyphs = (lanes) => (lanes || []).map((l) => ({ glyph: (l.indications.length ? l.indications : ['straight']).map((i) => ARROW[i] || '↑').join(''), valid: l.valid }));

  /* ---------- Sun position (NOAA approximation), for automatic day/night ---------- */
  function sunAltitude(date, lat, lon) {
    const d = date.getTime() / 86400000 - 10957.5, g = (357.529 + 0.98560028 * d) * D2R, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R, e = (23.439 - 0.00000036 * d) * D2R;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = ((gmst * 15 + lon) * D2R) - ra;
    return Math.asin(Math.sin(lat * D2R) * Math.sin(dec) + Math.cos(lat * D2R) * Math.cos(dec) * Math.cos(ha)) / D2R;
  }
  const isNight = (date, lat, lon) => sunAltitude(date, lat, lon) < -4;

  /* ---------- Place categories (OpenMapTiles poi classes/subclasses) ---------- */
  const CATEGORIES = [
    { id: 'hospital', icon: '🏥', label: 'Hospitals', match: { class: ['hospital'], subclass: ['hospital', 'clinic', 'doctors'] }, emergency: true },
    { id: 'pharmacy', icon: '💊', label: 'Pharmacies', match: { class: ['pharmacy'], subclass: ['pharmacy', 'chemist'] }, emergency: true },
    { id: 'police', icon: '🚓', label: 'Police', match: { class: ['police'], subclass: ['police'] }, emergency: true },
    { id: 'toilets', icon: '🚻', label: 'Toilets', match: { class: ['toilets'], subclass: ['toilets'] } },
    { id: 'fuel', icon: '⛽', label: 'Fuel', match: { class: ['fuel'], subclass: ['fuel'] } },
    { id: 'ev', icon: '🔌', label: 'EV charging', match: { subclass: ['charging_station'] } },
    { id: 'parking', icon: '🅿️', label: 'Parking', match: { class: ['parking'], subclass: ['parking', 'parking_entrance'] } },
    { id: 'supermarket', icon: '🛒', label: 'Supermarkets', match: { subclass: ['supermarket', 'convenience', 'grocery'] } },
    { id: 'restaurant', icon: '🍽️', label: 'Restaurants', match: { class: ['restaurant', 'fast_food'], subclass: ['restaurant', 'fast_food', 'food_court'] } },
    { id: 'cafe', icon: '☕', label: 'Cafés', match: { class: ['cafe'], subclass: ['cafe'] } },
    { id: 'hotel', icon: '🏨', label: 'Hotels', match: { class: ['lodging'], subclass: ['hotel', 'motel', 'hostel', 'guest_house', 'apartment'] } },
    { id: 'atm', icon: '🏧', label: 'ATMs & banks', match: { class: ['bank'], subclass: ['atm', 'bank', 'bureau_de_change'] } },
    { id: 'rail', icon: '🚆', label: 'Stations', match: { class: ['railway'], subclass: ['station', 'halt', 'subway', 'tram_stop', 'subway_entrance'] } },
    { id: 'metro', icon: '🚇', label: 'Metro', match: { subclass: ['subway', 'subway_entrance'] } },
    { id: 'tram', icon: '🚊', label: 'Tram stops', match: { subclass: ['tram_stop'] } },
    { id: 'bus', icon: '🚌', label: 'Bus stops', match: { class: ['bus'], subclass: ['bus_stop', 'bus_station'] } },
    { id: 'ferry', icon: '⛴️', label: 'Ferry terminals', match: { class: ['ferry_terminal'], subclass: ['ferry_terminal'] } },
    { id: 'mall', icon: '🛍️', label: 'Shopping centres', match: { subclass: ['mall', 'department_store'] } },
    { id: 'attraction', icon: '🏛️', label: 'Attractions', match: { class: ['attraction', 'museum', 'monument', 'castle', 'art_gallery', 'theatre', 'zoo'], subclass: ['attraction', 'museum', 'viewpoint', 'monument', 'castle', 'gallery', 'theme_park', 'zoo'] } },
    { id: 'airport', icon: '✈️', label: 'Airports', match: { subclass: ['aerodrome', 'airport', 'terminal'] }, layer: 'aerodrome_label' }
  ];
  /* ---------- Driving side ----------
     Live routes carry OpenStreetMap's driving side per step (OSRM "driving_side"). Offline routes use these regions,
     drawn only around left-hand-traffic countries whose neighbours also drive on the left (or are sea), so a wrong
     answer is unlikely; anywhere else is right-hand traffic. */
  const LEFT_HAND = [
    [-10.7, 49.85, 1.9, 60.95], /* Great Britain, Ireland, Isle of Man */ [122.9, 24.0, 146.0, 45.6], /* Japan */
    [112.9, -44.0, 154.0, -10.0], /* Australia */ [165.8, -47.4, 179.0, -34.0], /* New Zealand */
    [72.5, 8.0, 89.0, 28.5], /* India, Nepal, Bangladesh */ [79.5, 5.8, 82.0, 9.9], /* Sri Lanka */
    [16.0, -35.0, 33.0, -22.0], /* South Africa, Lesotho, Eswatini, Botswana, Namibia (south) */
    [31.0, -11.8, 41.9, 4.6], /* Kenya, Tanzania, Uganda */ [113.8, 22.1, 114.5, 22.6], /* Hong Kong, Macau */
    [103.6, 1.15, 104.1, 1.48], /* Singapore */ [100.0, 0.85, 104.4, 6.7], /* Peninsular Malaysia */ [-61.0, 10.0, -60.5, 10.9] /* Trinidad */
  ];
  const drivesLeftAt = (lon, lat) => LEFT_HAND.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);
  /* Roundabout symbol: clockwise where traffic keeps left, anticlockwise where it keeps right. */
  const roundaboutGlyph = (side) => (side === 'left' ? '↻' : '↺');
  const categoryMatches = (cat, props) => (cat.match.class || []).includes(props.class) || (cat.match.subclass || []).includes(props.subclass);

  /* ---------- Label languages ---------- */
  /* Map-label fields published by OpenMapTiles for each language Aiva offers. Sorani (ckb) has no field of its own in
     the tiles, so it uses the Kurdish field, then Arabic-script names. */
  const LABEL_FIELDS = {
    local: [], en: ['name:en', 'name_en', 'name:latin'], ar: ['name:ar'], ckb: ['name:ckb', 'name:ku', 'name:ar', 'name:fa'], fa: ['name:fa', 'name:ar'], tr: ['name:tr', 'name:latin'],
    'zh-Hans': ['name:zh-Hans', 'name:zh'], 'zh-Hant': ['name:zh-Hant', 'name:zh'], fr: ['name:fr', 'name:latin'], de: ['name:de', 'name_de', 'name:latin'], es: ['name:es', 'name:latin'],
    ru: ['name:ru'], ja: ['name:ja'], ko: ['name:ko'], hi: ['name:hi'], it: ['name:it', 'name:latin'], pt: ['name:pt', 'name:latin'], nl: ['name:nl', 'name:latin'], pl: ['name:pl', 'name:latin'],
    uk: ['name:uk'], he: ['name:he'], ur: ['name:ur'], th: ['name:th'], vi: ['name:vi'], id: ['name:id', 'name:latin'], el: ['name:el'], hy: ['name:hy'], ka: ['name:ka'], az: ['name:az']
  };
  /* MapLibre expression for a label: chosen language (with fallbacks) or local name; bilingual adds the local name
     on a second line when it differs. */
  function labelExpression(lang, bilingual) {
    const fields = LABEL_FIELDS[lang] || [];
    const chosen = ['coalesce', ...fields.map((f) => ['get', f]), ['get', 'name']];
    if (!fields.length) return ['coalesce', ['get', 'name'], ['get', 'name:latin']];
    if (!bilingual) return chosen;
    const first = ['coalesce', ...fields.map((f) => ['get', f])];
    return ['case', ['all', ['has', 'name'], ['!=', first, ['get', 'name']], ['to-boolean', first]], ['concat', first, '\n', ['get', 'name']], chosen];
  }
  const nameIn = (props, lang) => { for (const f of LABEL_FIELDS[lang] || []) if (props[f]) return props[f]; return props.name || props['name:latin'] || props.name_en || ''; };

  /* ---------- Assistant: plain-English intents (other languages are translated to English first) ---------- */
  const CATEGORY_WORDS = {
    hospital: /hospital|a&e|emergency room|clinic|doctor/, pharmacy: /pharmac|chemist|drugstore|medicine/, police: /police/, toilets: /toilet|restroom|bathroom|\bwc\b|loo/,
    fuel: /petrol|gas station|fuel/, ev: /charg|\bev\b|electric car/, parking: /park(ing)?\b|car park/, supermarket: /supermarket|grocer|food shop/, restaurant: /restaurant|eat|food|dinner|lunch/,
    cafe: /caf[eé]|coffee/, hotel: /hotel|hostel|stay|accommodation/, atm: /\batm\b|cash|bank|money/, metro: /metro|subway|underground/, tram: /\btram/, rail: /train|station/, bus: /\bbus/, ferry: /ferry/,
    mall: /mall|shopping cent/, attraction: /attraction|sight|museum|things to (do|see)|tourist/, airport: /airport/
  };
  function parseIntent(text) {
    const t = String(text || '').toLowerCase().trim();
    const mode = /\b(walk|walking|on foot)\b/.test(t) ? 'foot' : /\b(bike|cycle|cycling|bicycle)\b/.test(t) ? 'bike' : /\b(drive|driving|car)\b/.test(t) ? 'car' : null;
    const to = /(?:directions?|route|way|navigate|take me|get|go|drive|walk|cycle)\s+(?:me\s+)?to\s+(.+?)(?:\s+by\s+\w+|\s+on foot)?[?.!]*$/.exec(t) || /^to\s+(.+)$/.exec(t);
    if (to && to[1] && !/^(the )?(nearest|closest)\b/.test(to[1])) return { type: 'route', place: to[1].trim(), mode };
    if (/where am i|my location|current location/.test(t)) return { type: 'whereami' };
    if (/weather|forecast|\brain(ing|y)?\b|temperature/.test(t)) return { type: 'weather' };
    for (const [id, re] of Object.entries(CATEGORY_WORDS)) if (re.test(t)) return { type: 'nearby', category: id, route: /nearest|closest|take me|directions|route/.test(t), mode };
    return { type: 'search', place: t.replace(/^(find|search for|search|show( me)?|where is|where's)\s+/, '').replace(/[?.!]+$/, '') };
  }

  return {
    haversine, bearing, turnAngle, cumulative, nearestOnLine, pointAlong, projector,
    lon2x, lat2y, x2lon, y2lat, tileRange, tilesFor, tileCount, tileBBox, decodeTile, tileToLonLat,
    buildGraph, nearestNode, astar, pathToRoute, edgeRule,
    instructionParts, instruction, TEMPLATES, CHINESE_VOICE, fill, formatDistance, formatDuration, laneGlyphs,
    sunAltitude, isNight, CATEGORIES, categoryMatches, drivesLeftAt, roundaboutGlyph, LABEL_FIELDS, labelExpression, nameIn, parseIntent
  };
});
