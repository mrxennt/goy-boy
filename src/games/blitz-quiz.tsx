import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

type Question = { q: string; options: string[]; correct: number };

const QUESTIONS: Question[] = [
  { q: 'Wie viele Bundesländer hat Deutschland?', options: ['14', '16', '18', '21'], correct: 1 },
  { q: 'Welcher Planet ist der Sonne am nächsten?', options: ['Venus', 'Mars', 'Merkur', 'Erde'], correct: 2 },
  { q: 'Wie viele Minuten hat eine Stunde?', options: ['60', '90', '100', '50'], correct: 0 },
  { q: 'Welches Tier ist das größte lebende Landtier?', options: ['Giraffe', 'Elefant', 'Nashorn', 'Flusspferd'], correct: 1 },
  { q: 'Was ergibt 7 × 8?', options: ['54', '56', '58', '64'], correct: 1 },
  { q: 'Welche Farbe entsteht aus Blau und Gelb?', options: ['Grün', 'Orange', 'Violett', 'Braun'], correct: 0 },
  { q: 'Wie heißt die Hauptstadt von Frankreich?', options: ['Lyon', 'Marseille', 'Paris', 'Nizza'], correct: 2 },
  { q: 'Wie viele Seiten hat ein Sechseck?', options: ['5', '6', '7', '8'], correct: 1 },
  { q: 'Welcher Ozean ist der größte?', options: ['Atlantik', 'Indischer Ozean', 'Pazifik', 'Arktis'], correct: 2 },
  { q: 'Wie viele Spieler stehen beim Fußball pro Team auf dem Platz?', options: ['9', '10', '11', '12'], correct: 2 },
  { q: 'Was ist die kleinste Primzahl?', options: ['0', '1', '2', '3'], correct: 2 },
  { q: 'Welches Element hat das Symbol „O"?', options: ['Gold', 'Sauerstoff', 'Osmium', 'Silber'], correct: 1 },
];

const SECONDS = 12;

export default function BlitzQuiz({ session, game }: GameProps) {
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(SECONDS);
  const [scores, setScores] = useState({ p1: 0, p2: 0 });
  const [locked, setLocked] = useState<{ p1: boolean; p2: boolean }>({ p1: false, p2: false });
  const [message, setMessage] = useState('Wer zuerst richtig antwortet, bekommt den Punkt. Falsch = raus für diese Frage.');
  const timer = useRef<number | null>(null);
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const indexRef = useRef(index);
  indexRef.current = index;
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  const stop = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => stop(), []);

  const nextQuestion = () => {
    stop();
    if (indexRef.current + 1 >= QUESTIONS.length) {
      const s = scoresRef.current;
      const label = s.p1 === s.p2 ? `Unentschieden ${s.p1}:${s.p2}` : s.p1 > s.p2 ? `Spieler 1 gewinnt ${s.p1}:${s.p2}` : `Spieler 2 gewinnt ${s.p2}:${s.p1}`;
      finishRef.current(Math.max(s.p1, s.p2), label);
      return;
    }
    setIndex((value) => value + 1);
    setLocked({ p1: false, p2: false });
    setMessage('Nächste Frage …');
    setLeft(SECONDS);
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          stop();
          setMessage('Zeit ab – keine Punkte.');
          window.setTimeout(nextQuestion, 900);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
  };

  useEffect(() => {
    stop();
    setIndex(0);
    setScores({ p1: 0, p2: 0 });
    setLocked({ p1: false, p2: false });
    setLeft(SECONDS);
    if (session.status !== 'playing') return;
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          stop();
          setMessage('Zeit ab – keine Punkte.');
          window.setTimeout(nextQuestion, 900);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status, session.run]);

  useEffect(() => {
    if (session.status === 'playing' && index === 0 && left === SECONDS) {
      setMessage('Los!');
    }
  }, [session.status, index, left]);

  const answer = (player: 'p1' | 'p2', option: number) => {
    if (lockedRef.current[player] || left === 0) return;
    const question = QUESTIONS[indexRef.current];
    if (!question) return;
    if (option !== question.correct) {
      setLocked((previous) => ({ ...previous, [player]: true }));
      setMessage(`${player === 'p1' ? 'Spieler 1' : 'Spieler 2'} daneben – raus für diese Frage.`);
      sfx.error();
      return;
    }
    stop();
    const next = { ...scoresRef.current, [player]: scoresRef.current[player] + 1 };
    scoresRef.current = next;
    setScores(next);
    setMessage(`Richtig! Punkt für ${player === 'p1' ? 'Spieler 1' : 'Spieler 2'}.`);
    sfx.point();
    window.setTimeout(nextQuestion, 1200);
  };

  const question = QUESTIONS[index];

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">P1 <b>{scores.p1}</b></span>
          <span className="gstatus">P2 <b>{scores.p2}</b></span>
          <span className="gstatus warn">{left}s</span>
        </>
      }
    >
      <div className="ng-quiz">
        <p className="ng-quiz-count">Frage {index + 1} von {QUESTIONS.length}</p>
        <h3 className="ng-quiz-question">{question.q}</h3>
        <p className="ng-message">{message}</p>
        <div className="ng-quiz-players">
          {(['p1', 'p2'] as const).map((player) => (
            <div key={player} className={`ng-quiz-side ${player}`}>
              <b>{player === 'p1' ? 'Spieler 1' : 'Spieler 2'}</b>
              {question.options.map((option, optionIndex) => (
                <button
                  key={option}
                  type="button"
                  className="ng-quiz-option"
                  disabled={locked[player] || left === 0}
                  onClick={() => answer(player, optionIndex)}
                >
                  {option}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </GameStage>
  );
}
