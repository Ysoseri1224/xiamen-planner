// Writes and paid lookups need the shared passcode when the PASSCODE secret is set.
export function authorized(request, env) {
  if (!env.PASSCODE) return true;
  return request.headers.get('X-Passcode') === env.PASSCODE;
}
export const denied = () => Response.json({ error: 'passcode required' }, { status: 401 });
