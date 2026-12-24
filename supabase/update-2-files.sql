-- Update 2: private storage for Trackman PDFs. Staff can upload and open them; nobody else can.
insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
drop policy if exists ttlv_files_staff_read on storage.objects;
create policy ttlv_files_staff_read on storage.objects for select to authenticated using (bucket_id = 'files' and public.is_staff());
drop policy if exists ttlv_files_staff_write on storage.objects;
create policy ttlv_files_staff_write on storage.objects for insert to authenticated with check (bucket_id = 'files' and public.is_staff());
select 'File storage is set up' as result;
