// GET  /api/plan            -> list plans (id, name, version, updated_at)
// GET  /api/plan?id=xxx     -> one plan with data
// GET  /api/plan?id=xxx&history=1 -> saved versions
// PUT  /api/plan            -> { id, name, data, baseVersion }
//      Rejects with 409 if someone saved a newer version in between.
// Writes require header X-Passcode when the PASSCODE secret is set.

function authorized(request, env) {
  if (!env.PASSCODE) return true;
  return request.headers.get('X-Passcode') === env.PASSCODE;
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const id = q.get('id');
  if (!id) {
    const { results } = await env.DB.prepare(
      'SELECT id, name, version, updated_at FROM plans ORDER BY updated_at DESC').all();
    return Response.json(results);
  }
  if (q.get('history')) {
    const { results } = await env.DB.prepare(
      'SELECT version, saved_at FROM plan_history WHERE plan_id = ? ORDER BY version DESC LIMIT 50')
      .bind(id).all();
    return Response.json(results);
  }
  const row = await env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(id).first();
  if (!row) return Response.json({ error: 'not found' }, { status: 404 });
  return Response.json({ ...row, data: JSON.parse(row.data) });
}

export async function onRequestPut({ request, env }) {
  if (!authorized(request, env)) return Response.json({ error: 'passcode required' }, { status: 401 });

  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  const { id, name, data, baseVersion = 0 } = body || {};
  if (!id || !name || data == null) return Response.json({ error: 'id, name, data required' }, { status: 400 });

  const json = JSON.stringify(data);
  if (json.length > 500_000) return Response.json({ error: 'plan too large' }, { status: 413 });

  const cur = await env.DB.prepare('SELECT version FROM plans WHERE id = ?').bind(id).first();
  const curVersion = cur ? cur.version : 0;
  if (curVersion !== baseVersion) {
    return Response.json({ error: 'conflict', currentVersion: curVersion }, { status: 409 });
  }

  const next = curVersion + 1;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO plans (id, name, data, version, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
                    ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data,
                    version = excluded.version, updated_at = excluded.updated_at`)
      .bind(id, name, json, next),
    env.DB.prepare('INSERT INTO plan_history (plan_id, version, data) VALUES (?, ?, ?)').bind(id, next, json),
  ]);
  return Response.json({ id, version: next });
}
