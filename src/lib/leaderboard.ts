import { dateKey, shiftDay } from './daily';
import { supabase } from './supabase';

/**
 * The class leaderboards. Only a nickname and a score leave the device:
 * `game_bests` keeps one row per player and game, `daily_scores` one row per
 * player and day. Rows are only written while a chat account is signed in;
 * anonymous play stays local.
 */

export const POINTS_PER_DAY = 50;
export const SEASON_DAYS = 30;

export type BoardEntry = {
  userId: string;
  name: string;
  score: number;
  meta?: string;
};

export type Board = {
  entries: BoardEntry[];
  loading: boolean;
  error: string | null;
};

export type SeasonEntry = BoardEntry & { days: number };

type ProfileJoin =
  | { username: string; display_name: string | null }
  | { username: string; display_name: string | null }[]
  | null;

type ScoreRow = {
  user_id: string;
  score: number;
  profiles: ProfileJoin;
  day?: string;
};

export const EMPTY_BOARD: Board = { entries: [], loading: false, error: null };

export function seasonPoints(playedDays: number, totalScore: number): number {
  return playedDays * POINTS_PER_DAY + totalScore;
}

export function seasonStart(today = dateKey()): string {
  return shiftDay(today, -(SEASON_DAYS - 1));
}

function nameOf(profiles: ProfileJoin): string {
  const profile = Array.isArray(profiles) ? profiles[0] : profiles;
  return (profile?.display_name ?? '').trim() || profile?.username || 'Unbekannt';
}

/** Only these errors mean the stored session is dead, not just an offline device. */
function sessionRejected(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 400 || status === 401 || status === 403;
}

/**
 * A stored session is not proof of a login: an expired token stays in local
 * storage and every write would fail with 401. So ask the auth server as well.
 * Only a rejection by the server logs the player out logically; an unreachable
 * network keeps a session that may still be valid.
 */
async function signedInUserId(): Promise<string | null> {
  if (!supabase) return null;
  const db = supabase;
  const { data: sessionData } = await db.auth.getSession();
  const session = sessionData.session;
  if (!session) return null;
  const { data, error } = await db.auth.getUser();
  if (data.user) return data.user.id;
  if (sessionRejected(error)) return null;
  return session.user.id;
}

/** Fire-and-forget: a missing session or flaky network must never break a game. */
export function pushBest(gameId: string, score: number) {
  const value = Math.round(score);
  if (!supabase || value <= 0) return;
  void (async () => {
    const userId = await signedInUserId();
    if (!userId) return;
    await supabase!
      .from('game_bests')
      .upsert({ user_id: userId, game_id: gameId, score: value }, { onConflict: 'user_id,game_id' });
  })().catch(() => undefined);
}

export function pushDailyScore(gameId: string, day: string, score: number) {
  const value = Math.round(score);
  if (!supabase || value < 0) return;
  void (async () => {
    const userId = await signedInUserId();
    if (!userId) return;
    await supabase!
      .from('daily_scores')
      .upsert({ user_id: userId, day, game_id: gameId, score: value }, { onConflict: 'user_id,day' });
  })().catch(() => undefined);
}

const READ_ERROR = 'Rangliste konnte nicht geladen werden.';

export async function fetchGameBoard(gameId: string): Promise<Board> {
  if (!supabase) return { entries: [], loading: false, error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabase
    .from('game_bests')
    .select('user_id, score, profiles(username, display_name)')
    .eq('game_id', gameId)
    .order('score', { ascending: false })
    .order('updated_at', { ascending: true })
    .limit(10);
  if (error) return { entries: [], loading: false, error: READ_ERROR };
  return {
    loading: false,
    error: null,
    entries: ((data ?? []) as ScoreRow[]).map((row) => ({
      userId: row.user_id,
      name: nameOf(row.profiles),
      score: row.score,
    })),
  };
}

export async function fetchDailyBoard(day = dateKey()): Promise<Board> {
  if (!supabase) return { entries: [], loading: false, error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabase
    .from('daily_scores')
    .select('user_id, score, game_id, profiles(username, display_name)')
    .eq('day', day)
    .order('score', { ascending: false })
    .order('updated_at', { ascending: true })
    .limit(10);
  if (error) return { entries: [], loading: false, error: READ_ERROR };
  return {
    loading: false,
    error: null,
    entries: ((data ?? []) as ScoreRow[]).map((row) => ({
      userId: row.user_id,
      name: nameOf(row.profiles),
      score: row.score,
    })),
  };
}

/** Season = the last 30 days: 50 points per played daily plus its score. */
export async function fetchSeasonBoard(): Promise<{ entries: SeasonEntry[]; error: string | null }> {
  if (!supabase) return { entries: [], error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabase
    .from('daily_scores')
    .select('user_id, day, score, profiles(username, display_name)')
    .gte('day', seasonStart())
    .limit(2000);
  if (error) return { entries: [], error: READ_ERROR };

  const players = new Map<string, { name: string; days: Set<string>; total: number }>();
  for (const row of (data ?? []) as ScoreRow[]) {
    const current = players.get(row.user_id) ?? { name: nameOf(row.profiles), days: new Set<string>(), total: 0 };
    current.days.add(row.day ?? '');
    current.total += row.score;
    players.set(row.user_id, current);
  }

  return {
    error: null,
    entries: [...players.entries()]
      .map(([userId, player]) => ({
        userId,
        name: player.name,
        days: player.days.size,
        score: seasonPoints(player.days.size, player.total),
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, 10),
  };
}

export async function currentUserId(): Promise<string | null> {
  return signedInUserId();
}

export function watchSession(onChange: (userId: string | null) => void): () => void {
  if (!supabase) return () => undefined;
  const db = supabase;
  let alive = true;

  /* Re-checked on every auth event and whenever the tab comes back, because a
     session can expire while the page stays open. */
  const check = () => {
    void signedInUserId().then((userId) => {
      if (alive) onChange(userId);
    });
  };

  check();
  const { data } = db.auth.onAuthStateChange(() => check());
  const onVisible = () => {
    if (document.visibilityState === 'visible') check();
  };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    alive = false;
    data.subscription.unsubscribe();
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
