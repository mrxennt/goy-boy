import { Link } from '../lib/router';
import { formatNumber } from '../lib/utils';
import { useAppState } from '../lib/store';
import { getCasinoGame } from '../lib/casino';
import { CASINO_VIEWS } from './games';

export function CasinoGamePage({ id }: { id: string }) {
  const game = getCasinoGame(id);
  const { coins } = useAppState();
  const GameView = game ? CASINO_VIEWS[game.id] : undefined;

  if (!game || !GameView) {
    return (
      <div className="page casino-page">
        <div className="empty-state">
          <span className="empty-icon" aria-hidden>
            🎰
          </span>
          <h2>Spiel nicht gefunden</h2>
          <p className="muted">Dieses Casinospiel gibt es nicht. Die Lobby hat zwölf andere.</p>
          <Link to="/casino" className="btn btn-primary">
            Zur Casino-Lobby
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page casino-page casino-game-page">
      <div className="casino-game-top">
        <Link to="/casino" className="btn btn-ghost btn-sm">
          ← Casino
        </Link>
        <span className="casino-balance" aria-label={`${coins} Coins in der Kasse`}>
          🪙 {formatNumber(coins)}
        </span>
      </div>

      <header className="casino-game-head">
        <span
          className="casino-game-icon"
          aria-hidden
          style={{ ['--from' as string]: game.from, ['--to' as string]: game.to }}
        >
          {game.icon}
        </span>
        <div>
          <span className={`casino-card-kind ${game.kind === 'duell' ? 'is-duell' : ''}`}>
            {game.kind === 'duell' ? '⚔️ Duell · zwei Spieler, ein Gerät' : 'Solo · gegen das Haus'}
          </span>
          <h1>{game.name}</h1>
          <p className="muted">{game.desc}</p>
        </div>
      </header>

      <GameView />

      <p className="casino-disclaimer">
        Nur Spielgeld. Keine echten Einsätze, keine Käufe, keine Auszahlungen. Coins und Fortschritt bleiben in deinem
        Profil.
      </p>
    </div>
  );
}
