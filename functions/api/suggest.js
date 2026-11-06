// Visitors' suggestions.
//   POST   /api/suggest            { name, note, plan_key, plan_name, data:{days} }   no passcode; rate limited
//   GET    /api/suggest            -> list (editors only)
//   GET    /api/suggest?id=N       -> one, with data (editors only)
//   DELETE /api/suggest?id=N       (editors only)
import { authorized, denied } from '../../lib/auth.js';

const MAX_TOTAL = 30, MAX_PER_WINDOW = 3, WINDOW_MIN = 10, MAX_BYTES = 200_000;

async function who(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('xiamen:' + ip));
  return [...new Uint8Array(buf)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: '数据格式不对' }, { status: 400 }); }
  const name = String(body?.name || '').trim().slice(0, 20);
  const note = String(body?.note || '').trim().slice(0, 500);
  const planKey = String(body?.plan_key || '').slice(0, 40);
  const planName = String(body?.plan_name || '').slice(0, 80);
  const days = body?.data?.days;
  if (!name) return Response.json({ error: '请填写昵称' }, { status: 400 });
  if (!planKey || !days || typeof days !== 'object') return Response.json({ error: '缺少排期内容' }, { status: 400 });
  const data = JSON.stringify({ days });
  if (data.length > MAX_BYTES) return Response.json({ error: '内容太大' }, { status: 413 });

  const total = await env.DB.prepare('SELECT count(*) AS n FROM suggestions').first();
  if (total.n >= MAX_TOTAL) return Response.json({ error: '建议已经满 30 条了，请直接联系 Leif' }, { status: 429 });
  const w = await who(request);
  const recent = await env.DB.prepare(`SELECT count(*) AS n FROM suggestions WHERE who = ? AND created_at > datetime('now', ?)`)
    .bind(w, `-${WINDOW_MIN} minutes`).first();
  if (recent.n >= MAX_PER_WINDOW) return Response.json({ error: `提交太频繁了，${WINDOW_MIN} 分钟后再试` }, { status: 429 });

  const r = await env.DB.prepare('INSERT INTO suggestions (name, note, plan_key, plan_name, data, who) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(name, note, planKey, planName, data, w).run();
  return Response.json({ ok: true, id: r.meta?.last_row_id ?? null });
}

export async function onRequestGet({ request, env }) {
  if (!authorized(request, env)) return denied();
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const row = await env.DB.prepare('SELECT id, name, note, plan_key, plan_name, data, created_at FROM suggestions WHERE id = ?').bind(id).first();
    if (!row) return Response.json({ error: 'not found' }, { status: 404 });
    return Response.json({ ...row, data: JSON.parse(row.data) });
  }
  const { results } = await env.DB.prepare('SELECT id, name, note, plan_key, plan_name, created_at FROM suggestions ORDER BY id DESC').all();
  return Response.json(results);
}

export async function onRequestDelete({ request, env }) {
  if (!authorized(request, env)) return denied();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return Response.json({ error: 'id required' }, { status: 400 });
  await env.DB.prepare('DELETE FROM suggestions WHERE id = ?').bind(id).run();
  return Response.json({ ok: true });
}
