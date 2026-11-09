// Fetches raw OpenStreetMap data from the Overpass API for one bounding box and writes it to data/raw/.
// Processing (assembling land polygons, simplifying lines) happens in scripts/osm-build.mjs.
// Usage: BBOX="22.15,113.82,22.65,114.45" OUT=hk node scripts/osm-fetch.mjs     (south,west,north,east)
// Data © OpenStreetMap contributors, ODbL.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const BBOX = process.env.BBOX || '22.15,113.82,22.65,114.45';
const OUT = process.env.OUT || 'hk';
const servers = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const queries = {
  coast: `[out:json][timeout:180];way["natural"="coastline"](${BBOX});out geom qt;`,
  rail: `[out:json][timeout:180];(relation["route"~"^(subway|train|light_rail|funicular|ferry)$"](${BBOX}););out geom qt;`,
};
fs.mkdirSync('data/raw', { recursive: true });
for (const [name, q] of Object.entries(queries)) {
  let ok = false;
  for (const url of servers) {
    for (let i = 0; i < 3 && !ok; i++) {
      try {
        const body = execFileSync('curl', ['-4', '-sS', '--max-time', '200', '-A', 'xiamen-planner-map-build', '--data-urlencode', `data=${q}`, url], { encoding: 'utf8', maxBuffer: 512 << 20 });
        const j = JSON.parse(body);
        fs.writeFileSync(`data/raw/osm-${OUT}-${name}.json`, JSON.stringify(j));
        console.log(`${name}: ${j.elements.length} elements, ${(body.length / 1048576).toFixed(1)} MB from ${url}`);
        ok = true;
      } catch (e) { console.log(`${name} try ${i} ${url}: ${String(e.message).slice(0, 200)}`); execFileSync('sleep', ['10']); }
    }
    if (ok) break;
  }
  if (!ok) throw new Error(`${name}: all Overpass servers failed`);
}
