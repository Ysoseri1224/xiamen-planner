// GET /api/poi?kw=名称[&region=厦门|香港]  -> up to 6 AMap places in that city: [{ name, address, lng, lat }]
import { authorized, denied } from '../../lib/auth.js';
import { parsePoint } from '../../lib/amap.js';

export async function onRequestGet({ request, env }) {
  if (!authorized(request, env)) return denied();
  const kw = (new URL(request.url).searchParams.get('kw') || '').trim().slice(0, 40);
  const region = ['厦门', '香港'].includes(new URL(request.url).searchParams.get('region')) ? new URL(request.url).searchParams.get('region') : '厦门';
  if (!kw) return Response.json({ error: 'kw required' }, { status: 400 });
  if (!env.AMAP_KEY) return Response.json({ error: 'AMAP_KEY not configured' }, { status: 500 });
  const u = new URL('https://restapi.amap.com/v5/place/text');
  for (const [k, v] of Object.entries({ key: env.AMAP_KEY, keywords: kw, region, city_limit: 'true', page_size: '6' })) u.searchParams.set(k, v);
  const j = await (await fetch(u)).json();
  if (j.status !== '1') return Response.json({ error: `amap: ${j.info}` }, { status: 502 });
  const out = (j.pois || []).map(p => {
    const pt = parsePoint(p.location);
    return pt && { name: p.name, address: p.address || '', lng: Number(pt[0]), lat: Number(pt[1]) };
  }).filter(Boolean);
  return Response.json(out);
}
