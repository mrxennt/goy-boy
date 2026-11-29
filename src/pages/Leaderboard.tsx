import { useEffect, useState } from 'react';
import { GAMES, getGame } from '../data/games';
import { dailyGameFor, dateKey, prettyDate } from '../lib/daily';
import {
  EMPTY_BOARD,
  fetchDailyBoard,
  fetchGameBoard,
  fetchPlayingNow,
  fetchSeasonBoard,
  seasonPoints,
  watchSession,
  type Board,
  type PlayingNow,
  type SeasonEntry,
} from '../lib/leaderboard';
import { Link } from '../lib/router';
import { formatNumber } from '../lib/utils';

function BoardList({ board, me, detail }: { board: Board; me: string | null; detail?: boolean }) {
  if (board.loading) return <p className="muted small lb-hint">Lade Ergebnisse …</p>;
  if (board.error) return <p className="muted small lb-hint">{board.error}</p>;
  if (!board.entries.length) {
    return <p className="muted small lb-hint">Noch keine Ergebnisse – sei die erste Person auf dieser Liste.</p>;
  }
  return (
    <ol className="lb-list">
      {board.entries.map((entry, index) => (
        <li key={entry.userId} className={`lb-row ${entry.userId === me ? 'is-me' : ''}`}>
          <span className="lb-rank">{index + 1}</span>
          <span className="lb-name">
            {entry.name}
            {entry.userId === me ? <em className="lb-you">du</em> : null}
            {detail && entry.meta ? <small className="lb-meta">{entry.meta}</small> : null}
          </span>
          <span className="lb-score">{formatNumber(entry.score)}</span>
        </li>
      ))}
    </ol>
  );
}

export function Leaderboard() {
  const today = dateKey();
  const dailyGame = dailyGameFor(today);
  const [gameId, setGameId] = useState(dailyGame.id);
  const [gameBoard, setGameBoard] = useState<Board>({ ...EMPTY_BOARD, loading: true });
  const [dailyBoard, setDailyBoard] = useState<Board>({ ...EMPTY_BOARD, loading: true });
  const [season, setSeason] = useState<{ entries: SeasonEntry[]; error: string | null; loading: boolean }>({
    entries: [],
    error: null,
    loading: true,
  });
  const [me, setMe] = useState<string | null>(null);
  const [playing, setPlaying] = useState<PlayingNow[]>([]);

  useEffect(() => watchSession(setMe), []);

  /* "Who is playing right now" – a four minute window, refreshed lazily. */
  useEffect(() => {
    let alive = true;
    const load = () => {
      void fetchPlayingNow().then((people) => {
        if (alive) setPlaying(people);
      });
    };
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setGameBoard((current) => ({ ...current, loading: true, error: null }));
    void fetchGameBoard(gameId).then((board) => {
      if (alive) setGameBoard(board);
    });
    return () => {
      alive = false;
    };
  }, [gameId]);

  useEffect(() => {
    let alive = true;
    void fetchDailyBoard(today).then((board) => {
      if (alive) setDailyBoard(board);
    });
    void fetchSeasonBoard().then((result) => {
      if (alive) setSeason({ entries: result.entries, error: result.error, loading: false });
    });
    return () => {
      alive = false;
    };
  }, [today]);

  const selectedGame = getGame(gameId);

  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">Bestenliste</span>
        <h1>Klassen-Rangliste</h1>
        <p className="muted small">
          Nur Nickname und Punktzahl – keine Chats, keine Verläufe. Gespeichert wird, wenn ein Rekord fällt oder eine
          Tages-Challenge abgeschlossen wird; anonyme Runden bleiben auf dem Gerät.
        </p>
      </header>

      {playing.length ? (
        <p className="lb-playing">
          <span className="lb-live" aria-hidden />
          {playing.map((person) => `${person.name} (${GAMES.find((game) => game.id === person.gameId)?.name ?? person.gameId})`).join(' · ')}
        </p>
      ) : null}

      <div className="lb-links">
        <Link to="/hall-of-fame" className="btn btn-ghost btn-sm">
          🏆 Hall of Fame
        </Link>
        <Link to="/beamer" className="btn btn-ghost btn-sm">
          📺 Beamer-Ansicht
        </Link>
      </div>

      <section className="section panel lb-panel">
        <div className="section-head lb-head">
          <div>
            <h2>Top 10 · Spiel</h2>
            <p className="muted tiny">Der beste Lauf pro Person.</p>
          </div>
          <select
            className="lb-select"
            aria-label="Spiel für die Rangliste wählen"
            value={gameId}
            onChange={(event) => setGameId(event.target.value)}
          >
            {GAMES.map((game) => (
              <option key={game.id} value={game.id}>
                {game.icon} {game.name}
              </option>
            ))}
          </select>
        </div>
        <BoardList board={gameBoard} me={me} />
        {selectedGame ? (
          <Link to={`/game/${selectedGame.id}`} className="btn btn-ghost btn-sm lb-play">
            {selectedGame.icon} {selectedGame.name} spielen
          </Link>
        ) : null}
      </section>

      <div className="lb-grid">
        <section className="panel lb-panel">
          <div className="section-head lb-head">
            <div>
              <h2>Tages-Challenge</h2>
              <p className="muted tiny">
                {dailyGame.icon} {dailyGame.name} · {prettyDate(today)}
              </p>
            </div>
            <Link to={`/game/${dailyGame.id}?daily=1`} className="btn btn-primary btn-sm">
              Spielen
            </Link>
          </div>
          <BoardList board={dailyBoard} me={me} />
        </section>

        <section className="panel lb-panel">
          <div className="section-head lb-head">
            <div>
              <h2>Saison</h2>
              <p className="muted tiny">Letzte 30 Tage · 50 pro Challenge + Ergebnis</p>
            </div>
            <Link to="/season" className="btn btn-ghost btn-sm">
              Deine Woche
            </Link>
          </div>
          {season.loading ? (
            <p className="muted small lb-hint">Lade Ergebnisse …</p>
          ) : season.error ? (
            <p className="muted small lb-hint">{season.error}</p>
          ) : season.entries.length ? (
            <ol className="lb-list">
              {season.entries.map((entry, index) => (
                <li key={entry.userId} className={`lb-row ${entry.userId === me ? 'is-me' : ''}`}>
                  <span className="lb-rank">{index + 1}</span>
                  <span className="lb-name">
                    {entry.name}
                    {entry.userId === me ? <em className="lb-you">du</em> : null}
                    <small className="lb-meta">
                      {entry.days} {entry.days === 1 ? 'Tag' : 'Tage'}
                    </small>
                  </span>
                  <span className="lb-score">{formatNumber(entry.score)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted small lb-hint">
              Noch keine Saisonpunkte. Sobald jemand eine Tages-Challenge mit Konto spielt, füllt sich die Tabelle.
            </p>
          )}
        </section>
      </div>

      <p className="muted tiny lb-footnote">
        {me ? (
          <>
            Deine Rekorde erscheinen automatisch, und dein Fortschritt folgt dem Chat-Konto auf jedes Gerät. Punkte werden
            nur mit Konto gespeichert (maximal ein Wert pro Spiel bzw. Tag).{' '}
          </>
        ) : (
          <>
            Du bist nicht angemeldet – die Listen siehst du trotzdem, deine eigenen Punkte werden aber nicht gespeichert.{' '}
            <Link to="/chat">Im Chat anmelden</Link> und mit demselben Gerät weiterspielen.{' '}
          </>
        )}
        Saisonpunkte: {seasonPoints(1, 0)} pro gespielter Challenge plus dein Ergebnis.
      </p>
    </div>
  );
}
