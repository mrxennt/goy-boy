import { supabase } from './supabase';
import { watchSession } from './leaderboard';
import { adoptState, exportState, subscribeState, type State } from './store';

/**
 * Account sync: the whole local profile (records, XP, achievements, streak)
 * lives in `player_saves` once a chat account is signed in, so a new phone or
 * a cleared browser no longer means starting over.
 *
 * Merging never lowers a value: the higher score, the longer streak and the
 * union of achievements win. Settings and the avatar stay device-local.
 */

let started = false;
let userId: string | null = null;
let pushTimer: number | undefined;
let lastSent = '';
let pulling = false;

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function mergeStates(local: State, remoteRaw: unknown): State {
  const remote = (remoteRaw ?? {}) as Partial<State>;
  const remoteRecords = (remote.records ?? {}) as State['records'];
  const records: State['records'] = { ...local.records };

  for (const [id, rec] of Object.entries(remoteRecords)) {
    if (!rec || typeof rec !== 'object') continue;
    const mine = records[id];
    records[id] = {
      plays: Math.max(mine?.plays ?? 0, num(rec.plays)),
      best: Math.max(mine?.best ?? 0, num(rec.best)),
      lastPlayed: Math.max(mine?.lastPlayed ?? 0, num(rec.lastPlayed)),
      ms: Math.max(mine?.ms ?? 0, num(rec.ms)),
    };
  }

  const history = [...local.history, ...(Array.isArray(remote.history) ? remote.history : [])]
    .filter((entry) => entry && typeof entry.id === 'string')
    .map((entry) => ({ id: entry.id, at: num(entry.at), score: num(entry.score) }))
    .sort((a, b) => b.at - a.at)
    .filter((entry, index, list) => list.findIndex((other) => other.id === entry.id && other.at === entry.at) === index)
    .slice(0, 60);

  const remoteDaily = (remote.daily ?? {}) as Partial<State['daily']>;
  const dailyResults: Record<string, number> = { ...local.daily.results };
  for (const [key, value] of Object.entries(remoteDaily.results ?? {})) {
    dailyResults[key] = Math.max(dailyResults[key] ?? 0, num(value));
  }

  return {
    ...local,
    records,
    played: [...new Set([...local.played, ...(Array.isArray(remote.played) ? remote.played.filter((id) => typeof id === 'string') : [])])],
    favorites: [...new Set([...local.favorites, ...(Array.isArray(remote.favorites) ? remote.favorites.filter((id) => typeof id === 'string') : [])])],
    history,
    xp: Math.max(local.xp, num(remote.xp)),
    achievements: [...new Set([...local.achievements, ...(Array.isArray(remote.achievements) ? remote.achievements.filter((id) => typeof id === 'string') : [])])],
    difficulties: { ...(remote.difficulties ?? {}), ...local.difficulties },
    daily: {
      streak: Math.max(local.daily.streak, num(remoteDaily.streak)),
      lastDate:
        typeof remoteDaily.lastDate === 'string' && remoteDaily.lastDate > (local.daily.lastDate ?? '')
          ? remoteDaily.lastDate
          : local.daily.lastDate,
      results: dailyResults,
    },
  };
}

async function pushNow() {
  if (!userId || !supabase) return;
  const data = exportState() as unknown as Record<string, unknown>;
  const serialized = JSON.stringify(data);
  if (serialized === lastSent) return;
  const { error } = await supabase.rpc('save_player_state', { p_data: data });
  if (!error) lastSent = serialized;
}

function schedulePush() {
  if (!userId) return;
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void pushNow(), 2500);
}

async function pullAndMerge() {
  if (!supabase || !userId || pulling) return;
  pulling = true;
  try {
    const { data, error } = await supabase.rpc('load_player_state');
    if (!error) {
      const row = ((data ?? []) as { data?: unknown }[])[0];
      adoptState(mergeStates(exportState(), row?.data));
    }
    /* Everyone with an account belongs to the class feed, so the daily lines
       are visible even to people who never posted one. */
    await supabase.rpc('ensure_class_feed');
    await pushNow();
  } finally {
    pulling = false;
  }
}

export function startAccountSync(): () => void {
  if (started || !supabase || typeof window === 'undefined') return () => undefined;
  started = true;

  const stopSession = watchSession((id) => {
    userId = id;
    if (id) void pullAndMerge();
  });
  const stopStore = subscribeState(() => schedulePush());
  const onOnline = () => {
    if (userId) {
      void pullAndMerge();
      schedulePush();
    }
  };
  window.addEventListener('online', onOnline);

  return () => {
    started = false;
    window.clearTimeout(pushTimer);
    stopSession();
    stopStore();
    window.removeEventListener('online', onOnline);
  };
}
