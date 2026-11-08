// Looks up every node's coordinates with AMap POI search, then builds a
// travel-time matrix (walking / driving / public transit) between nodes.
// Runs in GitHub Actions with AMAP_KEY; writes data/amap.json.
// Never prints request URLs, so the key stays out of logs.
import fs from 'node:fs';

const KEY = process.env.AMAP_KEY;
if (!KEY) { console.error('AMAP_KEY missing'); process.exit(1); }
const nodes = JSON.parse(fs.readFileSync(new URL('../data/nodes.json', import.meta.url)));
// ONLY_NODES=hotel,rent  -> refresh just these nodes (plus rental-shop candidates when "rent" is listed)
// and merge into the existing data/amap.json instead of rebuilding everything.
const ONLY = (process.env.ONLY_NODES || '').split(',').map(s => s.trim()).filter(Boolean);
const OUT = new URL('../data/amap.json', import.meta.url);
const prev = ONLY.length && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT)) : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let calls = 0;

async function amap(path, params) {
  const u = new URL('https://restapi.amap.com' + path);
  u.searchParams.set('key', KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let attempt = 0; attempt < 3; attempt++) {
    calls++;
    await sleep(300);
    let j;
    try { j = await (await fetch(u)).json(); }
    catch (e) {                                    // network hiccup between the runner and AMap: wait and retry
      if (attempt === 2) throw new Error(`fetch failed (${e.cause?.code || e.message})`);
      await sleep(3000 * (attempt + 1)); continue;
    }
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
const pois = prev ? { ...prev.pois } : {};
for (const n of nodes) {
  if (prev && !ONLY.includes(n.id) && pois[n.id]) continue;
  if (!n.kw) { pois[n.id] = { lng: n.lng, lat: n.lat, name: '(未查询，沿用手填坐标)' }; continue; }
  try {
    const j = await amap('/v5/place/text', { keywords: n.kw, region: '厦门', city_limit: 'true', page_size: prev ? '5' : '1' });
    if (prev) for (const c of j.pois || []) console.log(`  candidate ${n.id}: ${c.name} | ${c.address} | ${c.location}`);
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

// 1b. rental-shop candidates near the hotel
const rentals = [];
if (ONLY.includes('rent')) {
  const h = pois.hotel;
  const seen = new Set();
  for (const kw of ['汉服租赁', '旅拍服装租赁', '服装租赁', '汉服体验馆']) {
    try {
      const j = await amap('/v5/place/around', { keywords: kw, location: `${h.lng},${h.lat}`, radius: '2500', page_size: '20', show_fields: 'business' });
      for (const p of j.pois || []) {
        if (seen.has(p.id)) continue; seen.add(p.id);
        const [lng, lat] = p.location.split(',').map(Number);
        rentals.push({ poi: p.id, name: p.name, address: p.address, lng, lat, distM: Number(p.distance),
          open: p.business?.opentime_today || p.business?.opentime_week || '', rating: p.business?.rating || '', type: p.type });
      }
    } catch (e) { console.log(`rental search ${kw} failed: ${e.message}`); }
  }
  rentals.sort((a, b) => a.distM - b.distM);
  for (const r of rentals.slice(0, 25)) console.log(`RENT ${r.distM}m ${r.name} | ${r.address} | ${r.open} | ${r.rating} | ${r.type}`);
}
const searched = ONLY.includes('rent');
const picked = searched ? rentals.filter(r => /汉服|租|旅拍|服饰|服装/.test(r.name)).slice(0, 3)
  : (prev?.picked || []).map(({ id, ...r }) => r);     // keep earlier rental results when not re-searching
picked.forEach((r, i) => { pois['rent' + (i + 1)] = { lng: r.lng, lat: r.lat, name: r.name, address: r.address, open: r.open }; });
const allNodes = nodes.concat(picked.map((r, i) => ({ id: 'rent' + (i + 1), g: 'hub', name: r.name })));
const focus = new Set(ONLY.concat(searched ? picked.map((_, i) => 'rent' + (i + 1)) : []));

// 2. pairs
const P = allNodes.map(n => ({ ...n, ...pois[n.id] }));
const jobs = [];
for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
  const a = P[i], b = P[j];
  if (prev && !focus.has(a.id) && !focus.has(b.id)) continue;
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
const routes = prev ? { ...prev.routes } : {};
if (prev) for (const k of Object.keys(routes)) { const [a, b] = k.split('|'); if (focus.has(a) || focus.has(b)) delete routes[k]; }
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
  JSON.stringify({ generated: new Date().toISOString(), calls, pois, routes, rentals: searched ? rentals.slice(0, 12) : (prev?.rentals || []), picked: picked.map((r, i) => ({ id: 'rent' + (i + 1), ...r })) }));
console.log(`done: ${Object.keys(routes).length} pairs, ${calls} calls, ${fail} failed`);
