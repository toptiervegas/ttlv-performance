-- Update 4: let the Monday email (which signs in with the Supabase secret key) read the tables it summarizes.
-- The secret key skips row rules, but the tables still have to allow it, because new tables don't grant access automatically in this project.
grant usage on schema public to service_role;
grant select on public.docs, public.members, public.player_stats to service_role;
select 'Monday email can read the database' as result;
