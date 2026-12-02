-- GOY BOY — blocks in the friend lists.
--
-- `friend_request` already hides a blocked account as "not found", but an
-- existing friendship or a pending request from before the block kept showing
-- up in the lists and in the score comparison. Blocking means gone, so the
-- three read RPCs filter both directions the same way.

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
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = me)
      )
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
        and not exists (
          select 1 from public.blocks b
          where (b.blocker_id = me and b.blocked_id = p.id)
             or (b.blocker_id = p.id and b.blocked_id = me)
        )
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
        and not exists (
          select 1 from public.blocks b
          where (b.blocker_id = me and b.blocked_id = p.id)
             or (b.blocker_id = p.id and b.blocked_id = me)
        )
    ), '[]'::json)
  );
end;
$$;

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
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = me)
      )
  ), '[]'::json);
end;
$$;

revoke execute on function public.friends_list() from public, anon;
revoke execute on function public.friends_pending() from public, anon;
revoke execute on function public.friends_best(text) from public, anon;
grant execute on function public.friends_list() to authenticated;
grant execute on function public.friends_pending() to authenticated;
grant execute on function public.friends_best(text) to authenticated;
