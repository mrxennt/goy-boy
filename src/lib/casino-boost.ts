import { supabasePublic } from './supabase';

/**
 * The owner can raise the casino payout for everyone. The value lives in Supabase
 * (`game_settings.casino_boost`) and is read once per page load; payouts read it
 * through `casinoBoost()`, so no game has to know about it.
 */

let multiplier = 1;

export function casinoBoost(): number {
  return multiplier;
}

export async function refreshCasinoBoost(): Promise<number> {
  if (!supabasePublic) return multiplier;
  try {
    const { data, error } = await supabasePublic.rpc('casino_boost');
    const value = Number(data);
    if (!error && Number.isFinite(value) && value >= 1 && value <= 10) multiplier = value;
  } catch {
    /* offline: keep the last known value */
  }
  return multiplier;
}
