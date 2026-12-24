-- TTLV Performance database
-- Run once in Supabase: SQL Editor > New query > paste this file > Run.
-- Safe to run again: it only creates what is missing and replaces functions and policies.

-- ---------------------------------------------------------------------------
-- Members: everyone who can sign in, with their role.
--   admin   : everything, settings, invites, approvals
--   coach   : enters data for every player, sees everything internal
--   player  : sees his own data, logs his own arm check-ins and throws
--   parent  : same view as his son, can approve the public profile
-- approves : departments this person approves ('hit','fld','str','pit')
-- players  : player ids linked to a player or parent account
-- ---------------------------------------------------------------------------
create table if not exists public.members (
  email      text primary key,
  user_id    uuid unique references auth.users(id) on delete set null,
  name       text not null default '',
  role       text not null check (role in ('admin','coach','player','parent')),
  approves   text[] not null default '{}',
  players    text[] not null default '{}',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Docs: every record the app keeps (players, tests, sessions, throws, settings),
-- stored as JSON so the app can grow without database changes.
-- coll is the collection name the app uses ('players', 'assessments', ...).
-- ---------------------------------------------------------------------------
create table if not exists public.docs (
  coll        text not null,
  id          text not null,
  data        jsonb not null,
  pid         text generated always as (case when coll = 'players' then id else data->>'pid' end) stored,
  status      text not null default 'approved' check (status in ('pending','approved','returned')),
  note        text,
  created_by  uuid,
  updated_by  uuid,
  approved_by uuid,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (coll, id)
);
create index if not exists docs_pid on public.docs (pid);
create index if not exists docs_status on public.docs (status) where status <> 'approved';

-- Which department approves each kind of record. Sessions can be approved by hitting or pitching approvers.
create or replace function public.dept_of(c text) returns text language sql immutable as $$
  select case c when 'assessments' then 'hit' when 'fielding' then 'fld' when 'strength' then 'str'
                when 'pitching' then 'pit' when 'sessions' then 'data' else null end $$;

-- ---------------------------------------------------------------------------
-- Helpers that read the signed-in member. security definer so policies can call them.
-- ---------------------------------------------------------------------------
create or replace function public.me() returns public.members language sql stable security definer set search_path = public as $$
  select m.* from public.members m where m.user_id = auth.uid() and m.active limit 1 $$;
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as $$
  select role from public.me() $$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin','coach') from public.me()), false) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.me()), false) $$;
create or replace function public.my_players() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select players from public.me()), '{}') $$;
create or replace function public.can_approve(d text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' or (role = 'coach' and (
      d = any(approves) or (d = 'data' and approves && array['hit','pit','str']))) from public.me()), false) $$;

-- Link a new sign-in to the member row an admin created for that email.
create or replace function public.link_member() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.members set user_id = new.id where lower(email) = lower(new.email) and user_id is null;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.link_member();

-- ---------------------------------------------------------------------------
-- Approval rules, applied on every write:
--  * Test records written by an approver for that department (or an admin) are approved.
--  * Written by any other coach, they are pending until an approver signs off.
--  * Changing an approved record sends it back to pending unless an approver made the change.
--  * Throwing log entries and check-ins never need approval.
-- ---------------------------------------------------------------------------
create or replace function public.docs_before_write() returns trigger language plpgsql security definer set search_path = public as $$
declare d text := public.dept_of(new.coll);
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); end if;
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by; new.created_at := old.created_at;
    -- status, note and approval fields only change through approve_doc() / return_doc()
    if current_setting('ttlv.approving', true) is distinct from 'on' then
      new.status := old.status; new.note := old.note; new.approved_by := old.approved_by; new.approved_at := old.approved_at;
    end if;
  end if;
  if current_setting('ttlv.approving', true) = 'on' then return new; end if;
  if d is null then
    new.status := 'approved';
  elsif public.can_approve(d) then
    new.status := 'approved'; new.approved_by := auth.uid(); new.approved_at := now(); new.note := null;
  elsif tg_op = 'INSERT' or new.data is distinct from old.data then
    new.status := 'pending'; new.approved_by := null; new.approved_at := null;
  end if;
  return new;
end $$;
drop trigger if exists docs_before_write on public.docs;
create trigger docs_before_write before insert or update on public.docs for each row execute function public.docs_before_write();

create or replace function public.approve_doc(c text, i text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_approve(public.dept_of(c)) then raise exception 'not an approver for this department'; end if;
  perform set_config('ttlv.approving', 'on', true);
  update public.docs set status = 'approved', approved_by = auth.uid(), approved_at = now(), note = null where coll = c and id = i;
  perform set_config('ttlv.approving', 'off', true);
end $$;
create or replace function public.return_doc(c text, i text, why text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_approve(public.dept_of(c)) then raise exception 'not an approver for this department'; end if;
  perform set_config('ttlv.approving', 'on', true);
  update public.docs set status = 'returned', note = why, approved_by = null, approved_at = null where coll = c and id = i;
  perform set_config('ttlv.approving', 'off', true);
end $$;

-- ---------------------------------------------------------------------------
-- Row level security: who can read and write which rows.
-- ---------------------------------------------------------------------------
alter table public.members enable row level security;
alter table public.docs enable row level security;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (public.is_staff() or user_id = auth.uid());
drop policy if exists members_admin on public.members;
create policy members_admin on public.members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Staff read and write everything.
drop policy if exists docs_staff on public.docs;
create policy docs_staff on public.docs for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- Players and parents read their own approved records, their own player file, and program settings.
drop policy if exists docs_family_read on public.docs;
create policy docs_family_read on public.docs for select to authenticated
  using (
    (select m.role from public.me() m) is not null and (
      coll = 'config'
      or coll in ('tprog','sprog')
      or (pid = any(public.my_players()) and (status = 'approved' or coll = 'throws'))
    )
  );

-- Players and parents log arm check-ins and throws for their own player only.
drop policy if exists docs_family_throws_ins on public.docs;
create policy docs_family_throws_ins on public.docs for insert to authenticated
  with check (coll = 'throws' and pid = any(public.my_players()));
drop policy if exists docs_family_throws_upd on public.docs;
create policy docs_family_throws_upd on public.docs for update to authenticated
  using (coll = 'throws' and pid = any(public.my_players()))
  with check (coll = 'throws' and pid = any(public.my_players()));

-- Live updates for the app.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'docs') then
    execute 'alter publication supabase_realtime add table public.docs';
  end if;
end $$;

-- Explicit access for signed-in users. Row level security above decides which rows they get.
-- Signed-out visitors (anon) get nothing yet; public recruiting profiles come later through their own table.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant execute on function public.me(), public.my_role(), public.is_staff(), public.is_admin(), public.my_players(),
  public.can_approve(text), public.dept_of(text), public.approve_doc(text, text), public.return_doc(text, text, text) to authenticated;
revoke all on public.docs, public.members from anon;

-- Update 2: private storage for Trackman PDFs. Staff can upload and open them; nobody else can.
insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
drop policy if exists ttlv_files_staff_read on storage.objects;
create policy ttlv_files_staff_read on storage.objects for select to authenticated using (bucket_id = 'files' and public.is_staff());
drop policy if exists ttlv_files_staff_write on storage.objects;
create policy ttlv_files_staff_write on storage.objects for insert to authenticated with check (bucket_id = 'files' and public.is_staff());

-- Update 3: player and parent portal.
-- player_stats holds each player's approved numbers (latest, peak, first) for leaderboards, percentiles and the portal.
-- Staff's app keeps it up to date. Players and parents read it only through peer_stats(), which hides the names
-- of 12U-and-younger players from anyone but staff and their own family.

create table if not exists public.player_stats (
  pid        text primary key,
  name       text not null default '',
  grad       int,
  stats      jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.player_stats enable row level security;
drop policy if exists player_stats_staff on public.player_stats;
create policy player_stats_staff on public.player_stats for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
grant select, insert, update, delete on public.player_stats to authenticated;
revoke all on public.player_stats from anon;

-- TTLV school year: rolls over September 1, after summer ball.
create or replace function public.school_year() returns int language sql stable as $$
  select extract(year from now())::int + case when extract(month from now()) >= 9 then 1 else 0 end $$;

create or replace function public.peer_stats() returns table (pid text, name text, grad int, stats jsonb)
language sql stable security definer set search_path = public as $$
  select s.pid,
         case when public.is_staff() or s.pid = any(public.my_players())
                   or (s.grad is not null and 12 - (s.grad - public.school_year()) >= 7)
              then s.name else null end,
         s.grad, s.stats
  from public.player_stats s
  where (select m.role from public.me() m) is not null $$;
grant execute on function public.peer_stats(), public.school_year() to authenticated;

-- Tighten: program settings and the throwing and strength programs are readable by TTLV members only.
drop policy if exists docs_family_read on public.docs;
create policy docs_family_read on public.docs for select to authenticated
  using (
    (select m.role from public.me() m) is not null and (
      coll = 'config'
      or coll in ('tprog','sprog')
      or (pid = any(public.my_players()) and (status = 'approved' or coll = 'throws'))
    )
  );


grant usage on schema public to service_role;
grant select on public.docs, public.members, public.player_stats to service_role;

-- ---------------------------------------------------------------------------
-- First admin: Patrick. Everyone else gets added from the app's Team page.
-- ---------------------------------------------------------------------------
insert into public.members (email, name, role, approves)
values ('flowers@toptierwins.com', 'Patrick Flowers', 'admin', '{hit,fld}')
on conflict (email) do update set role = 'admin', approves = '{hit,fld}', active = true;

select 'TTLV Performance database is set up' as result;
