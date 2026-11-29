import { useEffect, useState } from 'react';
import { getGame } from '../data/games';
import { fetchDuel, type Duel } from '../lib/duels';
import { Link } from '../lib/router';
import { formatNumber } from '../lib/utils';

export function DuelPage({ id }: { id: string }) {
  const [duel, setDuel] = useState<Duel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void fetchDuel(id).then((result) => {
      if (!alive) return;
      setDuel(result.duel);
      setError(result.error);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="page">
        <p className="muted small lb-hint">Lade Duell …</p>
      </div>
    );
  }

  if (error || !duel) {
    return (
      <div className="page">
        <div className="empty-state">
          <span className="empty-icon" aria-hidden>
            ⚔️
          </span>
          <h2>Duell nicht gefunden</h2>
          <p className="muted">{error ?? 'Dieser Link führt zu keinem Duell mehr.'}</p>
          <Link to="/leaderboard" className="btn btn-primary">
            Zur Rangliste
          </Link>
        </div>
      </div>
    );
  }

  const game = getGame(duel.gameId);
  const answered = duel.opponentScore !== null;
  const won = answered && duel.opponentScore! > duel.challengerScore;

  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">Duell</span>
        <h1>
          {duel.challenger} gegen {duel.opponent ?? 'dich'}
        </h1>
        <p className="muted small">
          {game ? `${game.icon} ${game.name}` : duel.gameId} · ein Lauf, ein Vergleich. Kein Termin nötig.
        </p>
      </header>

      <section className="panel duel-card">
        <div className="duel-side">
          <span className="duel-name">{duel.challenger}</span>
          <b className="duel-score">{formatNumber(duel.challengerScore)}</b>
          <small className="muted tiny">Vorgabe</small>
        </div>
        <span className="duel-vs" aria-hidden>
          vs
        </span>
        <div className="duel-side">
          <span className="duel-name">{duel.opponent ?? 'noch offen'}</span>
          <b className="duel-score">{answered ? formatNumber(duel.opponentScore!) : '—'}</b>
          <small className="muted tiny">{answered ? (won ? 'gewinnt' : 'knapp dahinter') : 'wartet auf einen Lauf'}</small>
        </div>
      </section>

      <div className="duel-actions">
        {game ? (
          <Link to={`/game/${game.id}?duel=${duel.id}`} className="btn btn-primary btn-lg">
            {answered ? 'Nochmal antreten' : 'Annehmen & spielen'}
          </Link>
        ) : null}
        <Link to="/leaderboard" className="btn btn-ghost">
          Zur Rangliste
        </Link>
      </div>

      <p className="muted tiny lb-footnote">
        Das Ergebnis zählt für dein Konto und braucht eine Anmeldung im Chat. Ohne Konto kannst du trotzdem spielen –
        der Vergleich bleibt dann nur auf deinem Gerät.
      </p>
    </div>
  );
}
