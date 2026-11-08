// Ad-hoc POI lookup for planning: prints AMap candidates for each query, their distance to
// known nodes, and drive/transit times from the hotel to the first hit.
// QUERIES="a|b|c" node scripts/poi-lookup.mjs   (needs AMAP_KEY; never prints request URLs)
import fs from 'node:fs';
const KEY = process.env.AMAP_KEY;
if (!KEY) { console.error('AMAP_KEY missing'); process.exit(1); }
// PAIRS="jm_xc>118.20,24.55|hls>盼归塔" : drive/transit/walk times; ends are node ids, "lng,lat" or a keyword
const pairs = (process.env.PAIRS || '').split('|').map((s) => s.trim()).filter(Boolean);
// REGION=深圳 CITY=0755 : search and transit in another city (default 厦门 / 0592)
const REGION = process.env.REGION || '厦门', CITY = process.env.CITY || '0592';
const queries = (process.env.QUERIES || '').split('|').map((s) => s.trim()).filter(Boolean);
const amapData = JSON.parse(fs.readFileSync(new URL('../data/amap.json', import.meta.url)));
const ref = ['hotel', 'hc', 'yfz', 'zca', 'hls', 'bc', 'bot_s', 'bot_w', 'jm_xc', 'gys'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function amap(path, params) {
  const u = new URL('https://restapi.amap.com' + path);
  u.searchParams.set('key', KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let i = 0; i < 3; i++) {
    await sleep(350);
    const j = await (await fetch(u)).json();
    if (j.status === '1') return j;
    if (['10019', '10020', '10021'].includes(j.infocode)) { await sleep(1500); continue; }
    throw new Error(`${j.info} (${j.infocode})`);
  }
  throw new Error('rate limited');
}
const km = (a, b) => { const R = 6371, r = Math.PI / 180; const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(s)); };
for (const q of queries) {
  console.log(`\n### ${q}`);
  let pois = [];
  try {
    pois = (await amap('/v5/place/text', { keywords: q, region: REGION, city_limit: 'true', page_size: '6', show_fields: 'business' })).pois || [];
  } catch (e) { console.log('  search failed:', e.message); continue; }
  if (!pois.length) { console.log('  (no result)'); continue; }
  for (const p of pois) {
    const [lng, lat] = p.location.split(',').map(Number);
    const near = ref.filter((id) => amapData.pois[id]).map((id) => [id, km({ lng, lat }, amapData.pois[id])]).sort((a, b) => a[1] - b[1]).slice(0, 3)
      .map(([id, d]) => `${id} ${d.toFixed(1)}km`).join(', ');
    console.log(`  - ${p.name} | ${p.adname || ''} ${p.address || ''} | ${p.location} | ${p.type} | 营业:${p.business?.opentime_week || p.business?.opentime_today || '?'} | 评分:${p.business?.rating || '?'} | 最近: ${near}`);
  }
  const [lng, lat] = pois[0].location.split(',').map(Number);
  const h = amapData.pois.hotel;
  for (const [mode, path, extra] of [['驾车', '/v5/direction/driving', {}], ['公交', '/v5/direction/transit/integrated', { city1: CITY, city2: CITY }]]) {
    try {
      const j = await amap(path, { origin: `${h.lng},${h.lat}`, destination: `${lng},${lat}`, show_fields: 'cost', ...extra });
      const best = mode === '公交' ? j.route?.transits?.[0] : j.route?.paths?.[0];
      console.log(`  酒店→首个结果 ${mode}: ${Math.round(Number(best.cost?.duration ?? best.duration) / 60)} 分钟, ${(Number(best.distance ?? j.route?.distance) / 1000).toFixed(1)} km`);
    } catch (e) { console.log(`  ${mode} failed: ${e.message}`); }
  }
}

async function point(x) {
  if (amapData.pois[x]) return amapData.pois[x];
  if (/^[\d.]+,[\d.]+$/.test(x)) { const [lng, lat] = x.split(',').map(Number); return { lng, lat }; }
  const p = (await amap('/v5/place/text', { keywords: x, region: REGION, city_limit: 'true', page_size: '1' })).pois?.[0];
  const [lng, lat] = p.location.split(',').map(Number); return { lng, lat, name: p.name };
}
for (const pair of pairs) {
  const [a, b] = pair.split('>');
  try {
    const A = await point(a), B = await point(b);
    const out = [];
    for (const [mode, path, extra] of [['驾车', '/v5/direction/driving', {}], ['公交', '/v5/direction/transit/integrated', { city1: CITY, city2: CITY }], ['步行', '/v5/direction/walking', {}], ['骑行', '/v5/direction/bicycling', {}]]) {
      if (mode === '步行' && km(A, B) > 4) continue;
      try {
        const j = await amap(path, { origin: `${A.lng},${A.lat}`, destination: `${B.lng},${B.lat}`, show_fields: 'cost', ...extra });
        const best = mode === '公交' ? j.route?.transits?.[0] : j.route?.paths?.[0];
        if (mode === '公交' && process.env.DETAIL) for (const [i, t] of (j.route?.transits || []).slice(0, 4).entries()) {
          const segs = (t.segments || []).map((sg) => {
            const parts = [];
            if (sg.walking?.distance > 0) parts.push(`步行${sg.walking.distance}m`);
            for (const bl of sg.bus?.buslines?.slice(0, 1) || []) parts.push(`${bl.name}（${bl.departure_stop?.name}→${bl.arrival_stop?.name}，${Number(bl.via_num || 0) + 1}站）`);
            if (sg.taxi) parts.push(`打车${sg.taxi.distance || ''}m`);
            return parts.join(' + ');
          }).filter(Boolean);
          console.log(`    方案${i + 1}: ${Math.round(Number(t.cost?.duration) / 60)}分 · 步行${t.walking_distance}m · 票价${t.cost?.transit_fee ?? '?'} · ${segs.join(' → ')}`);
        }
        out.push(`${mode} ${Math.round(Number(best.cost?.duration ?? best.duration) / 60)}分/${(Number(best.distance ?? j.route?.distance) / 1000).toFixed(1)}km`);
      } catch (e) { out.push(`${mode} 失败(${e.message})`); }
    }
    console.log(`ROUTE ${a} → ${b} (直线 ${km(A, B).toFixed(1)}km): ${out.join(' · ')}`);
  } catch (e) { console.log(`ROUTE ${pair} failed: ${e.message}`); }
}
