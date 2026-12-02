import { supabase } from './supabase';

/**
 * Friends are stored per account in Postgres; every call here is one RPC that
 * checks the session itself. Nothing throws: a caller gets a result object so
 * an offline device, a signed-out browser and a server error stay distinct.
 */

export type Friend = {
  id: string;
  username: string;
  name: string;
  since: string | null;
};

export type PendingEntry = {
  id: string;
  username: string;
  name: string;
  at: string;
};

export type PendingLists = {
  incoming: PendingEntry[];
  outgoing: PendingEntry[];
};

export type FriendBest = {
  id: string;
  name: string;
  username: string;
  score: number;
};

/** What `friend_request` can answer; 'exists' means our own request is open. */
export type RequestCode = 'ok' | 'not_found' | 'self' | 'exists' | 'already_friends';

export type UnavailableReason = 'unavailable' | 'signed-out' | 'error';

export type ActionResult =
  | { ok: true; code: RequestCode | 'removed' }
  | { ok: false; reason: UnavailableReason };

export type ListResult<T> = { ok: true; data: T } | { ok: false; reason: UnavailableReason };

type Access = { db: NonNullable<typeof supabase>; userId: string } | { reason: UnavailableReason };

async function access(): Promise<Access> {
  if (!supabase) return { reason: 'unavailable' };
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return { reason: 'signed-out' };
  return { db: supabase, userId };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function friendOf(value: unknown): Friend | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const username = text(row.username);
  if (!id || !username) return null;
  return {
    id,
    username,
    name: text(row.name) || username,
    since: typeof row.since === 'string' ? row.since : null,
  };
}

function pendingOf(value: unknown): PendingEntry | null {
  const friend = friendOf(value);
  if (!friend) return null;
  return { id: friend.id, username: friend.username, name: friend.name, at: text((value as Record<string, unknown>).at) };
}

function bestOf(value: unknown): FriendBest | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const username = text(row.username);
  if (!id || !username) return null;
  const score = Number(row.score);
  return {
    id,
    username,
    name: text(row.name) || username,
    score: Number.isFinite(score) ? Math.max(0, Math.round(score)) : 0,
  };
}

function listOf<T>(value: unknown, parse: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map(parse).filter((entry): entry is T => entry !== null);
}

/** Maps the server's error text onto our result codes. */
function failed(reason: UnavailableReason): { ok: false; reason: UnavailableReason } {
  return { ok: false, reason };
}

function serverFailure(message: string): { ok: false; reason: UnavailableReason } {
  if (/not_authenticated|jwt|session/i.test(message)) return failed('signed-out');
  return failed('error');
}

export async function requestFriend(username: string): Promise<ActionResult> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friend_request', { p_username: username.trim() });
  if (error) return serverFailure(error.message);

  const code = text(data) as RequestCode;
  if (!code) return failed('error');
  return { ok: true, code };
}

export async function respondFriend(requester: string, accept: boolean): Promise<ActionResult> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friend_respond', {
    p_requester: requester,
    p_accept: accept,
  });
  if (error) return serverFailure(error.message);

  const code = text(data);
  if (code !== 'ok') return failed('error');
  return { ok: true, code: 'ok' };
}

export async function removeFriend(friend: string): Promise<ActionResult> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friend_remove', { p_friend: friend });
  if (error) return serverFailure(error.message);

  const code = text(data);
  if (code !== 'ok') return failed('error');
  return { ok: true, code: 'removed' };
}

export async function fetchFriends(): Promise<ListResult<Friend[]>> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friends_list');
  if (error) return serverFailure(error.message);
  return { ok: true, data: listOf(data, friendOf) };
}

export async function fetchPending(): Promise<ListResult<PendingLists>> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friends_pending');
  if (error) return serverFailure(error.message);

  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    ok: true,
    data: {
      incoming: listOf(row.incoming, pendingOf),
      outgoing: listOf(row.outgoing, pendingOf),
    },
  };
}

export async function fetchFriendBests(gameId: string): Promise<ListResult<FriendBest[]>> {
  const session = await access();
  if ('reason' in session) return failed(session.reason);

  const { data, error } = await session.db.rpc('friends_best', { p_game: gameId });
  if (error) return serverFailure(error.message);
  return { ok: true, data: listOf(data, bestOf) };
}

/** True when a client and a session exist, without touching the network. */
export async function hasFriendSession(): Promise<boolean> {
  const session = await access();
  return 'db' in session;
}
