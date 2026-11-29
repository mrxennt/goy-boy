import { dateKey, shiftDay } from './daily';
import { supabase, supabasePublic } from './supabase';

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

type ProfileJoin = { username: string; display_name: string | null } | { username: string; display_name: string | null }[] | null;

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

/* ------------------------------------------------------------------ session */

/** Only these errors mean the stored session is dead, not just an offline device. */
function sessionRejected(error: unknown): boolean {
  if (!error) return false;
  const shaped = error as { status?: number; code?: string; message?: string };
  if (shaped.status === 400 || shaped.status === 401 || shaped.status === 403) return true;
  return authRejected(shaped);
}

let sessionDead = false;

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
  if (sessionRejected(error)) {
    clearDeadSession(db);
    return null;
  }
  return session.user.id;
}

/**
 * Drop the unusable session once, deferred so the auth callback lock is never
 * re-entered. Without it the chat keeps retrying a refresh everybody fails.
 */
function clearDeadSession(db: NonNullable<typeof supabase>) {
  if (sessionDead) return;
  sessionDead = true;
  setTimeout(() => {
    void db.auth.signOut({ scope: 'local' }).catch(() => undefined);
    sessionDead = false;
  }, 0);
}

/* ------------------------------------------------------------------- outbox */

const OUTBOX_KEY = 'goyboy.outbox.v1';
const OUTBOX_LIMIT = 120;

/* Every queued score names the account it belongs to, so a shared device can
   never push a pending value into the next person's account. */
type OutboxItem = (
  | { kind: 'best'; gameId: string; score: number }
  | { kind: 'daily'; gameId: string; day: string; score: number }
  | { kind: 'report'; gameId: string; label: string; day: string; score: number }
) & { userId: string; at: number };

function readOutbox(): OutboxItem[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? (parsed as OutboxItem[]).filter((item) => item && typeof item.kind === 'string' && typeof item.userId === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeOutbox(items: OutboxItem[]) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items.slice(-OUTBOX_LIMIT)));
  } catch {
    /* storage blocked — the score is already local in the profile */
  }
}

function enqueue(item: OutboxItem) {
  const items = readOutbox().filter(
    (queued) =>
      !(
        queued.userId === item.userId &&
        queued.kind === item.kind &&
        queued.gameId === item.gameId &&
        ('day' in item ? ('day' in queued ? queued.day === item.day : false) : true)
      ),
  );
  items.push(item);
  writeOutbox(items);
}

type SendResult = 'ok' | 'retry' | 'drop';

/** A stale JWT looks like a permission error to PostgREST. */
function authRejected(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST301' || message.includes('jwt') || message.includes('not_authenticated');
}

async function send(item: OutboxItem, userId: string): Promise<SendResult> {
  if (!supabase) return 'drop';
  let error: { message: string; code?: string } | null = null;
  if (item.kind === 'best') {
    ({ error } = await supabase
      .from('game_bests')
      .upsert({ user_id: userId, game_id: item.gameId, score: item.score }, { onConflict: 'user_id,game_id' }));
  } else if (item.kind === 'daily') {
    ({ error } = await supabase
      .from('daily_scores')
      .upsert(
        { user_id: userId, day: item.day, game_id: item.gameId, score: item.score },
        { onConflict: 'user_id,day' },
      ));
  } else {
    ({ error } = await supabase.rpc('post_daily_report', {
      p_game: item.gameId,
      p_game_label: item.label,
      p_day: item.day,
      p_score: item.score,
    }));
  }
  if (!error) return 'ok';
  /* A rejected value will never become valid, a missing network might: only
     the latter is kept for a later attempt. */
  if (error.code === '23514' || error.code === 'P0001') return 'drop';
  if (error.code === '42501' && !authRejected(error)) return 'drop';
  return 'retry';
}

let flushing = false;

/** Retries whatever could not be sent: flaky school wifi, not lost records. */
export async function flushOutbox() {
  if (flushing || !supabase) return;
  const items = readOutbox();
  if (!items.length) return;
  flushing = true;
  try {
    const userId = await signedInUserId();
    if (!userId) return;
    const remaining: OutboxItem[] = [];
    for (const item of items) {
      /* Values of another account wait for that account, they are not sent
         under the current one and not thrown away either. */
      if (item.userId !== userId) remaining.push(item);
      else if ((await send(item, userId)) === 'retry') remaining.push(item);
    }
    writeOutbox(remaining);
  } finally {
    flushing = false;
  }
}

function queueOrSend(build: (userId: string) => OutboxItem) {
  if (!supabase) return;
  void (async () => {
    /* Anonymous rounds stay on the device: without a stored session there is
       nobody to file the score under, and it must not upload later. */
    const { data } = await supabase!.auth.getSession();
    if (!data.session) return;
    const userId = await signedInUserId();
    if (!userId) return;
    const item = build(userId);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueue(item);
      return;
    }
    const outcome = await send(item, userId);
    if (outcome === 'retry') enqueue(item);
    else void flushOutbox();
  })().catch(() => undefined);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushOutbox());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flushOutbox();
  });
  window.setInterval(() => void flushOutbox(), 60000);
  void flushOutbox();
}

/** Fire-and-forget: a missing session or flaky network must never break a game. */
export function pushBest(gameId: string, score: number) {
  const value = Math.round(score);
  if (!supabase || value <= 0) return;
  queueOrSend((userId) => ({ kind: 'best', userId, gameId, score: value, at: Date.now() }));
}

export function pushDailyScore(gameId: string, day: string, score: number) {
  const value = Math.round(score);
  if (!supabase || value < 0) return;
  queueOrSend((userId) => ({ kind: 'daily', userId, gameId, day, score: value, at: Date.now() }));
}

/** One line per player and day in the class feed. */
export function postDailyReport(gameId: string, label: string, day: string, score: number) {
  const value = Math.round(score);
  if (!supabase || value <= 0) return;
  queueOrSend((userId) => ({ kind: 'report', userId, gameId, label, day, score: value, at: Date.now() }));
}

/* -------------------------------------------------------------------- reads */

const READ_ERROR = 'Rangliste konnte nicht geladen werden.';

export async function fetchGameBoard(gameId: string): Promise<Board> {
  if (!supabasePublic) return { entries: [], loading: false, error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabasePublic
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
  if (!supabasePublic) return { entries: [], loading: false, error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabasePublic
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
  if (!supabasePublic) return { entries: [], error: 'Rangliste braucht die Chat-Verbindung.' };
  const { data, error } = await supabasePublic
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

/* --------------------------------------------------------------- placement */

export type Placement = { rank: number; total: number; ahead: number | null };

/** Where a just-finished run lands – shown right on the result screen. */
export async function rankForScore(gameId: string, score: number, day?: string | null): Promise<Placement | null> {
  if (!supabasePublic || score <= 0) return null;
  const table = day ? 'daily_scores' : 'game_bests';
  let query = supabasePublic.from(table).select('score', { count: 'exact' });
  query = day ? query.eq('day', day) : query.eq('game_id', gameId);
  const { data, error, count } = await query;
  if (error) return null;
  const scores = ((data ?? []) as { score: number }[]).map((row) => row.score);
  const ahead = scores.filter((value) => value > score).length;
  const total = Math.max(count ?? scores.length, ahead + 1);
  return { rank: ahead + 1, total, ahead: ahead ? Math.max(...scores.filter((value) => value > score)) - score : null };
}

/* ------------------------------------------------------------ hall of fame */

export type FameEntry = { name: string; points: number; days: number };
export type FameSeason = { key: string; label: string; entries: FameEntry[] };

/**
 * Finished months, recomputed from `daily_scores`. Daily scores only ever keep
 * the highest value, so past months stay stable without a snapshot job.
 */
export async function fetchHallOfFame(months = 5): Promise<{ seasons: FameSeason[]; error: string | null }> {
  if (!supabasePublic) return { seasons: [], error: 'Rangliste braucht die Chat-Verbindung.' };
  const today = dateKey();
  const [year, month] = today.split('-').map(Number);
  const from = new Date(year, month - 1 - months, 1);
  const fromKey = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`;
  const to = new Date(year, month - 1, 0); // last day of the previous month

  const { data, error } = await supabasePublic
    .from('daily_scores')
    .select('user_id, day, score, profiles(username, display_name)')
    .gte('day', fromKey)
    .lte('day', `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, '0')}-${String(to.getDate()).padStart(2, '0')}`)
    .limit(5000);
  if (error) return { seasons: [], error: READ_ERROR };

  const byMonth = new Map<string, Map<string, { name: string; days: Set<string>; total: number }>>();
  for (const row of (data ?? []) as ScoreRow[]) {
    const key = (row.day ?? '').slice(0, 7);
    if (!key) continue;
    const players = byMonth.get(key) ?? new Map();
    const current = players.get(row.user_id) ?? { name: nameOf(row.profiles), days: new Set<string>(), total: 0 };
    current.days.add(row.day ?? '');
    current.total += row.score;
    players.set(row.user_id, current);
    byMonth.set(key, players);
  }

  const seasons = [...byMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, players]) => {
      const [y, m] = key.split('-').map(Number);
      const label = new Date(y, m - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
      return {
        key,
        label,
        entries: [...players.values()]
          .map((player) => ({ name: player.name, days: player.days.size, points: seasonPoints(player.days.size, player.total) }))
          .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
          .slice(0, 3),
      };
    });

  return { seasons, error: null };
}

/* ---------------------------------------------------------------- presence */

export type PlayingNow = { name: string; gameId: string };

export async function fetchPlayingNow(): Promise<PlayingNow[]> {
  if (!supabasePublic) return [];
  const { data, error } = await supabasePublic.rpc('playing_now_list');
  if (error) return [];
  return ((data ?? []) as { username: string; display_name: string | null; game_id: string }[]).map((row) => ({
    name: (row.display_name ?? '').trim() || row.username,
    gameId: row.game_id,
  }));
}

/** Heartbeat while a round is running; cleared when the player leaves. */
export function setPlaying(gameId: string | null) {
  if (!supabase) return;
  const db = supabase;
  void (async () => {
    if (!gameId) {
      if (!(await signedInUserId())) return;
      await db.rpc('set_playing', { p_game: null, p_active: false });
      return;
    }
    if (!(await signedInUserId())) return;
    await db.rpc('set_playing', { p_game: gameId, p_active: true });
  })().catch(() => undefined);
}

/* ----------------------------------------------------------------- session */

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
