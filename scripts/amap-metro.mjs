// Fetches metro line geometry and stations from AMap (公交路线关键字查询, extensions=all) and writes data/metro.json:
// { generated, lines: [{ name, start, end, pts: [[lng,lat],...], stations: [{ name, lng, lat }] }] }
// Usage (needs AMAP_KEY): METRO_CITY=厦门 METRO_LINES="1号线,2号线" node scripts/amap-metro.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const KEY = process.env.AMAP_KEY;
if (!KEY) throw new Error('AMAP_KEY missing');
const CITY = process.env.METRO_CITY || '厦门';
const LINES = (process.env.METRO_LINES || '地铁1号线,地铁2号线,地铁3号线,地铁4号线,地铁6号线').split(',').map(s => s.trim()).filter(Boolean);
const get = url => JSON.parse(execFileSync('curl', ['-4', '-sS', '--retry', '4', '--retry-delay', '2', '--max-time', '30', url], { encoding: 'utf8', maxBuffer: 64 << 20 }));
const pt = s => s.split(',').map(Number).map(v => +v.toFixed(5));

const out = { generated: new Date().toISOString(), city: CITY, lines: [] };
for (const kw of LINES) {
  const url = `https://restapi.amap.com/v3/bus/linename?key=${KEY}&keywords=${encodeURIComponent(kw)}&city=${encodeURIComponent(CITY)}&extensions=all&offset=5`;
  let j;
  for (let i = 0; i < 4; i++) { try { j = get(url); if (j.status === '1') break; console.log(kw, 'try', i, j.info); } catch (e) { console.log(kw, 'try', i, e.message); } await new Promise(r => setTimeout(r, 1500)); }
  const lines = (j && j.buslines || []).filter(l => /地铁|轨道/.test(l.type || '') || /地铁/.test(l.name || ''));
  if (!lines.length) { console.log(`${kw}: no metro line found`, (j && j.buslines || []).map(l => `${l.name}/${l.type}`).join(' | ')); continue; }
  const l = lines[0];   // one direction is enough to draw the line
  const rec = { name: l.name.replace(/\(.*\)$/, ''), start: l.start_stop, end: l.end_stop, pts: l.polyline.split(';').map(pt),
    stations: (l.busstops || []).map(s => ({ name: s.name, lng: pt(s.location)[0], lat: pt(s.location)[1] })) };
  out.lines.push(rec);
  console.log(`${kw}: ${l.name} [${l.type}] ${rec.pts.length} pts, ${rec.stations.length} stations`);
  await new Promise(r => setTimeout(r, 400));
}
if (!out.lines.length) throw new Error('no lines fetched; data/metro.json left unchanged');
fs.writeFileSync('data/metro.json', JSON.stringify(out));
console.log('data/metro.json', (fs.statSync('data/metro.json').size / 1024).toFixed(0), 'KB');
