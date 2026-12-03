import { useSyncExternalStore } from 'react';
import { GAME_MAP, GAMES, type Category } from '../data/games';
import { dateKey, shiftDay } from './daily';
import { pushToast } from './toast';
import { configureSound, sfx } from './sound';
import { postDailyReport, pushBest, pushDailyScore } from './leaderboard';
import {
  BAILOUT_COINS,
  DAILY_COINS,
  MAX_BET,
  MIN_BET,
  START_COINS,
  emptyCasinoStats,
  type CasinoStats,
} from './casino';
import { casinoBoost } from './casino-boost';
import { coinMultiplier, xpMultiplier } from './events';

const STORAGE_KEY = 'goyboy.profile.v1';
const HISTORY_LIMIT = 60;
const XP_PER_LEVEL = 250;
/** Daily quest counters are only kept for a fortnight. */
const STATS_DAYS = 14;

export type EffectsMode = 'full' | 'reduced';
export type Settings = { sfx: boolean; music: boolean; volume: number; effects: EffectsMode };
export type Profile = { name: string; avatar: string; avatarUrl: string | null };
export type GameRecord = { plays: number; best: number; lastPlayed: number; ms: number };
export type HistoryEntry = { id: string; at: number; score: number };
export type DailyState = {
  /** Consecutive days with at least one finished daily round. */
  streak: number;
  lastDate: string | null;
  /** `${date}|${gameId}` → best daily score. */
  results: Record<string, number>;
};

/** Everything bought in the shop. Free avatars are not listed here. */
export type Inventory = {
  avatars: string[];
  frames: string[];
  /** Streak freezes cover a missed daily-challenge day. */
  freezes: number;
};

/** Which quests were claimed on which day. */
export type QuestsState = { day: string; claimed: string[] };

/** Counters for the daily quests, one entry per calendar day. */
export type DayStats = { plays: number; bests: number; casino: number; coinsWon: number };

/**
 * Who the local profile belongs to. `owner` is the chat account whose progress
 * this device currently holds; `resetAt` is the moment progress was reset, so
 * an old server copy never resurrects it.
 */
export type SyncState = { owner: string | null; resetAt: number };

export type State = {
  profile: Profile;
  favorites: string[];
  records: Record<string, GameRecord>;
  history: HistoryEntry[];
  played: string[];
  xp: number;
  achievements: string[];
  settings: Settings;
  /** Last chosen difficulty per game, e.g. `{ chess: 'hard' }`. */
  difficulties: Record<string, string>;
  daily: DailyState;
  /** Casino play money, kept apart from XP and game scores. */
  coins: number;
  /** When the coins last changed, so an older account copy cannot undo a loss. */
  coinsAt: number;
  casino: CasinoStats;
  /** Shop purchases; the free avatars in AVATARS are not part of it. */
  inventory: Inventory;
  /** Equipped frame id from the shop, or null for the default ring. */
  frame: string | null;
  /** When the frame was last equipped; the newer device wins the merge. */
  frameAt: number;
  /** When the freeze count last changed (bought or spent); newer wins. */
  freezesAt: number;
  quests: QuestsState;
  dailyStats: Record<string, DayStats>;
  sync: SyncState;
};

export const AVATARS = ['👾', '🐍', '🦊', '🐉', '🤖', '👻', '🦄', '🦉', '🐺', '🥷', '🧙', '🚀'];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const DEFAULT_STATE: State = {
  profile: { name: 'Player One', avatar: '👾', avatarUrl: null },
  favorites: [],
  records: {},
  history: [],
  played: [],
  xp: 0,
  achievements: [],
  settings: { sfx: true, music: false, volume: 0.5, effects: prefersReducedMotion() ? 'reduced' : 'full' },
  difficulties: {},
  daily: { streak: 0, lastDate: null, results: {} },
  coins: START_COINS,
  coinsAt: 0,
  casino: emptyCasinoStats(),
  inventory: { avatars: [], frames: [], freezes: 0 },
  frame: null,
  frameAt: 0,
  freezesAt: 0,
  quests: { day: '', claimed: [] },
  dailyStats: {},
  sync: { owner: null, resetAt: 0 },
};

export type Achievement = {
  id: string;
  name: string;
  desc: string;
  icon: string;
  xp: number;
  goal: number;
  value: (s: State, stats: DerivedStats) => number;
};

export type DerivedStats = {
  totalPlays: number;
  totalMs: number;
  bestScores: number;
  exploredCategories: number;
  uniqueGames: number;
  records: number;
  level: number;
};

export function deriveStats(s: State): DerivedStats {
  const records = Object.values(s.records);
  const totalPlays = records.reduce((sum, r) => sum + r.plays, 0);
  const totalMs = records.reduce((sum, r) => sum + r.ms, 0);
  const categories = new Set<Category>();
  s.played.forEach((id) => {
    const meta = GAME_MAP[id];
    if (meta) categories.add(meta.category);
  });
  return {
    totalPlays,
    totalMs,
    bestScores: records.filter((r) => r.best > 0).length,
    exploredCategories: categories.size,
    uniqueGames: new Set(s.played).size,
    records: records.filter((r) => r.best > 0).length,
    level: levelOf(s.xp),
  };
}

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'first-game',
    name: 'First Game',
    desc: 'Starte dein erstes Spiel.',
    icon: '🎮',
    xp: 50,
    goal: 1,
    value: (s, st) => Math.min(1, st.totalPlays),
  },
  {
    id: 'gamer',
    name: 'Gamer',
    desc: 'Spiele 10 Runden.',
    icon: '🕹️',
    xp: 120,
    goal: 10,
    value: (_s, st) => st.totalPlays,
  },
  {
    id: 'highscore-hunter',
    name: 'Highscore Hunter',
    desc: 'Stelle einen persönlichen Rekord auf.',
    icon: '🏆',
    xp: 100,
    goal: 1,
    value: (_s, st) => Math.min(1, st.records),
  },
  {
    id: 'explorer',
    name: 'Explorer',
    desc: 'Probiere jede Kategorie aus.',
    icon: '🧭',
    xp: 150,
    goal: 6,
    value: (_s, st) => st.exploredCategories,
  },
  {
    id: 'dedicated',
    name: 'Dedicated',
    desc: 'Spiele insgesamt 60 Minuten.',
    icon: '⏱️',
    xp: 200,
    goal: 60,
    value: (_s, st) => Math.floor(st.totalMs / 60000),
  },
  {
    id: 'collector',
    name: 'Collector',
    desc: 'Speichere 5 Spiele als Favoriten.',
    icon: '💜',
    xp: 90,
    goal: 5,
    value: (s) => s.favorites.length,
  },
  {
    id: 'level-5',
    name: 'Rising Star',
    desc: 'Erreiche Level 5.',
    icon: '⭐',
    xp: 180,
    goal: 5,
    value: (_s, st) => st.level,
  },
  {
    id: 'marathon',
    name: 'Marathon',
    desc: 'Spiele 25 Runden.',
    icon: '🔥',
    xp: 160,
    goal: 25,
    value: (_s, st) => st.totalPlays,
  },
  {
    id: 'allrounder',
    name: 'Allrounder',
    desc: 'Spiele alle Spiele der Plattform.',
    icon: '🌐',
    xp: 400,
    goal: GAMES.length,
    value: (_s, st) => st.uniqueGames,
  },
  {
    id: 'night-owl',
    name: 'Nachteule',
    desc: 'Spiele nach Mitternacht.',
    icon: '🌙',
    xp: 80,
    goal: 1,
    value: (s) => (s.history.some((h) => new Date(h.at).getHours() < 5) ? 1 : 0),
  },
  {
    id: 'snake-50',
    name: 'Schlangenprofi',
    desc: 'Snake: 50 Punkte in einer Runde.',
    icon: '🐍',
    xp: 120,
    goal: 50,
    value: (s) => s.records.snake?.best ?? 0,
  },
  {
    id: 'breakout-150',
    name: 'Ziegelbrecher',
    desc: 'Breakout: 150 Punkte sammeln.',
    icon: '🧱',
    xp: 120,
    goal: 150,
    value: (s) => s.records.breakout?.best ?? 0,
  },
  {
    id: 'tetris-500',
    name: 'Reihenweise',
    desc: 'Tetris: 500 Punkte in einer Runde.',
    icon: '🧩',
    xp: 140,
    goal: 500,
    value: (s) => s.records.tetris?.best ?? 0,
  },
  {
    id: '2048-1000',
    name: 'Zahlenzauber',
    desc: '2048: 1000 Punkte in einer Runde.',
    icon: '🔢',
    xp: 140,
    goal: 1000,
    value: (s) => s.records['2048']?.best ?? 0,
  },
  {
    id: 'flappy-10',
    name: 'Röhrenflug',
    desc: 'Flappy: 10 Röhren überstehen.',
    icon: '🕊️',
    xp: 110,
    goal: 10,
    value: (s) => s.records.flappy?.best ?? 0,
  },
  {
    id: 'variety-8',
    name: 'Allesfresser',
    desc: 'In 8 verschiedenen Spielen einen Rekord aufstellen.',
    icon: '🎯',
    xp: 200,
    goal: 8,
    value: (_s, st) => st.bestScores,
  },
  {
    id: 'daily-3',
    name: 'Tagesroutine',
    desc: 'Drei Tage in Folge die Tages-Challenge spielen.',
    icon: '📅',
    xp: 150,
    goal: 3,
    value: (s) => s.daily.streak,
  },
  {
    id: 'daily-7',
    name: 'Serientäter',
    desc: 'Sieben Tage in Folge die Tages-Challenge spielen.',
    icon: '🔥',
    xp: 300,
    goal: 7,
    value: (s) => s.daily.streak,
  },
  {
    id: 'collector-plus',
    name: 'Herzenssammler',
    desc: 'Speichere 10 Spiele als Favoriten.',
    icon: '💖',
    xp: 120,
    goal: 10,
    value: (s) => s.favorites.length,
  },
  {
    id: 'level-10',
    name: 'Veteran',
    desc: 'Erreiche Level 10.',
    icon: '🏅',
    xp: 250,
    goal: 10,
    value: (_s, st) => st.level,
  },
];

export function levelOf(xp: number): number {
  return 1 + Math.floor(xp / XP_PER_LEVEL);
}

export function levelProgress(xp: number): { level: number; into: number; goal: number; pct: number } {
  const level = levelOf(xp);
  const into = xp % XP_PER_LEVEL;
  return { level, into, goal: XP_PER_LEVEL, pct: Math.round((into / XP_PER_LEVEL) * 100) };
}

/**
 * A profile picture is either an uploaded https link or a small data URL for a
 * device without an account. Anything else is dropped, so a hand-edited save
 * cannot point the <img> somewhere surprising.
 */
function cleanAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 400_000) return null;
  return /^(https:\/\/|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(value) ? value : null;
}

function sanitize(raw: unknown): State {
  const base: State = JSON.parse(JSON.stringify(DEFAULT_STATE)) as State;
  if (!raw || typeof raw !== 'object') return base;
  const data = raw as Partial<State>;
  if (data.profile && typeof data.profile.name === 'string') {
    base.profile = {
      name: data.profile.name.slice(0, 24) || DEFAULT_STATE.profile.name,
      avatar: typeof data.profile.avatar === 'string' ? data.profile.avatar : DEFAULT_STATE.profile.avatar,
      avatarUrl: cleanAvatarUrl(data.profile.avatarUrl),
    };
  }
  if (Array.isArray(data.favorites)) base.favorites = data.favorites.filter((id) => typeof id === 'string' && GAME_MAP[id]);
  if (Array.isArray(data.played)) base.played = data.played.filter((id) => typeof id === 'string' && GAME_MAP[id]);
  if (Array.isArray(data.history)) {
    base.history = data.history
      .filter((h) => h && typeof h.id === 'string' && GAME_MAP[h.id])
      .slice(0, HISTORY_LIMIT)
      .map((h) => ({ id: h.id, at: Number(h.at) || Date.now(), score: Number(h.score) || 0 }));
  }
  if (data.records && typeof data.records === 'object') {
    const records: Record<string, GameRecord> = {};
    for (const [id, value] of Object.entries(data.records)) {
      if (!GAME_MAP[id] || !value || typeof value !== 'object') continue;
      const rec = value as Partial<GameRecord>;
      records[id] = {
        plays: Math.max(0, Math.floor(Number(rec.plays) || 0)),
        best: Math.max(0, Number(rec.best) || 0),
        lastPlayed: Number(rec.lastPlayed) || 0,
        ms: Math.max(0, Number(rec.ms) || 0),
      };
    }
    base.records = records;
  }
  if (typeof data.xp === 'number' && Number.isFinite(data.xp)) base.xp = Math.max(0, Math.floor(data.xp));
  if (Array.isArray(data.achievements)) {
    base.achievements = data.achievements.filter((id) => ACHIEVEMENTS.some((a) => a.id === id));
  }
  if (data.settings && typeof data.settings === 'object') {
    base.settings = {
      sfx: data.settings.sfx !== false,
      music: data.settings.music === true,
      volume: typeof data.settings.volume === 'number' ? Math.min(1, Math.max(0, data.settings.volume)) : 0.5,
      effects: data.settings.effects === 'reduced' ? 'reduced' : 'full',
    };
  }
  if (data.difficulties && typeof data.difficulties === 'object') {
    const difficulties: Record<string, string> = {};
    for (const [id, value] of Object.entries(data.difficulties)) {
      if (GAME_MAP[id] && typeof value === 'string') difficulties[id] = value;
    }
    base.difficulties = difficulties;
  }
  if (data.daily && typeof data.daily === 'object') {
    const results: Record<string, number> = {};
    const source = (data.daily.results ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'number' && Number.isFinite(value)) results[key] = value;
    }
    base.daily = {
      streak: Math.max(0, Math.floor(Number(data.daily.streak) || 0)),
      lastDate: typeof data.daily.lastDate === 'string' ? data.daily.lastDate : null,
      results,
    };
  }
  if (typeof data.coins === 'number' && Number.isFinite(data.coins)) {
    base.coins = Math.min(10_000_000, Math.max(0, Math.round(data.coins)));
  }
  base.coinsAt = Math.max(0, Number(data.coinsAt) || 0);
  if (data.casino && typeof data.casino === 'object') {
    const casino = data.casino as Partial<CasinoStats>;
    base.casino = {
      lastBonus: typeof casino.lastBonus === 'string' ? casino.lastBonus : null,
      lastBailout: typeof casino.lastBailout === 'string' ? casino.lastBailout : null,
      wagered: Math.max(0, Math.round(Number(casino.wagered) || 0)),
      won: Math.max(0, Math.round(Number(casino.won) || 0)),
      biggestWin: Math.max(0, Math.round(Number(casino.biggestWin) || 0)),
      rounds: Math.max(0, Math.round(Number(casino.rounds) || 0)),
    };
  }
  if (data.inventory && typeof data.inventory === 'object') {
    const inventory = data.inventory as Partial<Inventory>;
    const avatars = Array.isArray(inventory.avatars)
      ? [...new Set(inventory.avatars.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 40))]
      : [];
    const frames = Array.isArray(inventory.frames)
      ? [...new Set(inventory.frames.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 40))]
      : [];
    base.inventory = {
      avatars: avatars.slice(0, 80),
      frames: frames.slice(0, 40),
      freezes: Math.min(99, Math.max(0, Math.floor(Number(inventory.freezes) || 0))),
    };
  }
  base.frame = typeof data.frame === 'string' && data.frame.length > 0 && data.frame.length < 40 ? data.frame : null;
  base.frameAt = Math.max(0, Number(data.frameAt) || 0);
  base.freezesAt = Math.max(0, Number(data.freezesAt) || 0);
  if (data.quests && typeof data.quests === 'object') {
    base.quests = {
      day: typeof data.quests.day === 'string' ? data.quests.day.slice(0, 10) : '',
      claimed: Array.isArray(data.quests.claimed)
        ? [...new Set(data.quests.claimed.filter((id): id is string => typeof id === 'string' && id.length < 60))]
        : [],
    };
  }
  if (data.dailyStats && typeof data.dailyStats === 'object') {
    const stats: Record<string, DayStats> = {};
    for (const [day, value] of Object.entries(data.dailyStats)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !value || typeof value !== 'object') continue;
      const entry = value as Partial<DayStats>;
      stats[day] = {
        plays: Math.max(0, Math.floor(Number(entry.plays) || 0)),
        bests: Math.max(0, Math.floor(Number(entry.bests) || 0)),
        casino: Math.max(0, Math.floor(Number(entry.casino) || 0)),
        coinsWon: Math.max(0, Math.floor(Number(entry.coinsWon) || 0)),
      };
    }
    const keep = Object.keys(stats).sort().slice(-STATS_DAYS);
    for (const day of keep) base.dailyStats[day] = stats[day];
  }
  if (data.sync && typeof data.sync === 'object') {
    base.sync = {
      owner: typeof data.sync.owner === 'string' ? data.sync.owner : null,
      resetAt: Math.max(0, Number(data.sync.resetAt) || 0),
    };
  }
  return base;
}

function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitize(null);
    return sanitize(JSON.parse(raw));
  } catch {
    return sanitize(null);
  }
}

let state: State = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* Storage full or blocked — the app keeps working in memory. */
  }
}

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getState(): State {
  return state;
}

export function useAppState(): State {
  return useSyncExternalStore(subscribe, getState);
}

/** For the account sync: watch every change and read the whole profile. */
export function subscribeState(cb: () => void): () => void {
  return subscribe(cb);
}

export function exportState(): State {
  return state;
}

/** Adopt a merged profile from the account without toasts or achievement noise. */
export function adoptState(next: State) {
  state = sanitize(next);
  persist();
  emit();
  configureSound(state.settings);
}

/**
 * A shared device after sign-out: the next person starts with a clean, unowned
 * profile, so their play can never be filed under the account before them.
 * Display settings stay, because they belong to the device.
 */
export function resetToAnonymous() {
  const settings = state.settings;
  const next = sanitize(null);
  next.settings = settings;
  state = next;
  persist();
  emit();
  configureSound(settings);
}

function applyAchievements(next: State): State {
  let achievements = next.achievements;
  let xp = next.xp;
  const stats = deriveStats({ ...next, achievements });
  for (const a of ACHIEVEMENTS) {
    if (achievements.includes(a.id)) continue;
    if (a.value({ ...next, achievements }, stats) >= a.goal) {
      achievements = [...achievements, a.id];
      xp += a.xp;
      pushToast({
        kind: 'achievement',
        title: a.name,
        body: `Erfolg freigeschaltet · +${a.xp} XP`,
        icon: a.icon,
      });
      sfx.win();
    }
  }
  return { ...next, achievements, xp };
}

function commit(mutate: (s: State) => State, options: { sound?: boolean } = {}) {
  const prevLevel = levelOf(state.xp);
  const next = applyAchievements(mutate(state));
  state = next;
  persist();
  emit();
  const newLevel = levelOf(state.xp);
  if (newLevel > prevLevel) {
    pushToast({ kind: 'level', title: `Level ${newLevel}`, body: 'Neues Level erreicht!', icon: '⚡' });
    sfx.play('level');
  }
  if (options.sound) sfx.pick();
}

configureSound(state.settings);

/** Counts one event into today's quest counters and drops old days. */
function withDayStat(
  map: Record<string, DayStats>,
  field: keyof DayStats,
  amount = 1,
): Record<string, DayStats> {
  const day = dateKey();
  const entry = map[day] ?? { plays: 0, bests: 0, casino: 0, coinsWon: 0 };
  const next: Record<string, DayStats> = { ...map, [day]: { ...entry, [field]: entry[field] + amount } };
  const keep = Object.keys(next).sort().slice(-STATS_DAYS);
  const pruned: Record<string, DayStats> = {};
  for (const key of keep) pruned[key] = next[key];
  return pruned;
}

/* -------------------------------------------------------------------- shop */

export type ShopKind = 'avatar' | 'frame' | 'boost';
export type PurchaseResult = 'ok' | 'owned' | 'poor';

/** Deducts the price and files the item in the inventory in one step. */
export function buyInventoryItem(item: { id: string; kind: ShopKind; price: number }): PurchaseResult {
  const price = Math.max(0, Math.round(item.price));
  const owned =
    item.kind === 'avatar'
      ? state.inventory.avatars.includes(item.id)
      : item.kind === 'frame'
        ? state.inventory.frames.includes(item.id)
        : false;
  if (owned) return 'owned';
  /* At the cap another freeze would be paid for but never saved. */
  if (item.kind === 'boost' && state.inventory.freezes >= 99) return 'owned';
  if (state.coins < price) return 'poor';
  const stamp = Date.now();
  commit((s) => ({
    ...s,
    coins: Math.min(10_000_000, s.coins - price),
    coinsAt: stamp,
    inventory:
      item.kind === 'avatar'
        ? { ...s.inventory, avatars: [...s.inventory.avatars, item.id] }
        : item.kind === 'frame'
          ? { ...s.inventory, frames: [...s.inventory.frames, item.id] }
          : { ...s.inventory, freezes: Math.min(99, s.inventory.freezes + 1) },
    frameAt: item.kind === 'frame' ? stamp : s.frameAt,
    freezesAt: item.kind === 'boost' ? stamp : s.freezesAt,
  }));
  return 'ok';
}

/** Equips a frame that was bought; null goes back to the default ring. */
export function equipFrame(id: string | null): boolean {
  if (id !== null && !state.inventory.frames.includes(id)) return false;
  if (state.frame === id) return true;
  commit((s) => ({ ...s, frame: id, frameAt: Date.now() }));
  return true;
}

/* ------------------------------------------------------------------ quests */

/** Marks a completed quest as claimed and pays its reward once per day. */
export function awardQuestReward(questId: string, coins: number, xp: number, title: string, icon: string): boolean {
  const day = dateKey();
  if (state.quests.day === day && state.quests.claimed.includes(questId)) return false;
  const claimed = state.quests.day === day ? [...state.quests.claimed, questId] : [questId];
  commit((s) => ({
    ...s,
    coins: Math.min(10_000_000, s.coins + Math.max(0, Math.round(coins))),
    coinsAt: Date.now(),
    xp: s.xp + Math.max(0, Math.round(xp)),
    quests: { day, claimed },
  }));
  pushToast({
    kind: 'achievement',
    title: `+${Math.round(coins)} Coins · +${Math.round(xp)} XP`,
    body: `Quest erledigt: ${title}`,
    icon,
  });
  sfx.play('win');
  return true;
}

export function toggleFavorite(id: string) {
  if (!GAME_MAP[id]) return;
  const isFav = state.favorites.includes(id);
  commit((s) => ({
    ...s,
    favorites: isFav ? s.favorites.filter((f) => f !== id) : [id, ...s.favorites],
  }));
  sfx.play(isFav ? 'error' : 'point');
  pushToast({
    kind: 'info',
    title: isFav ? 'Aus Favoriten entfernt' : 'Zu Favoriten hinzugefügt',
    body: GAME_MAP[id].name,
    icon: isFav ? '💔' : '💜',
  });
}

export function updateProfile(patch: Partial<Profile>) {
  commit((s) => ({
    ...s,
    profile: {
      name: patch.name !== undefined ? patch.name.slice(0, 24) : s.profile.name,
      avatar: patch.avatar ?? s.profile.avatar,
      avatarUrl: patch.avatarUrl !== undefined ? cleanAvatarUrl(patch.avatarUrl) : s.profile.avatarUrl,
    },
  }));
}

export function updateSettings(patch: Partial<Settings>) {
  commit((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  configureSound(getState().settings);
}

export function startPlay(id: string) {
  if (!GAME_MAP[id]) return;
  const now = Date.now();
  commit((s) => {
    const rec = s.records[id] ?? { plays: 0, best: 0, lastPlayed: 0, ms: 0 };
    return {
      ...s,
      records: { ...s.records, [id]: { ...rec, plays: rec.plays + 1, lastPlayed: now } },
      played: s.played.includes(id) ? s.played : [...s.played, id],
      history: [{ id, at: now, score: 0 }, ...s.history].slice(0, HISTORY_LIMIT),
      xp: s.xp + Math.max(1, Math.round(10 * xpMultiplier())),
      dailyStats: withDayStat(s.dailyStats, 'plays'),
    };
  });
}

export function addPlayTime(id: string, ms: number) {
  if (!GAME_MAP[id] || ms < 400) return;
  commit((s) => {
    const rec = s.records[id] ?? { plays: 0, best: 0, lastPlayed: Date.now(), ms: 0 };
    const gained = Math.min(Math.round(ms / 1000), 30);
    return {
      ...s,
      records: { ...s.records, [id]: { ...rec, ms: rec.ms + Math.round(ms) } },
      xp: s.xp + Math.max(1, Math.round((gained / 4) * xpMultiplier())),
    };
  });
}

export function recordScore(id: string, score: number): { isRecord: boolean; previousBest: number } {
  if (!GAME_MAP[id]) return { isRecord: false, previousBest: 0 };
  const previousBest = state.records[id]?.best ?? 0;
  const isRecord = score > previousBest;
  commit((s) => {
    const rec = s.records[id] ?? { plays: 1, best: 0, lastPlayed: Date.now(), ms: 0 };
    const history = s.history.map((h, i) => (i === 0 && h.id === id ? { ...h, score } : h));
    return {
      ...s,
      records: { ...s.records, [id]: { ...rec, best: Math.max(rec.best, score), lastPlayed: Date.now() } },
      history,
      xp: s.xp + Math.round((5 + Math.min(45, Math.floor(score / 120))) * xpMultiplier()),
      dailyStats: isRecord && score > 0 ? withDayStat(s.dailyStats, 'bests') : s.dailyStats,
    };
  });
  if (isRecord && score > 0) {
    pushBest(id, score);
    pushToast({ kind: 'record', title: 'Neuer Rekord!', body: `${GAME_MAP[id].name}: ${score} Punkte`, icon: '🏆' });
    sfx.play('win');
  }
  return { isRecord, previousBest };
}

export function resetProgress() {
  /* The account keeps ownership; the timestamp makes the reset win over the
     older copy on the server instead of being merged back in. */
  const { settings, sync } = state;
  const next = sanitize(null);
  next.settings = settings;
  next.sync = { owner: sync.owner, resetAt: Date.now() };
  state = next;
  persist();
  emit();
  configureSound(settings);
  pushToast({ kind: 'info', title: 'Fortschritt zurückgesetzt', body: 'Profil, Rekorde und Erfolge sind neu.', icon: '♻️' });
}

/* ------------------------------------------------------------------ casino */

/** A bet leaves the wallet; returns false when the stake is invalid or too high. */
export function placeBet(stake: number): boolean {
  const value = Math.round(stake);
  if (!Number.isFinite(value) || value < MIN_BET || value > MAX_BET) return false;
  if (state.coins < value) return false;
  commit((s) => ({
    ...s,
    coins: s.coins - value,
    coinsAt: Date.now(),
    casino: { ...s.casino, wagered: s.casino.wagered + value, rounds: s.casino.rounds + 1 },
    dailyStats: withDayStat(s.dailyStats, 'casino'),
  }));
  return true;
}

/** A payout is the total returned by the game, stake included. */
export function awardCoins(amount: number): void {
  const boost = casinoBoost() * coinMultiplier();
  const value = Math.max(0, Math.round((Number.isFinite(amount) ? amount : 0) * boost));
  if (value <= 0) return;
  commit((s) => ({
    ...s,
    coins: Math.min(10_000_000, s.coins + value),
    coinsAt: Date.now(),
    casino: {
      ...s.casino,
      won: s.casino.won + value,
      biggestWin: Math.max(s.casino.biggestWin, value),
    },
    dailyStats: withDayStat(s.dailyStats, 'coinsWon', value),
  }));
}

/** One top-up per day, so a bad evening does not lock anyone out. */
export function claimDailyCoins(): number {
  const today = dateKey();
  if (state.casino.lastBonus === today) return 0;
  commit((s) => ({
    ...s,
    coins: s.coins + DAILY_COINS,
    coinsAt: Date.now(),
    casino: { ...s.casino, lastBonus: today },
  }));
  pushToast({ kind: 'info', title: `+${DAILY_COINS} Coins`, body: 'Tagesbonus fürs Casino.', icon: '🪙' });
  return DAILY_COINS;
}

/** Extra chips when the wallet cannot cover even the smallest bet. */
export function claimBailout(): number {
  const today = dateKey();
  if (state.coins >= MIN_BET || state.casino.lastBailout === today) return 0;
  commit((s) => ({
    ...s,
    coins: s.coins + BAILOUT_COINS,
    coinsAt: Date.now(),
    casino: { ...s.casino, lastBailout: today },
  }));
  pushToast({ kind: 'info', title: `+${BAILOUT_COINS} Coins`, body: 'Notgroschen – weiter geht’s.', icon: '🪙' });
  return BAILOUT_COINS;
}

/* ----------------------------------------------------------- owner panel */

/**
 * The owner panel writes to the account in Supabase; when the target is this
 * device's own account the same values are applied here, so the page shows the
 * result without waiting for the next sync.
 */
export function applyOwnerChange(patch: {
  coins?: number;
  xp?: number;
  best?: { gameId: string; score: number };
  achievements?: string[];
}): void {
  commit((s) => {
    const next: State = { ...s };
    if (patch.coins !== undefined) {
      next.coins = Math.min(10_000_000, Math.max(0, Math.round(patch.coins)));
      next.coinsAt = Date.now();
    }
    if (patch.xp !== undefined) next.xp = Math.max(0, Math.round(patch.xp));
    if (patch.best && GAME_MAP[patch.best.gameId]) {
      const { gameId, score } = patch.best;
      const value = Math.max(0, Math.round(score));
      const rec = s.records[gameId] ?? { plays: 0, best: 0, lastPlayed: 0, ms: 0 };
      next.records = {
        ...s.records,
        [gameId]: { ...rec, best: value, plays: Math.max(rec.plays, value > 0 ? 1 : 0), lastPlayed: Date.now() },
      };
      if (value > 0 && !s.played.includes(gameId)) next.played = [...s.played, gameId];
    }
    if (patch.achievements) {
      next.achievements = patch.achievements.filter((id) => ACHIEVEMENTS.some((a) => a.id === id));
    }
    return next;
  });
}

export function getBest(id: string): number {
  return state.records[id]?.best ?? 0;
}

export function totalPlaytimeMs(s: State): number {
  return Object.values(s.records).reduce((sum, r) => sum + r.ms, 0);
}

/* ---------------------------------------------------------------- difficulty */

export function getDifficulty(gameId: string, fallback: string): string {
  return state.difficulties[gameId] ?? fallback;
}

export function setDifficulty(gameId: string, level: string) {
  if (!GAME_MAP[gameId] || state.difficulties[gameId] === level) return;
  commit((s) => ({ ...s, difficulties: { ...s.difficulties, [gameId]: level } }));
}

/* -------------------------------------------------------------- daily rounds */

function dayGap(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((a - b) / 86_400_000);
}

export function dailyResult(date: string, gameId: string): number | null {
  const value = state.daily.results[`${date}|${gameId}`];
  return value ?? null;
}

export function isDailyPlayed(date: string, gameId: string): boolean {
  return dailyResult(date, gameId) !== null;
}

/** Records a finished daily round and keeps the streak honest (one per day). */
export function submitDaily(gameId: string, date: string, score: number) {
  const key = `${date}|${gameId}`;
  const previous = state.daily.results[key];
  if (previous !== undefined && previous >= score) return;
  const today = dateKey();
  const alreadyToday = state.daily.lastDate === date;
  const missed = state.daily.lastDate ? Math.max(0, dayGap(date, state.daily.lastDate) - 1) : 0;
  /* A freeze is only spent when the saved-up supply covers the whole gap.
     Otherwise the streak resets and the item stays in the inventory. */
  const freezeHeld = missed > 0 && state.inventory.freezes >= missed;
  const covered = freezeHeld ? missed : 0;
  let streak = state.daily.streak;
  if (!alreadyToday) {
    streak =
      state.daily.lastDate === shiftDay(date, -1) || freezeHeld ? state.daily.streak + 1 : 1;
  }
  if (streak < 1) streak = 1;
  commit((s) => ({
    ...s,
    xp: s.xp + Math.round(25 * xpMultiplier()),
    inventory: covered > 0 ? { ...s.inventory, freezes: s.inventory.freezes - covered } : s.inventory,
    freezesAt: covered > 0 ? Date.now() : s.freezesAt,
    daily: {
      streak,
      lastDate: date === today || s.daily.lastDate === null || date > (s.daily.lastDate ?? '')
        ? date
        : s.daily.lastDate,
      results: { ...s.daily.results, [key]: Math.max(0, Math.round(score)) },
    },
  }));
  if (covered > 0) {
    pushToast({
      kind: 'info',
      title: 'Streak-Freeze eingesetzt',
      body: covered === 1 ? 'Ein verpasster Tag ist abgedeckt.' : `${covered} verpasste Tage abgedeckt.`,
      icon: '\u2744\ufe0f',
    });
  }
  pushDailyScore(gameId, date, score);
  postDailyReport(gameId, GAME_MAP[gameId]?.name ?? gameId, date, score);
}

/** Streak shown in the UI: a missed day resets it to zero. */
export function currentStreak(s: State): number {
  if (!s.daily.lastDate) return 0;
  const today = dateKey();
  if (s.daily.lastDate === today || s.daily.lastDate === shiftDay(today, -1)) return s.daily.streak;
  return 0;
}

/* ------------------------------------------------------------ export/import */

export function exportProfile(): string {
  return JSON.stringify({ app: 'goy-boy', version: 1, exportedAt: new Date().toISOString(), data: state }, null, 2);
}

/** Replaces the whole local profile with the given export. Returns a message on failure. */
export function importProfile(raw: string): { ok: boolean; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: 'Die Datei ist kein gültiges JSON.' };
  }
  const candidate = (parsed as { data?: unknown })?.data ?? parsed;
  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, message: 'Die Datei enthält kein GOY-BOY-Profil.' };
  }
  const next = sanitize(candidate);
  const hasContent = next.played.length > 0 || next.favorites.length > 0 || next.xp > 0;
  if (!hasContent) {
    return { ok: false, message: 'Das Profil enthält keine Spieldaten.' };
  }
  state = next;
  persist();
  emit();
  configureSound(state.settings);
  pushToast({
    kind: 'info',
    title: 'Profil importiert',
    body: `Level ${levelOf(state.xp)} · ${state.achievements.length} Erfolge`,
    icon: '📥',
  });
  return { ok: true, message: 'Profil übernommen.' };
}
