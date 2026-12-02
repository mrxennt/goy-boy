-- GOY BOY — friends.
--
-- One row per pair, with the direction that was asked first. The table has RLS
-- without policies and no grants at all: every read and write goes through the
-- RPCs below, which check `auth.uid()` themselves. A friendship is always
-- returned from the caller's point of view, so the client never has to know
-- who asked whom.

create table if not exists public.friendships (
  requester    uuid not null references public.profiles (id) on delete cascade,
  addressee    uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);

create index if not exists friendships_addressee_idx
  on public.friendships (addressee, status);

create index if not exists friendships_requester_idx
  on public.friendships (requester, status);

alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;

-- ---------------------------------------------------------------- requests

-- Send a request by username (or display name). When the other side already
-- asked us, this accepts instead of creating a second row.
create or replace function public.friend_request(p_username text)
returns text language plpgsql security definer set search_path = public
as $$
declare
  me     uuid := auth.uid();
  needle text;
  target public.profiles%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;

  needle := lower(btrim(coalesce(p_username, '')));
  if char_length(needle) < 1 then return 'not_found'; end if;

  select * into target
  from public.profiles
  where username = needle
     or lower(display_name) = needle
  order by (username = needle) desc, created_at asc
  limit 1;

  if target.id is null then return 'not_found'; end if;
  if target.id = me then return 'self'; end if;

  /* A block hides the account completely — no hint that it exists. */
  if exists (
    select 1 from public.blocks
    where (blocker_id = me and blocked_id = target.id)
       or (blocker_id = target.id and blocked_id = me)
  ) then
    return 'not_found';
  end if;

  if exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester = me and addressee = target.id)
        or (requester = target.id and addressee = me))
  ) then
    return 'already_friends';
  end if;

  if exists (
    select 1 from public.friendships
    where requester = target.id and addressee = me and status = 'pending'
  ) then
    update public.friendships
    set status = 'accepted', responded_at = now()
    where requester = target.id and addressee = me;
    return 'ok';
  end if;

  if exists (
    select 1 from public.friendships
    where requester = me and addressee = target.id
  ) then
    return 'exists';
  end if;

  insert into public.friendships (requester, addressee)
  values (me, target.id);

  return 'ok';
exception
  when unique_violation then return 'exists';
end;
$$;

-- Accept or decline a request that was sent to me.
create or replace function public.friend_respond(p_requester uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  hit boolean;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_requester is null or p_requester = me then return 'not_found'; end if;

  select exists (
    select 1 from public.friendships
    where requester = p_requester and addressee = me and status = 'pending'
  ) into hit;

  if not hit then return 'not_found'; end if;

  if p_accept then
    update public.friendships
    set status = 'accepted', responded_at = now()
    where requester = p_requester and addressee = me;
  else
    delete from public.friendships
    where requester = p_requester and addressee = me;
  end if;

  return 'ok';
end;
$$;

-- Remove a friend (or a request that I sent), in either direction.
create or replace function public.friend_remove(p_friend uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_friend is null or p_friend = me then return 'not_found'; end if;

  delete from public.friendships
  where (requester = me and addressee = p_friend)
     or (requester = p_friend and addressee = me);

  if not found then return 'not_found'; end if;
  return 'ok';
end;
$$;

-- ------------------------------------------------------------------- lists

create or replace function public.friends_list()
returns json language plpgsql security definer set search_path = public stable
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;

  return coalesce((
    select json_agg(
             json_build_object(
               'id', p.id,
               'username', p.username,
               'name', coalesce(nullif(btrim(p.display_name), ''), p.username),
               'since', f.responded_at
             )
             order by lower(coalesce(nullif(btrim(p.display_name), ''), p.username))
           )
    from public.friendships f
    join public.profiles p
      on p.id = case when f.requester = me then f.addressee else f.requester end
    where f.status = 'accepted'
      and me in (f.requester, f.addressee)
  ), '[]'::json);
end;
$$;

create or replace function public.friends_pending()
returns json language plpgsql security definer set search_path = public stable
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;

  return json_build_object(
    'incoming', coalesce((
      select json_agg(
               json_build_object(
                 'id', p.id,
                 'username', p.username,
                 'name', coalesce(nullif(btrim(p.display_name), ''), p.username),
                 'at', f.created_at
               )
               order by f.created_at desc
             )
      from public.friendships f
      join public.profiles p on p.id = f.requester
      where f.addressee = me and f.status = 'pending'
    ), '[]'::json),
    'outgoing', coalesce((
      select json_agg(
               json_build_object(
                 'id', p.id,
                 'username', p.username,
                 'name', coalesce(nullif(btrim(p.display_name), ''), p.username),
                 'at', f.created_at
               )
               order by f.created_at desc
             )
      from public.friendships f
      join public.profiles p on p.id = f.addressee
      where f.requester = me and f.status = 'pending'
    ), '[]'::json)
  );
end;
$$;

-- The best score of every accepted friend for one game. Only the nickname and
-- the score leave the database — no email, no save, no history.
create or replace function public.friends_best(p_game text)
returns json language plpgsql security definer set search_path = public stable
as $$
declare
  me     uuid := auth.uid();
  needle text := btrim(coalesce(p_game, ''));
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if char_length(needle) < 1 or char_length(needle) > 60 then return '[]'::json; end if;

  return coalesce((
    select json_agg(
             json_build_object(
               'id', p.id,
               'name', coalesce(nullif(btrim(p.display_name), ''), p.username),
               'username', p.username,
               'score', gb.score
             )
             order by gb.score desc, lower(p.username)
           )
    from public.friendships f
    join public.profiles p
      on p.id = case when f.requester = me then f.addressee else f.requester end
    join public.game_bests gb
      on gb.user_id = p.id and gb.game_id = needle
    where f.status = 'accepted'
      and me in (f.requester, f.addressee)
  ), '[]'::json);
end;
$$;

-- ------------------------------------------------------------------ grants

revoke execute on function public.friend_request(text) from public, anon;
revoke execute on function public.friend_respond(uuid, boolean) from public, anon;
revoke execute on function public.friend_remove(uuid) from public, anon;
revoke execute on function public.friends_list() from public, anon;
revoke execute on function public.friends_pending() from public, anon;
revoke execute on function public.friends_best(text) from public, anon;

grant execute on function public.friend_request(text) to authenticated;
grant execute on function public.friend_respond(uuid, boolean) to authenticated;
grant execute on function public.friend_remove(uuid) to authenticated;
grant execute on function public.friends_list() to authenticated;
grant execute on function public.friends_pending() to authenticated;
grant execute on function public.friends_best(text) to authenticated;
