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

select 'Player portal is set up' as result;
