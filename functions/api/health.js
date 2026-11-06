// GET /api/health -> checks D1 and AMap (one cached sample route), without exposing the key.
import { amapRoute } from '../../lib/amap.js';

// 镇海路站 -> 中山公园站 (GCJ-02, approximate)
const SAMPLE = { from: ['118.089700', '24.452000'], to: ['118.098500', '24.459800'] };

export async function onRequestGet({ env }) {
  const out = { ok: true, d1: null, amap: null, passcode: !!env.PASSCODE, time: new Date().toISOString() };

  try {
    const r = await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").first();
    out.d1 = { ok: true, tables: r.n };
  } catch (e) {
    out.ok = false;
    out.d1 = { ok: false, error: String(e.message || e) };
  }

  if (!env.AMAP_KEY) {
    out.ok = false;
    out.amap = { ok: false, error: 'AMAP_KEY not configured' };
  } else {
    try {
      const r = await amapRoute(env.AMAP_KEY, 'walking', SAMPLE.from, SAMPLE.to);
      out.amap = { ok: true, sample: '镇海路站 → 中山公园站 步行', ...r };
    } catch (e) {
      out.ok = false;
      out.amap = { ok: false, error: String(e.message || e) };
    }
  }

  return Response.json(out, { status: out.ok ? 200 : 500 });
}
