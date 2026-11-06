// Shared AMap (高德) Web Service helpers. The key never leaves the server.

// Rough bounding box covering Xiamen island, Gulangyu and Jimei.
// Requests outside it are refused so the key's quota can't be spent elsewhere.
const BBOX = { minLng: 117.9, maxLng: 118.3, minLat: 24.35, maxLat: 24.7 };

export function parsePoint(s) {
  if (!s) return null;
  const [lng, lat] = s.split(',').map(Number);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < BBOX.minLng || lng > BBOX.maxLng || lat < BBOX.minLat || lat > BBOX.maxLat) return null;
  return [lng.toFixed(6), lat.toFixed(6)];
}

const ENDPOINTS = {
  walking: 'https://restapi.amap.com/v5/direction/walking',
  driving: 'https://restapi.amap.com/v5/direction/driving',
  transit: 'https://restapi.amap.com/v5/direction/transit/integrated',
};

export const MODES = Object.keys(ENDPOINTS);

// Returns { duration_s, distance_m } or throws with AMap's info message.
export async function amapRoute(key, mode, from, to) {
  const u = new URL(ENDPOINTS[mode]);
  u.searchParams.set('key', key);
  u.searchParams.set('origin', from.join(','));
  u.searchParams.set('destination', to.join(','));
  u.searchParams.set('show_fields', 'cost');
  if (mode === 'transit') {
    u.searchParams.set('city1', '0592');
    u.searchParams.set('city2', '0592');
  }
  const res = await fetch(u);
  const j = await res.json();
  if (j.status !== '1') throw new Error(`amap: ${j.info || 'unknown error'} (${j.infocode || res.status})`);

  const best = mode === 'transit' ? j.route?.transits?.[0] : j.route?.paths?.[0];
  if (!best) throw new Error('amap: no route found');
  return {
    duration_s: Number(best.cost?.duration ?? best.duration ?? 0),
    distance_m: Number(best.distance ?? j.route?.distance ?? 0),
  };
}
