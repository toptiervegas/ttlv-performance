-- Update 5: public recruiting profiles.
-- A profile is public only when staff have published it AND a parent (or the admin, recording a parent's OK) has approved it
-- AND the player is in high school or older. Anyone, signed in or not, can read a live profile, but only through
-- public_profile() and public_roster(), which return only the public fields and the numbers the profile chose to show.

create table if not exists public.profiles (
  pid          text primary key,
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,59}$'),
  grad         int,
  data         jsonb not null default '{}',
  published    boolean not null default false,
  consent_by   text,
  consent_role text,
  consent_at   timestamptz,
  consent_note text,
  updated_by   uuid,
  updated_at   timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Approval can only change through the two functions below, never by editing the row.
create or replace function public.profiles_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('ttlv.consent', true), '') <> '1' then
    if tg_op = 'INSERT' then
      new.consent_by := null; new.consent_role := null; new.consent_at := null; new.consent_note := null;
    else
      new.consent_by := old.consent_by; new.consent_role := old.consent_role;
      new.consent_at := old.consent_at; new.consent_note := old.consent_note;
    end if;
  end if;
  new.slug := lower(new.slug);
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles for each row execute function public.profiles_guard();

drop policy if exists profiles_staff on public.profiles;
create policy profiles_staff on public.profiles for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists profiles_family_read on public.profiles;
create policy profiles_family_read on public.profiles for select to authenticated
  using ((select m.role from public.me() m) is not null and pid = any(public.my_players()));
grant select, insert, update, delete on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- A parent approves or withdraws their own player's profile.
create or replace function public.profile_consent(p text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select * into m from public.me();
  if m.role is null or m.role <> 'parent' or not (p = any(m.players)) then
    raise exception 'Only a parent linked to this player can approve the profile' using errcode = '42501';
  end if;
  perform set_config('ttlv.consent', '1', true);
  if yes then
    update public.profiles set consent_by = m.email, consent_role = 'parent', consent_at = now(), consent_note = null where pid = p;
  else
    update public.profiles set consent_by = null, consent_role = null, consent_at = null, consent_note = null where pid = p;
  end if;
  perform set_config('ttlv.consent', '', true);
end $$;

-- The admin records a parent's OK given in person, by text or on a form (or clears it).
create or replace function public.record_profile_consent(p text, note text) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select * into m from public.me();
  if m.role is distinct from 'admin' then
    raise exception 'Only the admin can record approval' using errcode = '42501';
  end if;
  perform set_config('ttlv.consent', '1', true);
  if coalesce(trim(note), '') = '' then
    update public.profiles set consent_by = null, consent_role = null, consent_at = null, consent_note = null where pid = p;
  else
    update public.profiles set consent_by = m.email, consent_role = 'admin', consent_at = now(), consent_note = trim(note) where pid = p;
  end if;
  perform set_config('ttlv.consent', '', true);
end $$;
grant execute on function public.profile_consent(text, boolean), public.record_profile_consent(text, text) to authenticated;

-- Live = published, approved, and high school or older (9th grade and up in the TTLV school year).
create or replace function public.profile_is_live(pr public.profiles) returns boolean language sql stable as $$
  select pr.published and pr.consent_at is not null and pr.grad is not null and pr.grad <= public.school_year() + 3 $$;

-- Only these profile fields are ever shown publicly.
create or replace function public.profile_public_fields(d jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(coalesce(d, '{}'))
  where key = any (array['name','pos','pos2','bats','throws','ht','wt','school','city','team','commit','gpa',
                         'bio','highlights','videos','photo','x','ig','contact','metrics']) $$;

create or replace function public.profile_public_stats(pr public.profiles) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, s.stats -> k), '{}')
  from public.player_stats s, jsonb_array_elements_text(coalesce(pr.data -> 'metrics', '[]')) k
  where s.pid = pr.pid and s.stats ? k $$;

create or replace function public.public_profile(s text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', p.slug, 'grad', p.grad, 'updated', p.updated_at,
                            'data', public.profile_public_fields(p.data), 'stats', public.profile_public_stats(p))
  from public.profiles p where p.slug = lower(s) and public.profile_is_live(p) $$;

create or replace function public.public_roster() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', p.slug, 'grad', p.grad,
                            'data', public.profile_public_fields(p.data) - 'bio' - 'highlights' - 'videos' - 'contact',
                            'stats', public.profile_public_stats(p)) order by p.grad, p.data ->> 'name'), '[]')
  from public.profiles p where public.profile_is_live(p) $$;

revoke execute on function public.profile_public_stats(public.profiles) from public;
grant execute on function public.public_profile(text), public.public_roster(), public.school_year() to anon, authenticated;

-- Headshots: a public bucket (a photo can be seen by anyone who has its link, which is a long random name).
insert into storage.buckets (id, name, public) values ('public', 'public', true) on conflict (id) do update set public = true;
drop policy if exists public_staff_insert on storage.objects;
create policy public_staff_insert on storage.objects for insert to authenticated with check (bucket_id = 'public' and public.is_staff());
drop policy if exists public_staff_update on storage.objects;
create policy public_staff_update on storage.objects for update to authenticated using (bucket_id = 'public' and public.is_staff());
drop policy if exists public_staff_delete on storage.objects;
create policy public_staff_delete on storage.objects for delete to authenticated using (bucket_id = 'public' and public.is_staff());

grant select on public.profiles to service_role;

select 'Recruiting profiles are set up' as result;
