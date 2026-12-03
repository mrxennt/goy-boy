-- The avatar link must be the account's own file, with nothing after it but an
-- optional cache marker: `.../avatars/<user id>/avatar?v=...`.
-- `strpos` also accepted `.../avatars/<id>/../<other>/avatar`; an exact pattern
-- closes that.

alter table public.profiles drop constraint if exists profiles_avatar_url_own;
alter table public.profiles add constraint profiles_avatar_url_own
  check (
    avatar_url is null
    or avatar_url ~ ('^https://[^/]+/storage/v1/object/public/avatars/' || id::text || $re$/avatar(\?.*)?$re$)
  );
