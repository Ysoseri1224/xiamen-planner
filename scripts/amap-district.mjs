// Fetches district outlines from AMap (行政区查询, extensions=all) and writes data/land.json:
// { generated, districts: { 思明区: [[[lng,lat],...], ...], ... } } — each part simplified.
// Usage (needs AMAP_KEY): DISTRICTS="思明区,湖里区" TOL=0.0004 node scripts/amap-district.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
// curl over IPv4: Node fetch from GitHub runners to restapi.amap.com fails intermittently
const get = url => JSON.parse(execFileSync('curl', ['-4', '-sS', '--retry', '4', '--retry-delay', '2', '--max-time', '30', url], { encoding: 'utf8', maxBuffer: 64 << 20 }));

const KEY = process.env.AMAP_KEY;
if (!KEY) throw new Error('AMAP_KEY missing');
const names = (process.env.DISTRICTS || '思明区,湖里区,海沧区,集美区,同安区,翔安区,龙海区').split(',').map(s => s.trim()).filter(Boolean);
const TOL = Number(process.env.TOL || 0.0004);   // degrees, about 40 m

// Douglas–Peucker
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, idx = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / len; if (d > best) { best = d; idx = i; } }
    if (best > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const out = { generated: new Date().toISOString(), tol: TOL, districts: {} };
for (const name of names) {
  const url = `https://restapi.amap.com/v3/config/district?key=${KEY}&keywords=${encodeURIComponent(name)}&subdistrict=0&extensions=all`;
  let j;
  for (let i = 0; i < 5; i++) {
    try { j = get(url); if (j.status === '1') break; console.log(name, 'try', i, j.info); }
    catch (e) { console.log(name, 'try', i, e.message); }
    await new Promise(r => setTimeout(r, 2000 * (i + 1)));
  }
  const d = j && j.districts && j.districts.find(x => x.name === name) || (j && j.districts && j.districts[0]);
  if (!d || !d.polyline) { console.log(`${name}: no polyline`, j && j.info); continue; }
  const parts = d.polyline.split('|').map(p => p.split(';').map(s => s.split(',').map(Number)));
  // closed rings: simplify the two halves split at the point farthest from the start, then rejoin
  const ring = p => { const n = p.length; let far = 1, best = -1; for (let i = 1; i < n; i++) { const d = Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]); if (d > best) { best = d; far = i; } }
    const a = simplify(p.slice(0, far + 1), TOL), b = simplify(p.slice(far), TOL); return a.concat(b.slice(1)); };
  const simp = parts.map(ring).filter(p => p.length >= 3).map(p => p.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]));
  out.districts[name] = simp;
  console.log(`${name} (${d.adcode}, ${d.center}): ${parts.length} parts, ${parts.reduce((s, p) => s + p.length, 0)} → ${simp.reduce((s, p) => s + p.length, 0)} points`);
  await new Promise(r => setTimeout(r, 400));
}
if (!Object.keys(out.districts).length) throw new Error('no districts fetched; data/land.json left unchanged');
fs.writeFileSync('data/land.json', JSON.stringify(out));
console.log('data/land.json', (fs.statSync('data/land.json').size / 1024).toFixed(0), 'KB');
