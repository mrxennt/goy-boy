-- GOY BOY chat — accounts with username + password, no email round-trip.
--
-- Supabase Auth is email-first, so a username becomes a synthetic address
-- (<name>@users.goyboy.app) that never receives mail. The account is created
-- server-side with a bcrypt hash and a confirmed address, which means sign-in
-- via `signInWithPassword` works immediately and nothing is ever sent.

create or replace function public.create_account(p_username text, p_password text)
returns uuid language plpgsql security definer set search_path = public, extensions
as $$
declare
  uname text := lower(btrim(coalesce(p_username, '')));
  uid uuid := gen_random_uuid();
  mail text;
begin
  if uname !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'bad_username';
  end if;
  if uname in ('admin', 'moderator', 'goyboy', 'system', 'support') then
    raise exception 'bad_username';
  end if;
  if p_password is null or char_length(p_password) < 8 then
    raise exception 'weak_password';
  end if;
  if char_length(p_password) > 72 then
    raise exception 'password_too_long';
  end if;
  if exists (select 1 from profiles where username = uname) then
    raise exception 'username_taken';
  end if;

  mail := uname || '@users.goyboy.app';
  if exists (select 1 from auth.users where email = mail) then
    raise exception 'username_taken';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    uid,
    'authenticated',
    'authenticated',
    mail,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    now(),
    now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('username', uname),
    '', '', '', '', '', ''
  );

  -- `email` is a generated column in this GoTrue version: it is derived from
  -- identity_data, so it must not be inserted explicitly.
  insert into auth.identities (
    provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    mail,
    uid,
    jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true),
    'email',
    now(),
    now(),
    now()
  );

  return uid;
end;
$$;

revoke execute on function public.create_account(text, text) from public;
grant execute on function public.create_account(text, text) to anon, authenticated;
