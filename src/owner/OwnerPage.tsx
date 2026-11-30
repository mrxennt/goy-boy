import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { friendlyError } from '../chat/types';
import { ACHIEVEMENTS, applyOwnerChange, levelOf, useAppState } from '../lib/store';
import { GAMES } from '../data/games';
import { Link } from '../lib/router';
import { sfx } from '../lib/sound';
import { refreshCasinoBoost } from '../lib/casino-boost';
import { formatNumber } from '../lib/utils';
import '../chat/chat.css';
import './owner.css';

/**
 * The owner panel: the account in `app_admins` hands out coins and XP, writes a
 * record, unlocks achievements, resets a save, and rigs the casino payout.
 * Nothing is decided here — every action is a Supabase RPC that checks the
 * admin list itself (see `20261130000100_owner_panel.sql`).
 */

type OwnerPlayer = {
  user_id: string;
  username: string;
  display_name: string | null;
  coins: number;
  xp: number;
  achievements: number;
  saved_at: string | null;
};

function dateLabel(iso: string | null): string {
  if (!iso) return 'kein Spielstand';
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

function nameOf(player: OwnerPlayer): string {
  return (player.display_name ?? '').trim() || player.username;
}

function missingSchema(message: string): boolean {
  const raw = message.toLowerCase();
  return raw.includes('could not find') || raw.includes('schema cache') || raw.includes('does not exist');
}

export function OwnerPage() {
  if (!supabaseConfigured || !supabase) {
    return (
      <div className="page chat-page">
        <div className="panel chat-setup">
          <h1>Owner</h1>
          <p className="muted">Supabase ist in diesem Build nicht konfiguriert.</p>
        </div>
      </div>
    );
  }
  return <OwnerApp client={supabase} />;
}

function OwnerApp({ client }: { client: SupabaseClient }) {
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [me, setMe] = useState<string | null>(null);
  const [players, setPlayers] = useState<OwnerPlayer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [coinsInput, setCoinsInput] = useState('500');
  const [xpInput, setXpInput] = useState('250');
  const [gameId, setGameId] = useState(GAMES[0]?.id ?? 'snake');
  const [scoreInput, setScoreInput] = useState('1000');
  const [boost, setBoost] = useState(1);
  const [boostInput, setBoostInput] = useState('2');
  const state = useAppState();

  const load = useCallback(async () => {
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData.session;
    setMe(session?.user.id ?? null);
    if (!session) {
      setAllowed(false);
      setReady(true);
      return;
    }

    const { data: isAdmin, error: adminError } = await client.rpc('is_admin_user');
    if (adminError) {
      setError(friendlyError(adminError.message));
      setReady(true);
      return;
    }
    if (!isAdmin) {
      setAllowed(false);
      setReady(true);
      return;
    }

    const { data, error: listError } = await client.rpc('admin_player_overview');
    if (listError) setError(friendlyError(listError.message));
    else setPlayers((data ?? []) as OwnerPlayer[]);

    const { data: currentBoost, error: boostError } = await client.rpc('casino_boost');
    if (!boostError) setBoost(Number(currentBoost) || 1);

    setAllowed(true);
    setReady(true);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(
    () => players.find((player) => player.user_id === selectedId) ?? null,
    [players, selectedId],
  );

  /* Start on the owner's own account: the usual case is "give me coins". */
  useEffect(() => {
    if (!selectedId && me && players.some((player) => player.user_id === me)) setSelectedId(me);
  }, [me, players, selectedId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return players;
    return players.filter(
      (player) =>
        player.username.toLowerCase().includes(needle) ||
        (player.display_name ?? '').toLowerCase().includes(needle),
    );
  }, [players, query]);

  type RpcResult = { error: { message: string } | null; data?: unknown };

  const run = useCallback(
    async (label: string, call: () => PromiseLike<RpcResult>, apply?: (data: unknown) => void) => {
      setBusy(true);
      setError(null);
      setNote(null);
      try {
        const { error: failure, data } = await call();
        if (failure) {
          setError(friendlyError(failure.message));
          sfx.error();
          return;
        }
        apply?.(data);
        sfx.point();
        setNote(label);
        await load();
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  if (!ready) {
    return (
      <div className="page chat-page">
        <p className="muted">Lade Owner-Panel…</p>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="page chat-page">
        <div className="panel chat-setup">
          <span className="eyebrow">Owner</span>
          <h1>Kein Zugriff</h1>
          <p className="muted">
            Dieses Panel gehört nur dem Owner-Konto <b>oskar</b>. Melde dich mit diesem Konto an.
          </p>
          <Link to="/chat" className="btn btn-outline">
            Zum Chat
          </Link>
        </div>
      </div>
    );
  }

  const grantCoins = (delta: number) => {
    if (!selected || !Number.isFinite(delta) || delta === 0) return;
    void run(
      `${delta > 0 ? '+' : ''}${formatNumber(delta)} Coins für @${selected.username}`,
      () => client.rpc('admin_grant_rewards', { p_user: selected.user_id, p_coins: Math.round(delta), p_xp: 0 }),
      (data) => {
        const coins = Number((data as { coins?: number } | null)?.coins);
        if (selected.user_id === me && Number.isFinite(coins)) applyOwnerChange({ coins });
      },
    );
  };

  const grantXp = () => {
    const value = Math.round(Number(xpInput));
    if (!selected || !Number.isFinite(value) || value <= 0) {
      setError('XP müssen eine positive Zahl sein.');
      return;
    }
    void run(
      `+${formatNumber(value)} XP für @${selected.username}`,
      () => client.rpc('admin_grant_rewards', { p_user: selected.user_id, p_coins: 0, p_xp: value }),
      (data) => {
        const xp = Number((data as { xp?: number } | null)?.xp);
        if (selected.user_id === me && Number.isFinite(xp)) applyOwnerChange({ xp });
      },
    );
  };

  const setBest = (score: number) => {
    if (!selected) return;
    const value = Math.max(0, Math.min(1_000_000, Math.round(score)));
    void run(
      value > 0
        ? `${GAMES.find((game) => game.id === gameId)?.name ?? gameId}: ${formatNumber(value)} Punkte für @${selected.username}`
        : `Rekord von @${selected.username} in ${GAMES.find((game) => game.id === gameId)?.name ?? gameId} gelöscht`,
      () => client.rpc('admin_set_game_best', { p_user: selected.user_id, p_game: gameId, p_best: value }),
      () => {
        if (selected.user_id === me) applyOwnerChange({ best: { gameId, score: value } });
      },
    );
  };

  const setAchievements = (unlock: boolean) => {
    if (!selected) return;
    const ids = unlock ? ACHIEVEMENTS.map((achievement) => achievement.id) : [];
    void run(
      unlock
        ? `Alle ${ACHIEVEMENTS.length} Erfolge für @${selected.username} freigeschaltet`
        : `Erfolge von @${selected.username} zurückgesetzt`,
      () => client.rpc('admin_set_achievements', { p_user: selected.user_id, p_ids: ids }),
      () => {
        if (selected.user_id === me) applyOwnerChange({ achievements: ids });
      },
    );
  };

  const resetSave = () => {
    if (!selected) return;
    if (!window.confirm(`Spielstand von @${selected.username} komplett zurücksetzen? Coins, XP, Rekorde und Erfolge gehen verloren.`)) return;
    void run(`Spielstand von @${selected.username} zurückgesetzt`, () =>
      client.rpc('admin_reset_player_save', { p_user: selected.user_id }),
    );
  };

  const applyBoost = () => {
    const value = Math.max(1, Math.min(10, Number(boostInput) || 1));
    void run(`Casino-Auszahlung auf ×${value} gesetzt`, () => client.rpc('admin_set_casino_boost', { p_multiplier: value }), () => {
      setBoost(value);
      void refreshCasinoBoost();
    });
  };

  return (
    <div className="page chat-page admin-page owner-page">
      <header className="chat-head">
        <div>
          <span className="eyebrow">Owner</span>
          <h1>Owner-Panel</h1>
        </div>
        <div className="owner-head-side">
          <p className="muted small">
            Deine Kasse: <b>{formatNumber(state.coins)} Coins</b> · Level {levelOf(state.xp)} ({formatNumber(state.xp)} XP)
          </p>
          <Link to="/admin" className="btn btn-outline btn-sm">
            Moderation
          </Link>
        </div>
      </header>

      {error ? (
        <p className="chat-error" role="alert">
          {error}
          {missingSchema(error) ? (
            <span className="owner-hint">
              {' '}
              Die SQL-Datei <code>supabase/migrations/20261130000100_owner_panel.sql</code> ist noch nicht im
              Supabase-Projekt eingespielt.
            </span>
          ) : null}
        </p>
      ) : null}
      {note ? <p className="owner-note">{note}</p> : null}

      <section className="panel owner-boost">
        <div>
          <h2>Spiele manipulieren</h2>
          <p className="muted small">
            Auszahlungs-Faktor für alle Casino-Spiele. Gilt für jedes Gerät ab dem nächsten Laden.
          </p>
        </div>
        <div className="admin-row">
          <span className={`owner-boost-badge ${boost > 1 ? 'is-on' : ''}`}>aktuell ×{boost}</span>
          <select value={boostInput} onChange={(event) => setBoostInput(event.target.value)} aria-label="Auszahlungs-Faktor">
            {['1', '1.5', '2', '3', '5', '10'].map((value) => (
              <option key={value} value={value}>
                ×{value}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={applyBoost}>
            Anwenden
          </button>
        </div>
      </section>

      <div className="owner-columns">
        <section className="panel">
          <header className="panel-head">
            <h2>Konten</h2>
            <input
              className="owner-search"
              type="search"
              value={query}
              placeholder="Name suchen…"
              aria-label="Konto suchen"
              onChange={(event) => setQuery(event.target.value)}
            />
          </header>
          <div className="admin-scroll">
            <table className="admin-table owner-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Coins</th>
                  <th>XP</th>
                  <th>Erfolge</th>
                  <th>Spielstand</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((player) => (
                  <tr key={player.user_id} className={player.user_id === selectedId ? 'is-selected' : ''}>
                    <td>
                      <b>@{player.username}</b>
                      {player.user_id === me ? <span className="admin-badge is-admin">du</span> : null}
                    </td>
                    <td>{formatNumber(player.coins)}</td>
                    <td>{formatNumber(player.xp)}</td>
                    <td>{player.achievements}</td>
                    <td className="muted">{dateLabel(player.saved_at)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          setSelectedId(player.user_id);
                          setError(null);
                          setNote(null);
                        }}
                      >
                        {player.user_id === selectedId ? 'Ausgewählt' : 'Bearbeiten'}
                      </button>
                    </td>
                  </tr>
                ))}
                {!filtered.length ? (
                  <tr>
                    <td colSpan={6} className="muted small">
                      Kein Konto gefunden.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel owner-detail">
          {!selected ? (
            <p className="muted small">Wähle links ein Konto aus.</p>
          ) : (
            <>
              <header className="panel-head">
                <h2>@{selected.username}</h2>
                <span className="muted tiny">
                  {formatNumber(selected.coins)} Coins · {formatNumber(selected.xp)} XP · {selected.achievements}/
                  {ACHIEVEMENTS.length} Erfolge
                </span>
              </header>

              <div className="admin-actions-form">
                <section className="admin-action-group">
                  <h3>Coins geben</h3>
                  <div className="admin-row">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={coinsInput}
                      aria-label="Coins"
                      onChange={(event) => setCoinsInput(event.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => grantCoins(Number(coinsInput))}
                    >
                      Gutschreiben
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      onClick={() => grantCoins(-Math.abs(Number(coinsInput) || 0))}
                    >
                      Abziehen
                    </button>
                  </div>
                  <div className="admin-row">
                    {[500, 1000, 5000].map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => grantCoins(amount)}
                      >
                        +{formatNumber(amount)}
                      </button>
                    ))}
                  </div>
                  <p className="muted tiny">
                    Negative Beträge ziehen ab. Ein Minus kommt auf dem Gerät der Person an, weil der neuere
                    Kontostand gewinnt.
                  </p>
                </section>

                <section className="admin-action-group">
                  <h3>XP geben</h3>
                  <div className="admin-row">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={xpInput}
                      aria-label="XP"
                      onChange={(event) => setXpInput(event.target.value)}
                    />
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={grantXp}>
                      Gutschreiben
                    </button>
                    {[100, 500, 2500].map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => {
                          setXpInput(String(amount));
                          void run(
                            `+${formatNumber(amount)} XP für @${selected.username}`,
                            () => client.rpc('admin_grant_rewards', { p_user: selected.user_id, p_coins: 0, p_xp: amount }),
                            (data) => {
                              const xp = Number((data as { xp?: number } | null)?.xp);
                              if (selected.user_id === me && Number.isFinite(xp)) applyOwnerChange({ xp });
                            },
                          );
                        }}
                      >
                        +{formatNumber(amount)}
                      </button>
                    ))}
                  </div>
                  <p className="muted tiny">
                    XP werden nur addiert – ein Gerät behält seinen höheren Wert. Zum Senken den Spielstand
                    zurücksetzen.
                  </p>
                </section>

                <section className="admin-action-group">
                  <h3>Rekord setzen</h3>
                  <div className="admin-row">
                    <select value={gameId} onChange={(event) => setGameId(event.target.value)} aria-label="Spiel">
                      {GAMES.map((game) => (
                        <option key={game.id} value={game.id}>
                          {game.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={scoreInput}
                      aria-label="Punkte"
                      onChange={(event) => setScoreInput(event.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => setBest(Number(scoreInput) || 0)}
                    >
                      Setzen
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setBest(0)}>
                      Löschen
                    </button>
                  </div>
                  <p className="muted tiny">
                    Schreibt Rekord und Rangliste. Maximal 1.000.000 Punkte. Der lokale Bestwert auf einem Gerät
                    kann höher bleiben.
                  </p>
                </section>

                <section className="admin-action-group">
                  <h3>Erfolge</h3>
                  <div className="admin-row">
                    <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setAchievements(true)}>
                      Alle freischalten
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setAchievements(false)}>
                      Zurücksetzen
                    </button>
                  </div>
                </section>

                <section className="admin-action-group is-danger">
                  <h3>Spielstand</h3>
                  <div className="admin-row">
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={resetSave}>
                      Komplett zurücksetzen
                    </button>
                  </div>
                  <p className="muted tiny">
                    Coins auf 500, XP, Rekorde, Erfolge und Ranglisten-Einträge weg – auch auf dem Gerät der Person.
                  </p>
                </section>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
