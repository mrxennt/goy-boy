-- GOY BOY chat — reactions, polls, pinned message, invite links.
-- Everything the client must not assemble itself goes through security-definer
-- RPCs that re-check membership. Realtime is wired at the end.

-- ---------------------------------------------------------------------------
-- Emoji reactions
-- ---------------------------------------------------------------------------

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create index if not exists message_reactions_message_idx
  on public.message_reactions (message_id);

alter table public.message_reactions enable row level security;

grant select, insert, delete on public.message_reactions to authenticated;

drop policy if exists reactions_read on public.message_reactions;
create policy reactions_read on public.message_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_member(m.conversation_id)
    )
  );

drop policy if exists reactions_insert_own on public.message_reactions;
create policy reactions_insert_own on public.message_reactions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_member(m.conversation_id)
    )
  );

drop policy if exists reactions_delete_own on public.message_reactions;
create policy reactions_delete_own on public.message_reactions
  for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Polls
-- ---------------------------------------------------------------------------

create table if not exists public.polls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  question        text not null check (char_length(question) between 1 and 200),
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  closed_at       timestamptz
);

create index if not exists polls_conversation_idx
  on public.polls (conversation_id, created_at desc);

create table if not exists public.poll_options (
  id       uuid primary key default gen_random_uuid(),
  poll_id  uuid not null references public.polls (id) on delete cascade,
  label    text not null check (char_length(label) between 1 and 80),
  position int not null default 0
);

create table if not exists public.poll_votes (
  poll_id   uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

-- Reads are member-only; writes only happen inside the RPCs below.
grant select on public.polls to authenticated;
grant select on public.poll_options to authenticated;
grant select on public.poll_votes to authenticated;

drop policy if exists polls_read on public.polls;
create policy polls_read on public.polls
  for select to authenticated using (public.is_member(conversation_id));

drop policy if exists poll_options_read on public.poll_options;
create policy poll_options_read on public.poll_options
  for select to authenticated
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_id and public.is_member(p.conversation_id)
    )
  );

drop policy if exists poll_votes_read on public.poll_votes;
create policy poll_votes_read on public.poll_votes
  for select to authenticated
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_id and public.is_member(p.conversation_id)
    )
  );

create or replace function public.create_poll(p_conversation uuid, p_question text, p_options text[])
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  pid uuid;
  label text;
  pos int := 0;
  cleaned int := 0;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not is_member(p_conversation) then raise exception 'not_member'; end if;
  if is_sanctioned(me) then raise exception 'sanctioned'; end if;
  if char_length(coalesce(trim(p_question), '')) not between 1 and 200 then
    raise exception 'bad_question';
  end if;

  insert into polls (conversation_id, question, created_by)
  values (p_conversation, trim(p_question), me)
  returning id into pid;

  foreach label in array p_options loop
    if char_length(coalesce(trim(label), '')) between 1 and 80 then
      insert into poll_options (poll_id, label, position)
      values (pid, trim(label), pos);
      pos := pos + 1;
      cleaned := cleaned + 1;
    end if;
  end loop;

  if cleaned < 2 then raise exception 'not_enough_options'; end if;
  return pid;
end;
$$;

create or replace function public.vote_poll(p_poll uuid, p_option uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select conversation_id into cid from polls where id = p_poll;
  if cid is null then raise exception 'no_poll'; end if;
  if not is_member(cid) then raise exception 'not_member'; end if;
  if not exists (select 1 from poll_options where id = p_option and poll_id = p_poll) then
    raise exception 'no_option';
  end if;

  insert into poll_votes (poll_id, option_id, user_id)
  values (p_poll, p_option, me)
  on conflict (poll_id, user_id) do update set option_id = excluded.option_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pinned message
-- ---------------------------------------------------------------------------

alter table public.conversations
  add column if not exists pinned_message_id uuid references public.messages (id) on delete set null;

create or replace function public.pin_message(p_conversation uuid, p_message uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not is_admin(p_conversation) then raise exception 'not_admin'; end if;

  if p_message is null then
    update conversations set pinned_message_id = null where id = p_conversation;
    return;
  end if;

  if not exists (
    select 1 from messages where id = p_message and conversation_id = p_conversation
  ) then
    raise exception 'no_message';
  end if;

  update conversations set pinned_message_id = p_message where id = p_conversation;
end;
$$;

-- ---------------------------------------------------------------------------
-- Invite links
-- ---------------------------------------------------------------------------

create or replace function public.create_invite(p_conversation uuid, p_max_uses int default 20, p_days int default 7)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  token text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not is_member(p_conversation) then raise exception 'not_member'; end if;

  token := replace(replace(encode(gen_random_bytes(9), 'base64'), '/', '_'), '+', '-');
  token := replace(token, '=', '');

  insert into group_invites (token, conversation_id, created_by, expires_at, max_uses)
  values (
    token,
    p_conversation,
    me,
    now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 30))),
    greatest(1, least(coalesce(p_max_uses, 20), 100))
  );

  return token;
end;
$$;

revoke execute on function public.create_poll(uuid, text, text[]) from public, anon;
revoke execute on function public.vote_poll(uuid, uuid) from public, anon;
revoke execute on function public.pin_message(uuid, uuid) from public, anon;
revoke execute on function public.create_invite(uuid, int, int) from public, anon;

grant execute on function public.create_poll(uuid, text, text[]) to authenticated;
grant execute on function public.vote_poll(uuid, uuid) to authenticated;
grant execute on function public.pin_message(uuid, uuid) to authenticated;
grant execute on function public.create_invite(uuid, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.message_reactions;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.polls;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.poll_options;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.poll_votes;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.conversations;
exception when duplicate_object then null; when undefined_object then null;
end $$;

alter table public.message_reactions replica identity full;
alter table public.poll_options replica identity full;
alter table public.poll_votes replica identity full;
alter table public.conversations replica identity full;
