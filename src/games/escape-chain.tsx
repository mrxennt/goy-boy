import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

type Puzzle = { prompt: string; hint: string; accept: string[] };

const PUZZLES: Puzzle[] = [
  {
    prompt: 'Die Tür zeigt: 3 · 8 · 15 · 24 · ? — welche Zahl öffnet das Schloss?',
    hint: 'Die Abstände wachsen: +5, +7, +9 …',
    accept: ['35'],
  },
  {
    prompt: 'Am Käfig hängt ein Zettel: 20 Köpfe, 56 Beine. Hasen haben vier Beine, Hühner zwei. Wie viele Hasen sind drin?',
    hint: 'Wenn alle Hühner wären: 40 Beine. Jeder Hase bringt zwei Beine mehr.',
    accept: ['8'],
  },
  {
    prompt: 'Drei Kisten: A sagt „B lügt", B sagt „C lügt", C sagt „A und B lügen". Genau eine Aussage ist wahr. Welche Kiste?',
    hint: 'Prüfe jede Kiste als einzige Wahrheit durch.',
    accept: ['b', 'kiste b', 'kisteb'],
  },
  {
    prompt: 'Was hat Zähne, aber keinen Mund, und läuft durch die Haare?',
    hint: 'Es liegt in fast jedem Badezimmer.',
    accept: ['kamm', 'der kamm'],
  },
];

const START_SECONDS = 360;

export default function EscapeChain({ session, game }: GameProps) {
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(START_SECONDS);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hintUsed, setHintUsed] = useState(false);
  const [solved, setSolved] = useState(0);
  const timer = useRef<number | null>(null);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const leftRef = useRef(left);
  leftRef.current = left;
  const solvedRef = useRef(solved);
  solvedRef.current = solved;

  const stop = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => stop(), []);

  useEffect(() => {
    stop();
    setIndex(0);
    setEntry('');
    setError(null);
    setHintUsed(false);
    setSolved(0);
    setLeft(START_SECONDS);
    if (session.status !== 'playing') return;
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          stop();
          const score = solvedRef.current * 120;
          finishRef.current(score, `${solvedRef.current} von ${PUZZLES.length} Rätseln – die Zeit ist abgelaufen.`);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return stop;
  }, [session.status, session.run]);

  const puzzle = PUZZLES[index];

  const submit = () => {
    if (!puzzle) return;
    const clean = entry.trim().toLowerCase();
    if (!clean) return;
    if (!puzzle.accept.includes(clean)) {
      setError('Falsch. Nochmal denken — oder einen Hinweis nehmen.');
      sfx.error();
      return;
    }
    sfx.win();
    setError(null);
    setEntry('');
    setHintUsed(false);
    const nextSolved = solvedRef.current + 1;
    setSolved(nextSolved);
    if (index + 1 >= PUZZLES.length) {
      stop();
      const score = nextSolved * 120 + leftRef.current;
      window.setTimeout(() => finishRef.current(score, `Alle ${PUZZLES.length} Rätsel geknackt – ${Math.floor(leftRef.current / 60)}:${String(leftRef.current % 60).padStart(2, '0')} übrig.`), 600);
      return;
    }
    setIndex((value) => value + 1);
  };

  const useHint = () => {
    if (hintUsed) return;
    setHintUsed(true);
    setLeft((value) => Math.max(1, value - 30));
    sfx.pick();
  };

  const minutes = Math.floor(left / 60);
  const seconds = String(left % 60).padStart(2, '0');

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Rätsel <b>{index + 1}</b>/{PUZZLES.length}</span>
          <span className="gstatus warn">⏱ {minutes}:{seconds}</span>
        </>
      }
    >
      <div className="ng-escape">
        <div className="ng-escape-locks">
          {PUZZLES.map((_, lockIndex) => (
            <span key={lockIndex} className={`ng-lock ${lockIndex < solved ? 'is-open' : ''} ${lockIndex === index ? 'is-current' : ''}`}>
              {lockIndex < solved ? '🔓' : '🔒'}
            </span>
          ))}
        </div>

        <div className="ng-escape-card">
          <p className="ng-message">{puzzle.prompt}</p>
          <div className="ng-row">
            <input
              className="ng-input"
              value={entry}
              placeholder="Antwort …"
              onChange={(event) => setEntry(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              autoFocus
            />
            <button type="button" className="btn btn-primary" onClick={submit} disabled={!entry.trim()}>
              Öffnen
            </button>
          </div>
          <div className="ng-row">
            <button type="button" className="btn btn-ghost btn-sm" onClick={useHint} disabled={hintUsed}>
              💡 Hinweis (-30 s)
            </button>
            {hintUsed ? <span className="muted small">{puzzle.hint}</span> : null}
          </div>
          {error ? <p className="chat-error">{error}</p> : null}
        </div>
        <p className="game-hint">Jedes gelöste Rätsel bringt 120 Punkte. Übrige Zeit zählt am Ende dazu.</p>
      </div>
    </GameStage>
  );
}
