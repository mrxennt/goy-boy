import { supabase, supabasePublic } from './supabase';

/**
 * Duels: "beat my score in this game" as a link. No schedule, no lobby – the
 * challenger plays, shares the link, and the second person's round claims it.
 */

export type Duel = {
  id: string;
  gameId: string;
  challenger: string;
  challengerScore: number;
  opponent: string | null;
  opponentScore: number | null;
  createdAt: string;
};

type DuelRow = {
  id: string;
  game_id: string;
  challenger: string;
  challenger_score: number;
  opponent: string | null;
  opponent_score: number | null;
  created_at: string;
};

export function duelLink(id: string): string {
  return `${window.location.origin}${window.location.pathname}#/duell/${id}`;
}

export async function createDuel(gameId: string, score: number): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('create_duel', { p_game: gameId, p_score: Math.round(score) });
  if (error) return null;
  return typeof data === 'string' ? data : null;
}

export async function fetchDuel(id: string): Promise<{ duel: Duel | null; error: string | null }> {
  if (!supabasePublic) return { duel: null, error: 'Duelle brauchen die Chat-Verbindung.' };
  const { data, error } = await supabasePublic.rpc('get_duel', { p_duel: id });
  if (error) return { duel: null, error: 'Duell konnte nicht geladen werden.' };
  const row = ((data ?? []) as DuelRow[])[0];
  if (!row) return { duel: null, error: null };
  return {
    error: null,
    duel: {
      id: row.id,
      gameId: row.game_id,
      challenger: row.challenger,
      challengerScore: row.challenger_score,
      opponent: row.opponent,
      opponentScore: row.opponent_score,
      createdAt: row.created_at,
    },
  };
}

export type DuelSubmit = 'ok' | 'taken' | 'own' | 'signed-out' | 'error';

export async function acceptDuel(id: string, score: number, userId: string | null): Promise<DuelSubmit> {
  if (!supabase) return 'error';
  if (!userId) return 'signed-out';
  const { error } = await supabase.rpc('accept_duel', { p_duel: id, p_score: Math.round(score) });
  if (!error) return 'ok';
  const message = (error.message ?? '').toLowerCase();
  if (message.includes('duel_taken')) return 'taken';
  if (message.includes('own_duel')) return 'own';
  if (message.includes('not_authenticated') || message.includes('jwt') || error.code === '42501') return 'signed-out';
  return 'error';
}
