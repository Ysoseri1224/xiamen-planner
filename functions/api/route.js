// GET /api/route?mode=walking|transit|driving&from=lng,lat&to=lng,lat
// Coordinates are GCJ-02. Results are cached in D1.
import { parsePoint, amapRoute, MODES } from '../../lib/amap.js';
import { authorized, denied } from '../../lib/auth.js';

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const mode = q.get('mode') || 'walking';
  const from = parsePoint(q.get('from'));
  const to = parsePoint(q.get('to'));
  if (!MODES.includes(mode) || !from || !to) {
    return Response.json({ error: 'bad mode or coordinates outside Xiamen' }, { status: 400 });
  }

  const key = `${mode}:${from.join(',')}:${to.join(',')}`;
  const hit = await env.DB.prepare('SELECT duration_s, distance_m, fetched_at FROM route_cache WHERE key = ?')
    .bind(key).first();
  if (hit) return Response.json({ mode, ...hit, cached: true });
  if (!authorized(request, env)) return denied();   // only uncached lookups cost AMap quota

  if (!env.AMAP_KEY) return Response.json({ error: 'AMAP_KEY not configured' }, { status: 500 });
  try {
    const r = await amapRoute(env.AMAP_KEY, mode, from, to);
    await env.DB.prepare('INSERT OR REPLACE INTO route_cache (key, mode, duration_s, distance_m) VALUES (?, ?, ?, ?)')
      .bind(key, mode, r.duration_s, r.distance_m).run();
    return Response.json({ mode, ...r, cached: false });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
