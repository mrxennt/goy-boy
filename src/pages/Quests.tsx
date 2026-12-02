import { Link } from '../lib/router';
import { dateKey, prettyDate } from '../lib/daily';
import { useAppState } from '../lib/store';
import {
  claimQuest,
  isClaimed,
  questProgress,
  questSummary,
  questsFor,
  type Quest,
} from '../lib/quests';
import { formatNumber } from '../lib/utils';
import './quests.css';

function bar(progress: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(100, Math.round((progress / goal) * 100));
}

function QuestRow({ quest, compact }: { quest: Quest; compact?: boolean }) {
  const state = useAppState();
  const progress = Math.min(quest.goal, questProgress(state, quest));
  const claimed = isClaimed(state, quest.id);
  const done = progress >= quest.goal;
  const pct = bar(progress, quest.goal);

  const claim = () => {
    claimQuest(quest.id);
  };

  return (
    <article className={`quest-card ${compact ? 'is-compact' : ''} ${claimed ? 'is-claimed' : ''} ${done && !claimed ? 'is-done' : ''}`}>
      <span className="quest-icon" aria-hidden>
        {quest.icon}
      </span>
      <div className="quest-body">
        <div className="quest-top">
          <b>{quest.title}</b>
          <span className="quest-reward">
            🪙 {formatNumber(quest.coins)} · {quest.xp} XP
          </span>
        </div>
        <small className="muted">{quest.desc}</small>
        <div className="quest-progress">
          <div className="quest-bar">
            <span style={{ width: `${claimed ? 100 : pct}%` }} />
          </div>
          <span className="quest-count">
            {claimed ? 'Erledigt' : `${progress} / ${quest.goal}`}
          </span>
        </div>
      </div>
      {claimed ? (
        <span className="quest-state">✓</span>
      ) : (
        <button type="button" className="btn btn-sm btn-primary" onClick={claim} disabled={!done}>
          {done ? 'Abholen' : 'Offen'}
        </button>
      )}
    </article>
  );
}

/** Compact strip for the home page: three quests, one click to claim. */
export function QuestStrip() {
  const state = useAppState();
  const { quests, claimable } = questSummary(state, dateKey());
  if (!quests.length) return null;
  return (
    <section className="quest-strip" aria-label="Tagesquests">
      <div className="quest-strip-head">
        <div>
          <p className="quest-kicker">Tagesquests · {prettyDate(dateKey())}</p>
          <h2>Drei kleine Ziele</h2>
        </div>
        <div className="quest-strip-side">
          {claimable > 0 ? <span className="quest-badge">{claimable} bereit</span> : null}
          <Link to="/quests" className="section-more">
            Alle Quests →
          </Link>
        </div>
      </div>
      <div className="quest-strip-list">
        {quests.map((quest) => (
          <QuestRow key={quest.id} quest={quest} compact />
        ))}
      </div>
    </section>
  );
}

export function Quests() {
  const state = useAppState();
  const today = dateKey();
  const { claimed, claimable, done } = questSummary(state, today);

  return (
    <div className="page quests-page">
      <header className="page-head">
        <span className="eyebrow">Quests</span>
        <h1>Heutige Quests</h1>
        <p className="page-sub">
          Drei Ziele pro Tag, für alle gleich. Erledige sie und hol dir Coins und XP ab – um Mitternacht gibt es neue.
        </p>
        <p className="muted small">
          {done} von {questsFor(today).length} erledigt · {claimed} abgeholt
          {claimable > 0 ? ` · ${claimable} wartet auf dich` : ''}
        </p>
      </header>

      <div className="quest-list">
        {questsFor(today).map((quest) => (
          <QuestRow key={quest.id} quest={quest} />
        ))}
      </div>

      <section className="panel quest-tips">
        <h2>Wie die Quests zählen</h2>
        <ul className="tip-list">
          <li>Runden zählen, sobald du ein Spiel startest – Neustarts innerhalb einer Session nicht.</li>
          <li>Rekorde zählen nur, wenn du deinen eigenen Bestwert wirklich überbietest.</li>
          <li>Casino-Runden zählen pro gesetztem Einsatz, Gewinne in Coins inklusive Multiplikator.</li>
          <li>Die Tages-Challenge zählt, sobald heute ein Ergebnis für sie gespeichert ist.</li>
        </ul>
      </section>

      <div className="quest-actions">
        <Link to="/" className="btn btn-outline btn-sm">
          ← Zur Startseite
        </Link>
        <Link to="/shop" className="btn btn-primary btn-sm">
          Coins im Shop ausgeben
        </Link>
      </div>
    </div>
  );
}
