-- GOY BOY chat — schema, RLS and RPCs.
-- Run this in the Supabase SQL editor (or as a migration) before the chat UI
-- can talk to the database. Realtime lives in the next migration.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique
                check (username ~ '^[a-z0-9_]{3,20}$')
                check (username not in ('admin', 'moderator', 'goyboy', 'system', 'support')),
  display_name  text not null default '' check (char_length(display_name) <= 40),
  avatar_url    text,
  bio           text check (char_length(bio) <= 200),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz
);

create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('dm', 'group')),
  title       text check (char_length(title) between 1 and 60),
  created_by  uuid references public.profiles (id) on delete set null,
  dm_key      text unique,
  created_at  timestamptz not null default now(),
  check (
    (kind = 'dm'    and dm_key is not null and title is null) or
    (kind = 'group' and dm_key is null     and title is not null)
  )
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at       timestamptz not null default now(),
  last_read_at    timestamptz not null default now(),
  muted_until     timestamptz,
  primary key (conversation_id, user_id)
);

create index if not exists conversation_members_user_idx
  on public.conversation_members (user_id);

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid references public.profiles (id) on delete set null,
  kind            text not null default 'text' check (kind in ('text', 'system')),
  body            text check (char_length(body) between 1 and 4000),
  reply_to        uuid references public.messages (id) on delete set null,
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  deleted_at      timestamptz,
  check (kind = 'system' or body is not null)
);

create index if not exists messages_conv_created_idx
  on public.messages (conversation_id, created_at desc, id desc);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid references public.profiles (id) on delete set null,
  reported_user_id uuid references public.profiles (id) on delete set null,
  message_id       uuid references public.messages (id) on delete set null,
  conversation_id  uuid references public.conversations (id) on delete set null,
  reason           text not null
                   check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'other')),
  note             text check (char_length(note) <= 1000),
  status           text not null default 'open'
                   check (status in ('open', 'reviewing', 'actioned', 'dismissed')),
  created_at       timestamptz not null default now(),
  handled_by       uuid references public.profiles (id) on delete set null,
  handled_at       timestamptz
);

create unique index if not exists reports_once_per_message
  on public.reports (reporter_id, message_id)
  where message_id is not null;

create table if not exists public.moderation_actions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  action     text not null check (action in ('warn', 'mute', 'ban')),
  reason     text not null,
  expires_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists moderation_actions_user_idx
  on public.moderation_actions (user_id, created_at desc);

create table if not exists public.group_invites (
  token           text primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_by      uuid references public.profiles (id) on delete set null,
  expires_at      timestamptz not null,
  max_uses        int not null default 1 check (max_uses > 0),
  uses            int not null default 0,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer: they read across RLS barriers and only
-- ever return a boolean for the calling user).
-- ---------------------------------------------------------------------------

create or replace function public.is_member(cid uuid)
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from conversation_members
    where conversation_id = cid and user_id = auth.uid()
  );
$$;

create or replace function public.is_admin(cid uuid)
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from conversation_members
    where conversation_id = cid
      and user_id = auth.uid()
      and role in ('owner', 'admin')
  );
$$;

create or replace function public.blocked_between(a uuid, b uuid)
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from blocks
    where (blocker_id = a and blocked_id = b)
       or (blocker_id = b and blocked_id = a)
  );
$$;

create or replace function public.dm_blocked(cid uuid)
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (
    select 1
    from conversation_members m1
    join conversation_members m2
      on m2.conversation_id = m1.conversation_id
     and m2.user_id <> m1.user_id
    join blocks b
      on (b.blocker_id = m1.user_id and b.blocked_id = m2.user_id)
      or (b.blocker_id = m2.user_id and b.blocked_id = m1.user_id)
    where m1.conversation_id = cid
  );
$$;

create or replace function public.is_sanctioned(uid uuid)
returns boolean language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from moderation_actions
    where user_id = uid
      and action in ('mute', 'ban')
      and (expires_at is null or expires_at > now())
  );
$$;

revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_admin(uuid) from public, anon;
revoke execute on function public.blocked_between(uuid, uuid) from public, anon;
revoke execute on function public.dm_blocked(uuid) from public, anon;
revoke execute on function public.is_sanctioned(uuid) from public, anon;

-- ---------------------------------------------------------------------------
-- Profile bootstrap: every new auth user gets a profile row.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  base text;
  candidate text;
  attempt int := 0;
begin
  base := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1)),
    '[^a-z0-9_]', '', 'g'
  ));
  if char_length(base) < 3 then base := 'player'; end if;
  base := left(base, 16);
  candidate := base;

  while exists (select 1 from profiles where username = candidate) loop
    attempt := attempt + 1;
    candidate := left(base, 12) || attempt::text;
  end loop;

  insert into profiles (id, username, display_name)
  values (new.id, candidate, base)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Rate limiting and duplicate protection
-- ---------------------------------------------------------------------------

create or replace function public.enforce_message_rate()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  recent int;
  duplicates int;
begin
  select count(*) into recent
  from messages
  where sender_id = new.sender_id
    and created_at > now() - interval '1 minute';

  if recent >= 20 then
    raise exception 'rate_limited';
  end if;

  select count(*) into duplicates
  from messages
  where sender_id = new.sender_id
    and conversation_id = new.conversation_id
    and body = new.body
    and created_at > now() - interval '10 minutes';

  if duplicates >= 3 then
    raise exception 'duplicate_message';
  end if;

  return new;
end;
$$;

drop trigger if exists messages_rate on public.messages;
create trigger messages_rate
  before insert on public.messages
  for each row execute function public.enforce_message_rate();

-- ---------------------------------------------------------------------------
-- Grants (Supabase grants broadly by default; we narrow them explicitly)
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.conversation_members to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.blocks to authenticated;
grant select, insert, update, delete on public.reports to authenticated;

revoke all on public.moderation_actions from anon, authenticated;
revoke all on public.group_invites from anon, authenticated;

revoke update on public.conversation_members from authenticated;
grant update (last_read_at, muted_until) on public.conversation_members to authenticated;

revoke update on public.messages from authenticated;
grant update (body, edited_at, deleted_at) on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

alter table public.conversations enable row level security;

drop policy if exists conversations_read on public.conversations;
create policy conversations_read on public.conversations
  for select to authenticated using (public.is_member(id));

drop policy if exists conversations_update_admin on public.conversations;
create policy conversations_update_admin on public.conversations
  for update to authenticated
  using (public.is_admin(id)) with check (public.is_admin(id));

drop policy if exists conversations_delete_owner on public.conversations;
create policy conversations_delete_owner on public.conversations
  for delete to authenticated using (created_by = auth.uid());

alter table public.conversation_members enable row level security;

drop policy if exists members_read on public.conversation_members;
create policy members_read on public.conversation_members
  for select to authenticated using (public.is_member(conversation_id));

drop policy if exists members_update_self on public.conversation_members;
create policy members_update_self on public.conversation_members
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists members_leave on public.conversation_members;
create policy members_leave on public.conversation_members
  for delete to authenticated using (user_id = auth.uid());

alter table public.messages enable row level security;

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages
  for select to authenticated using (public.is_member(conversation_id));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_member(conversation_id)
    and public.is_sanctioned(auth.uid()) = false
    and char_length(body) between 1 and 4000
    and (
      (select c.kind from public.conversations c where c.id = conversation_id) = 'group'
      or public.dm_blocked(conversation_id) = false
    )
  );

drop policy if exists messages_update_own on public.messages;
create policy messages_update_own on public.messages
  for update to authenticated
  using (sender_id = auth.uid() and created_at > now() - interval '15 minutes')
  with check (sender_id = auth.uid() and char_length(body) between 1 and 4000);

alter table public.blocks enable row level security;

drop policy if exists blocks_read_own on public.blocks;
create policy blocks_read_own on public.blocks
  for select to authenticated using (blocker_id = auth.uid());

drop policy if exists blocks_insert_own on public.blocks;
create policy blocks_insert_own on public.blocks
  for insert to authenticated with check (blocker_id = auth.uid());

drop policy if exists blocks_delete_own on public.blocks;
create policy blocks_delete_own on public.blocks
  for delete to authenticated using (blocker_id = auth.uid());

alter table public.reports enable row level security;

drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

drop policy if exists reports_read_own on public.reports;
create policy reports_read_own on public.reports
  for select to authenticated using (reporter_id = auth.uid());

alter table public.moderation_actions enable row level security;
alter table public.group_invites enable row level security;

-- ---------------------------------------------------------------------------
-- RPCs: multi-row writes the client must never assemble itself
-- ---------------------------------------------------------------------------

create or replace function public.create_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  k text;
  cid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if other = me then raise exception 'self_dm'; end if;
  if not exists (select 1 from profiles where id = other) then raise exception 'no_user'; end if;
  if blocked_between(me, other) then raise exception 'blocked'; end if;

  k := least(me::text, other::text) || ':' || greatest(me::text, other::text);

  insert into conversations (kind, dm_key, created_by)
  values ('dm', k, me)
  on conflict (dm_key) do nothing
  returning id into cid;

  if cid is null then
    select id into cid from conversations where dm_key = k;
    if cid is null then raise exception 'dm_failed'; end if;
    return cid;
  end if;

  insert into conversation_members (conversation_id, user_id)
  values (cid, me), (cid, other);

  return cid;
end;
$$;

create or replace function public.create_group(p_title text, p_members uuid[])
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  cid uuid;
  all_ids uuid[];
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 60 then
    raise exception 'bad_title';
  end if;

  all_ids := array(
    select distinct x from unnest(coalesce(p_members, '{}'::uuid[]) || me) as x
  );
  if array_length(all_ids, 1) > 50 then raise exception 'too_many_members'; end if;

  insert into conversations (kind, title, created_by)
  values ('group', btrim(p_title), me)
  returning id into cid;

  insert into conversation_members (conversation_id, user_id, role)
  select cid, p.id, case when p.id = me then 'owner' else 'member' end
  from profiles p
  where p.id = any(all_ids);

  return cid;
end;
$$;

create or replace function public.add_members(p_conversation uuid, p_members uuid[])
returns void language plpgsql security definer set search_path = public
as $$
declare
  current_count int;
begin
  if not is_admin(p_conversation) then raise exception 'not_admin'; end if;
  if p_members is null or array_length(p_members, 1) is null then return; end if;

  select count(*) into current_count
  from conversation_members where conversation_id = p_conversation;

  if current_count + array_length(p_members, 1) > 50 then
    raise exception 'too_many_members';
  end if;

  insert into conversation_members (conversation_id, user_id, role)
  select p_conversation, p.id, 'member'
  from profiles p
  where p.id = any(p_members)
  on conflict do nothing;
end;
$$;

create or replace function public.remove_member(p_conversation uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  target_role text;
begin
  if not is_admin(p_conversation) then raise exception 'not_admin'; end if;

  select role into target_role
  from conversation_members
  where conversation_id = p_conversation and user_id = p_user;

  if target_role is null then raise exception 'not_member'; end if;
  if target_role = 'owner' then raise exception 'cannot_remove_owner'; end if;

  delete from conversation_members
  where conversation_id = p_conversation and user_id = p_user;
end;
$$;

create or replace function public.set_role(p_conversation uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  owners int;
  target_role text;
begin
  if p_role not in ('owner', 'admin', 'member') then raise exception 'bad_role'; end if;

  select role into target_role
  from conversation_members
  where conversation_id = p_conversation and user_id = auth.uid();

  if target_role is distinct from 'owner' then raise exception 'not_owner'; end if;

  if p_role <> 'owner' then
    select count(*) into owners
    from conversation_members
    where conversation_id = p_conversation and role = 'owner';

    if owners <= 1 and p_user = auth.uid() then
      raise exception 'last_owner';
    end if;
  end if;

  update conversation_members
  set role = p_role
  where conversation_id = p_conversation and user_id = p_user;

  if not found then raise exception 'not_member'; end if;
end;
$$;

create or replace function public.leave_conversation(p_conversation uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  kind text;
  my_role text;
  members int;
begin
  if me is null then raise exception 'not_authenticated'; end if;

  select c.kind into kind
  from conversations c
  join conversation_members m on m.conversation_id = c.id
  where c.id = p_conversation and m.user_id = me;

  if kind is null then raise exception 'not_member'; end if;

  select role into my_role
  from conversation_members
  where conversation_id = p_conversation and user_id = me;

  select count(*) into members
  from conversation_members where conversation_id = p_conversation;

  if kind = 'dm' then
    delete from conversations where id = p_conversation;
    return;
  end if;

  if my_role = 'owner' and members > 1 then
    raise exception 'transfer_ownership';
  end if;

  delete from conversation_members
  where conversation_id = p_conversation and user_id = me;
end;
$$;

create or replace function public.mark_read(p_conversation uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  update conversation_members
  set last_read_at = now()
  where conversation_id = p_conversation and user_id = auth.uid();
end;
$$;

create or replace function public.join_via_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  invite group_invites;
begin
  if me is null then raise exception 'not_authenticated'; end if;

  select * into invite from group_invites where token = p_token for update;

  if invite.token is null then raise exception 'invalid_invite'; end if;
  if invite.expires_at < now() then raise exception 'expired_invite'; end if;
  if invite.uses >= invite.max_uses then raise exception 'invite_used_up'; end if;

  insert into conversation_members (conversation_id, user_id, role)
  values (invite.conversation_id, me, 'member')
  on conflict do nothing;

  update group_invites set uses = uses + 1 where token = p_token;

  return invite.conversation_id;
end;
$$;

revoke execute on function public.create_dm(uuid) from public, anon;
revoke execute on function public.create_group(text, uuid[]) from public, anon;
revoke execute on function public.add_members(uuid, uuid[]) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.set_role(uuid, uuid, text) from public, anon;
revoke execute on function public.leave_conversation(uuid) from public, anon;
revoke execute on function public.mark_read(uuid) from public, anon;
revoke execute on function public.join_via_invite(text) from public, anon;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_admin(uuid) to authenticated;
grant execute on function public.blocked_between(uuid, uuid) to authenticated;
grant execute on function public.dm_blocked(uuid) to authenticated;
grant execute on function public.is_sanctioned(uuid) to authenticated;
grant execute on function public.create_dm(uuid) to authenticated;
grant execute on function public.create_group(text, uuid[]) to authenticated;
grant execute on function public.add_members(uuid, uuid[]) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.set_role(uuid, uuid, text) to authenticated;
grant execute on function public.leave_conversation(uuid) to authenticated;
grant execute on function public.mark_read(uuid) to authenticated;
grant execute on function public.join_via_invite(text) to authenticated;
