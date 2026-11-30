-- GOY BOY — owner panel.
--
-- The owner (the account in `app_admins`) can hand out coins and XP, write a
-- game record for someone, unlock or clear achievements, reset a save, and rig
-- the casino payout for everybody.
--
-- Everything here checks `is_admin_user()` itself: the client never decides who
-- is allowed. Rewards touch `player_saves` directly, so a grant reaches a
-- player's next login without them doing anything on that device.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- A JSON number that came from a device is not trusted to be an integer.
create or replace function public.owner_safe_int(p_text text, p_fallback int)
returns int language sql immutable
as $$
  select case when p_text ~ '^-?[0-9]{1,9}$' then p_text::int else p_fallback end;
$$;

revoke execute on function public.owner_safe_int(text, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Score trigger: the owner may write any believable value, including a lower
-- one, without tripping the anti-cheat guard meant for players.
-- ---------------------------------------------------------------------------

create or replace function public.keep_highest_score() returns trigger
language plpgsql as $$
declare
  top_score int;
begin
  if current_setting('app.owner_mode', true) = 'on' then
    new.updated_at := now();
    return new;
  end if;

  if new.score > 1000000 then
    raise exception 'score_too_high';
  end if;

  if tg_op = 'UPDATE' then
    new.score := greatest(old.score, new.score);
  end if;

  if tg_table_name = 'game_bests' then
    select max(score) into top_score
    from game_bests
    where game_id = new.game_id and user_id <> new.user_id;
  else
    select max(score) into top_score
    from game_bests
    where game_id = new.game_id;
  end if;

  if top_score is not null and top_score >= 100 and new.score > greatest(top_score * 20, 20000) then
    raise exception 'score_implausible';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Overview: every account with its wallet and level, for the owner's list.
-- ---------------------------------------------------------------------------

create or replace function public.admin_player_overview()
returns table (
  user_id      uuid,
  username     text,
  display_name text,
  coins        int,
  xp           int,
  achievements int,
  saved_at     timestamptz
) language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;

  return query
  select p.id,
         p.username,
         p.display_name,
         greatest(0, least(10000000, owner_safe_int(s.data->>'coins', 500))),
         greatest(0, owner_safe_int(s.data->>'xp', 0)),
         coalesce(jsonb_array_length(case when jsonb_typeof(s.data->'achievements') = 'array'
                                          then s.data->'achievements' else '[]'::jsonb end), 0),
         s.updated_at
  from profiles p
  left join player_saves s on s.user_id = p.id
  order by p.username;
end;
$$;

revoke execute on function public.admin_player_overview() from public, anon;
grant execute on function public.admin_player_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- Coins and XP
-- `coinsAt` is set to now, which is exactly the rule the device merge follows:
-- the side that changed last wins, so a grant is never undone by an older copy.
-- ---------------------------------------------------------------------------

create or replace function public.admin_grant_rewards(p_user uuid, p_coins int default 0, p_xp int default 0)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  d     jsonb;
  coins int;
  xp    int;
  stamp bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'no_user'; end if;
  if coalesce(p_coins, 0) = 0 and coalesce(p_xp, 0) = 0 then raise exception 'nothing_to_grant'; end if;
  if coalesce(p_coins, 0) < -10000000 or coalesce(p_coins, 0) > 10000000 then raise exception 'bad_amount'; end if;
  if coalesce(p_xp, 0) < 0 or coalesce(p_xp, 0) > 1000000 then raise exception 'bad_amount'; end if;

  insert into player_saves (user_id, data)
  values (p_user, jsonb_build_object('coins', 500, 'coinsAt', stamp, 'xp', 0))
  on conflict (user_id) do nothing;

  select data into d from player_saves where user_id = p_user for update;
  if jsonb_typeof(d) <> 'object' then d := '{}'::jsonb; end if;

  coins := greatest(0, least(10000000, owner_safe_int(d->>'coins', 500) + coalesce(p_coins, 0)));
  xp    := greatest(0, owner_safe_int(d->>'xp', 0) + coalesce(p_xp, 0));

  d := jsonb_set(d, '{coins}', to_jsonb(coins), true);
  d := jsonb_set(d, '{coinsAt}', to_jsonb(stamp), true);
  d := jsonb_set(d, '{xp}', to_jsonb(xp), true);

  update player_saves set data = d, updated_at = now() where user_id = p_user;
  return jsonb_build_object('coins', coins, 'xp', xp);
end;
$$;

revoke execute on function public.admin_grant_rewards(uuid, int, int) from public, anon;
grant execute on function public.admin_grant_rewards(uuid, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- One game record: writes the save and the class board row together.
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_game_best(p_user uuid, p_game text, p_best int)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d     jsonb;
  rec   jsonb;
  stamp bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if p_game is null or p_game !~ '^[A-Za-z0-9_-]{1,60}$' then raise exception 'bad_game'; end if;
  if p_best is null or p_best < 0 or p_best > 1000000 then raise exception 'bad_score'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'no_user'; end if;

  /* Let this transaction write past the player-facing anti-cheat guard. */
  perform set_config('app.owner_mode', 'on', true);

  insert into player_saves (user_id, data) values (p_user, '{}'::jsonb)
  on conflict (user_id) do nothing;

  select data into d from player_saves where user_id = p_user for update;
  if jsonb_typeof(d) <> 'object' then d := '{}'::jsonb; end if;

  rec := d->'records'->p_game;
  if jsonb_typeof(rec) <> 'object' then
    rec := '{"plays":0,"best":0,"lastPlayed":0,"ms":0}'::jsonb;
  end if;
  rec := jsonb_set(rec, '{best}', to_jsonb(p_best), true);
  rec := jsonb_set(rec, '{lastPlayed}', to_jsonb(stamp), true);
  if p_best > 0 then
    rec := jsonb_set(rec, '{plays}', to_jsonb(greatest(owner_safe_int(rec->>'plays', 0), 1)), true);
  end if;
  d := jsonb_set(d, array['records', p_game], rec, true);

  if p_best > 0
     and not (coalesce(d->'played', '[]'::jsonb) @> jsonb_build_array(p_game)) then
    d := jsonb_set(d, '{played}', coalesce(d->'played', '[]'::jsonb) || jsonb_build_array(p_game), true);
  end if;

  update player_saves set data = d, updated_at = now() where user_id = p_user;

  if p_best > 0 then
    insert into game_bests (user_id, game_id, score)
    values (p_user, p_game, p_best)
    on conflict (user_id, game_id) do update
      set score = excluded.score, updated_at = now();
  else
    delete from game_bests where user_id = p_user and game_id = p_game;
  end if;
end;
$$;

revoke execute on function public.admin_set_game_best(uuid, text, int) from public, anon;
grant execute on function public.admin_set_game_best(uuid, text, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Achievements: the client sends the ids it wants the account to hold.
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_achievements(p_user uuid, p_ids text[])
returns void language plpgsql security definer set search_path = public
as $$
declare
  d     jsonb;
  clean text[];
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'no_user'; end if;

  select coalesce(array_agg(id), '{}')
    into clean
  from (select distinct unnest(coalesce(p_ids, '{}'::text[])) as id) list
  where id ~ '^[A-Za-z0-9_-]{1,40}$';

  insert into player_saves (user_id, data) values (p_user, '{}'::jsonb)
  on conflict (user_id) do nothing;

  select data into d from player_saves where user_id = p_user for update;
  if jsonb_typeof(d) <> 'object' then d := '{}'::jsonb; end if;

  d := jsonb_set(d, '{achievements}', coalesce(to_jsonb(clean), '[]'::jsonb), true);
  update player_saves set data = d, updated_at = now() where user_id = p_user;
end;
$$;

revoke execute on function public.admin_set_achievements(uuid, text[]) from public, anon;
grant execute on function public.admin_set_achievements(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Full reset of one account's save.
-- The save takes a fresh `resetAt`, so the next login adopts it instead of
-- merging the old progress back in.
-- ---------------------------------------------------------------------------

create or replace function public.admin_reset_player_save(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  stamp bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'no_user'; end if;

  insert into player_saves (user_id, data)
  values (p_user, jsonb_build_object(
    'coins', 500,
    'coinsAt', stamp,
    'xp', 0,
    'sync', jsonb_build_object('owner', p_user, 'resetAt', stamp)
  ))
  on conflict (user_id) do update set data = excluded.data, updated_at = now();

  delete from game_bests where user_id = p_user;
  delete from daily_scores where user_id = p_user;
end;
$$;

revoke execute on function public.admin_reset_player_save(uuid) from public, anon;
grant execute on function public.admin_reset_player_save(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Casino payout multiplier — the one lever that changes how every game plays.
-- Public to read (the games need it without an account), owner-only to set.
-- ---------------------------------------------------------------------------

create table if not exists public.game_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.game_settings enable row level security;
revoke all on public.game_settings from anon, authenticated;

insert into public.game_settings (key, value)
values ('casino_boost', '{"multiplier": 1}'::jsonb)
on conflict (key) do nothing;

create or replace function public.casino_boost()
returns numeric language sql security definer set search_path = public stable
as $$
  select least(10, greatest(1, coalesce((value->>'multiplier')::numeric, 1)))
  from game_settings where key = 'casino_boost';
$$;

revoke execute on function public.casino_boost() from public;
grant execute on function public.casino_boost() to anon, authenticated;

create or replace function public.admin_set_casino_boost(p_multiplier numeric)
returns numeric language plpgsql security definer set search_path = public
as $$
declare
  value numeric;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;

  value := least(10, greatest(1, coalesce(p_multiplier, 1)));
  insert into game_settings (key, value, updated_at)
  values ('casino_boost', jsonb_build_object('multiplier', value), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return value;
end;
$$;

revoke execute on function public.admin_set_casino_boost(numeric) from public, anon;
grant execute on function public.admin_set_casino_boost(numeric) to authenticated;
