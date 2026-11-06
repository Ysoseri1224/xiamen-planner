// GET /api/auth -> 200 when the X-Passcode header is right (or no passcode is configured), else 401.
import { authorized } from '../../lib/auth.js';

export function onRequestGet({ request, env }) {
  if (!authorized(request, env)) return Response.json({ ok: false }, { status: 401 });
  return Response.json({ ok: true, passcode: !!env.PASSCODE });
}
