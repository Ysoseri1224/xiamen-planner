// 22 日片区小地图（尖沙咀、旺角）的底图数据：街道、商场轮廓、港铁出口、店铺。
// 输入：data/raw/osm-{tst,mk}-{streets,malls,pois}.json（scripts/osm-fetch.mjs，KIND=streets）
// 输出：data/blocks-hk.json，构建时嵌入页面。坐标是 WGS-84（OSM 原样）。
// Data © OpenStreetMap contributors, ODbL.
import fs from 'node:fs';

const BLOCKS = {
  tst: { name: '尖沙咀', box: [114.162, 22.289, 114.183, 22.305] },
  mk: { name: '旺角 · 油麻地', box: [114.162, 22.303, 114.179, 22.327] },
  cen: { name: '中环', box: [114.149, 22.277, 114.168, 22.290] },
  kt: { name: '坚尼地城', box: [114.121, 22.276, 114.135, 22.287] },
  wc: { name: '金钟 · 湾仔', box: [114.163, 22.270, 114.178, 22.282] },
  cwb: { name: '铜锣湾', box: [114.176, 22.273, 114.193, 22.286] },
  peak: { name: '太平山顶', box: [114.139, 22.265, 114.158, 22.284] },
};
const read = f => JSON.parse(fs.readFileSync(f, 'utf8')).elements;
const r5 = v => Math.round(v * 1e5) / 1e5;
const zh = n => (n || '').replace(/\s+[A-Za-z0-9'’&.,()\- ]+$/, '').trim() || n || '';

// Douglas–Peucker, tolerance in degrees (~2 m)
function simplify(pts, tol = 2e-5) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let idx = 0, dmax = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-12;
    const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}
const geom = e => simplify(e.geometry.map(g => [g.lon, g.lat]), 3e-5).map(([x, y]) => [r5(x), r5(y)]);

// 店铺类别：连锁（地图上和计划去的店一样醒目）和其他（小字）
const CHAIN = [
  [/sasa|莎莎/i, 'SaSa'], [/mannings|萬寧/i, '万宁'], [/watsons|屈臣氏/i, '屈臣氏'],
  [/best\s*mart|優品/i, '优品360'], [/donki|唐吉/i, '唐吉诃德'],
];
const OTHER_SHOP = /^(cosmetics|chemist|toys|camera|photo|gift|pastry|confectionery|books|variety_store|department_store|supermarket|electronics|mobile_phone|computer|video_games|anime|stationery|shoes|clothes|bag|perfumery|beauty|games|model|art|fashion_accessories)$/;

const out = { attribution: '© OpenStreetMap 贡献者', blocks: {} };
for (const [id, B] of Object.entries(BLOCKS)) {
  const S = read(`data/raw/osm-${id}-streets.json`), M = read(`data/raw/osm-${id}-malls.json`), Pz = read(`data/raw/osm-${id}-pois.json`);
  const streets = [];
  for (const e of S) {
    const t = e.tags || {}, k = t.highway;
    if (!e.geometry) continue;
    if (k === 'footway' && t.bridge !== 'yes') continue;   // 步行路只留行人天桥（人行道和车道重叠，画出来反而乱）
    if (k === 'steps') continue;
    if (k === 'service' && !t.name) continue;
    streets.push({ k: k === 'footway' ? 'bridge' : k, n: zh(t['name:zh'] || t.name), p: geom(e) });
  }
  const malls = [];
  for (const e of M) {
    const t = e.tags || {};
    if (!/^(mall|department_store)$/.test(t.shop || '')) continue;
    let ring = e.geometry ? e.geometry.map(g => [g.lon, g.lat]) : null;
    if (!ring && e.members) { const outer = e.members.find(m => m.role === 'outer' && m.geometry); ring = outer && outer.geometry.map(g => [g.lon, g.lat]); }
    if (!ring || ring.length < 4) continue;
    malls.push({ n: zh(t['name:zh'] || t.name), en: (t['name:en'] || '').trim(), p: simplify(ring, 1.5e-5).map(([x, y]) => [r5(x), r5(y)]) });
  }
  const exits = [], shops = [];
  for (const e of Pz) {
    const t = e.tags || {};
    if (t.railway === 'subway_entrance') { if (t.ref) exits.push({ ref: t.ref, p: [r5(e.lon), r5(e.lat)] }); continue; }
    const name = t['name:zh'] || t.name || t.brand || '';
    if (!name) continue;
    const ch = CHAIN.find(([re]) => re.test(`${name} ${t.brand || ''} ${t['name:en'] || ''}`));
    if (ch) { shops.push({ c: ch[1], n: ch[1], p: [r5(e.lon), r5(e.lat)] }); continue; }
    if (OTHER_SHOP.test(t.shop || '')) shops.push({ k: t.shop, n: zh(name), p: [r5(e.lon), r5(e.lat)] });
    else if (/^(cafe|restaurant|fast_food)$/.test(t.amenity || '')) shops.push({ k: 'eat', n: zh(name), p: [r5(e.lon), r5(e.lat)] });
  }
  // 压缩：坐标改成相对片区西南角的整数（单位 1e-5 度，约 1 米），折线拍平成 [x,y,x,y…]
  const [X0, Y0] = B.box, q = ([x, y]) => [Math.round((x - X0) * 1e5), Math.round((y - Y0) * 1e5)];
  const flat = pts => pts.flatMap(q);
  const names = [...new Set(streets.map(s => s.n).filter(Boolean))];   // 街名查表，同一条街的很多段不用重复写名字
  out.blocks[id] = { name: B.name, box: B.box, enc: 1, names,
    streets: streets.map(s => ({ k: s.k, ...(s.n ? { n: names.indexOf(s.n) } : {}), p: flat(s.p) })), malls: malls.map(m => ({ ...m, p: flat(m.p) })),
    exits: exits.map(e => ({ ...e, p: q(e.p) })), shops: shops.map(sh => ({ ...sh, p: q(sh.p) })) };
  console.log(id, 'streets', streets.length, 'malls', malls.length, 'exits', exits.length, 'shops', shops.length, 'chains', shops.filter(s => s.c).length);
}
fs.writeFileSync('data/blocks-hk.json', JSON.stringify(out));
console.log('data/blocks-hk.json', (fs.statSync('data/blocks-hk.json').size / 1024).toFixed(0), 'KB');
