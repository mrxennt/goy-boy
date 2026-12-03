import type { State } from './store';
import { START_COINS, emptyCasinoStats, type CasinoStats } from './casino';

/**
 * The rules that decide whose data survives when a device and an account meet.
 * Kept apart from the network code so they can be reasoned about (and checked)
 * on their own:
 *
 * - A reset on either side wins over everything saved before it.
 * - Favourites are taken from the device, so a removal stays removed.
 * - A profile with no owner (anonymous play) is never folded into an account.
 */

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resetAtOf(state: Partial<State> | null | undefined): number {
  return num(state?.sync?.resetAt);
}

function ownedBy(state: State, owner: string): State {
  return { ...state, sync: { owner, resetAt: resetAtOf(state) } };
}

/** A profile for this account with nothing from the device in it. */
function emptyOwned(local: State, owner: string): State {
  return {
    ...local,
    favorites: [],
    records: {},
    history: [],
    played: [],
    xp: 0,
    achievements: [],
    difficulties: {},
    daily: { streak: 0, lastDate: null, results: {} },
    /* Coins are part of the account, never inherited from anonymous play. */
    coins: START_COINS,
    coinsAt: 0,
    casino: emptyCasinoStats(),
    inventory: { avatars: [], frames: [], freezes: 0 },
    frame: null,
    frameAt: 0,
    freezesAt: 0,
    quests: { day: '', claimed: [] },
    dailyStats: {},
    sync: { owner, resetAt: 0 },
  };
}

function laterDay(a: string | null, b: string | null): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a > b ? a : b;
}

/**
 * The account's own state for a device that holds none: nothing from this
 * browser is merged in, only display settings and the avatar stay local.
 */
export function accountState(local: State, remoteRaw: unknown, owner: string): State {
  if (!remoteRaw || typeof remoteRaw !== 'object') return emptyOwned(local, owner);
  return {
    ...(remoteRaw as State),
    settings: local.settings,
    /* A photo belongs to the account: never carry this device's picture into the
       account that signs in next. */
    profile: { ...local.profile, avatarUrl: null },
    sync: { owner, resetAt: resetAtOf(remoteRaw as Partial<State>) },
  };
}

/** Same account on both sides: merge without ever undoing a removal or reset. */
export function mergeStates(local: State, remoteRaw: unknown, owner: string): State {
  const remote = (remoteRaw ?? {}) as Partial<State>;
  const remoteReset = resetAtOf(remote);
  const localReset = local.sync.resetAt;

  if (remoteReset > localReset) {
    return {
      ...(remote as State),
      settings: local.settings,
      profile: local.profile,
      sync: { owner, resetAt: remoteReset },
    };
  }
  if (localReset > remoteReset) {
    return ownedBy(local, owner);
  }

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

  /* Coins follow the side that changed them last, so a loss on this device is
     not undone by an older account copy (a max() would do exactly that). */
  const localCoinsAt = num(local.coinsAt);
  const remoteCoinsAt = num((remote as Partial<State>).coinsAt);
  const coinsFromRemote = remoteCoinsAt > localCoinsAt;
  const coins = coinsFromRemote
    ? Math.max(0, Math.round(num((remote as Partial<State>).coins, START_COINS)))
    : local.coins;
  const remoteCasino = ((remote as Partial<State>).casino ?? {}) as Partial<CasinoStats>;
  const casino: CasinoStats = {
    lastBonus: laterDay(
      local.casino.lastBonus,
      typeof remoteCasino.lastBonus === 'string' ? remoteCasino.lastBonus : null,
    ),
    lastBailout: laterDay(
      local.casino.lastBailout,
      typeof remoteCasino.lastBailout === 'string' ? remoteCasino.lastBailout : null,
    ),
    wagered: Math.max(local.casino.wagered, num(remoteCasino.wagered)),
    won: Math.max(local.casino.won, num(remoteCasino.won)),
    biggestWin: Math.max(local.casino.biggestWin, num(remoteCasino.biggestWin)),
    rounds: Math.max(local.casino.rounds, num(remoteCasino.rounds)),
  };

  const remoteDaily = (remote.daily ?? {}) as Partial<State['daily']>;
  const dailyResults: Record<string, number> = { ...local.daily.results };
  for (const [key, value] of Object.entries(remoteDaily.results ?? {})) {
    dailyResults[key] = Math.max(dailyResults[key] ?? 0, num(value));
  }

  /* Bought items are owned on both sides: the union survives, nothing is
     refunded, and an older account copy cannot take an avatar back. */
  const remoteInventory = (remote as Partial<State>).inventory;
  /* Freezes are consumable and an equip can be undone, so a plain max() would
     resurrect spent freezes or a frame the player took off. The side that last
     touched them wins; equal timestamps keep the device's own state. */
  const localFreezesAt = num(local.freezesAt);
  const remoteFreezesAt = num((remote as Partial<State>).freezesAt);
  const localFrameAt = num(local.frameAt);
  const remoteFrameAt = num((remote as Partial<State>).frameAt);
  const inventory = {
    avatars: [
      ...new Set([
        ...local.inventory.avatars,
        ...(Array.isArray(remoteInventory?.avatars) ? remoteInventory.avatars.filter((id) => typeof id === 'string') : []),
      ]),
    ].slice(0, 80),
    frames: [
      ...new Set([
        ...local.inventory.frames,
        ...(Array.isArray(remoteInventory?.frames) ? remoteInventory.frames.filter((id) => typeof id === 'string') : []),
      ]),
    ].slice(0, 40),
    freezes:
      remoteFreezesAt === localFreezesAt
        ? Math.max(local.inventory.freezes, num(remoteInventory?.freezes))
        : remoteFreezesAt > localFreezesAt
          ? Math.max(0, Math.floor(num(remoteInventory?.freezes)))
          : local.inventory.freezes,
  };

  /* Quest claims belong to a day; a newer day wins, the same day merges. */
  const remoteQuests = (remote as Partial<State>).quests;
  let quests = local.quests;
  if (remoteQuests && typeof remoteQuests.day === 'string') {
    const claimed = Array.isArray(remoteQuests.claimed) ? remoteQuests.claimed.filter((id) => typeof id === 'string') : [];
    if (remoteQuests.day > local.quests.day) {
      quests = { day: remoteQuests.day, claimed };
    } else if (remoteQuests.day === local.quests.day) {
      quests = { day: local.quests.day, claimed: [...new Set([...local.quests.claimed, ...claimed])] };
    }
  }

  /* Counters from both sides, never summed twice: take the larger value. */
  const remoteStats = (remote as Partial<State>).dailyStats;
  const dailyStats: State['dailyStats'] = { ...local.dailyStats };
  for (const [day, value] of Object.entries(remoteStats ?? {})) {
    if (!value || typeof value !== 'object') continue;
    const mine = dailyStats[day];
    dailyStats[day] = {
      plays: Math.max(mine?.plays ?? 0, num(value.plays)),
      bests: Math.max(mine?.bests ?? 0, num(value.bests)),
      casino: Math.max(mine?.casino ?? 0, num(value.casino)),
      coinsWon: Math.max(mine?.coinsWon ?? 0, num(value.coinsWon)),
    };
  }

  return {
    ...local,
    records,
    inventory,
    frame: remoteFrameAt > localFrameAt ? ((remote as Partial<State>).frame ?? null) : local.frame,
    frameAt: Math.max(localFrameAt, remoteFrameAt),
    freezesAt: Math.max(localFreezesAt, remoteFreezesAt),
    quests,
    dailyStats,
    /* Favourites come from this device, so removing one stays removed. */
    favorites: local.favorites,
    played: [
      ...new Set([
        ...local.played,
        ...(Array.isArray(remote.played) ? remote.played.filter((id) => typeof id === 'string') : []),
      ]),
    ],
    history,
    xp: Math.max(local.xp, num(remote.xp)),
    achievements: [
      ...new Set([
        ...local.achievements,
        ...(Array.isArray(remote.achievements) ? remote.achievements.filter((id) => typeof id === 'string') : []),
      ]),
    ],
    difficulties: { ...(remote.difficulties ?? {}), ...local.difficulties },
    coins,
    coinsAt: Math.max(localCoinsAt, remoteCoinsAt),
    casino,
    daily: {
      streak: Math.max(local.daily.streak, num(remoteDaily.streak)),
      lastDate:
        typeof remoteDaily.lastDate === 'string' && remoteDaily.lastDate > (local.daily.lastDate ?? '')
          ? remoteDaily.lastDate
          : local.daily.lastDate,
      results: dailyResults,
    },
    sync: { owner, resetAt: localReset },
  };
}
