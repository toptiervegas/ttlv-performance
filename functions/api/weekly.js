/* Monday email for TTLV staff: what happened last week and what needs attention this week.
   Runs on a schedule (see wrangler.jsonc) and on demand from the app's Team page (admins only).
   Secrets in Cloudflare: SUPABASE_SERVICE_KEY (Supabase secret key), RESEND_API_KEY (Resend sending key).
   Vars: SUPABASE_URL, SUPABASE_KEY, APP_URL (optional), EMAIL_FROM (optional). */
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TEST_COLLS = { assessments: 'Hitting', strength: 'Strength', pitching: 'Pitching', fielding: 'Fielding' };
const GAIN_KEYS = {
  evMax: ['Max Exit Velo', 'mph', 1], evAvg: ['Avg Exit Velo', 'mph', 1], bs: ['Bat Speed', 'mph', 1], fbMax: ['Fastball Max Velo', 'mph', 1],
  fbAvg: ['Fastball Avg Velo', 'mph', 1], plyoV: ['Plyo Velo', 'mph', 1], pullV: ['Pulldown Velo', 'mph', 1], broad: ['Broad Jump', 'in', 1],
  cmj: ['Vertical Jump', 'in', 1], mbRot: ['Med Ball Throw', 'mph', 1], sprint10: ['10-yard sprint', 'sec', -1], tbdlRel: ['Trap Bar to Body Weight', 'x', 1], sixty: ['60-yard dash', 'sec', -1]
};
const laDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const pitches = (p) => /two-way|pitcher/i.test((p && p.role) || '');
const hits = (p) => !/pitcher only/i.test((p && p.role) || '');

function sbHeaders(env) {
  const k = env.SUPABASE_SERVICE_KEY || '';
  return k.startsWith('sb_') ? { apikey: k } : { apikey: k, authorization: 'Bearer ' + k };
}
async function getAll(env, path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { headers: { ...sbHeaders(env), Range: `${from}-${from + 999}`, 'Range-Unit': 'items' } });
    if (!r.ok) throw new Error(`Database read failed (${r.status})`);
    const rows = await r.json(); out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export async function buildWeekly(env) {
  if (!env.SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_SERVICE_KEY is not set in Cloudflare');
  const [members, docs, stats] = await Promise.all([
    getAll(env, 'members?active=eq.true&select=email,name,role'),
    getAll(env, 'docs?select=coll,id,data,status&coll=in.(players,assessments,strength,pitching,fielding,throws,sessions)'),
    getAll(env, 'player_stats?select=pid,name,grad,stats')
  ]);
  const today = laDate(), weekAgo = addDays(today, -7), weekOut = addDays(today, 7);
  const players = {}; docs.filter((d) => d.coll === 'players').forEach((d) => { players[d.id] = d.data || {}; });
  const nameOf = (pid) => (players[pid] && players[pid].name) || 'Unknown player';
  const tests = docs.filter((d) => TEST_COLLS[d.coll] && d.data && players[d.data.pid]);

  const logged = tests.filter((d) => (d.data.date || '') >= weekAgo && (d.data.date || '') <= today);
  const sessions = docs.filter((d) => d.coll === 'sessions' && d.data && (d.data.date || '') >= weekAgo && players[d.data.pid]);
  const pending = [...tests, ...docs.filter((d) => d.coll === 'sessions')].filter((d) => d.status && d.status !== 'approved' && d.data && players[d.data.pid]);

  const throws = docs.filter((d) => d.coll === 'throws' && d.data && (d.data.date || '') >= weekAgo && players[d.data.pid]);
  const red = throws.filter((d) => d.data.pain === 'Yes' || (Number(d.data.feel) && Number(d.data.feel) <= 5));
  const amber = throws.filter((d) => !red.includes(d) && (d.data.sore === 'Specific spot' || (Number(d.data.feel) && Number(d.data.feel) <= 7)));

  const latest = {};
  tests.forEach((d) => { const k = d.coll + '|' + d.data.pid; if (!latest[k] || (d.data.date || '') > (latest[k].data.date || '')) latest[k] = d; });
  const due = Object.values(latest).filter((d) => d.data.retest && d.data.retest <= weekOut)
    .map((d) => ({ pid: d.data.pid, dept: TEST_COLLS[d.coll], date: d.data.retest, over: d.data.retest < today }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const missing = [];
  Object.entries(players).forEach(([pid, p]) => {
    const has = (c) => !!latest[c + '|' + pid];
    const m = [];
    if (hits(p) && !has('assessments')) m.push('Hitting');
    if (!has('strength')) m.push('Strength');
    if (pitches(p) && !has('pitching')) m.push('Pitching');
    if (m.length) missing.push({ pid, m });
  });

  const gains = [];
  stats.forEach((r) => Object.entries(r.stats || {}).forEach(([k, s]) => {
    const g = GAIN_KEYS[k]; if (!g || !s || s.n < 2 || (s.d || '') < weekAgo || s.f == null || !s.f) return;
    const delta = (s.v - s.f) * g[2]; if (delta <= 0) return;
    gains.push({ pid: r.pid, k, from: s.f, to: s.v, rel: delta / Math.abs(s.f) });
  }));
  gains.sort((a, b) => b.rel - a.rel);

  const app = env.APP_URL || 'https://ttlv-performance.flowers-287.workers.dev';
  const fmt = (v, k) => { const g = GAIN_KEYS[k]; const d = g && (g[1] === 'sec' || g[1] === 'x') ? 2 : 1; return (+v).toFixed(d).replace(/\.0+$/, '') + (g && g[1] !== 'x' ? ' ' + g[1] : 'x'); };
  const li = (items) => items.length ? `<ul style="margin:6px 0 0;padding-left:18px">${items.map((x) => `<li style="margin:3px 0">${x}</li>`).join('')}</ul>` : '<p style="margin:6px 0 0;color:#5b6678">Nothing here.</p>';
  const sec = (title, body) => `<h3 style="font:700 18px Arial,sans-serif;color:#0f2142;margin:22px 0 4px;text-transform:uppercase">${esc(title)}</h3>${body}`;

  const deptCount = {}; logged.forEach((d) => { deptCount[TEST_COLLS[d.coll]] = (deptCount[TEST_COLLS[d.coll]] || 0) + 1; });
  const html = `<div style="font:15px/1.5 Arial,sans-serif;color:#0e1a2e;max-width:640px;margin:0 auto">
  <div style="background:#0f2142;color:#fff;padding:18px 22px;border-radius:10px"><div style="font:700 24px Arial,sans-serif;text-transform:uppercase">TTLV weekly</div><div style="color:#c4d3ea">Week of ${esc(weekAgo)} to ${esc(today)}</div></div>
  ${sec('Last week', `<p style="margin:6px 0 0"><b>${logged.length}</b> tests logged${Object.keys(deptCount).length ? ' (' + Object.entries(deptCount).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ') + ')' : ''}, <b>${sessions.length}</b> data sessions, <b>${throws.length}</b> throwing log entries.</p>`)}
  ${sec(`Waiting for approval (${pending.length})`, li(pending.slice(0, 15).map((d) => `${esc(nameOf(d.data.pid))}: ${esc(TEST_COLLS[d.coll] || 'Data session')} ${esc(d.data.date || '')}${d.status === 'returned' ? ' (sent back)' : ''}`)))}
  ${sec(`Arm check-ins to look at (${red.length + amber.length})`, li([...red.map((d) => `<b style="color:#b0102a">Stop</b> ${esc(nameOf(d.data.pid))}, ${esc(d.data.date)}: ${d.data.pain === 'Yes' ? 'pain reported' : 'arm feel ' + esc(d.data.feel) + ' of 10'}`), ...amber.slice(0, 10).map((d) => `<b style="color:#9a5b00">Watch</b> ${esc(nameOf(d.data.pid))}, ${esc(d.data.date)}: ${d.data.sore === 'Specific spot' ? 'sore in a specific spot' + (d.data.soreWhere ? ' (' + esc(d.data.soreWhere) + ')' : '') : 'arm feel ' + esc(d.data.feel) + ' of 10'}`)]))}
  ${sec(`Retests due this week (${due.length})`, li(due.slice(0, 20).map((x) => `${esc(nameOf(x.pid))}: ${esc(x.dept)} ${x.over ? '<b style="color:#b0102a">overdue</b> since' : 'due'} ${esc(x.date)}`)))}
  ${sec('Biggest gains last week', li(gains.slice(0, 6).map((x) => `${esc(nameOf(x.pid))}: ${esc(GAIN_KEYS[x.k][0])} ${esc(fmt(x.from, x.k))} to <b>${esc(fmt(x.to, x.k))}</b>`)))}
  ${sec(`No baseline yet (${missing.length})`, li(missing.slice(0, 15).map((x) => `${esc(nameOf(x.pid))}: ${esc(x.m.join(', '))}`).concat(missing.length > 15 ? [`and ${missing.length - 15} more`] : [])))}
  <p style="margin:26px 0 0"><a href="${esc(app)}" style="background:#c8102e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700">Open TTLV Performance</a></p>
  <p style="color:#5b6678;font-size:12px;margin-top:18px">Sent every Monday morning to TTLV admins and coaches.</p></div>`;
  const subject = `TTLV weekly: ${logged.length} tests, ${pending.length} to approve, ${red.length} arm flag${red.length === 1 ? '' : 's'}`;
  const staff = members.filter((m) => m.role === 'admin' || m.role === 'coach').map((m) => m.email).filter(Boolean);
  return { subject, html, staff };
}

export async function sendEmail(env, to, subject, html) {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set in Cloudflare');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || 'TTLV Performance <team@toptiervegas.com>', to, subject, html })
  });
  if (!r.ok) throw new Error(`Email failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

export async function sendWeekly(env) {
  const w = await buildWeekly(env);
  if (w.staff.length) await sendEmail(env, w.staff, w.subject, w.html);
  return w.staff.length;
}

/* POST /api/weekly from the app: admins can preview the email or send it to themselves. */
export async function onRequestPost({ request, env }) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401);
  const h = { apikey: env.SUPABASE_KEY, authorization: auth };
  const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: h });
  if (!u.ok) return json({ error: 'Sign in first' }, 401);
  const user = await u.json();
  const m = await fetch(`${env.SUPABASE_URL}/rest/v1/members?user_id=eq.${encodeURIComponent(user.id)}&active=eq.true&select=role,email`, { headers: h });
  const rows = m.ok ? await m.json() : [];
  if (!rows.length || rows[0].role !== 'admin') return json({ error: 'Admins only' }, 403);
  let body = {}; try { body = await request.json(); } catch (e) {}
  try {
    const w = await buildWeekly(env);
    if (body.send === 'me') { await sendEmail(env, [rows[0].email], w.subject, w.html); return json({ sent: rows[0].email }); }
    return json({ subject: w.subject, html: w.html, recipients: w.staff.length });
  } catch (e) { return json({ error: e.message || 'Could not build the email' }, 500); }
}
