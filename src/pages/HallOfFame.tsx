import { useEffect, useState } from 'react';
import { fetchHallOfFame, seasonPoints, type FameSeason } from '../lib/leaderboard';
import { Link } from '../lib/router';
import { formatNumber } from '../lib/utils';

export function HallOfFame() {
  const [seasons, setSeasons] = useState<FameSeason[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void fetchHallOfFame().then((result) => {
      if (!alive) return;
      setSeasons(result.seasons);
      setError(result.error);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">Archiv</span>
        <h1>Hall of Fame</h1>
        <p className="muted small">
          Abgelaufene Monate bleiben stehen: die besten drei je Monat, gerechnet wie in der Saison –{' '}
          {seasonPoints(1, 0)} Punkte pro gespielter Challenge plus dein Ergebnis.
        </p>
      </header>

      {loading ? <p className="muted small lb-hint">Lade Archiv …</p> : null}
      {error ? <p className="muted small lb-hint">{error}</p> : null}
      {!loading && !error && !seasons.length ? (
        <p className="muted small lb-hint">
          Der erste Monat ist noch nicht vorbei. Sobald er endet, steht hier seine Top 3.
        </p>
      ) : null}

      <div className="fame-grid">
        {seasons.map((season) => (
          <section key={season.key} className="panel fame-card">
            <div className="section-head">
              <div>
                <h2>{season.label}</h2>
                <p className="muted tiny">{season.entries.length} Platzierte</p>
              </div>
            </div>
            <ol className="lb-list">
              {season.entries.map((entry, index) => (
                <li key={`${season.key}-${entry.name}`} className="lb-row">
                  <span className="lb-rank">{['🥇', '🥈', '🥉'][index] ?? index + 1}</span>
                  <span className="lb-name">
                    {entry.name}
                    <small className="lb-meta">
                      {entry.days} {entry.days === 1 ? 'Tag' : 'Tage'}
                    </small>
                  </span>
                  <span className="lb-score">{formatNumber(entry.points)}</span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      <p className="muted tiny lb-footnote">
        <Link to="/leaderboard">Zur laufenden Rangliste</Link> · <Link to="/season">Deine Saison</Link>
      </p>
    </div>
  );
}
