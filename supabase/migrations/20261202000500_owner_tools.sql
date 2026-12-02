-- GOY BOY — owner tools.
--
-- Three additions on top of the owner panel:
--   * a timed live event that multiplies XP or casino coins for everybody,
--   * a gift that writes coins into every account's save at once,
--   * an audit log so two admins can see what the other one did.
--
-- Like the rest of the panel, every function checks `is_admin_user()` itself.

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

create table if not exists public.owner_audit (
  id          bigserial primary key,
  actor       uuid default auth.uid(),
  action      text not null,
  target      text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists owner_audit_created_at_idx
  on public.owner_audit (created_at desc);

alter table public.owner_audit enable row level security;
revoke all on public.owner_audit from anon, authenticated;

-- Only the owner RPCs write here; clients never insert or read the table directly.
create or replace function public.owner_log_action(
  p_action text,
  p_target text,
  p_detail jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = public
as $$
begin
  insert into owner_audit (actor, action, target, detail)
  values (auth.uid(), left(coalesce(p_action, 'unknown'), 60), left(p_target, 60),
          case when jsonb_typeof(p_detail) = 'object' then p_detail else '{}'::jsonb end);
end;
$$;

revoke execute on function public.owner_log_action(text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Live event
-- Stored under game_settings.key = 'event' so it lives next to the casino
-- multiplier and needs no new table. Readable without an account, because the
-- games apply the multiplier on anonymous devices too.
-- ---------------------------------------------------------------------------

create or replace function public.owner_event_get()
returns jsonb
language sql security definer set search_path = public stable
as $$
  select case
    when jsonb_typeof(value) = 'object'
     and value ? 'until'
     and nullif(value->>'until', '') is not null
     and (value->>'until')::timestamptz > now()
      then value
    else null
  end
  from game_settings
  where key = 'event';
$$;

revoke execute on function public.owner_event_get() from public;
grant execute on function public.owner_event_get() to anon, authenticated;

create or replace function public.owner_event_set(
  p_kind text,
  p_multiplier numeric,
  p_minutes int
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  value jsonb;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if p_kind is null or p_kind not in ('xp', 'coins') then raise exception 'bad_kind'; end if;
  if p_multiplier is null or p_multiplier < 1 or p_multiplier > 10 then
    raise exception 'bad_multiplier';
  end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 1440 then
    raise exception 'bad_minutes';
  end if;

  value := jsonb_build_object(
    'kind', p_kind,
    'multiplier', round(p_multiplier, 2),
    'until', to_jsonb(now() + make_interval(mins => p_minutes))
  );

  insert into game_settings (key, value, updated_at)
  values ('event', value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  perform owner_log_action('event_set', p_kind, value);
  return value;
end;
$$;

revoke execute on function public.owner_event_set(text, numeric, int) from public, anon;
grant execute on function public.owner_event_set(text, numeric, int) to authenticated;

create or replace function public.owner_event_clear()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;

  insert into game_settings (key, value, updated_at)
  values ('event', 'null'::jsonb, now())
  on conflict (key) do update set value = 'null'::jsonb, updated_at = now();

  perform owner_log_action('event_clear', null, '{}'::jsonb);
end;
$$;

revoke execute on function public.owner_event_clear() from public, anon;
grant execute on function public.owner_event_clear() to authenticated;

-- ---------------------------------------------------------------------------
-- Gift to every account
-- Writes `coins` and a fresh `coinsAt` into each save, so the device merge sees
-- the gift as the newest change instead of restoring an older wallet.
-- ---------------------------------------------------------------------------

create or replace function public.owner_gift_all(p_coins int)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  stamp bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  changed int := 0;
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;
  if p_coins is null or p_coins < 1 or p_coins > 100000 then
    raise exception 'bad_amount';
  end if;

  insert into player_saves (user_id, data)
  select p.id,
         jsonb_build_object(
           'coins', least(10000000, 500 + p_coins),
           'coinsAt', stamp
         )
  from profiles p
  on conflict (user_id) do update
    set data = jsonb_set(
                 jsonb_set(
                   case when jsonb_typeof(player_saves.data) = 'object'
                        then player_saves.data else '{}'::jsonb end,
                   '{coins}',
                   to_jsonb(least(
                     10000000,
                     greatest(0, owner_safe_int(coalesce(player_saves.data->>'coins', '500'), 500)) + p_coins
                   )),
                   true
                 ),
                 '{coinsAt}', to_jsonb(stamp), true),
        updated_at = now();

  get diagnostics changed = row_count;
  perform owner_log_action('gift_all', null, jsonb_build_object('coins', p_coins, 'accounts', changed));
  return changed;
end;
$$;

revoke execute on function public.owner_gift_all(int) from public, anon;
grant execute on function public.owner_gift_all(int) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit list for the panel
-- ---------------------------------------------------------------------------

create or replace function public.owner_audit_list(p_limit int default 20)
returns table (
  actor_name text,
  action     text,
  target     text,
  detail     jsonb,
  created_at timestamptz
) language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;

  return query
  select coalesce(nullif(p.display_name, ''), p.username, 'System'),
         a.action,
         a.target,
         a.detail,
         a.created_at
  from owner_audit a
  left join profiles p on p.id = a.actor
  order by a.created_at desc
  limit least(100, greatest(1, coalesce(p_limit, 20)));
end;
$$;

revoke execute on function public.owner_audit_list(int) from public, anon;
grant execute on function public.owner_audit_list(int) to authenticated;
