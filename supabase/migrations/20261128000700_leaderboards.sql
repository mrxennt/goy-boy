-- GOY BOY — class leaderboards.
-- Only the nickname and score are stored. Writes are limited to the signed-in
-- account; reads are open so the class can see the boards without logging in.

create table if not exists public.game_bests (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    text not null check (char_length(game_id) between 1 and 60),
  score      integer not null check (score >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

create index if not exists game_bests_rank_idx
  on public.game_bests (game_id, score desc, updated_at asc);

create table if not exists public.daily_scores (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  game_id    text not null check (char_length(game_id) between 1 and 60),
  score      integer not null check (score >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create index if not exists daily_scores_rank_idx
  on public.daily_scores (day, score desc, updated_at asc);

create index if not exists daily_scores_season_idx
  on public.daily_scores (day desc) include (user_id, score);

-- Old devices may still finish a round after a newer best was saved; never let
-- an upsert lower a score that is already on the board.
create or replace function public.keep_highest_score() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.score := greatest(old.score, new.score);
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists game_bests_keep_best on public.game_bests;
create trigger game_bests_keep_best
  before insert or update on public.game_bests
  for each row execute function public.keep_highest_score();

drop trigger if exists daily_scores_keep_best on public.daily_scores;
create trigger daily_scores_keep_best
  before insert or update on public.daily_scores
  for each row execute function public.keep_highest_score();

grant select on public.game_bests, public.daily_scores to anon;
grant select, insert, update, delete on public.game_bests, public.daily_scores to authenticated;

alter table public.game_bests enable row level security;
alter table public.daily_scores enable row level security;

drop policy if exists game_bests_read on public.game_bests;
create policy game_bests_read on public.game_bests
  for select using (true);

drop policy if exists game_bests_insert on public.game_bests;
create policy game_bests_insert on public.game_bests
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists game_bests_update on public.game_bests;
create policy game_bests_update on public.game_bests
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists game_bests_delete on public.game_bests;
create policy game_bests_delete on public.game_bests
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists daily_scores_read on public.daily_scores;
create policy daily_scores_read on public.daily_scores
  for select using (true);

drop policy if exists daily_scores_insert on public.daily_scores;
create policy daily_scores_insert on public.daily_scores
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists daily_scores_update on public.daily_scores;
create policy daily_scores_update on public.daily_scores
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists daily_scores_delete on public.daily_scores;
create policy daily_scores_delete on public.daily_scores
  for delete to authenticated using (user_id = auth.uid());
