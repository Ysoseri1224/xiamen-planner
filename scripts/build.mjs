// Builds public/index.html from src/index.html, embedding the AMap data
// (coordinates + travel-time matrix) so the page needs no extra request.
import fs from 'node:fs';

const root = new URL('..', import.meta.url);
const src = fs.readFileSync(new URL('src/index.html', root), 'utf8');
const d = JSON.parse(fs.readFileSync(new URL('data/amap.json', root), 'utf8'));

const compact = {
  generated: d.generated,
  pois: Object.fromEntries(Object.entries(d.pois).filter(([, v]) => 'movedKm' in v)
    .map(([k, v]) => [k, { lng: +v.lng.toFixed(6), lat: +v.lat.toFixed(6), movedKm: v.movedKm }])),
  routes: d.routes,
  land: fs.existsSync(new URL('data/land.json', root)) ? JSON.parse(fs.readFileSync(new URL('data/land.json', root), 'utf8')).districts : null,
  osm: fs.existsSync(new URL('data/map-hk.json', root)) ? (({ land, rail }) => ({ land, rail }))(JSON.parse(fs.readFileSync(new URL('data/map-hk.json', root), 'utf8'))) : null,
  metro: fs.existsSync(new URL('data/metro.json', root)) ? JSON.parse(fs.readFileSync(new URL('data/metro.json', root), 'utf8')).lines
    .map(l => ({ ...l, pts: l.pts.filter((_, i, a) => i % 2 === 0 || i === a.length - 1) })) : null,
  blocks: fs.existsSync(new URL('data/blocks-hk.json', root)) ? JSON.parse(fs.readFileSync(new URL('data/blocks-hk.json', root), 'utf8')).blocks : null,
  picked: (d.picked || []).map(({ id, name, address, lng, lat, open, distM }) => ({ id, name, address, lng, lat, open, distM })),
};

const marker = /\/\*AMAP_DATA\*\/[\s\S]*?\/\*END_AMAP\*\//;
if (!marker.test(src)) throw new Error('AMAP_DATA marker missing in src/index.html');
const body = src.replace(marker, () => `/*AMAP_DATA*/${JSON.stringify(compact)}/*END_AMAP*/`);

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<style>[hidden]{display:none!important}:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);color-scheme:light}body{margin:0;font-size:14px}img{max-width:100%}</style>
${body}
</html>
`;
fs.mkdirSync(new URL('public/', root), { recursive: true });
fs.writeFileSync(new URL('public/index.html', root), html);
console.log(`public/index.html ${(html.length / 1024).toFixed(0)} KB, ${Object.keys(compact.routes).length} route pairs`);
