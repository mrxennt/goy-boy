import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { GAMES, getGame, sortGames, type GameMeta } from '../data/games';
import { gameLoaders } from '../games/loaders';
import { useGame } from '../lib/hooks';
import { Link, navigate, useRoute } from '../lib/router';
import { dateKey, prettyDate } from '../lib/daily';
import { clearRun, hasRun, markResume, subscribeRuns } from '../lib/runs';
import { levelOf, useAppState } from '../lib/store';
import { FavoriteButton } from '../components/FavoriteButton';
import { GameCard } from '../components/GameCard';
import { formatDuration, formatNumber } from '../lib/utils';
import { sfx } from '../lib/sound';
import { acceptDuel, createDuel, duelLink, fetchDuel } from '../lib/duels';
import { currentUserId, rankForScore, setPlaying, type Placement } from '../lib/leaderboard';
import { shareResult } from '../lib/share';

export function Player({ id }: { id: string }) {
  const game = getGame(id);
  if (!game) {
    return (
      <div className="page">
        <div className="empty-state">
          <span className="empty-icon" aria-hidden>
            🕳️
          </span>
          <h2>Spiel nicht gefunden</h2>
          <p className="muted">Dieses Spiel existiert nicht (mehr). Die Bibliothek hat andere.</p>
          <Link to="/games" className="btn btn-primary">
            Zur Bibliothek
          </Link>
        </div>
      </div>
    );
  }
  return <GameView key={game.id} game={game} />;
}

function GameView({ game }: { game: GameMeta }) {
  const route = useRoute();
  const isDaily = route.query.get('daily') !== null;
  const session = useGame(game.id, isDaily ? dateKey() : null);
  const state = useAppState();
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [savedRun, setSavedRun] = useState(() => !isDaily && session.status === 'idle' && hasRun(game.id));
  const duelId = route.query.get('duel');
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [duelNotice, setDuelNotice] = useState<string | null>(null);
  const [duelResult, setDuelResult] = useState<{ me: number; rival: string; rivalScore: number } | null>(null);
  const [duelBusy, setDuelBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const finishedScore = session.result?.score ?? session.score;
  const isOver = session.status === 'over';

  useEffect(() => subscribeRuns(() => setSavedRun(false)), []);

  const resumeRun = () => {
    sfx.pick();
    markResume(game.id);
    setSavedRun(false);
    session.start();
  };

  const discardRun = () => {
    sfx.click();
    clearRun(game.id);
    setSavedRun(false);
  };

  const GameComponent = useMemo(() => lazy(gameLoaders[game.id]), [game.id]);

  /* "Playing now" for the class: a heartbeat while a round runs. */
  useEffect(() => {
    if (session.status !== 'playing') {
      setPlaying(null);
      return;
    }
    setPlaying(game.id);
    const timer = window.setInterval(() => setPlaying(game.id), 90000);
    return () => {
      window.clearInterval(timer);
      setPlaying(null);
    };
  }, [session.status, game.id]);

  /* Where the finished run lands on the board of the day / the game. */
  useEffect(() => {
    if (!isOver || !game.score || finishedScore <= 0) {
      setPlacement(null);
      return;
    }
    let alive = true;
    void rankForScore(game.id, finishedScore, isDaily ? dateKey() : null).then((next) => {
      if (alive) setPlacement(next);
    });
    return () => {
      alive = false;
    };
  }, [isOver, game.id, game.score, finishedScore, isDaily]);

  /* A duel link opened before the round claims the result when it ends. */
  useEffect(() => {
    if (!duelId || !isOver || finishedScore <= 0) return;
    let alive = true;
    void (async () => {
      const me = await currentUserId();
      const outcome = await acceptDuel(duelId, finishedScore, me);
      if (!alive) return;
      if (outcome === 'signed-out') {
        setDuelNotice('Für das Duell-Ergebnis musst du im Chat angemeldet sein – der Lauf selbst zählt trotzdem lokal.');
        return;
      }
      if (outcome === 'own') {
        setDuelNotice('Das ist dein eigenes Duell – teile den Link mit jemandem aus der Klasse.');
        return;
      }
      if (outcome === 'taken') {
        setDuelNotice('Dieses Duell hat schon jemand angenommen.');
        return;
      }
      if (outcome === 'error') {
        setDuelNotice('Das Duell-Ergebnis konnte nicht gespeichert werden.');
        return;
      }
      const { duel } = await fetchDuel(duelId);
      if (alive && duel) setDuelResult({ me: finishedScore, rival: duel.challenger, rivalScore: duel.challengerScore });
    })();
    return () => {
      alive = false;
    };
  }, [duelId, isOver, finishedScore]);

  const shareDuel = async () => {
    if (!game.score || finishedScore <= 0) return;
    setDuelBusy(true);
    const id = await createDuel(game.id, finishedScore);
    setDuelBusy(false);
    if (!id) {
      setDuelNotice('Ein Duell braucht ein Chat-Konto. Melde dich im Chat an und spiele den Lauf erneut.');
      return;
    }
    const link = duelLink(id);
    try {
      await navigator.clipboard.writeText(link);
      setDuelNotice(`Duell-Link kopiert: ${link}`);
    } catch {
      setDuelNotice(`Duell-Link: ${link}`);
    }
  };

  const shareRun = async () => {
    if (!game.score || finishedScore <= 0) return;
    setShareBusy(true);
    setShareNotice(null);
    const outcome = await shareResult({
      gameName: game.name,
      icon: game.icon,
      score: finishedScore,
      best: Math.max(state.records[game.id]?.best ?? 0, finishedScore),
      isRecord: Boolean(session.result?.isRecord),
      level: levelOf(state.xp),
      playerName: state.profile.name,
    });
    setShareBusy(false);
    setShareNotice(
      outcome === 'shared'
        ? 'Ergebnis geteilt.'
        : outcome === 'downloaded'
          ? 'Bild gespeichert – du findest es im Downloads-Ordner.'
          : outcome === 'copied'
            ? 'Ergebnis als Text in die Zwischenablage kopiert.'
            : 'Teilen war nicht möglich – der Lauf zählt trotzdem.',
    );
  };

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && fullscreen) setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const toggleFullscreen = async () => {
    sfx.click();
    try {
      if (!document.fullscreenElement) {
        await stageRef.current?.requestFullscreen();
        setFullscreen(true);
      } else {
        await document.exitFullscreen();
        setFullscreen(false);
      }
    } catch {
      setFullscreen(false);
    }
  };

  const similar = useMemo(() => {
    const sameCategory = GAMES.filter((g) => g.id !== game.id && g.category === game.category);
    const fill = sortGames(
      GAMES.filter((g) => g.id !== game.id && g.category !== game.category),
      'popular',
    );
    return [...sameCategory, ...fill].slice(0, 5);
  }, [game.id, game.category]);

  const record = state.records[game.id];

  return (
    <div className="page player-page">
      <div className="player-top">
        <div className="player-top-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/games')}>
            ← Zurück
          </button>
          <span className={`badge-cat cat-${game.category.toLowerCase()}`}>{game.category}</span>
        </div>
        <div className="player-top-right">
          <FavoriteButton gameId={game.id} label />
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void toggleFullscreen()}>
            {fullscreen ? '⤢ Vollbild verlassen' : '⤢ Vollbild'}
          </button>
        </div>
      </div>

      <header className="player-head">
        <h1>
          <span aria-hidden>{game.icon}</span> {game.name}
        </h1>
        <p className="muted">{game.desc}</p>
      </header>

      {isDaily ? (
        <div className="daily-banner">
          <span aria-hidden>📅</span>
          <b>Tages-Challenge {prettyDate(dateKey())}</b>
          <span className="muted small">Fester Seed – gleiche Runde für alle. Dein Ergebnis zählt für die Serie.</span>
        </div>
      ) : null}

      {savedRun ? (
        <div className="resume-banner">
          <span aria-hidden>💾</span>
          <b>Gespeicherte Runde gefunden</b>
          <span className="muted small">Du kannst genau da weitermachen, wo du aufgehört hast.</span>
          <div className="resume-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={resumeRun}>
              ▶ Fortsetzen
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={discardRun}>
              Verwerfen
            </button>
          </div>
        </div>
      ) : null}

      <div className={`player-stage ${fullscreen ? 'is-fullscreen' : ''}`} ref={stageRef}>
        <Suspense
          fallback={
            <div className="stage-loading">
              <span className="spinner" aria-hidden />
              <p>Spiel wird geladen…</p>
            </div>
          }
        >
          <GameComponent session={session} game={game} />
        </Suspense>
      </div>

      {isOver && game.score && finishedScore > 0 ? (
        <div className="result-bar">
          <div className="result-stat">
            <span>{isDaily ? 'Heute' : 'Dieses Spiel'}</span>
            <b>
              {placement
                ? `Platz ${placement.rank} von ${placement.total}`
                : 'Platzierung wird geladen …'}
            </b>
            {placement?.ahead !== null && placement?.ahead !== undefined ? (
              <small className="muted tiny">{placement.ahead} Punkte bis zur nächsten Person</small>
            ) : null}
          </div>
          <div className="result-actions">
            <Link to="/leaderboard" className="btn btn-ghost btn-sm">
              Rangliste
            </Link>
            <button type="button" className="btn btn-outline btn-sm" disabled={shareBusy} onClick={() => void shareRun()}>
              {shareBusy ? '…' : '📸 Teilen'}
            </button>
            <button type="button" className="btn btn-outline btn-sm" disabled={duelBusy} onClick={() => void shareDuel()}>
              ⚔️ Duell teilen
            </button>
          </div>
        </div>
      ) : null}

      {duelResult ? (
        <div className="duel-banner">
          <span aria-hidden>⚔️</span>
          <b>
            Duell gegen {duelResult.rival}: du {formatNumber(duelResult.me)} – {formatNumber(duelResult.rivalScore)}
          </b>
          <span className="muted small">
            {duelResult.me > duelResult.rivalScore ? 'Gewonnen – die Vorgabe ist geschlagen.' : 'Vorgabe noch nicht geschlagen.'}
          </span>
        </div>
      ) : null}
      {duelNotice ? <p className="muted small duel-notice">{duelNotice}</p> : null}
      {shareNotice ? <p className="muted small duel-notice">{shareNotice}</p> : null}

      <div className="player-info">
        <section className="panel player-about">
          <h2>Über das Spiel</h2>
          <p>{game.long}</p>
          <div className="meta-grid">
            <div>
              <span>Kategorie</span>
              <b>{game.category}</b>
            </div>
            <div>
              <span>Modus</span>
              <b>{game.multiplayer ? '2 Spieler lokal' : 'Solo'}</b>
            </div>
            <div>
              <span>Steuerung</span>
              <b>{game.controls}</b>
            </div>
            <div>
              <span>Bestwert</span>
              <b>{record?.best ? formatNumber(record.best) : '—'}</b>
            </div>
            <div>
              <span>Runden</span>
              <b>{record?.plays ?? 0}</b>
            </div>
            <div>
              <span>Spielzeit</span>
              <b>{formatDuration(record?.ms ?? 0)}</b>
            </div>
          </div>
        </section>

        <aside className="panel player-tips">
          <h2>Steuerung</h2>
          <p className="controls-line">{game.controls}</p>
          <ul className="tip-list">
            <li>Pause und Neustart findest du direkt über dem Spielfeld.</li>
            <li>Dein Rekord wird automatisch gespeichert.</li>
            <li>Vollbild nutzt den ganzen Bildschirm – ESC führt zurück.</li>
          </ul>
        </aside>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Ähnliche Spiele</h2>
          <Link to={`/games?cat=${encodeURIComponent(game.category)}`} className="section-more">
            Mehr in {game.category} →
          </Link>
        </div>
        <div className="game-grid">
          {similar.map((item, index) => (
            <GameCard key={item.id} game={item} index={index} />
          ))}
        </div>
      </section>
    </div>
  );
}
