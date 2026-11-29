-- GOY BOY — class rounds: account sync, class feed, presence, duels,
-- and sane score limits.
--
-- Everything here follows the same rule as the boards: a nickname and a score
-- may leave the device, nothing else. Writes always belong to the signed-in
-- account; class-wide reads are open so nobody needs an account to watch.

-- ---------------------------------------------------------------------------
-- Public nicknames
-- RLS cannot hide single columns, so the anon grant is limited to the two name
-- columns. Leaderboards stay readable without a chat account.
-- ---------------------------------------------------------------------------

grant select (id, username, display_name) on public.profiles to anon;

drop policy if exists profiles_read_public on public.profiles;
create policy profiles_read_public on public.profiles
  for select to anon using (true);

-- ---------------------------------------------------------------------------
-- Account sync: one JSON blob per account (records, XP, achievements, streak)
-- ---------------------------------------------------------------------------

create table if not exists public.player_saves (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb
             check (pg_column_size(data) < 131072),
  updated_at timestamptz not null default now()
);

grant select, insert, update on public.player_saves to authenticated;
alter table public.player_saves enable row level security;

drop policy if exists player_saves_read_own on public.player_saves;
create policy player_saves_read_own on public.player_saves
  for select to authenticated using (user_id = auth.uid());

drop policy if exists player_saves_insert_own on public.player_saves;
create policy player_saves_insert_own on public.player_saves
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists player_saves_update_own on public.player_saves;
create policy player_saves_update_own on public.player_saves
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.save_player_state(p_data jsonb)
returns timestamptz language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  stamp timestamptz;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'bad_state'; end if;
  if pg_column_size(p_data) >= 131072 then raise exception 'state_too_large'; end if;

  insert into player_saves (user_id, data, updated_at)
  values (me, p_data, now())
  on conflict (user_id) do update
    set data = excluded.data, updated_at = now()
  returning updated_at into stamp;

  return stamp;
end;
$$;

create or replace function public.load_player_state()
returns table (data jsonb, updated_at timestamptz, username text, display_name text)
language sql security definer set search_path = public stable
as $$
  select s.data, s.updated_at, p.username, p.display_name
  from player_saves s
  join profiles p on p.id = s.user_id
  where s.user_id = auth.uid();
$$;

revoke execute on function public.save_player_state(jsonb) from public, anon;
revoke execute on function public.load_player_state() from public, anon;
grant execute on function public.save_player_state(jsonb) to authenticated;
grant execute on function public.load_player_state() to authenticated;

-- ---------------------------------------------------------------------------
-- Score sanity
-- A class board is only worth looking at while the numbers are believable.
-- Two cheap guards: an absolute ceiling and a run nobody can explain (more
-- than 50x the current class best on the same game).
-- ---------------------------------------------------------------------------

create or replace function public.keep_highest_score() returns trigger
language plpgsql as $$
declare
  top_score int;
begin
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

  /* Only a real outlier: far beyond the class best AND beyond any plausible
     fresh start, so a strong first run never gets thrown away. */
  if top_score is not null and top_score >= 100 and new.score > greatest(top_score * 20, 20000) then
    raise exception 'score_implausible';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Admins can wipe one account's board entries (a joke run or a tampered value).
create or replace function public.admin_clear_scores(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin_user() then raise exception 'not_admin'; end if;

  delete from game_bests where user_id = p_user;
  delete from daily_scores where user_id = p_user;

  insert into moderation_actions (user_id, action, reason, created_by)
  values (p_user, 'warn', 'Ranglisten-Einträge gelöscht', auth.uid());
end;
$$;

revoke execute on function public.admin_clear_scores(uuid) from public, anon;
grant execute on function public.admin_clear_scores(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Class feed: one group conversation every account joins, where finished
-- daily challenges are posted once per day (improved runs edit that line).
-- ---------------------------------------------------------------------------

insert into public.conversations (id, kind, title)
values ('c1a55fee-0000-4000-8000-000000000001', 'group', 'Klassen-Feed')
on conflict (id) do nothing;

create table if not exists public.daily_reports (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  game_id    text not null,
  score      integer not null check (score between 0 and 1000000),
  message_id uuid references public.messages (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.daily_reports enable row level security;
revoke all on public.daily_reports from anon, authenticated;

create or replace function public.ensure_class_feed()
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  cid constant uuid := 'c1a55fee-0000-4000-8000-000000000001';
begin
  if me is null then raise exception 'not_authenticated'; end if;

  insert into conversation_members (conversation_id, user_id, role)
  values (cid, me, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return cid;
end;
$$;

create or replace function public.post_daily_report(
  p_game text,
  p_game_label text,
  p_day date,
  p_score integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  cid constant uuid := 'c1a55fee-0000-4000-8000-000000000001';
  my_name text;
  report public.daily_reports;
  line text;
  place int;
  label text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_score is null or p_score < 0 or p_score > 1000000 then raise exception 'score_too_high'; end if;
  if p_day is null or abs(p_day - current_date) > 1 then raise exception 'not_today'; end if;

  label := left(coalesce(nullif(btrim(p_game_label), ''), p_game), 40);

  select coalesce(nullif(btrim(display_name), ''), username) into my_name
  from profiles where id = me;

  select count(*) + 1 into place
  from daily_scores
  where day = p_day and score > p_score;

  line := format(
    '📅 Tages-Challenge %s · %s · %s Punkte · Platz %s',
    to_char(p_day, 'DD.MM.'),
    label,
    p_score,
    place
  );

  perform ensure_class_feed();

  select * into report from daily_reports where user_id = me and day = p_day;

  if report.user_id is null then
    insert into messages (conversation_id, sender_id, kind, body)
    values (cid, me, 'text', line)
    returning id into report.message_id;

    insert into daily_reports (user_id, day, game_id, score, message_id)
    values (me, p_day, p_game, p_score, report.message_id);
  elsif p_score > report.score then
    update messages set body = line, edited_at = now() where id = report.message_id;
    update daily_reports
      set game_id = p_game, score = p_score, updated_at = now()
      where user_id = me and day = p_day;
  end if;
end;
$$;

revoke execute on function public.ensure_class_feed() from public, anon;
revoke execute on function public.post_daily_report(text, text, date, integer) from public, anon;
grant execute on function public.ensure_class_feed() to authenticated;
grant execute on function public.post_daily_report(text, text, date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Presence: "who is playing right now" (a four minute window, no history)
-- ---------------------------------------------------------------------------

create table if not exists public.playing_now (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  game_id    text not null check (char_length(game_id) between 1 and 60),
  updated_at timestamptz not null default now()
);

grant select on public.playing_now to anon, authenticated;
alter table public.playing_now enable row level security;

drop policy if exists playing_now_read on public.playing_now;
create policy playing_now_read on public.playing_now
  for select using (true);

create or replace function public.set_playing(p_game text, p_active boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;

  if p_active and p_game is not null then
    insert into playing_now (user_id, game_id, updated_at)
    values (me, left(p_game, 60), now())
    on conflict (user_id) do update
      set game_id = excluded.game_id, updated_at = now();
  else
    delete from playing_now where user_id = me;
  end if;
end;
$$;

create or replace function public.playing_now_list()
returns table (username text, display_name text, game_id text, updated_at timestamptz)
language sql security definer set search_path = public stable
as $$
  select p.username, p.display_name, s.game_id, s.updated_at
  from playing_now s
  join profiles p on p.id = s.user_id
  where s.updated_at > now() - interval '4 minutes'
  order by s.updated_at desc
  limit 20;
$$;

revoke execute on function public.set_playing(text, boolean) from public, anon;
revoke execute on function public.playing_now_list() from public;
grant execute on function public.set_playing(text, boolean) to authenticated;
grant execute on function public.playing_now_list() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Duels: "beat my score in this game" as a link, no schedule needed
-- ---------------------------------------------------------------------------

create table if not exists public.duels (
  id               uuid primary key default gen_random_uuid(),
  game_id          text not null check (char_length(game_id) between 1 and 60),
  challenger_id    uuid not null references public.profiles (id) on delete cascade,
  challenger_score integer not null check (challenger_score between 0 and 1000000),
  opponent_id      uuid references public.profiles (id) on delete set null,
  opponent_score   integer check (opponent_score between 0 and 1000000),
  created_at       timestamptz not null default now()
);

grant select on public.duels to anon, authenticated;
alter table public.duels enable row level security;

drop policy if exists duels_read on public.duels;
create policy duels_read on public.duels
  for select using (true);

create or replace function public.create_duel(p_game text, p_score integer)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  did uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_score is null or p_score < 1 or p_score > 1000000 then raise exception 'score_too_high'; end if;

  insert into duels (game_id, challenger_id, challenger_score)
  values (left(p_game, 60), me, p_score)
  returning id into did;

  return did;
end;
$$;

create or replace function public.accept_duel(p_duel uuid, p_score integer)
returns void language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  duel public.duels;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_score is null or p_score < 0 or p_score > 1000000 then raise exception 'score_too_high'; end if;

  select * into duel from duels where id = p_duel for update;
  if duel.id is null then raise exception 'no_duel'; end if;
  if duel.challenger_id = me then raise exception 'own_duel'; end if;
  if duel.opponent_id is not null and duel.opponent_id <> me then raise exception 'duel_taken'; end if;

  update duels
    set opponent_id = me,
        opponent_score = greatest(coalesce(opponent_score, 0), p_score)
    where id = p_duel;
end;
$$;

create or replace function public.get_duel(p_duel uuid)
returns table (
  id uuid,
  game_id text,
  challenger text,
  challenger_score integer,
  opponent text,
  opponent_score integer,
  created_at timestamptz
)
language sql security definer set search_path = public stable
as $$
  select
    d.id,
    d.game_id,
    coalesce(nullif(btrim(c.display_name), ''), c.username),
    d.challenger_score,
    coalesce(nullif(btrim(o.display_name), ''), o.username),
    d.opponent_score,
    d.created_at
  from duels d
  join profiles c on c.id = d.challenger_id
  left join profiles o on o.id = d.opponent_id
  where d.id = p_duel;
$$;

revoke execute on function public.create_duel(text, integer) from public, anon;
revoke execute on function public.accept_duel(uuid, integer) from public, anon;
revoke execute on function public.get_duel(uuid) from public;
grant execute on function public.create_duel(text, integer) to authenticated;
grant execute on function public.accept_duel(uuid, integer) to authenticated;
grant execute on function public.get_duel(uuid) to anon, authenticated;
