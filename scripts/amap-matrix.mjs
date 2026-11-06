// Looks up every node's coordinates with AMap POI search, then builds a
// travel-time matrix (walking / driving / public transit) between nodes.
// Runs in GitHub Actions with AMAP_KEY; writes data/amap.json.
// Never prints request URLs, so the key stays out of logs.
import fs from 'node:fs';

const KEY = process.env.AMAP_KEY;
if (!KEY) { console.error('AMAP_KEY missing'); process.exit(1); }
const nodes = JSON.parse(fs.readFileSync(new URL('../data/nodes.json', import.meta.url)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let calls = 0;

async function amap(path, params) {
  const u = new URL('https://restapi.amap.com' + path);
  u.searchParams.set('key', KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let attempt = 0; attempt < 3; attempt++) {
    calls++;
    await sleep(300);
    const j = await (await fetch(u)).json();
    if (j.status === '1') return j;
    if (j.infocode === '10021' || j.infocode === '10019' || j.infocode === '10020') { await sleep(1500); continue; } // QPS limits
    throw new Error(`${path}: ${j.info} (${j.infocode})`);
  }
  throw new Error(`${path}: rate limited`);
}

function distKm(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// 1. POI coordinates
const pois = {};
for (const n of nodes) {
  if (!n.kw) { pois[n.id] = { lng: n.lng, lat: n.lat, name: '(未查询，沿用手填坐标)' }; continue; }
  try {
    const j = await amap('/v5/place/text', { keywords: n.kw, region: '厦门', city_limit: 'true', page_size: '1' });
    const p = j.pois?.[0];
    if (!p) throw new Error('no poi');
    const [lng, lat] = p.location.split(',').map(Number);
    const moved = distKm(n, { lng, lat });
    pois[n.id] = { lng, lat, name: p.name, address: p.address, movedKm: +moved.toFixed(2) };
    console.log(`POI ${n.id.padEnd(8)} ${n.name} -> ${p.name} (${p.address || ''}) moved ${moved.toFixed(2)} km`);
  } catch (e) {
    pois[n.id] = { lng: n.lng, lat: n.lat, name: '(查询失败，沿用手填坐标)', error: String(e.message) };
    console.log(`POI ${n.id} failed: ${e.message}`);
  }
}

// 2. pairs
const P = nodes.map(n => ({ ...n, ...pois[n.id] }));
const jobs = [];
for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
  const a = P[i], b = P[j];
  const d = distKm(a, b);
  const sameGroup = a.g === b.g && a.g !== 'hub';
  const onIsland = a.g === 'gly' || b.g === 'gly';
  const bothIsland = a.g === 'gly' && b.g === 'gly';
  if (d < 3 && (!onIsland || bothIsland)) jobs.push([a, b, 'walk']);
  if (!sameGroup && !onIsland && d >= 1) jobs.push([a, b, 'drive']);
  if (!sameGroup && !onIsland && d >= 2) jobs.push([a, b, 'transit']);
}
console.log(`route jobs: ${jobs.length}`);

const EP = { walk: '/v5/direction/walking', drive: '/v5/direction/driving', transit: '/v5/direction/transit/integrated' };
const routes = {};
let fail = 0;
for (const [a, b, mode] of jobs) {
  const params = { origin: `${a.lng},${a.lat}`, destination: `${b.lng},${b.lat}`, show_fields: 'cost' };
  if (mode === 'transit') Object.assign(params, { city1: '0592', city2: '0592' });
  try {
    const j = await amap(EP[mode], params);
    const best = mode === 'transit' ? j.route?.transits?.[0] : j.route?.paths?.[0];
    if (!best) throw new Error('no route');
    const dur = Math.round(Number(best.cost?.duration ?? best.duration) / 60);
    const dist = Number(best.distance ?? j.route?.distance ?? 0);
    (routes[`${a.id}|${b.id}`] ||= {})[mode] = [dur, dist];
  } catch (e) {
    fail++;
    if (fail < 20) console.log(`route ${a.id}->${b.id} ${mode} failed: ${e.message}`);
  }
}

fs.writeFileSync(new URL('../data/amap.json', import.meta.url),
  JSON.stringify({ generated: new Date().toISOString(), calls, pois, routes }));
console.log(`done: ${Object.keys(routes).length} pairs, ${calls} calls, ${fail} failed`);
