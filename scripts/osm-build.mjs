// Builds data/map-<tag>.json from the raw Overpass extract in data/raw/:
//   land:  coastline ways stitched into land polygons, clipped to the box (land is on the left of OSM coastlines)
//   rail:  selected route relations (MTR lines, Peak Tram, cross-border high-speed rail, Shenzhen metro lines)
// Coordinates stay in WGS-84 as OSM has them. Data © OpenStreetMap contributors, ODbL.
// Usage: node scripts/osm-build.mjs [tag]     (default hk; box from the raw fetch, see BOX below)
import fs from 'node:fs';

const TAG = process.argv[2] || 'hk';
const BOX = { s: 22.15, w: 113.82, n: 22.65, e: 114.45 };
const TOL = 0.00025;          // ~25 m simplification
const MIN_AREA = 0.000004;    // drop islets smaller than ~0.05 km²

// ---------- geometry helpers ----------
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, idx = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const d = len < 1e-12 ? Math.hypot(pts[i][0] - x1, pts[i][1] - y1) : Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / len;
      if (d > best) { best = d; idx = i; }
    }
    if (best > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const area = r => { let s = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; s += x1 * y2 - x2 * y1; } return s / 2; };
const inside = ([x, y]) => x >= BOX.w && x <= BOX.e && y >= BOX.s && y <= BOX.n;
// position along the box boundary, counter-clockwise from the south-west corner: 0..4
function perim([x, y]) {
  const fx = (x - BOX.w) / (BOX.e - BOX.w), fy = (y - BOX.s) / (BOX.n - BOX.s), eps = 1e-9;
  if (Math.abs(fy) < eps) return fx;                 // south edge, west → east
  if (Math.abs(fx - 1) < eps) return 1 + fy;         // east edge, south → north
  if (Math.abs(fy - 1) < eps) return 2 + (1 - fx);   // north edge, east → west
  return 3 + (1 - fy);                               // west edge, north → south
}
const corner = t => [[BOX.w, BOX.s], [BOX.e, BOX.s], [BOX.e, BOX.n], [BOX.w, BOX.n]][t % 4];
// clip segment p→q to the box (Liang–Barsky); returns [t0, t1] or null
function clipSeg(p, q) {
  let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - BOX.w], [dx, BOX.e - p[0]], [-dy, p[1] - BOX.s], [dy, BOX.n - p[1]]]) {
    if (pp === 0) { if (qq < 0) return null; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [t0, t1];
}
const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
// split a polyline into the pieces inside the box; pieces that cross the edge start/end exactly on it
function clipLine(pts) {
  const out = []; let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const c = clipSeg(pts[i], pts[i + 1]);
    if (!c) { if (cur) { out.push(cur); cur = null; } continue; }
    const a = lerp(pts[i], pts[i + 1], c[0]), b = lerp(pts[i], pts[i + 1], c[1]);
    if (!cur) cur = [a];
    cur.push(b);
    if (c[1] < 1) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

// ---------- land ----------
const coast = JSON.parse(fs.readFileSync(`data/raw/osm-${TAG}-coast.json`, 'utf8')).elements.filter(e => e.type === 'way' && e.geometry);
// stitch ways that share end nodes into chains
const byStart = new Map();
for (const w of coast) byStart.set(w.nodes[0], w);
const used = new Set(); const chains = [];
for (const w of coast) {
  if (used.has(w.id)) continue;
  // walk back to the start of the chain
  let head = w; const seen = new Set([w.id]);
  for (;;) { const prev = coast.find(x => !seen.has(x.id) && !used.has(x.id) && x.nodes[x.nodes.length - 1] === head.nodes[0]); if (!prev) break; seen.add(prev.id); head = prev; }
  const pts = []; let cur = head;
  while (cur && !used.has(cur.id)) {
    used.add(cur.id);
    const g = cur.geometry.map(p => [p.lon, p.lat]);
    pts.push(...(pts.length ? g.slice(1) : g));
    cur = byStart.get(cur.nodes[cur.nodes.length - 1]);
  }
  const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
  chains.push({ pts, closed });
}
const rings = []; const pieces = [];
for (const c of chains) {
  if (c.closed && c.pts.every(inside)) { rings.push(c.pts.slice(0, -1)); continue; }
  for (const p of clipLine(c.pts)) {
    const onEdge = q => !inside([q[0] + 1e-9, q[1]]) || !inside([q[0] - 1e-9, q[1]]) || !inside([q[0], q[1] + 1e-9]) || !inside([q[0], q[1] - 1e-9]);
    if (p.length >= 2 && onEdge(p[0]) && onEdge(p[p.length - 1])) pieces.push({ pts: p, a: perim(p[0]), b: perim(p[p.length - 1]) });
  }
}
// close pieces along the box edge, counter-clockwise (land stays on the left)
const left = new Set(pieces.map((_, i) => i));
while (left.size) {
  const first = left.values().next().value; let i = first; const ring = [];
  for (let guard = 0; guard < 10000; guard++) {
    left.delete(i); ring.push(...pieces[i].pts);
    const from = pieces[i].b;
    // next piece whose start comes first going counter-clockwise from here
    let best = null, bestD = Infinity;
    for (const j of [...left, first]) { const d = (pieces[j].a - from + 4) % 4; if (d < bestD && !(j === i && d === 0)) { bestD = d; best = j; } }
    // walk the box corners between
    let t = from;
    for (let k = Math.floor(from) + 1; k <= from + bestD; k++) { if (k > t) ring.push(corner(k)); }
    if (best === first || best === null) break;
    i = best;
  }
  rings.push(ring);
}
const land = rings.map(r => simplify([...r, r[0]], TOL).slice(0, -1)).filter(r => r.length >= 3 && Math.abs(area(r)) >= MIN_AREA)
  .map(r => r.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]));
const neg = land.filter(r => area(r) < 0).length;
console.log(`coast: ${coast.length} ways → ${chains.length} chains (${chains.filter(c => c.closed).length} closed), ${pieces.length} edge pieces → ${land.length} land rings kept (${neg} clockwise)`);

// ---------- rail ----------
const rail = JSON.parse(fs.readFileSync(`data/raw/osm-${TAG}-rail.json`, 'utf8')).elements.filter(e => e.type === 'relation');
const pick = [];
const want = r => {
  const t = r.tags || {};
  if (t.route === 'subway' && /MTR/.test(t.network || '')) return { kind: 'mtr', key: t.ref, name: (t.name || '').replace(/^港鐵/, '').replace(/ ?MTR.*$/, '').replace(/ .*$/, '').trim() };
  if (t.route === 'funicular' && /山頂/.test(t.name || '')) return { kind: 'tram', key: 'PEAK', name: '山頂纜車' };
  if (t.route === 'train' && /西九龍/.test(t.name || '') && /深圳/.test(t.name || '')) return { kind: 'hsr', key: 'XRL', name: '高鐵（西九龍—深圳北）' };
  if (t.route === 'subway' && /深圳地铁/.test(t.network || '') && ['4', '5', '9', '12'].includes(t.ref)) return { kind: 'sz', key: 'SZ' + t.ref, name: `深圳地铁 ${t.ref} 号线` };
  return null;
};
const lines = new Map();
for (const r of rail) {
  const w = want(r); if (!w) continue;
  const L = lines.get(w.key) || { ...w, colour: (r.tags.colour || '#888').toLowerCase(), ways: new Map(), stops: new Map() };
  for (const m of r.members || []) {
    if (m.type === 'way' && m.geometry && !/platform/.test(m.role || '')) L.ways.set(m.ref, m.geometry.map(p => [p.lon, p.lat]));
    if (m.type === 'node' && /stop/.test(m.role || '') && m.lat) L.stops.set(m.ref, [m.lon, m.lat]);
  }
  lines.set(w.key, L);
}
const railOut = [...lines.values()].map(L => ({
  key: L.key, kind: L.kind, name: L.name, colour: L.colour,
  paths: [...L.ways.values()].flatMap(clipLine).map(p => simplify(p, TOL / 2).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])).filter(p => p.length >= 2),
  stops: [...L.stops.values()].filter(inside).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]),
}));
for (const l of railOut) console.log(`rail ${l.key} ${l.name} ${l.colour}: ${l.paths.length} paths, ${l.stops.length} stops`);

const out = { source: '© OpenStreetMap contributors (ODbL)', box: BOX, land, rail: railOut };
fs.writeFileSync(`data/map-${TAG}.json`, JSON.stringify(out));
console.log(`data/map-${TAG}.json ${(fs.statSync(`data/map-${TAG}.json`).size / 1024).toFixed(0)} KB`);
