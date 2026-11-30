/* Test helper: a small OSM road network in OPL (as osmium writes it), with known answers: a town grid near Thurrock
   (one-way street, a no-left-turn, lanes, speed limits), a UK roundabout, and a 120 km motorway with slip roads. */
const esc = (s) => String(s).replace(/[^A-Za-z0-9_:.\-;|]/gu, (c) => `%${c.codePointAt(0).toString(16)}%`);
const lines = [], nodes = new Map();
const N = (id, lon, lat) => { nodes.set(id, [lon, lat]); };
const W = (id, tags, ids) => lines.push(`w${id} T${Object.entries(tags).map(([k, v]) => `${esc(k)}=${esc(v)}`).join(',')} N${ids.map((n) => 'n' + n).join(',')}`);
/* Town grid 5x5 near Thurrock, ~140 m blocks. id = 100 + 10*row + col (row 0 = south). */
const g = (r, c) => 100 + 10 * r + c, LON0 = 0.30, LAT0 = 51.46, DX = 0.002, DY = 0.0013;
for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) N(g(r, c), LON0 + c * DX, LAT0 + r * DY);
for (const r of [0, 1, 3, 4]) W(1000 + r, { highway: 'residential', name: `Row ${r} Street` }, [0, 1, 2, 3, 4].map((c) => g(r, c)));
W(1020, { highway: 'primary', name: 'High Street', maxspeed: '30 mph', oneway: 'no', 'turn:lanes:forward': 'left|through|through;right' }, [0, 1, 2, 3].map((c) => g(2, c)));
W(1021, { highway: 'primary', name: 'High Street', maxspeed: '30 mph' }, [g(2, 3), g(2, 4)]);
for (const c of [0, 2, 4]) W(1100 + c, { highway: 'residential', name: `Col ${c} Road`, maxspeed: '20 mph' }, [0, 1, 2, 3, 4].map((r) => g(r, c)));
W(1101, { highway: 'residential', name: 'Col 1 Road', oneway: 'yes' }, [0, 1, 2, 3, 4].map((r) => g(r, 1))); // northbound only
W(1103, { highway: 'residential', name: 'Col 3 Road' }, [0, 1, 2].map((r) => g(r, 3)));
W(1113, { highway: 'residential', name: 'Col 3 North' }, [2, 3, 4].map((r) => g(r, 3)));
/* Roundabout (clockwise, as in the UK): west, north, east, south, with four arms. */
const RC = [0.35, 51.47], RR = 0.0004;
N(201, RC[0] - RR, RC[1]); N(202, RC[0], RC[1] + RR * 0.65); N(203, RC[0] + RR, RC[1]); N(204, RC[0], RC[1] - RR * 0.65);
N(211, RC[0] - 0.003, RC[1]); N(212, RC[0], RC[1] + 0.002); N(213, RC[0] + 0.003, RC[1]); N(214, RC[0], RC[1] - 0.002);
W(2000, { highway: 'primary', junction: 'roundabout' }, [201, 202, 203, 204, 201]);
W(2001, { highway: 'primary', name: 'West Arm' }, [211, 201]); W(2002, { highway: 'primary', name: 'North Arm' }, [202, 212]);
W(2003, { highway: 'primary', name: 'East Arm' }, [203, 213]); W(2004, { highway: 'primary', name: 'South Arm' }, [204, 214]);
/* 120 km motorway (A-road alongside), joined by slip roads at both ends. */
const ML = 51.0, step = 0.0715; // ~5 km
for (let i = 0; i <= 24; i++) { N(3000 + i, 0 + i * step, ML); N(3100 + i, 0 + i * step, ML + 0.03); }
W(3200, { highway: 'motorway', ref: 'M99', maxspeed: '70 mph' }, Array.from({ length: 25 }, (_, i) => 3000 + i));
W(3201, { highway: 'unclassified', name: 'Old Road' }, Array.from({ length: 25 }, (_, i) => 3100 + i));
N(3300, 0.01, ML + 0.01); N(3301, 24 * step - 0.01, ML + 0.01);
W(3202, { highway: 'motorway_link' }, [3100, 3300, 3001]);
W(3203, { highway: 'motorway_link', destination: 'Dover' }, [3023, 3301, 3124]);
W(3204, { highway: 'unclassified', name: 'Back Lane' }, [3101, 3001]); // a second, minor way onto the motorway area (two-way)
/* A station forecourt: 64 footpath junctions with a road 300 m south (the nearest 40 junctions are all footpaths). */
const ST = [0.40, 51.50];
for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) N(4000 + i * 8 + j, ST[0] + (i - 3.5) * 0.0003, ST[1] + (j - 3.5) * 0.0002);
for (let i = 0; i < 8; i++) { W(4100 + i, { highway: 'footway' }, Array.from({ length: 8 }, (_, j) => 4000 + i * 8 + j)); W(4200 + i, { highway: 'footway' }, Array.from({ length: 8 }, (_, j) => 4000 + j * 8 + i)); }
N(4300, ST[0] - 0.006, ST[1] - 0.0027); N(4301, ST[0] + 0.006, ST[1] - 0.0027);
W(4302, { highway: 'residential', name: 'Station Approach' }, [4300, 4301]);
W(4303, { highway: 'footway' }, [4000, 4300]); // forecourt joined to the road
const rel = [`r9001 Ttype=restriction,restriction=no_left_turn Mw1020@from,n${g(2, 3)}@via,w1113@to`, 'r9002 Ttype=restriction,restriction=no_u_turn,except=motorcar Mw1,n1@via,w2@to'];
const opl = [...[...nodes].sort((a, b) => a[0] - b[0]).map(([id, [x, y]]) => `n${id} T x${x.toFixed(7)} y${y.toFixed(7)}`), ...lines, ...rel];

export async function* oplLines() { for (const l of opl) yield l; }
export { opl, g, LON0, LAT0, DX, DY, RC, RR, ML, step, ST };
