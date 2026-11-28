-- GOY BOY chat — admin rights, kept in a table the client can never write.
-- Every admin RPC checks membership itself; the table has RLS without policies.

create table if not exists public.app_admins (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  note       text,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;

-- Bootstrap: the account named "oskar" gets admin rights once it exists.
insert into public.app_admins (user_id, note)
select id, 'bootstrap' from public.profiles where username = 'oskar'
on conflict do nothing;

create or replace function public.is_admin_user()
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (select 1 from app_admins where user_id = auth.uid());
$$;

revoke execute on function public.is_admin_user() from public, anon;
grant execute on function public.is_admin_user() to authenticated;

-- ---------------------------------------------------------------- user list

create or replace function public.admin_users()
returns table (
  user_id         uuid,
  username        text,
  display_name    text,
  created_at      timestamptz,
  last_sign_in_at timestamptz,
  banned_until    timestamptz,
  muted_until     timestamptz,
  message_count   bigint,
  is_admin        boolean
) language plpgsql security definer set search_path = public stable
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;

  return query
  select p.id,
         p.username,
         p.display_name,
         p.created_at,
         u.last_sign_in_at,
         u.banned_until,
         (select max(m.expires_at) from moderation_actions m
           where m.user_id = p.id and m.action = 'mute'
             and (m.expires_at is null or m.expires_at > now())),
         (select count(*) from messages msg where msg.sender_id = p.id),
         exists (select 1 from app_admins a where a.user_id = p.id)
  from profiles p
  left join auth.users u on u.id = p.id
  order by p.created_at desc;
end;
$$;

-- ---------------------------------------------------------------- sanctions

create or replace function public.admin_set_ban(p_user uuid, p_minutes int)
returns void language plpgsql security definer set search_path = public
as $$
declare
  until timestamptz;
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_target_self'; end if;
  if exists (select 1 from app_admins where user_id = p_user) then
    raise exception 'cannot_target_admin';
  end if;

  if p_minutes is null then
    until := timestamptz '2999-01-01';
  else
    until := now() + make_interval(mins => p_minutes);
  end if;

  update auth.users set banned_until = until where id = p_user;
  if not found then raise exception 'no_user'; end if;

  insert into moderation_actions (user_id, action, reason, expires_at, created_by)
  values (p_user, 'ban', 'admin panel', until, auth.uid());
end;
$$;

create or replace function public.admin_unban(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;

  update auth.users set banned_until = null where id = p_user;
  if not found then raise exception 'no_user'; end if;

  update moderation_actions
  set expires_at = now()
  where user_id = p_user and action = 'ban' and (expires_at is null or expires_at > now());
end;
$$;

create or replace function public.admin_set_mute(p_user uuid, p_minutes int)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_target_self'; end if;

  if p_minutes is null or p_minutes <= 0 then
    update moderation_actions
    set expires_at = now()
    where user_id = p_user and action = 'mute' and (expires_at is null or expires_at > now());
    return;
  end if;

  insert into moderation_actions (user_id, action, reason, expires_at, created_by)
  values (p_user, 'mute', 'admin panel', now() + make_interval(mins => p_minutes), auth.uid());
end;
$$;

-- ------------------------------------------------------------ password reset

create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;
  if p_password is null or char_length(p_password) < 8 then
    raise exception 'weak_password';
  end if;
  if char_length(p_password) > 72 then
    raise exception 'password_too_long';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = p_user;
  if not found then raise exception 'no_user'; end if;

  insert into moderation_actions (user_id, action, reason, created_by)
  values (p_user, 'warn', 'password reset by admin', auth.uid());
end;
$$;

-- ------------------------------------------------------------- account delete

create or replace function public.admin_delete_user(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_target_self'; end if;
  if exists (select 1 from app_admins where user_id = p_user) then
    raise exception 'cannot_target_admin';
  end if;

  delete from auth.users where id = p_user;
  if not found then raise exception 'no_user'; end if;
end;
$$;

-- ------------------------------------------------------------------- reports

create or replace function public.admin_reports()
returns table (
  report_id       uuid,
  reason          text,
  note            text,
  status          text,
  created_at      timestamptz,
  reporter        text,
  reported        text,
  reported_id     uuid,
  message_id      uuid,
  body            text,
  conversation_id uuid
) language plpgsql security definer set search_path = public stable
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;

  return query
  select r.id,
         r.reason,
         r.note,
         r.status,
         r.created_at,
         rp.username,
         up.username,
         r.reported_user_id,
         r.message_id,
         m.body,
         r.conversation_id
  from reports r
  left join profiles rp on rp.id = r.reporter_id
  left join profiles up on up.id = r.reported_user_id
  left join messages m on m.id = r.message_id
  order by case when r.status in ('open', 'reviewing') then 0 else 1 end, r.created_at desc;
end;
$$;

create or replace function public.admin_set_report_status(p_report uuid, p_status text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;
  if p_status not in ('open', 'reviewing', 'actioned', 'dismissed') then
    raise exception 'bad_status';
  end if;

  update reports
  set status = p_status, handled_by = auth.uid(), handled_at = now()
  where id = p_report;
  if not found then raise exception 'no_report'; end if;
end;
$$;

create or replace function public.admin_delete_message(p_message uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;

  update messages
  set body = '[entfernt]', deleted_at = now()
  where id = p_message and deleted_at is null;
  if not found then raise exception 'no_message'; end if;
end;
$$;

-- ----------------------------------------------------------- admin management

create or replace function public.admin_set_admin(p_user uuid, p_make boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  admins int;
begin
  if not is_admin_user() then raise exception 'not_admin'; end if;

  if p_make then
    insert into app_admins (user_id) values (p_user) on conflict do nothing;
  else
    if p_user = auth.uid() then raise exception 'cannot_target_self'; end if;
    select count(*) into admins from app_admins;
    if admins <= 1 then raise exception 'last_admin'; end if;
    delete from app_admins where user_id = p_user;
  end if;
end;
$$;

revoke execute on function public.admin_users() from public, anon;
revoke execute on function public.admin_set_ban(uuid, int) from public, anon;
revoke execute on function public.admin_unban(uuid) from public, anon;
revoke execute on function public.admin_set_mute(uuid, int) from public, anon;
revoke execute on function public.admin_set_password(uuid, text) from public, anon;
revoke execute on function public.admin_delete_user(uuid) from public, anon;
revoke execute on function public.admin_reports() from public, anon;
revoke execute on function public.admin_set_report_status(uuid, text) from public, anon;
revoke execute on function public.admin_delete_message(uuid) from public, anon;
revoke execute on function public.admin_set_admin(uuid, boolean) from public, anon;

grant execute on function public.admin_users() to authenticated;
grant execute on function public.admin_set_ban(uuid, int) to authenticated;
grant execute on function public.admin_unban(uuid) to authenticated;
grant execute on function public.admin_set_mute(uuid, int) to authenticated;
grant execute on function public.admin_set_password(uuid, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.admin_reports() to authenticated;
grant execute on function public.admin_set_report_status(uuid, text) to authenticated;
grant execute on function public.admin_delete_message(uuid) to authenticated;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;
