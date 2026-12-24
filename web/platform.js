/* TTLV Performance platform layer: sign-in, the database connection, and the services the app uses
   (shared data, Claude for PDFs and summaries, file storage). The app talks to it through window.claude.use(),
   the same way it did when it lived inside Claude, so the app code barely changed. */
(function () {
  'use strict';
  const CFG = window.TTLV_CONFIG || {};
  const qs = new URLSearchParams(location.search);
  const MOCK = qs.has('mock') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const META = '__m';
  const COLS = 'id,coll,data,status,note,created_by,updated_by,approved_by,approved_at,updated_at';

  /* ---------------- Supabase backend ---------------- */
  function supaBackend() {
    const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const fail = (error) => { const e = new Error(error.message || 'error'); e.code = error.code || 'error'; return e; };
    return {
      kind: 'supabase', sb,
      async session() { const { data } = await sb.auth.getSession(); return data.session; },
      onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s)); },
      async sendCode(email) {
        const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
        if (error) throw fail(error);
      },
      async verifyCode(email, token) { const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' }); if (error) throw fail(error); },
      async signOut() { await sb.auth.signOut(); },
      async me() {
        const { data: { user } } = await sb.auth.getUser();
        if (!user) return null;
        const { data, error } = await sb.from('members').select('*').eq('user_id', user.id).eq('active', true).maybeSingle();
        if (error) throw fail(error);
        return data ? { ...data, uid: user.id } : { email: user.email, uid: user.id, none: true };
      },
      async list(coll) {
        const out = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await sb.from('docs').select(COLS).eq('coll', coll).range(from, from + 999);
          if (error) throw fail(error);
          out.push(...data);
          if (data.length < 1000) break;
        }
        return out;
      },
      async upsert(coll, id, data) {
        const { data: r, error } = await sb.from('docs').upsert({ coll, id, data }, { onConflict: 'coll,id' }).select(COLS).single();
        if (error) throw fail(error);
        return r;
      },
      async remove(coll, id) { const { error } = await sb.from('docs').delete().eq('coll', coll).eq('id', id); if (error) throw fail(error); },
      async approve(coll, id) { const { error } = await sb.rpc('approve_doc', { c: coll, i: id }); if (error) throw fail(error); },
      async sendBack(coll, id, why) { const { error } = await sb.rpc('return_doc', { c: coll, i: id, why }); if (error) throw fail(error); },
      async getOne(coll, id) { const { data, error } = await sb.from('docs').select(COLS).eq('coll', coll).eq('id', id).maybeSingle(); if (error) throw fail(error); return data; },
      subscribe(onRow, onErr) {
        const ch = sb.channel('docs-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => onRow(p.eventType, p.new, p.old))
          .subscribe((st) => { if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') onErr && onErr(st); });
        return () => sb.removeChannel(ch);
      },
      async members() { const { data, error } = await sb.from('members').select('*').order('role').order('name'); if (error) throw fail(error); return data; },
      async saveMember(m) { const { error } = await sb.from('members').upsert(m, { onConflict: 'email' }); if (error) throw fail(error); },
      async upload(file) {
        const path = `pdfs/${Date.now()}-${(file.name || 'report.pdf').replace(/[^\w.-]+/g, '_')}`;
        const { error } = await sb.storage.from('files').upload(path, file, { contentType: file.type || 'application/pdf' });
        if (error) throw fail(error);
        return path;
      },
      async fileUrl(path) { const { data, error } = await sb.storage.from('files').createSignedUrl(path, 3600); if (error) throw fail(error); return data.signedUrl; },
      async token() { const s = await this.session(); return s && s.access_token; },
      async listStats() { const { data, error } = await sb.from('player_stats').select('pid,name,grad,stats'); if (error) throw fail(error); return data; },
      async upsertStats(rows) { if (!rows.length) return; const { error } = await sb.from('player_stats').upsert(rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: 'pid' }); if (error) throw fail(error); },
      async removeStats(pids) { if (!pids.length) return; const { error } = await sb.from('player_stats').delete().in('pid', pids); if (error) throw fail(error); },
      async peerStats() { const { data, error } = await sb.rpc('peer_stats'); if (error) throw fail(error); return data || []; },
      async profiles() { const { data, error } = await sb.from('profiles').select('*'); if (error) throw fail(error); return data || []; },
      async saveProfile(row) { const { data, error } = await sb.from('profiles').upsert(row, { onConflict: 'pid' }).select('*').single(); if (error) throw fail(error); return data; },
      async removeProfile(pid) { const { error } = await sb.from('profiles').delete().eq('pid', pid); if (error) throw fail(error); },
      async profileConsent(pid, yes) { const { error } = await sb.rpc('profile_consent', { p: pid, yes }); if (error) throw fail(error); },
      async recordConsent(pid, note) { const { error } = await sb.rpc('record_profile_consent', { p: pid, note }); if (error) throw fail(error); },
      async uploadPhoto(blob) {
        const path = `headshots/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from('public').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (error) throw fail(error);
        return sb.storage.from('public').getPublicUrl(path).data.publicUrl;
      }
    };
  }

  /* ---------------- Local test backend (localhost?mock only) ---------------- */
  function mockBackend() {
    const K = 'ttlv-mock-db';
    const load = () => { try { return JSON.parse(localStorage.getItem(K)) || { docs: {}, members: [] }; } catch (e) { return { docs: {}, members: [] }; } };
    let st = load();
    const save = () => localStorage.setItem(K, JSON.stringify(st));
    const who = (qs.get('as') || 'flowers@toptierwins.com').toLowerCase();
    if (!st.members.length) {
      st.members = [
        { email: 'flowers@toptierwins.com', name: 'Patrick Flowers', role: 'admin', approves: ['hit', 'fld'], players: [], active: true, user_id: 'u-pat' },
        { email: 'nolan@example.com', name: 'Nolan George', role: 'coach', approves: ['pit'], players: [], active: true, user_id: 'u-nol' },
        { email: 'kotake@example.com', name: 'Brandon Kotake', role: 'coach', approves: [], players: [], active: true, user_id: 'u-kot' }
      ];
      save();
    }
    const me = () => st.members.find((m) => m.email === who && m.active);
    const dept = (c) => ({ assessments: 'hit', fielding: 'fld', strength: 'str', pitching: 'pit', sessions: 'data' })[c] || null;
    const canApprove = (d) => { const m = me(); if (!m) return false; if (m.role === 'admin') return true; return m.role === 'coach' && (m.approves.includes(d) || (d === 'data' && m.approves.some((x) => ['hit', 'pit', 'str'].includes(x)))); };
    let listeners = [];
    const fire = (ev, nw, old) => listeners.forEach((f) => setTimeout(() => f(ev, nw, old), 30));
    return {
      kind: 'mock',
      async session() { return localStorage.getItem('ttlv-mock-signed') === who ? { user: { email: who } } : null; },
      onAuth() {},
      async sendCode() {},
      async verifyCode(email, code) { if (code !== '123456') { const e = new Error('Wrong code'); e.code = 'otp_expired'; throw e; } localStorage.setItem('ttlv-mock-signed', who); },
      async signOut() { localStorage.removeItem('ttlv-mock-signed'); },
      async me() { const m = me(); return m ? { ...m, uid: m.user_id } : { email: who, none: true }; },
      async list(coll) { const m = me(); const fam = m && !['admin', 'coach'].includes(m.role);
        return Object.values(st.docs).filter((r) => r.coll === coll && (!fam || coll === 'config' || coll === 'tprog' || coll === 'sprog' ||
          ((m.players || []).includes(coll === 'players' ? r.id : (r.data || {}).pid) && (r.status === 'approved' || coll === 'throws')))); },
      async upsert(coll, id, data) {
        const k = coll + '/' + id, old = st.docs[k], d = dept(coll), m = me();
        const famOk = m && ['player', 'parent'].includes(m.role) && coll === 'throws' && (m.players || []).includes((data || {}).pid);
        if (!m || (!['admin', 'coach'].includes(m.role) && !famOk)) { const e = new Error('not allowed'); e.code = '42501'; throw e; }
        const r = { ...(old || { created_by: m.user_id, status: 'approved' }), id, coll, data, updated_by: m.user_id, updated_at: new Date().toISOString() };
        if (d) {
          if (canApprove(d)) Object.assign(r, { status: 'approved', approved_by: m.user_id, approved_at: r.updated_at, note: null });
          else if (!old || JSON.stringify(old.data) !== JSON.stringify(data)) Object.assign(r, { status: 'pending', approved_by: null, approved_at: null });
        }
        st.docs[k] = r; save(); fire(old ? 'UPDATE' : 'INSERT', r, null); return r;
      },
      async remove(coll, id) { delete st.docs[coll + '/' + id]; save(); fire('DELETE', null, { coll, id }); },
      async approve(coll, id) { if (!canApprove(dept(coll))) throw new Error('not an approver'); const r = st.docs[coll + '/' + id]; Object.assign(r, { status: 'approved', approved_by: me().user_id, approved_at: new Date().toISOString(), note: null }); save(); fire('UPDATE', r, null); },
      async sendBack(coll, id, why) { if (!canApprove(dept(coll))) throw new Error('not an approver'); const r = st.docs[coll + '/' + id]; Object.assign(r, { status: 'returned', note: why, approved_by: null, approved_at: null }); save(); fire('UPDATE', r, null); },
      async getOne(coll, id) { return st.docs[coll + '/' + id] || null; },
      subscribe(f) { listeners.push(f); window.addEventListener('storage', (e) => { if (e.key === K) st = load(); }); return () => {}; },
      async members() { return st.members; },
      async saveMember(m) { const i = st.members.findIndex((x) => x.email === m.email); if (i >= 0) st.members[i] = { ...st.members[i], ...m }; else st.members.push({ active: true, approves: [], players: [], ...m }); save(); },
      async upload(file) { return 'mock/' + file.name; },
      async fileUrl() { return 'about:blank'; },
      async token() { return 'mock'; },
      seed(data) { st = data; save(); },
      async listStats() { return Object.values(st.stats || {}); },
      async upsertStats(rows) { st.stats = st.stats || {}; rows.forEach((r) => { st.stats[r.pid] = r; }); save(); },
      async removeStats(pids) { (pids || []).forEach((p) => { if (st.stats) delete st.stats[p]; }); save(); },
      async peerStats() { const m = me(); const sy = new Date().getMonth() >= 8 ? new Date().getFullYear() + 1 : new Date().getFullYear();
        return Object.values(st.stats || {}).map((r) => ({ ...r, name: ['admin', 'coach'].includes(m.role) || (m.players || []).includes(r.pid) || (r.grad && 12 - (r.grad - sy) >= 7) ? r.name : null })); },
      async profiles() { const m = me(); const all = Object.values(st.profiles || {}); return ['admin', 'coach'].includes(m.role) ? all : all.filter((r) => (m.players || []).includes(r.pid)); },
      async saveProfile(row) { const m = me(); if (!['admin', 'coach'].includes(m.role)) { const e = new Error('not allowed'); e.code = '42501'; throw e; }
        st.profiles = st.profiles || {}; if (Object.values(st.profiles).some((r) => r.slug === row.slug && r.pid !== row.pid)) { const e = new Error('duplicate key value violates unique constraint "profiles_slug_key"'); e.code = '23505'; throw e; }
        const old = st.profiles[row.pid] || {}; const r = { ...old, ...row, consent_by: old.consent_by || null, consent_role: old.consent_role || null, consent_at: old.consent_at || null, consent_note: old.consent_note || null, updated_at: new Date().toISOString() };
        st.profiles[row.pid] = r; save(); return r; },
      async removeProfile(pid) { if (st.profiles) delete st.profiles[pid]; save(); },
      async profileConsent(pid, yes) { const m = me(); if (m.role !== 'parent' || !(m.players || []).includes(pid)) { const e = new Error('Only a parent linked to this player can approve the profile'); e.code = '42501'; throw e; }
        const r = (st.profiles || {})[pid]; if (r) Object.assign(r, yes ? { consent_by: m.email, consent_role: 'parent', consent_at: new Date().toISOString(), consent_note: null } : { consent_by: null, consent_role: null, consent_at: null, consent_note: null }); save(); },
      async recordConsent(pid, note) { const m = me(); if (m.role !== 'admin') throw new Error('Only the admin can record approval');
        const r = (st.profiles || {})[pid]; const n = String(note || '').trim(); if (r) Object.assign(r, n ? { consent_by: m.email, consent_role: 'admin', consent_at: new Date().toISOString(), consent_note: n } : { consent_by: null, consent_role: null, consent_at: null, consent_note: null }); save(); },
      async uploadPhoto(blob) { return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); }); }
    };
  }

  const be = MOCK ? mockBackend() : supaBackend();

  /* ---------------- Shared data, shaped like the db the app already used ---------------- */
  function makeDb() {
    const cache = {}, subs = {}, loading = {};
    const toApp = (r) => { const d = JSON.parse(JSON.stringify(r.data || {})); d[META] = { st: r.status, note: r.note, by: r.created_by, up: r.updated_by, ap: r.approved_by, at: r.approved_at, ts: r.updated_at }; return d; };
    const emit = (c) => { const m = cache[c]; if (!m) return; const docs = [...m.entries()].map(([id, r]) => ({ id, data: toApp(r) })); (subs[c] || []).forEach((f) => { try { f(docs); } catch (e) { console.error(e); } }); };
    const ensure = (c) => { if (cache[c]) return Promise.resolve(); if (!loading[c]) loading[c] = be.list(c).then((rows) => { const m = new Map(); rows.forEach((r) => m.set(r.id, r)); cache[c] = m; }).catch((e) => { loading[c] = null; throw e; }); return loading[c]; };
    be.subscribe((ev, nw, old) => {
      const c = (nw && nw.coll) || (old && old.coll); if (!c || !cache[c]) return;
      if (ev === 'DELETE') cache[c].delete(old.id); else cache[c].set(nw.id, nw);
      emit(c);
    }, () => window.dispatchEvent(new Event('ttlv-lost')));
    const strip = (o) => { const b = JSON.parse(JSON.stringify(o)); delete b[META]; return b; };
    const api = {
      collection(c) {
        return {
          onSnapshot(cb, err) { (subs[c] = subs[c] || []).push((docs) => cb({ docs })); ensure(c).then(() => emit(c)).catch((e) => err && err(e)); return () => {}; },
          doc(id) {
            return {
              async set(o) { const r = await be.upsert(c, id, strip(o)); try { await ensure(c); cache[c].set(id, r); emit(c); } catch (e) {} },
              async delete() { await be.remove(c, id); if (cache[c]) { cache[c].delete(id); emit(c); } }
            };
          }
        };
      },
      doc(p) {
        const [c, id] = p.split('/');
        return {
          onSnapshot(cb, err) { (subs[c] = subs[c] || []).push((docs) => { const d = docs.find((x) => x.id === id); cb(d ? { data: d.data } : null); }); ensure(c).then(() => emit(c)).catch((e) => err && err(e)); },
          set: (o) => api.collection(c).doc(id).set(o),
          delete: () => api.collection(c).doc(id).delete()
        };
      },
      /* refresh one record after an approval so its status updates right away */
      async refresh(c, id) { const r = await be.getOne(c, id); if (!cache[c]) return; if (r) cache[c].set(id, r); else cache[c].delete(id); emit(c); }
    };
    return api;
  }

  /* ---------------- Claude, through TTLV's own server function ---------------- */
  function makeSample() {
    const toB64 = (b) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(b); });
    const call = async (input, o, mode) => {
      const images = o && o.images ? await Promise.all(o.images.slice(0, 4).map(async (b) => ({ type: b.type || 'image/jpeg', data: await toB64(b) }))) : [];
      if (MOCK) return mode === 'json' ? { json: typeof window.__mockJson === 'function' ? window.__mockJson(input) : null } : { text: 'Summary written by Claude appears here once the app is live.' };
      const r = await fetch('/api/claude', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (await be.token()) }, body: JSON.stringify({ input, images, mode }) });
      if (r.status === 429) throw { code: 'rate_limited' };
      if (r.status === 401 || r.status === 403) throw { code: 'not_granted' };
      if (!r.ok) throw { code: 'error', message: await r.text() };
      return r.json();
    };
    const f = async (input, o = {}) => { const r = await call(input, o, 'text'); const text = r.text || ''; if (o.onText) o.onText({ text, delta: text }); return { text, truncated: false }; };
    f.json = async (input, o = {}) => (await call(input, o, 'json')).json;
    f.limits = async () => ({ images: true, maxImages: 4 });
    return f;
  }

  /* ---------------- File storage for Trackman PDFs ---------------- */
  const assets = {
    async upload(file) { const path = await be.upload(file); return { id: path, url: '#file:' + path, sizeBytes: file.size, contentType: file.type }; }
  };
  document.addEventListener('click', async (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#file:"]');
    if (!a) return;
    e.preventDefault();
    const w = window.open('', '_blank');
    try { const u = await be.fileUrl(a.getAttribute('href').slice(6)); if (w) w.location = u; else location.href = u; } catch (err) { if (w) w.close(); alert('Could not open that file.'); }
  });

  /* ---------------- Sign-in gate ---------------- */
  const TT = window.TT = { me: null, be, members: [], names: {}, mock: MOCK, publicBase: String(CFG.publicBase || location.origin).replace(/\/+$/, '') };
  let dbApi = null;
  window.claude = {
    use: async (name) => {
      if (name === 'db') return TT.me ? (dbApi = dbApi || makeDb()) : null;
      if (name === 'sample') return TT.me && TT.isStaff() ? makeSample() : null;
      if (name === 'assets') return TT.me && TT.isStaff() ? assets : null;
      return null;
    }
  };
  TT.isStaff = () => !!(TT.me && ['admin', 'coach'].includes(TT.me.role));
  TT.isAdmin = () => !!(TT.me && TT.me.role === 'admin');
  TT.canApprove = (d) => { const m = TT.me; if (!m) return false; if (m.role === 'admin') return true; return m.role === 'coach' && ((m.approves || []).includes(d) || (d === 'data' && (m.approves || []).some((x) => ['hit', 'pit', 'str'].includes(x)))); };
  TT.nameOf = (uid) => (uid && TT.names[uid]) || '';
  TT.approve = async (c, id) => { await be.approve(c, id); if (dbApi) await dbApi.refresh(c, id); };
  TT.sendBack = async (c, id, why) => { await be.sendBack(c, id, why); if (dbApi) await dbApi.refresh(c, id); };
  TT.loadMembers = async () => { if (!TT.isStaff()) return []; try { TT.members = await be.members(); TT.names = {}; TT.members.forEach((m) => { if (m.user_id) TT.names[m.user_id] = m.name || m.email; }); } catch (e) { TT.members = []; } return TT.members; };
  TT.saveMember = async (m) => { await be.saveMember(m); await TT.loadMembers(); };
  TT.signOut = async () => { await be.signOut(); location.reload(); };
  TT.isFamily = () => !!(TT.me && ['player', 'parent'].includes(TT.me.role));

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function gate(html) {
    let g = document.getElementById('gate');
    if (!g) { g = document.createElement('div'); g.id = 'gate'; document.body.appendChild(g); }
    document.body.classList.add('gated');
    g.innerHTML = `<div class="gbox"><img src="logo.png" alt="Top Tier Las Vegas Performance logo" class="glogo"><h1>Top Tier Las Vegas<br>Player Development</h1>${html}</div>`;
    return g;
  }
  function signInScreen(msg) {
    const g = gate(`<p class="gsub">Sign in with the email TTLV has on file. We'll email you a sign-in code.</p>
      <form id="gEmail"><label class="f">Email<input type="email" id="gE" autocomplete="email" required value="${esc(localStorage.getItem('ttlv-last-email') || '')}"></label>
      <button class="pri" type="submit">Send my code</button></form><p class="gerr" id="gErr">${esc(msg || '')}</p>`);
    g.querySelector('#gEmail').onsubmit = async (e) => {
      e.preventDefault(); const email = g.querySelector('#gE').value.trim().toLowerCase(); if (!email) return;
      const b = g.querySelector('button'); b.disabled = true; b.textContent = 'Sending…';
      try { await be.sendCode(email); localStorage.setItem('ttlv-last-email', email); codeScreen(email); }
      catch (err) { b.disabled = false; b.textContent = 'Send my code'; g.querySelector('#gErr').textContent = /rate|429/i.test(err.message) ? 'Too many tries. Wait a minute and try again.' : 'Could not send the code. Check the email and try again.'; }
    };
  }
  function codeScreen(email) {
    const g = gate(`<p class="gsub">We emailed <b>${esc(email)}</b>. Enter the code, or open the email on this device and tap the sign-in link. It can take a minute; check spam if you don't see it.</p>
      <form id="gCode"><label class="f">Sign-in code<input id="gC" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></label>
      <button class="pri" type="submit">Sign in</button></form><p class="gerr" id="gErr"></p><button class="ghost sm" id="gBack" type="button">Use a different email</button>`);
    g.querySelector('#gC').focus();
    g.querySelector('#gBack').onclick = () => signInScreen();
    g.querySelector('#gCode').onsubmit = async (e) => {
      e.preventDefault(); const code = g.querySelector('#gC').value.replace(/\D/g, ''); const b = g.querySelector('button'); b.disabled = true; b.textContent = 'Checking…';
      try { await be.verifyCode(email, code); await enter(); }
      catch (err) { b.disabled = false; b.textContent = 'Sign in'; g.querySelector('#gErr').textContent = 'That code did not work. Check it, or go back and send a new one.'; }
    };
  }
  function noAccess(me) {
    const g = gate(`<p class="gsub">You're signed in as <b>${esc(me.email)}</b>, but this email isn't on the TTLV list yet.</p><p class="gsub">Ask Patrick to add you, then sign in again.</p><button class="ghost" id="gOut">Sign out</button>`);
    g.querySelector('#gOut').onclick = TT.signOut;
  }

  let resolveReady;
  TT.ready = new Promise((r) => { resolveReady = r; });
  async function enter() {
    let me = null;
    try { me = await be.me(); } catch (e) { signInScreen('Could not reach the database. Check your connection and try again.'); return; }
    if (!me) { signInScreen(); return; }
    if (me.none) { noAccess(me); return; }
    TT.me = me;
    if (TT.isStaff()) await TT.loadMembers();
    const g = document.getElementById('gate'); if (g) g.remove(); document.body.classList.remove('gated');
    userChip();
    resolveReady(me);
  }
  function userChip() {
    const h = document.querySelector('header.top .brand'); if (!h || document.getElementById('uChip')) return;
    h.insertAdjacentHTML('beforeend', `<div class="uchip" id="uChip"><span>${esc(TT.me.name || TT.me.email)}${TT.mock ? ' (test)' : ''}</span><button type="button" id="uOut">Sign out</button></div>`);
    document.getElementById('uOut').onclick = TT.signOut;
  }
  async function start() {
    if (!MOCK && (!window.supabase || !CFG.supabaseUrl)) { gate('<p class="gerr">The app could not load. Reload the page.</p>'); return; }
    let s = null; try { s = await be.session(); } catch (e) {}
    if (s) await enter(); else signInScreen();
    be.onAuth((ev) => { if (ev === 'SIGNED_OUT' && TT.me) location.reload(); });
  }
  if ('serviceWorker' in navigator && !MOCK && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
