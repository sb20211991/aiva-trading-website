/* Test helper: encodes Mapbox Vector Tiles from plain geometry, so map tiles with known content can be decoded and
   routed in tests. layers: { name: [{ type: 1|2|3, props, points: [[x, y], ...] }] } in tile pixels (extent 4096). */
function writer() { const b = []; const varint = (n) => { while (n > 127) { b.push((n & 127) | 128); n = Math.floor(n / 128); } b.push(n); }; return { b, varint }; }
const bytesOf = (fn) => { const w = writer(); fn(w); return w.b; };
const zz = (n) => (n << 1) ^ (n >> 31);
const str = (s) => [...new TextEncoder().encode(s)];
function field(w, num, wire, payload) { w.varint((num << 3) | wire); if (wire === 2) { w.varint(payload.length); for (const x of payload) w.b.push(x); } else w.varint(payload); }
function geom(type, points) {
  const cmds = []; let x = 0, y = 0;
  points.forEach(([px, py], i) => { if (i === 0) cmds.push(1 | (1 << 3)); if (i === 1 && type !== 1) cmds.push(2 | ((points.length - 1) << 3)); cmds.push(zz(px - x), zz(py - y)); x = px; y = py; });
  if (type === 3) cmds.push(7 | (1 << 3));
  return cmds;
}
export function encodeTile(layers) {
  return Uint8Array.from(bytesOf((w) => {
    for (const [name, feats] of Object.entries(layers)) {
      const keys = [], vals = [], idx = (arr, v) => { let i = arr.indexOf(v); if (i < 0) { arr.push(v); i = arr.length - 1; } return i; };
      const fb = feats.map((f) => bytesOf((fw) => {
        const tags = []; for (const [k, v] of Object.entries(f.props)) tags.push(idx(keys, k), idx(vals, v));
        field(fw, 2, 2, bytesOf((tw) => tags.forEach((t) => tw.varint(t))));
        field(fw, 3, 0, f.type);
        field(fw, 4, 2, bytesOf((gw) => geom(f.type, f.points).forEach((c) => gw.varint(c))));
      }));
      field(w, 3, 2, bytesOf((lw) => {
        field(lw, 15, 0, 2); field(lw, 1, 2, str(name));
        fb.forEach((b) => field(lw, 2, 2, b));
        keys.forEach((k) => field(lw, 3, 2, str(k)));
        vals.forEach((v) => field(lw, 4, 2, bytesOf((vw) => (typeof v === 'string' ? field(vw, 1, 2, str(v)) : field(vw, 5, 0, v)))));
        field(lw, 5, 0, 4096);
      }));
    }
  }));
}
