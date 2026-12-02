import { supabasePublic } from './supabase';

/**
 * The owner can start a timed event that multiplies XP or casino winnings for
 * everyone. It lives in Supabase (`game_settings.event`) and is read through the
 * public `owner_event_get()` RPC, so an anonymous device applies it too.
 *
 * The value is cached for a few minutes and in localStorage, so a reload does
 * not need the network and an offline device keeps the last known event.
 */

export type EventKind = 'xp' | 'coins';

export type OwnerEvent = {
  kind: EventKind;
  multiplier: number;
  until: string;
};

const STORAGE_KEY = 'goyboy.event.v1';
const TTL_MS = 5 * 60 * 1000;

let current: OwnerEvent | null = null;
let fetchedAt = 0;

function parse(raw: unknown): OwnerEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<OwnerEvent>;
  if (data.kind !== 'xp' && data.kind !== 'coins') return null;
  const multiplier = Number(data.multiplier);
  if (!Number.isFinite(multiplier) || multiplier < 1 || multiplier > 10) return null;
  if (typeof data.until !== 'string') return null;
  const until = new Date(data.until).getTime();
  if (!Number.isFinite(until) || until <= Date.now()) return null;
  return { kind: data.kind, multiplier, until: data.until };
}

function load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { event?: unknown; at?: unknown };
    current = parse(parsed.event);
    fetchedAt = Number(parsed.at) || 0;
  } catch {
    /* unreadable cache: start without an event */
  }
}

load();

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ event: current, at: fetchedAt }));
  } catch {
    /* storage blocked: the in-memory value still works */
  }
}

/** The event that is running right now, or null. */
export function activeEvent(): OwnerEvent | null {
  if (!current) return null;
  return new Date(current.until).getTime() > Date.now() ? current : null;
}

/** XP gains read this; 1 when no XP event runs. */
export function xpMultiplier(): number {
  const event = activeEvent();
  return event?.kind === 'xp' ? event.multiplier : 1;
}

/** Casino payouts read this; 1 when no coin event runs. */
export function coinMultiplier(): number {
  const event = activeEvent();
  return event?.kind === 'coins' ? event.multiplier : 1;
}

/** Fetch once per page load / TTL. `force` is for the owner panel after a change. */
export async function refreshEvents(force = false): Promise<void> {
  if (!supabasePublic) return;
  if (!force && fetchedAt && Date.now() - fetchedAt < TTL_MS) return;
  try {
    const { data, error } = await supabasePublic.rpc('owner_event_get');
    if (error) return;
    current = parse(data);
    fetchedAt = Date.now();
    save();
  } catch {
    /* offline: keep the cached event */
  }
}

/** Remaining time in whole minutes, for labels. */
export function minutesLeft(event: OwnerEvent): number {
  return Math.max(0, Math.ceil((new Date(event.until).getTime() - Date.now()) / 60000));
}
