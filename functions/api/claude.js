/* Cloudflare Pages Function: POST /api/claude
   Lets signed-in TTLV staff use Claude (Trackman PDF reading, report summaries) without
   exposing the Anthropic API key. Settings live in Cloudflare, never in the app:
     ANTHROPIC_API_KEY  the key from console.anthropic.com (secret)
     SUPABASE_URL       https://zgvdyzrvrsiiksazvkqd.supabase.co
     SUPABASE_KEY       the publishable key
     CLAUDE_MODEL       optional, defaults to claude-sonnet-5-5 */
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

export async function onRequestPost({ request, env }) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401);
  const sbHeaders = { apikey: env.SUPABASE_KEY, authorization: auth };

  // Who is calling? Only active admins and coaches may use Claude.
  const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: sbHeaders });
  if (!u.ok) return json({ error: 'Sign in first' }, 401);
  const user = await u.json();
  const m = await fetch(`${env.SUPABASE_URL}/rest/v1/members?user_id=eq.${encodeURIComponent(user.id)}&active=eq.true&select=role`, { headers: sbHeaders });
  const rows = m.ok ? await m.json() : [];
  if (!rows.length || !['admin', 'coach'].includes(rows[0].role)) return json({ error: 'Staff only' }, 403);

  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'Bad request' }, 400); }
  const text = typeof body.input === 'string' ? body.input : Array.isArray(body.input) ? body.input.map((x) => x.content).join('\n\n') : '';
  if (!text || text.length > 60000) return json({ error: 'Bad request' }, 400);
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 4)
    .filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i.type) && typeof i.data === 'string' && i.data.length < 5000000);
  const asJson = body.mode === 'json';
  const content = [
    ...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.type, data: i.data } })),
    { type: 'text', text: asJson ? text + '\n\nReply with the JSON object only, no other text.' : text }
  ];

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.CLAUDE_MODEL || 'claude-sonnet-5-5', max_tokens: asJson ? 2000 : 900, messages: [{ role: 'user', content }] })
  });
  if (r.status === 429) return json({ error: 'Busy' }, 429);
  if (!r.ok) return json({ error: 'Claude could not answer', detail: (await r.text()).slice(0, 300) }, 502);
  const out = ((await r.json()).content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!asJson) return json({ text: out });
  let v = null;
  try { v = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch (e) {}
  return json({ json: v });
}
