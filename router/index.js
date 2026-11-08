// Mounts the planner Pages project at travel.ysoseri.us/plan/hk-xm-2026/*
const ORIGIN = 'https://xiamen-planner.pages.dev';
const PREFIX = '/plan/hk-xm-2026';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // /plan/hk-xm-2026 -> /plan/hk-xm-2026/ so relative URLs (api/..., assets) resolve under the prefix
    if (url.pathname === PREFIX) {
      return Response.redirect(`${url.origin}${PREFIX}/${url.search}`, 301);
    }

    const upstream = new URL(url.pathname.slice(PREFIX.length) + url.search, ORIGIN);
    const res = await fetch(new Request(upstream, request), { redirect: 'manual' });

    // Keep redirects issued by Pages inside the prefix
    const loc = res.headers.get('Location');
    if (loc) {
      const target = new URL(loc, ORIGIN);
      if (target.origin === ORIGIN) {
        const out = new Response(res.body, res);
        out.headers.set('Location', `${url.origin}${PREFIX}${target.pathname}${target.search}`);
        return out;
      }
    }
    return res;
  },
};
