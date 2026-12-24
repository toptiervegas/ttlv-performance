// Public recruiting pages: /p/<link> (one player) and /recruits (everyone live).
// Reads only through the database's public functions, with the publishable key, so it can never see more than the public can.
import { renderProfile, renderRoster, renderMissing } from '../web/profile-render.js';

async function rpc(env, fn, body) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  if (!r.ok) throw new Error(`${fn} failed (${r.status})`);
  return r.json();
}
const page = (html, status = 200, maxAge = 60) => new Response(html, {
  status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': `public, max-age=${maxAge}`, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' }
});

export async function publicPage(request, env) {
  const url = new URL(request.url), origin = url.origin, index = env.PROFILES_INDEX === 'yes';
  try {
    if (url.pathname === '/recruits' || url.pathname === '/recruits/') {
      const list = await rpc(env, 'public_roster');
      return page(renderRoster(Array.isArray(list) ? list : [], { origin, index }));
    }
    const m = /^\/p\/([a-z0-9-]{3,60})\/?$/i.exec(url.pathname);
    if (!m) return page(renderMissing(origin), 404, 30);
    const p = await rpc(env, 'public_profile', { s: m[1].toLowerCase() });
    if (!p || !p.slug) return page(renderMissing(origin), 404, 30);
    return page(renderProfile(p, { origin, index }));
  } catch (e) {
    console.error('Public page failed:', e && e.message);
    return page(renderMissing(origin), 503, 0);
  }
}
