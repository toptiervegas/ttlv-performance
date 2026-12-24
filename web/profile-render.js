/* TTLV public recruiting profile pages. Used by the worker for the live pages (/p/<link> and /recruits)
   and by the app for previews, so a preview looks exactly like the real page.
   Everything that comes from a profile is escaped before it joins the HTML. */

const SMALL = new Set(['of', 'to', 'and', 'vs', 'vs.', 'a', 'the', 'per', 'in', 'by', 'for', 'on', 'at']);
function titleCase(l) { return l.split(' ').map((w, i) => (i && SMALL.has(w) ? w : w.split('-').map((p) => p.replace(/^([(]?)([a-z])/, (m, a, b) => a + b.toUpperCase())).join('-'))).join(' '); }
export const METRICS = [
  ['evMax', 'Max exit velo', 'mph', 1, 1, 'Hitting'], ['evAvg', 'Avg exit velo', 'mph', 1, 1, 'Hitting'], ['ev90', '90th pct exit velo', 'mph', 1, 1, 'Hitting'],
  ['hh', 'Hard-hit rate', '%', 0, 1, 'Hitting'], ['ss', 'Sweet spot rate', '%', 0, 1, 'Hitting'], ['laAvg', 'Avg launch angle', '°', 1, 0, 'Hitting'],
  ['bs', 'Bat speed (avg)', 'mph', 1, 1, 'Hitting'], ['bsMax', 'Bat speed (max)', 'mph', 1, 1, 'Hitting'], ['hand', 'Peak hand speed', 'mph', 1, 1, 'Hitting'],
  ['rotAcc', 'Rotational acceleration', 'g', 1, 1, 'Hitting'], ['power', 'Swing power', 'kW', 2, 1, 'Hitting'], ['ttc', 'Time to contact', 'sec', 3, -1, 'Hitting'],
  ['aa', 'Attack angle', '°', 1, 0, 'Hitting'], ['ope', 'On-plane efficiency', '%', 0, 1, 'Hitting'],
  ['fbMax', 'Fastball max velo', 'mph', 1, 1, 'Pitching'], ['fbAvg', 'Fastball avg velo', 'mph', 1, 1, 'Pitching'], ['fbSpin', 'Fastball spin', 'rpm', 0, 1, 'Pitching'],
  ['fbIvb', 'Fastball induced vertical break', 'in', 1, 1, 'Pitching'], ['ext', 'Extension', 'ft', 1, 1, 'Pitching'], ['strike', 'Strike rate', '%', 0, 1, 'Pitching'],
  ['fbStrike', 'Fastball strike rate', '%', 0, 1, 'Pitching'], ['chSep', 'Changeup velo gap', 'mph', 1, 0, 'Pitching'],
  ['sixty', '60-yard dash', 'sec', 2, -1, 'Speed and defense'], ['sprint10', '10-yard split', 'sec', 2, -1, 'Speed and defense'],
  ['ifVelo', 'Infield velo', 'mph', 1, 1, 'Speed and defense'], ['ofVelo', 'Outfield velo', 'mph', 1, 1, 'Speed and defense'],
  ['cVelo', 'Catcher velo', 'mph', 1, 1, 'Speed and defense'], ['pop', 'Pop time', 'sec', 2, -1, 'Speed and defense'],
  ['broad', 'Broad jump', 'in', 0, 1, 'Strength and power'], ['cmj', 'Vertical jump', 'in', 1, 1, 'Strength and power'],
  ['mbRot', 'Rotational med ball', 'mph', 1, 1, 'Strength and power'], ['tbdl1rm', 'Trap bar deadlift (est. max)', 'lb', 0, 1, 'Strength and power'],
  ['bench1rm', 'Bench press (est. max)', 'lb', 0, 1, 'Strength and power'], ['pullups', 'Pull-ups', 'reps', 0, 1, 'Strength and power'],
  ['plyoV', 'Best plyo velo', 'mph', 1, 1, 'Strength and power'], ['pullV', 'Best pulldown velo', 'mph', 1, 1, 'Strength and power']
].map(([k, l, u, d, dir, g]) => ({ k, l: titleCase(l), u, d, dir, g }));
export const MK = Object.fromEntries(METRICS.map((m) => [m.k, m]));
export const GROUPS = ['Hitting', 'Pitching', 'Speed and defense', 'Strength and power'];
export const CONTACT = { name: 'Patrick Flowers', role: 'Director of Baseball Operations and Player Development', email: 'flowers@toptierwins.com', phone: '(630) 390-8241' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => { try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' ? x.href : ''; } catch (e) { return ''; } };
const handle = (h) => String(h || '').trim().replace(/^@+/, '').replace(/[^\w.]/g, '').slice(0, 30);
const ord = (n) => { n = Math.round(n); const s = n % 100 > 10 && n % 100 < 14 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); return n + s; };
const tierOf = (p) => (p >= 90 ? 'Elite' : p >= 75 ? 'Plus' : p >= 40 ? 'Average' : p >= 20 ? 'Below average' : 'Developing');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monYr = (d) => { const m = /^(\d{4})-(\d{2})/.exec(d || ''); return m ? MON[+m[2] - 1] + ' ' + m[1] : ''; };

export function fmtVal(k, v) {
  const m = MK[k]; if (v == null || !isFinite(v) || !m) return '';
  const s = (+v).toFixed(m.d);
  return m.u === '%' || m.u === '°' ? s + m.u : s;
}
export const unitOf = (k) => { const u = (MK[k] || {}).u; return u === '%' || u === '°' ? '' : u || ''; };

/* The numbers a profile shows, in group order, best value first. */
export function metricRows(data, stats) {
  const keys = (data.metrics || []).filter((k) => MK[k] && stats && stats[k] && stats[k].p != null);
  return GROUPS.map((g) => ({ g, rows: keys.filter((k) => MK[k].g === g).map((k) => ({ k, m: MK[k], s: stats[k] })) })).filter((x) => x.rows.length);
}
function gain(k, s) {
  const m = MK[k]; if (!m.dir || s.f == null || s.p == null || !s.n || s.n < 2 || !s.fd || s.fd === s.pd) return '';
  const d = (s.p - s.f) * m.dir; if (d <= 0) return '';
  return `${m.dir > 0 ? '+' : '−'}${(+Math.abs(s.p - s.f)).toFixed(m.d)}${unitOf(k) ? ' ' + unitOf(k) : m.u === '%' ? ' pts' : ''} since ${monYr(s.fd)}`;
}
const tierPill = (s) => {
  const by = s.ns ? ` <em>vs. ${esc(s.ns)}</em>` : '';
  if (s.np != null) return `<span class="tier t${s.np >= 75 ? 'hi' : s.np >= 40 ? 'mid' : 'lo'}">National${s.nl ? ' ' + esc(s.nl) : ''}: ${esc(tierOf(s.np))}, ${ord(s.np)} pct${by}</span>`;
  if (s.nm === 'above') return `<span class="tier thi">Above national ${esc(s.nl || '')} median${by}</span>`;
  return '';
};
const srcLine = (s) => (s.ps ? `<div class="src ${s.pb === 'pbr' ? 'pbr' : ''}">${s.pb === 'pbr' ? '✓ ' : s.pb === 'ttlv' ? '✓ ' : ''}${esc(s.ps)}</div>` : '');
const youTube = (u) => { const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(u || ''); return m ? m[1] : null; };
export const shortL = (l) => l.replace(/\s*\(est\. max\)/i, '').replace(/^(.*) \((max|avg)\)$/i, (m, a, b) => (b.toLowerCase() === 'max' ? 'Max ' : 'Avg ') + a);
const posLine = (d) => [d.pos, d.pos2].filter(Boolean).join(' / ');

const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Barlow:wght@400;500;600&display=swap" rel="stylesheet">';
const CSS = `:root{color-scheme:light;--bg:#f3f5f9;--panel:#fff;--ink:#0e1a2e;--mute:#5b6678;--line:#dde3ec;--navy:#0f2142;--red:#c8102e;--sky:#d9e9f6;--skyink:#0f3a63}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Barlow,system-ui,sans-serif}
a{color:var(--skyink)}h1,h2,h3{font-family:"Barlow Condensed",Barlow,sans-serif;font-weight:700;line-height:1.05;margin:0;text-wrap:balance}
.top{background:var(--navy);color:#fff;border-bottom:4px solid var(--red)}.top .in{max-width:1040px;margin:auto;padding:10px 18px;display:flex;align-items:center;gap:12px}
.top img{height:38px;width:auto}.top b{font-family:"Barlow Condensed";font-size:20px;letter-spacing:.04em;text-transform:uppercase}.top span{margin-left:auto;font-size:14px;opacity:.8}
.top a{color:#fff;text-decoration:none}
main{max-width:1040px;margin:auto;padding:18px}
.hero{background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:grid;grid-template-columns:260px 1fr}
.ph{background:var(--navy);aspect-ratio:4/5;display:flex;align-items:center;justify-content:center}.ph img{width:100%;height:100%;object-fit:cover;display:block}
.ph .ini{font-family:"Barlow Condensed";font-size:84px;color:#fff;opacity:.9}
.hb{padding:22px 24px;display:flex;flex-direction:column;gap:10px}.hb h1{font-size:clamp(38px,6vw,60px);text-transform:uppercase;letter-spacing:.01em}
.meta{display:flex;flex-wrap:wrap;gap:6px 18px;color:var(--mute);font-weight:500}.meta b{color:var(--ink);font-weight:600}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-top:4px}
.fact{background:var(--bg);border-radius:10px;padding:8px 12px}.fact small{display:block;color:var(--mute);font-size:12px;text-transform:uppercase;letter-spacing:.06em}.fact b{font-size:18px}
.commit{align-self:flex-start;background:var(--red);color:#fff;border-radius:999px;padding:5px 14px;font-weight:600;font-size:15px}
.ver{display:inline-flex;align-items:center;gap:6px;color:var(--skyink);background:var(--sky);border-radius:999px;padding:3px 12px;font-size:13px;font-weight:600;align-self:flex-start}
section{margin-top:18px}section>h2{font-size:28px;margin:0 0 10px;text-transform:uppercase}
.grp{margin:14px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--mute);font-weight:600}
.mets{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
.met{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}
.met small{color:var(--mute);font-weight:500}.met .v{font-family:"Barlow Condensed";font-size:40px;line-height:1}.met .v i{font-style:normal;font-size:18px;color:var(--mute);margin-left:4px}
.met .d{font-size:13px;color:var(--mute)}.met .g{font-size:13px;color:#11744a;font-weight:600}
.tier{align-self:flex-start;border-radius:8px;padding:3px 10px;font-size:12px;font-weight:600;margin-top:4px;background:#eef1f6;color:#334}
.tier.thi{background:#dff3e8;color:#11744a}.tier em{font-style:normal;font-weight:500;opacity:.8}.src{font-size:13px;color:var(--skyink);font-weight:600}.src.pbr{color:#0f2142}.tier.tlo{background:#fbeee0;color:#9a5b00}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.vids{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;align-items:start}.vid{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.vid iframe{width:100%;aspect-ratio:16/9;border:0;display:block}.vid .cap{padding:8px 12px;font-weight:600}
.lnk{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;text-decoration:none;color:var(--ink);font-weight:600}.lnk span{color:var(--skyink)}
.two{display:grid;grid-template-columns:1.4fr 1fr;gap:12px}ul.hl{margin:8px 0 0;padding-left:20px}ul.hl li{margin:2px 0}
.contact b{font-size:18px}.contact p{margin:4px 0}.btn{display:inline-block;background:var(--navy);color:#fff;text-decoration:none;border-radius:10px;padding:9px 16px;font-weight:600;margin:8px 8px 0 0}
.btn.ghost{background:transparent;color:var(--navy);border:1px solid var(--line)}
.note{color:var(--mute);font-size:14px}footer{max-width:1040px;margin:24px auto 0;padding:18px;border-top:1px solid var(--line);color:var(--mute);font-size:14px;display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}
footer b{font-family:"Barlow Condensed";font-size:20px;color:var(--navy);text-transform:uppercase}
.prev{background:#fff4d6;color:#6b4a00;text-align:center;padding:8px;font-weight:600}
.roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}.rc{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;text-decoration:none;color:var(--ink);display:flex;flex-direction:column}
.rc .ph{aspect-ratio:1/1}.rc .ph .ini{font-size:56px}.rc .b{padding:10px 12px}.rc h3{font-size:24px;text-transform:uppercase}.rc small{color:var(--mute);display:block}.rc .tops{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.chip{background:var(--bg);border-radius:999px;padding:2px 9px;font-size:13px;font-weight:600}.rc .cm{color:var(--red);font-weight:600;font-size:14px}
.filters{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}.filters button{font:inherit;font-weight:600;border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:5px 14px;cursor:pointer}.filters button.on{background:var(--navy);color:#fff;border-color:var(--navy)}
@media (max-width:720px){.mets{grid-template-columns:1fr 1fr}.met .v{font-size:32px}.hero{grid-template-columns:1fr}.ph{aspect-ratio:auto;max-height:420px}.ph .ini{padding:40px 0}.two{grid-template-columns:1fr}.top span{display:none}}
@media print{.top,.btn,footer a{display:none}.vid iframe{display:none}body{background:#fff}}`;

function shell({ title, desc, image, url, body, preview, index }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">${index ? '' : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${url ? `<meta property="og:url" content="${esc(url)}"><link rel="canonical" href="${esc(url)}">` : ''}${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:image" content="${esc(image)}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">
<link rel="icon" href="/icon-192.png">${FONTS}<style>${CSS}</style></head><body>
${preview ? `<div class="prev">${esc(preview)}</div>` : ''}${body}</body></html>`;
}
const topBar = (origin) => `<div class="top"><div class="in"><a href="${esc(origin)}/recruits"><img src="${esc(origin)}/logo.png" alt="Top Tier Las Vegas"></a><b>Top Tier Las Vegas</b><span>Recruiting profiles</span></div></div>`;
const initials = (n) => esc(String(n || '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase());

export function profileDesc(p) {
  const d = p.data || {}; const rows = metricRows(d, p.stats || {}).flatMap((g) => g.rows).slice(0, 3);
  const nums = rows.map((r) => `${r.m.l} ${fmtVal(r.k, r.s.p)}${unitOf(r.k) ? ' ' + unitOf(r.k) : ''}`).join(', ');
  return [`Class of ${p.grad}`, posLine(d), d.school, d.commit && 'Committed to ' + d.commit].filter(Boolean).join(' · ') + (nums ? '. ' + nums + '.' : '');
}

/* p = {slug, grad, data, stats, updated}; opts = {origin, preview, index} */
export function renderProfile(p, opts = {}) {
  const d = p.data || {}, origin = opts.origin || '', url = origin + '/p/' + p.slug;
  const name = d.name || 'TTLV player', photo = safeUrl(d.photo);
  const facts = [['Class', p.grad], ['Position', posLine(d)], ['B/T', d.bats && d.throws ? d.bats + '/' + d.throws : ''], ['Height', d.ht], ['Weight', d.wt ? String(d.wt).replace(/\s*lbs?$/i, '') + ' lb' : ''], ['GPA', d.gpa]].filter(([, v]) => v);
  const groups = metricRows(d, p.stats || {});
  const mets = groups.map((G) => `<div class="grp">${esc(G.g)}</div><div class="mets">${G.rows.map(({ k, m, s }) => `<div class="met"><small>${esc(m.l)}</small>
    <div class="v">${esc(fmtVal(k, s.p))}${unitOf(k) ? `<i>${esc(unitOf(k))}</i>` : ''}</div><div class="d">${m.dir ? 'Best' : 'Latest'}${s.pd ? ', ' + esc(monYr(s.pd)) : ''}${s.n > 1 ? ` · ${s.n} sessions` : ''}</div>${srcLine(s)}
    ${gain(k, s) ? `<div class="g">${esc(gain(k, s))}</div>` : ''}${tierPill(s)}</div>`).join('')}</div>`).join('');
  const vids = (d.videos || []).map((v) => ({ t: String(v.t || '').slice(0, 80), u: safeUrl(v.u) })).filter((v) => v.u);
  const vidHtml = vids.map((v) => { const y = youTube(v.u);
    return y ? `<div class="vid"><iframe src="https://www.youtube-nocookie.com/embed/${esc(y)}" title="${esc(v.t || 'Video')}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>${v.t ? `<div class="cap">${esc(v.t)}</div>` : ''}</div>`
      : `<a class="vid lnk" href="${esc(v.u)}" target="_blank" rel="noopener">${esc(v.t || 'Watch video')}<span>${esc(new URL(v.u).hostname.replace(/^www\./, ''))} ↗</span></a>`; }).join('');
  const hl = String(d.highlights || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const c = { ...CONTACT, ...(d.contact || {}) };
  const x = handle(d.x), ig = handle(d.ig);
  const about = d.bio || hl.length ? `<div class="card">${d.bio ? `<p style="margin:0;white-space:pre-line">${esc(String(d.bio).slice(0, 1200))}</p>` : ''}${hl.length ? `<ul class="hl">${hl.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</div>` : '';
  const body = `${topBar(origin)}<main>
  <div class="hero"><div class="ph">${photo ? `<img src="${esc(photo)}" alt="${esc(name)}">` : `<div class="ini">${initials(name)}</div>`}</div>
  <div class="hb"><h1>${esc(name)}</h1>
   <div class="meta">${[posLine(d) && `<b>${esc(posLine(d))}</b>`, p.grad && `Class of ${esc(p.grad)}`, d.school && esc(d.school), d.city && esc(d.city), d.team && esc(d.team)].filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div>
   ${d.commit ? `<span class="commit">Committed to ${esc(d.commit)}</span>` : ''}
   <div class="facts">${facts.map(([l, v]) => `<div class="fact"><small>${esc(l)}</small><b>${esc(v)}</b></div>`).join('')}</div>
   ${groups.length ? '<span class="ver">✓ Verified numbers, with the source on each</span>' : ''}</div></div>
  ${groups.length ? `<section><h2>Measurables</h2>${mets}<p class="note">Each number shows where it came from: a Prep Baseball event, or TTLV in-house testing with the device used (Trackman, Rapsodo, Blast Motion). In-house numbers are approved by a TTLV department coordinator. Percentiles are national: they compare his best number with published benchmarks for his age group (Perfect Game, Blast Motion, Rapsodo). In-house TTLV rankings are never shown here.</p></section>` : ''}
  ${vids.length ? `<section><h2>Video</h2><div class="vids">${vidHtml}</div></section>` : ''}
  <section class="two">${about ? `<div><h2>About</h2>${about}</div>` : ''}
   <div><h2>Recruiting contact</h2><div class="card contact"><b>${esc(c.name)}</b><p class="note">${esc(c.role || 'Top Tier Las Vegas')}</p>
    ${c.email ? `<p><a href="mailto:${esc(c.email)}?subject=${encodeURIComponent(name + ', class of ' + p.grad)}">${esc(c.email)}</a></p>` : ''}${c.phone ? `<p><a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></p>` : ''}
    ${x || ig ? `<p class="note" style="margin-top:10px">Player: ${[x && `<a href="https://x.com/${esc(x)}" target="_blank" rel="noopener">X @${esc(x)}</a>`, ig && `<a href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Instagram @${esc(ig)}</a>`].filter(Boolean).join(' · ')}</p>` : ''}
    ${c.email ? `<a class="btn" href="mailto:${esc(c.email)}?subject=${encodeURIComponent(name + ', class of ' + p.grad)}">Email about ${esc(name.split(' ')[0])}</a>` : ''}</div></div></section>
  </main><footer><b>Expect greatness.</b><a href="${esc(origin)}/recruits">All Top Tier Las Vegas recruits</a>${p.updated ? `<span>Updated ${esc(monYr(String(p.updated).slice(0, 10)))}</span>` : ''}</footer>`;
  return shell({ title: `${name}, Class of ${p.grad}${posLine(d) ? ' ' + posLine(d) : ''} | Top Tier Las Vegas`, desc: profileDesc(p), image: photo || origin + '/icon-512.png', url, body, preview: opts.preview, index: opts.index });
}

export function renderRoster(list, opts = {}) {
  const origin = opts.origin || '';
  const classes = [...new Set(list.map((p) => p.grad))].sort();
  const card = (p) => { const d = p.data || {}; const tops = metricRows(d, p.stats || {}).flatMap((g) => g.rows).slice(0, 3);
    return `<a class="rc" href="${esc(origin)}/p/${esc(p.slug)}" data-grad="${esc(p.grad)}"><div class="ph">${safeUrl(d.photo) ? `<img src="${esc(safeUrl(d.photo))}" alt="" loading="lazy">` : `<div class="ini">${initials(d.name)}</div>`}</div>
    <div class="b"><h3>${esc(d.name)}</h3><small>${esc([`Class of ${p.grad}`, posLine(d)].filter(Boolean).join(' · '))}</small>${d.school ? `<small>${esc(d.school)}</small>` : ''}
    ${d.commit ? `<div class="cm">Committed to ${esc(d.commit)}</div>` : ''}<div class="tops">${tops.map((r) => `<span class="chip">${esc(shortL(r.m.l))} ${esc(fmtVal(r.k, r.s.p))}</span>`).join('')}</div></div></a>`; };
  const body = `${topBar(origin)}<main><h1 style="font-size:44px;text-transform:uppercase">Top Tier Las Vegas recruits</h1>
  <p class="note" style="margin:4px 0 14px">High school players in the Top Tier Las Vegas program. Every number is tested by TTLV staff. College coaches: reach Patrick Flowers at <a href="mailto:${CONTACT.email}">${CONTACT.email}</a>.</p>
  ${classes.length > 1 ? `<div class="filters"><button class="on" data-c="all">All classes</button>${classes.map((c) => `<button data-c="${esc(c)}">Class of ${esc(c)}</button>`).join('')}</div>` : ''}
  ${list.length ? `<div class="roster">${list.map(card).join('')}</div>` : '<div class="card">Profiles are coming soon.</div>'}</main>
  <footer><b>Expect greatness.</b><a href="https://toptiervegas.com">toptiervegas.com</a></footer>
  <script>document.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-c]').forEach(x=>x.classList.toggle('on',x===b));document.querySelectorAll('.rc').forEach(r=>r.hidden=b.dataset.c!=='all'&&r.dataset.grad!==b.dataset.c)})</script>`;
  return shell({ title: 'Top Tier Las Vegas Recruits', desc: 'High school players in the Top Tier Las Vegas program, with verified measurables and video.', image: origin + '/icon-512.png', url: origin + '/recruits', body, index: opts.index });
}

export function renderMissing(origin) {
  return shell({ title: 'Profile not found | Top Tier Las Vegas', desc: 'This profile is not available.', body: `${topBar(origin)}<main><div class="card"><h2>This profile isn't available</h2><p>It may have been taken down or the link may be wrong.</p><a class="btn" href="${esc(origin)}/recruits">See all Top Tier Las Vegas recruits</a></div></main>` });
}
