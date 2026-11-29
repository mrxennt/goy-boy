import { useEffect, useState } from 'react';
import { GAMES } from '../data/games';
import { dailyGameFor, dateKey, prettyDate } from '../lib/daily';
import { fetchDailyBoard, fetchPlayingNow, fetchSeasonBoard, type PlayingNow, type SeasonEntry } from '../lib/leaderboard';
import type { Board } from '../lib/leaderboard';
import { formatNumber } from '../lib/utils';

const REFRESH_MS = 30000;

/** A projector view: one screen, big type, refreshes itself every 30 seconds. */
export function Beamer() {
  const today = dateKey();
  const dailyGame = dailyGameFor(today);
  const [daily, setDaily] = useState<Board>({ entries: [], loading: true, error: null });
  const [season, setSeason] = useState<SeasonEntry[]>([]);
  const [playing, setPlaying] = useState<PlayingNow[]>([]);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      const [board, seasonBoard, now] = await Promise.all([
        fetchDailyBoard(today),
        fetchSeasonBoard(),
        fetchPlayingNow(),
      ]);
      if (!alive) return;
      setDaily(board);
      setSeason(seasonBoard.entries.slice(0, 5));
      setPlaying(now);
    };

    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [today]);

  return (
    <div className="beamer">
      <header className="beamer-head">
        <div>
          <p className="beamer-kicker">
            Tages-Challenge · {prettyDate(today)} · {dailyGame.icon} {dailyGame.name}
          </p>
          <h1>GOY BOY</h1>
        </div>
        <p className="beamer-playing">
          {playing.length
            ? `${playing.length} ${playing.length === 1 ? 'spielt' : 'spielen'} gerade`
            : 'Gerade spielt niemand'}
        </p>
      </header>

      <div className="beamer-grid">
        <section className="beamer-panel">
          <h2>Heute</h2>
          {daily.error ? <p className="beamer-note">{daily.error}</p> : null}
          {!daily.error && !daily.entries.length ? <p className="beamer-note">Noch kein Ergebnis heute.</p> : null}
          <ol className="beamer-list">
            {daily.entries.map((entry, index) => (
              <li key={entry.userId}>
                <span className="beamer-rank">{index + 1}</span>
                <span className="beamer-name">{entry.name}</span>
                <span className="beamer-score">{formatNumber(entry.score)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="beamer-panel">
          <h2>Saison · 30 Tage</h2>
          {!season.length ? <p className="beamer-note">Noch keine Saisonpunkte.</p> : null}
          <ol className="beamer-list">
            {season.map((entry, index) => (
              <li key={entry.userId}>
                <span className="beamer-rank">{index + 1}</span>
                <span className="beamer-name">{entry.name}</span>
                <span className="beamer-score">{formatNumber(entry.score)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <footer className="beamer-foot">
        <span>
          {playing.length
            ? playing
                .slice(0, 6)
                .map((person) => `${person.name} · ${GAMES.find((g) => g.id === person.gameId)?.name ?? person.gameId}`)
                .join('   ·   ')
            : 'Tages-Challenge jetzt spielen'}
        </span>
        <span className="beamer-refresh">aktualisiert sich alle 30 s</span>
      </footer>
    </div>
  );
}
