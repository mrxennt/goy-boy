import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const CATEGORIES = ['Stadt', 'Land', 'Fluss', 'Tier', 'Essen'];
const LETTERS = 'ABCDEFGHKLMNOPRSTWZ';
const SECONDS = 45;
const MAX_PLAYERS = 5;

type Phase = 'setup' | 'fill' | 'score' | 'over';

const emptyAnswers = () => CATEGORIES.map(() => '');

export default function StadtLandFluss({ session, game }: GameProps) {
  const [players, setPlayers] = useState(3);
  const [phase, setPhase] = useState<Phase>('setup');
  const [letter, setLetter] = useState('S');
  const [round, setRound] = useState(1);
  const [activePlayer, setActivePlayer] = useState(0);
  const [answers, setAnswers] = useState<string[][]>(Array.from({ length: MAX_PLAYERS }, emptyAnswers));
  const [scores, setScores] = useState<number[]>(Array.from({ length: MAX_PLAYERS }, () => 0));
  const [left, setLeft] = useState(SECONDS);
  const [entry, setEntry] = useState<string[]>(emptyAnswers());
  const timer = useRef<number | null>(null);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const activeRef = useRef(activePlayer);
  activeRef.current = activePlayer;
  const playersRef = useRef(players);
  playersRef.current = players;
  const roundRef = useRef(round);
  roundRef.current = round;
  const scoresRef = useRef(scores);
  scoresRef.current = scores;

  const stop = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => () => stop(), []);

  const beginRound = () => {
    stop();
    setLetter(LETTERS[Math.floor(Math.random() * LETTERS.length)]);
    setAnswers(Array.from({ length: MAX_PLAYERS }, emptyAnswers));
    setEntry(emptyAnswers());
    setActivePlayer(0);
    setPhase('fill');
    setLeft(SECONDS);
    sfx.start();
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          finishTurn();
          return 0;
        }
        return value - 1;
      });
    }, 1000);
  };

  const finishTurn = () => {
    stop();
    const current = activeRef.current;
    const nextAnswers = answersRef.current.map((row) => row.slice());
    nextAnswers[current] = entryRef.current;
    setAnswers(nextAnswers);

    const nextPlayer = current + 1;
    if (nextPlayer < playersRef.current) {
      setActivePlayer(nextPlayer);
      setEntry(emptyAnswers());
      setLeft(SECONDS);
      return;
    }

    const rows = nextAnswers.slice(0, playersRef.current);
    const roundScores = rows.map(() => 0);
    for (let category = 0; category < CATEGORIES.length; category += 1) {
      const values = rows.map((row) => (row[category] ?? '').trim().toLowerCase());
      values.forEach((value, playerIndex) => {
        if (!value) return;
        const duplicates = values.filter((other) => other === value).length;
        roundScores[playerIndex] += duplicates > 1 ? 5 : 10;
      });
    }
    const totals = scoresRef.current.map((value, index) => value + (roundScores[index] ?? 0));
    scoresRef.current = totals;
    setScores(totals);
    setPhase('score');
    sfx.point();
  };

  const nextRound = () => {
    const totals = scoresRef.current;
    if (roundRef.current >= 3) {
      setPhase('over');
      let best = 0;
      totals.forEach((value, index) => {
        if (value > totals[best]) best = index;
      });
      const label = `Spieler ${best + 1} gewinnt mit ${totals[best]} Punkten`;
      window.setTimeout(() => finishRef.current(totals[best], label), 500);
      return;
    }
    setRound(roundRef.current + 1);
    beginRound();
  };

  const minutes = Math.floor(left / 60);
  const seconds = String(left % 60).padStart(2, '0');

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Buchstabe <b>{phase === 'fill' ? letter : '–'}</b></span>
          <span className="gstatus">Runde <b>{round}</b>/3</span>
          {phase === 'fill' ? <span className="gstatus warn">{minutes}:{seconds}</span> : null}
        </>
      }
    >
      <div className="ng-slf">
        {phase === 'setup' ? (
          <div className="ng-panel">
            <h3>Wie viele spielen mit?</h3>
            <div className="ng-row">
              <button type="button" className="btn btn-ghost" onClick={() => setPlayers((value) => Math.max(2, value - 1))}>
                −
              </button>
              <b className="ng-count">{players}</b>
              <button type="button" className="btn btn-ghost" onClick={() => setPlayers((value) => Math.min(MAX_PLAYERS, value + 1))}>
                +
              </button>
            </div>
            <p className="muted small">
              Drei Runden, drei Buchstaben. Jeder füllt die fünf Felder in 45 Sekunden, dann wandert das Gerät weiter.
            </p>
            <button type="button" className="btn btn-primary" onClick={beginRound}>
              Runde 1 starten
            </button>
          </div>
        ) : null}

        {phase === 'fill' ? (
          <div className="ng-panel">
            <p className="ng-message">
              Spieler {activePlayer + 1} · Buchstabe <b>{letter}</b>
            </p>
            <div className="ng-slf-fields">
              {CATEGORIES.map((category, index) => (
                <label key={category} className="ng-slf-field">
                  <span>{category}</span>
                  <input
                    className="ng-input"
                    value={entry[index]}
                    placeholder={`${category} mit ${letter}`}
                    onChange={(event) =>
                      setEntry((previous) => previous.map((value, i) => (i === index ? event.target.value : value)))
                    }
                  />
                </label>
              ))}
            </div>
            <div className="ng-row">
              <button type="button" className="btn btn-primary" onClick={finishTurn}>
                Fertig, weitergeben
              </button>
              <span className="muted small">Tipp: gleiche Antworten zählen nur halb.</span>
            </div>
          </div>
        ) : null}

        {phase === 'score' || phase === 'over' ? (
          <div className="ng-panel">
            <p className="ng-message">
              Runde {round} — Buchstabe <b>{letter}</b>
            </p>
            <div className="ng-table">
              <div className="ng-table-row ng-table-head">
                <span>Kategorie</span>
                {Array.from({ length: players }, (_, index) => (
                  <span key={index}>P{index + 1}</span>
                ))}
              </div>
              {CATEGORIES.map((category, categoryIndex) => (
                <div key={category} className="ng-table-row">
                  <span>{category}</span>
                  {Array.from({ length: players }, (_, playerIndex) => (
                    <span key={playerIndex} className="ng-cell">
                      {(answers[playerIndex]?.[categoryIndex] ?? '') || '–'}
                    </span>
                  ))}
                </div>
              ))}
              <div className="ng-table-row ng-table-total">
                <span>Gesamt</span>
                {Array.from({ length: players }, (_, index) => (
                  <span key={index}>{scores[index]}</span>
                ))}
              </div>
            </div>
            {phase === 'score' ? (
              <button type="button" className="btn btn-primary" onClick={nextRound}>
                {round < 3 ? 'Nächste Runde' : 'Auswerten'}
              </button>
            ) : (
              <p className="muted small">Spiel beendet — Neustart über den Button oben.</p>
            )}
          </div>
        ) : null}
      </div>
    </GameStage>
  );
}
