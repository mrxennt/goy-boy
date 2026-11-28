import { Link } from '../lib/router';
import { dailyGameFor, dateKey, prettyDate, shiftDay } from '../lib/daily';
import { currentStreak, levelOf, levelProgress, useAppState } from '../lib/store';
import { seasonPoints, seasonStart } from '../lib/leaderboard';

const DAY_LABEL: Record<number, string> = {
  0: 'So',
  1: 'Mo',
  2: 'Di',
  3: 'Mi',
  4: 'Do',
  5: 'Fr',
  6: 'Sa',
};

export function Season() {
  const state = useAppState();
  const today = dateKey();
  const streak = currentStreak(state);
  const progress = levelProgress(state.xp);
  const week = Array.from({ length: 7 }, (_, offset) => shiftDay(today, offset - 6));

  const weekPlayed = week.filter((day) => {
    const game = dailyGameFor(day);
    return state.daily.results[`${day}|${game.id}`] !== undefined;
  }).length;

  const start = seasonStart(today);
  const seasonEntries = Object.entries(state.daily.results).filter(([key]) => key.slice(0, 10) >= start);
  const playedDays = new Set(seasonEntries.map(([key]) => key.slice(0, 10))).size;
  const points = seasonPoints(playedDays, seasonEntries.reduce((sum, [, score]) => sum + score, 0));
  const todayGame = dailyGameFor(today);
  const todayScore = state.daily.results[`${today}|${todayGame.id}`];

  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">Saison</span>
        <h1>Deine Woche</h1>
        <p className="muted small">
          Jede gespielte Tages-Challenge bringt 50 Saisonpunkte plus dein Ergebnis – gewertet werden die letzten 30
          Tage. Mit Chat-Konto zählst du auch in der <Link to="/leaderboard">Klassen-Rangliste</Link>.
        </p>
      </header>

      <section className="season-hero panel">
        <div className="season-metric">
          <span>Saisonpunkte</span>
          <b>{points}</b>
        </div>
        <div className="season-metric">
          <span>Serie</span>
          <b>{streak} {streak === 1 ? 'Tag' : 'Tage'}</b>
        </div>
        <div className="season-metric">
          <span>Diese Woche</span>
          <b>{weekPlayed}/7</b>
        </div>
        <div className="season-metric">
          <span>Level</span>
          <b>{levelOf(state.xp)}</b>
          <small className="muted tiny">{progress.into}/{progress.goal} XP</small>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Tages-Challenges</h2>
          <span className="muted small">7 Tage, 7 Spiele</span>
        </div>
        <div className="season-days">
          {week.map((day) => {
            const game = dailyGameFor(day);
            const score = state.daily.results[`${day}|${game.id}`];
            const isToday = day === today;
            const date = new Date(`${day}T12:00:00`);
            return (
              <div key={day} className={`season-day ${isToday ? 'is-today' : ''} ${score !== undefined ? 'is-done' : ''}`}>
                <span className="season-day-label">
                  {DAY_LABEL[date.getDay()]} · {prettyDate(day)}
                </span>
                <span className="season-day-icon" aria-hidden>
                  {game.icon}
                </span>
                <b>{game.name}</b>
                {score !== undefined ? (
                  <span className="season-score">{score} Pkt.</span>
                ) : isToday ? (
                  <Link to={`/game/${game.id}?daily=1`} className="btn btn-primary btn-sm">
                    Jetzt spielen
                  </Link>
                ) : (
                  <span className="muted tiny">verpasst</span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel season-cta">
        <div>
          <h2>{todayScore !== undefined ? 'Heute schon gespielt' : 'Heute wartet noch eine Runde'}</h2>
          <p className="muted small">
            {todayGame.icon} {todayGame.name}
            {todayScore !== undefined ? ` · dein Ergebnis: ${todayScore}` : ' · die Challenge ist für alle gleich'}
          </p>
        </div>
        {todayScore !== undefined ? (
          <button type="button" className="btn btn-outline" disabled>
            Erledigt
          </button>
        ) : (
          <Link to={`/game/${todayGame.id}?daily=1`} className="btn btn-primary">
            Tages-Challenge starten
          </Link>
        )}
      </section>
    </div>
  );
}
