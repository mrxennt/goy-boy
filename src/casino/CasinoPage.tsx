import { Link } from '../lib/router';
import { formatNumber } from '../lib/utils';
import { dateKey } from '../lib/daily';
import { useAppState, claimDailyCoins, claimBailout } from '../lib/store';
import { BAILOUT_COINS, CASINO_GAMES, DAILY_COINS, MIN_BET } from '../lib/casino';

export function CasinoPage() {
  const state = useAppState();
  const today = dateKey();
  const bonusReady = state.casino.lastBonus !== today;
  const bailoutReady = state.coins < MIN_BET && state.casino.lastBailout !== today;
  const streakNet = state.casino.won - state.casino.wagered;

  return (
    <div className="page casino-page">
      <section className="casino-hero">
        <div className="casino-hero-copy">
          <span className="eyebrow">GOY Casino · reines Spielgeld</span>
          <h1>
            Jackpot <span>Casino</span>
          </h1>
          <p className="casino-lead">
            Zwölf Spiele mit einer eigenen Coins-Kasse – Roulette, Blackjack, Slots, Poker und zwei Duelle für zwei
            Spieler an einem Gerät. Coins sind Spielgeld: nichts kaufen, nichts auszahlen.
          </p>
          <div className="casino-hero-actions">
            <Link to={`/casino/${CASINO_GAMES[0].id}`} className="btn btn-primary btn-lg">
              ▶ Erste Runde
            </Link>
            <Link to="/games" className="btn btn-outline btn-lg">
              Zur Spielebibliothek
            </Link>
          </div>
        </div>

        <aside className="casino-wallet" aria-label="Coins-Kasse">
          <span className="casino-wallet-label">Deine Coins</span>
          <b className="casino-wallet-value">🪙 {formatNumber(state.coins)}</b>
          <div className="casino-wallet-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => claimDailyCoins()} disabled={!bonusReady}>
              {bonusReady ? `+${DAILY_COINS} Tagesbonus` : 'Bonus heute geholt'}
            </button>
            {state.coins < MIN_BET ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => claimBailout()} disabled={!bailoutReady}>
                {bailoutReady ? `+${BAILOUT_COINS} Notgroschen` : 'Notgroschen heute weg'}
              </button>
            ) : null}
          </div>
          <p className="muted tiny">
            Die Kasse liegt in deinem Profil und wird mit deinem Chat-Konto synchronisiert. Startguthaben: 500 Coins.
          </p>
        </aside>
      </section>

      <section className="casino-stat-row" aria-label="Casino-Statistik">
        <div>
          <b>{formatNumber(state.casino.rounds)}</b>
          <span>Runden</span>
        </div>
        <div>
          <b>{formatNumber(state.casino.wagered)}</b>
          <span>Eingesetzt</span>
        </div>
        <div>
          <b>{formatNumber(state.casino.won)}</b>
          <span>Gewonnen</span>
        </div>
        <div>
          <b className={streakNet >= 0 ? 'is-plus' : 'is-minus'}>
            {streakNet >= 0 ? '+' : '−'}
            {formatNumber(Math.abs(streakNet))}
          </b>
          <span>Bilanz</span>
        </div>
      </section>

      <section className="casino-games" aria-label="Casinospiele">
        <div className="casino-section-head">
          <h2>Alle Casinospiele</h2>
          <span className="muted small">Einsatz ab {MIN_BET} Coins · 12 Spiele</span>
        </div>
        <div className="casino-grid">
          {CASINO_GAMES.map((game) => (
            <Link
              key={game.id}
              to={`/casino/${game.id}`}
              className="casino-card"
              style={{ ['--from' as string]: game.from, ['--to' as string]: game.to }}
            >
              <span className="casino-card-art" aria-hidden>
                {game.icon}
              </span>
              <span className="casino-card-body">
                <span className={`casino-card-kind ${game.kind === 'duell' ? 'is-duell' : ''}`}>
                  {game.kind === 'duell' ? '⚔️ 2 Spieler' : 'Solo'}
                </span>
                <b>{game.name}</b>
                <small>{game.desc}</small>
              </span>
              <span className="casino-card-play" aria-hidden>
                ▶
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="casino-info-grid">
        <div className="panel">
          <h2>So funktioniert die Kasse</h2>
          <ul className="casino-info-list">
            <li>Jedes Spiel zieht den Einsatz von deiner Coins-Kasse ab und schreibt Gewinne direkt zurück.</li>
            <li>Alles wird lokal gespeichert und – wenn du im Chat angemeldet bist – mit deinem Konto abgeglichen.</li>
            <li>Einmal pro Tag gibt es {DAILY_COINS} Coins Bonus. Wer bei null steht, bekommt zusätzlich einen Notgroschen.</li>
            <li>Bei den Duellen sind beide Spieler am selben Gerät dran: Gerät weitergeben, Karte ziehen, gewinnen.</li>
          </ul>
        </div>
        <div className="panel casino-fairness">
          <h2>Faires Spielgeld</h2>
          <p>
            Die Spiele haben einen kleinen Hausvorteil, damit die Kasse nicht unendlich wächst – genau wie im echten
            Casino. Aber hier gibt es kein echtes Geld: keine Einsätze, keine Käufe, keine Auszahlungen und keine
            Werbung. Nur ein Spiel.
          </p>
          <p className="muted tiny">
            Wenn dein Guthaben leer ist, warte auf den Tagesbonus oder nimm den Notgroschen – niemand bleibt hängen.
          </p>
        </div>
      </section>
    </div>
  );
}
