import { supabase } from './supabase';
import { watchSession } from './leaderboard';
import { adoptState, exportState, resetToAnonymous, subscribeState, updateProfile } from './store';
import { fetchAccountAvatar } from './avatar';
import { accountState, mergeStates } from './sync-merge';
import { takeExplicitSignOut } from './session';

/**
 * Account sync: the whole local profile (records, XP, achievements, streak)
 * lives in `player_saves` once a chat account is signed in, so a new phone or
 * a cleared browser no longer means starting over.
 *
 * Ownership decides what may travel: a local profile belongs to exactly one
 * account (`sync.owner`). Anonymous play, or the progress of whoever used this
 * iPad last, is never merged into the account that signs in next. The merge
 * rules themselves live in `sync-merge.ts`.
 */

let started = false;
let userId: string | null = null;
let pushTimer: number | undefined;
let lastSent = '';
let pulling = false;

async function pushNow() {
  if (!userId || !supabase) return;
  const state = exportState();
  /* Only the owning account may upload: an anonymous profile or one left by the
     previous person on this device must never end up in someone's save. */
  if (state.sync.owner !== userId) return;
  const data = state as unknown as Record<string, unknown>;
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
  const account = userId;
  try {
    const { data, error } = await supabase.rpc('load_player_state');
    const row = error ? undefined : ((data ?? []) as { data?: unknown }[])[0];
    const remote = row?.data;
    const local = exportState();

    if (local.sync.owner === account) {
      adoptState(mergeStates(local, remote, account));
    } else {
      /* First sign-in here, or someone else used this device before: start from
         the account's own save and leave the anonymous progress behind (kept as
         a local backup, never uploaded). */
      if (!local.sync.owner) {
        try {
          localStorage.setItem('goyboy.profile.anon-backup.v1', JSON.stringify(local));
        } catch {
          /* storage blocked – nothing to rescue */
        }
      }
      adoptState(accountState(local, remote, account));
    }

    /* The picture is part of the account, so it follows to a new device. The
       display name stays local, as before. A picture removed elsewhere must
       not come back from this device's copy. */
    const localAvatar = exportState().profile.avatarUrl;
    const accountAvatar = await fetchAccountAvatar();
    /* A change made while the account was being read is the newer choice. */
    if (exportState().profile.avatarUrl === localAvatar && accountAvatar !== undefined) {
      if (accountAvatar) {
        if (localAvatar !== accountAvatar) updateProfile({ avatarUrl: accountAvatar });
      } else if (localAvatar?.startsWith('https://')) {
        /* Removed on another device: do not resurrect it from this copy. */
        updateProfile({ avatarUrl: null });
      }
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
    if (id) {
      void pullAndMerge();
      return;
    }
    lastSent = '';
    /* Only an actual sign-out clears the device: the next person here gets a
       clean, unowned profile. An expired session keeps the held profile, so
       offline play continues with the same progress until the next login –
       nothing is uploaded, because uploading needs an owning session. */
    if (takeExplicitSignOut() && exportState().sync.owner) resetToAnonymous();
  });
  const stopStore = subscribeState(() => schedulePush());
  const onOnline = () => {
    if (userId) {
      void pullAndMerge();
      schedulePush();
    }
  };
  /* A removal or reset made a moment before closing the tab must still reach
     the account, otherwise the old copy comes back on the next login. */
  const flushSave = () => {
    if (userId) void pushNow();
  };
  const onHidden = () => {
    if (document.visibilityState === 'hidden') flushSave();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', onHidden);

  return () => {
    started = false;
    window.clearTimeout(pushTimer);
    stopSession();
    stopStore();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pagehide', flushSave);
    document.removeEventListener('visibilitychange', onHidden);
  };
}
