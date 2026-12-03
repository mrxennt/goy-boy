-- Avatar hardening.
--
-- `profiles.avatar_url` is rendered in chat, so it may only point at the
-- account's own file in the project's `avatars` bucket – never at another
-- account's picture or an external tracking URL. The storage policies likewise
-- allow exactly one object (`<user id>/avatar`) per account instead of an
-- unlimited folder.

alter table public.profiles drop constraint if exists profiles_avatar_url_own;
alter table public.profiles add constraint profiles_avatar_url_own
  check (
    avatar_url is null
    or strpos(avatar_url, '/storage/v1/object/public/avatars/' || id::text || '/') > 0
  );

drop policy if exists avatars_read_own on storage.objects;
create policy avatars_read_own on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar');

drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar');

drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar')
  with check (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar');

drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar');
