import { useEffect, useMemo, useState } from 'react';
import { GAMES } from '../data/games';
import { dailyGameFor, dateKey, prettyDate } from '../lib/daily';
import {
  fetchDailyBoard,
  fetchGameBoard,
  fetchPlayingNow,
  fetchSeasonBoard,
  type Board,
  type PlayingNow,
  type SeasonEntry,
} from '../lib/leaderboard';
import { formatNumber, pad } from '../lib/utils';

const REFRESH_MS = 30000;
const ROTATE_MS = 15000;
/** Three boards the highlight rotates through after "Heute" and "Saison". */
const HIGHLIGHT_GAMES = ['tetris', 'snake', '2048'] as const;

type Highlight = { key: string; title: string; note: string; board: Board };

function countdownToMidnight(now: number): string {
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  const total = Math.max(0, Math.floor((end.getTime() - now) / 1000));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

function clockOf(now: number): string {
  const date = new Date(now);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const STYLE = `
@keyframes beamer-ticker {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}
.beamer-ticker {
  overflow: hidden;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.beamer-ticker-track {
  display: inline-flex;
  gap: 48px;
  padding-left: 100%;
  animation: beamer-ticker 38s linear infinite;
}
.beamer-dots {
  display: flex;
  gap: 8px;
  margin-top: auto;
  padding-top: 10px;
}
.beamer-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  transition: background 200ms ease, width 200ms ease;
}
.beamer-dot.is-active {
  width: 26px;
  background: #a78bfa;
}
.beamer-clock {
  text-align: right;
  display: grid;
  gap: 2px;
}
.beamer-clock b {
  font-size: clamp(22px, 2.4vw, 38px);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.beamer-clock small {
  font-size: clamp(11px, 1.1vw, 15px);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}
.beamer-countdown {
  color: #d9f99d;
  font-variant-numeric: tabular-nums;
}
`;

/** A projector view: one screen, big type, refreshes itself every 30 seconds. */
export function Beamer() {
  const today = dateKey();
  const dailyGame = dailyGameFor(today);
  const [now, setNow] = useState(() => Date.now());
  const [daily, setDaily] = useState<Board>({ entries: [], loading: true, error: null });
  const [season, setSeason] = useState<SeasonEntry[]>([]);
  const [gameBoards, setGameBoards] = useState<Record<string, Board>>({});
  const [playing, setPlaying] = useState<PlayingNow[]>([]);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      const [board, seasonBoard, nowPlaying, ...boards] = await Promise.all([
        fetchDailyBoard(today),
        fetchSeasonBoard(),
        fetchPlayingNow(),
        ...HIGHLIGHT_GAMES.map((id) => fetchGameBoard(id)),
      ]);
      if (!alive) return;
      setDaily(board);
      setSeason(seasonBoard.entries.slice(0, 5));
      setPlaying(nowPlaying);
      setGameBoards(Object.fromEntries(HIGHLIGHT_GAMES.map((id, index) => [id, boards[index]])));
    };

    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [today]);

  const highlights = useMemo<Highlight[]>(() => {
    const list: Highlight[] = [
      { key: 'today', title: 'Heute', note: `Tages-Challenge · ${prettyDate(today)}`, board: daily },
      {
        key: 'season',
        title: 'Saison · 30 Tage',
        note: '50 Punkte pro Tag plus Tagespunkte',
        board: {
          entries: season.map((entry) => ({ ...entry, meta: `${entry.days} Tage` })),
          loading: false,
          error: null,
        },
      },
    ];
    for (const id of HIGHLIGHT_GAMES) {
      const meta = GAMES.find((game) => game.id === id);
      list.push({
        key: id,
        title: meta ? `${meta.icon} ${meta.name}` : id,
        note: 'Allzeit-Bestwert der Klasse',
        board: gameBoards[id] ?? { entries: [], loading: true, error: null },
      });
    }
    return list;
  }, [daily, season, gameBoards, today]);

  useEffect(() => {
    const timer = window.setInterval(() => setHighlight((index) => (index + 1) % highlights.length), ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [highlights.length]);

  const current = highlights[highlight % highlights.length];
  const tickerItems = playing.length
    ? playing.slice(0, 6).map((person) => `${person.name} spielt ${GAMES.find((game) => game.id === person.gameId)?.name ?? person.gameId}`)
    : daily.entries.length
      ? daily.entries.slice(0, 5).map((entry, index) => `${index + 1}. ${entry.name} · ${formatNumber(entry.score)} Punkte`)
      : ['Tages-Challenge jetzt spielen – gleicher Seed für alle'];

  return (
    <div className="beamer">
      <style>{STYLE}</style>

      <header className="beamer-head">
        <div>
          <p className="beamer-kicker">
            Tages-Challenge · {prettyDate(today)} · {dailyGame.icon} {dailyGame.name}
          </p>
          <h1>GOY BOY</h1>
        </div>
        <div className="beamer-clock">
          <b>{clockOf(now)}</b>
          <small>
            Neue Challenge in <span className="beamer-countdown">{countdownToMidnight(now)}</span>
          </small>
          <small style={{ textTransform: 'none', letterSpacing: 0 }}>
            {playing.length
              ? `${playing.length} ${playing.length === 1 ? 'spielt' : 'spielen'} gerade`
              : 'Gerade spielt niemand'}
          </small>
        </div>
      </header>

      <div className="beamer-grid">
        <section className="beamer-panel" aria-live="polite">
          <h2>{current.title}</h2>
          <p className="beamer-kicker" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 'clamp(11px, 1.1vw, 15px)' }}>
            {current.note}
          </p>
          {current.board.error ? <p className="beamer-note">{current.board.error}</p> : null}
          {!current.board.error && !current.board.loading && !current.board.entries.length ? (
            <p className="beamer-note">Noch kein Ergebnis.</p>
          ) : null}
          <ol className="beamer-list">
            {current.board.entries.slice(0, 6).map((entry, index) => (
              <li key={entry.userId}>
                <span className="beamer-rank">{index + 1}</span>
                <span className="beamer-name">{entry.name}</span>
                <span className="beamer-score">{formatNumber(entry.score)}</span>
              </li>
            ))}
          </ol>
          <div className="beamer-dots" aria-hidden>
            {highlights.map((item, index) => (
              <span key={item.key} className={`beamer-dot ${index === highlight % highlights.length ? 'is-active' : ''}`} />
            ))}
          </div>
        </section>

        <section className="beamer-panel">
          <h2>Jetzt im Spiel</h2>
          {!playing.length ? <p className="beamer-note">Die Arena ist gerade leer.</p> : null}
          <ol className="beamer-list" style={{ fontSize: 'clamp(15px, 1.7vw, 24px)' }}>
            {playing.slice(0, 8).map((person) => (
              <li key={`${person.name}-${person.gameId}`}>
                <span className="beamer-rank">▶</span>
                <span className="beamer-name">{person.name}</span>
                <span className="beamer-score" style={{ fontSize: '0.62em', color: 'var(--muted)' }}>
                  {GAMES.find((game) => game.id === person.gameId)?.name ?? person.gameId}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <footer className="beamer-foot">
        <div className="beamer-ticker">
          <div className="beamer-ticker-track">
            {[...tickerItems, ...tickerItems].map((item, index) => (
              <span key={`${item}-${index}`}>{item}</span>
            ))}
          </div>
        </div>
        <span className="beamer-refresh">aktualisiert sich alle 30 s</span>
      </footer>
    </div>
  );
}
