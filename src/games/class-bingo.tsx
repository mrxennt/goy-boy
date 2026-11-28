import { useEffect, useMemo, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import { hashString } from '../lib/rng';
import type { GameProps } from './types';

const TERMS = [
  'Hausaufgaben',
  'Tafel',
  'Pause',
  'Klassenarbeit',
  'Kreide',
  'Schulhof',
  'Mathebuch',
  'Ranzen',
  'Sportunterricht',
  'Vertretung',
  'Klassenfahrt',
  'Pausengong',
  'Taschenrechner',
  'Referat',
  'Gruppenarbeit',
  'Whiteboard',
  'Füller',
  'Schulranzen',
  'Noten',
  'Elternabend',
  'Wandertag',
  'Mensa',
  'Klassenbuch',
  'Stundenplan',
  'Klassenlehrer',
  'Doppelstunde',
  'Hefter',
  'Kaugummi',
  'Handyverbot',
  'Feueralarm',
  'Projektwoche',
  'Zeugnis',
  'Nachsitzen',
  'Schulbus',
  'Zirkel',
];

const LINES = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

function shuffle<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let state = seed || 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 1664525 + 1013904223) % 4294967296;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export default function ClassBingo({ session, game }: GameProps) {
  const seed = useMemo(
    () => session.daily?.seed ?? hashString(`bingo:${new Date().toDateString()}`),
    [session.daily?.seed, session.run],
  );
  const card = useMemo(() => shuffle(TERMS, seed).slice(0, 25), [seed]);
  const pool = useMemo(() => shuffle(TERMS, seed + 7).slice(25), [seed]);

  const [marked, setMarked] = useState<number[]>([]);
  const [called, setCalled] = useState<string[]>([]);
  const [message, setMessage] = useState('Tippe auf „Ziehen" — jedes Wort landet auf deiner Karte.');
  const [done, setDone] = useState(false);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const doneRef = useRef(done);
  doneRef.current = done;

  const lines = useMemo(
    () => LINES.filter((line) => line.every((index) => marked.includes(index))).length,
    [marked],
  );

  useEffect(() => {
    if (session.status !== 'playing' || done || lines === 0) return;
    setDone(true);
    const remaining = 25 - marked.length;
    const label = lines > 1 ? `Bingo! ${lines} Reihen auf einmal.` : 'Bingo! Eine komplette Reihe.';
    setMessage(label);
    sfx.win();
    window.setTimeout(() => finishRef.current(remaining + lines * 3, label), 700);
  }, [lines, marked.length, session.status, done]);

  const draw = () => {
    if (doneRef.current || session.status !== 'playing') return;
    const left = card.filter((term) => !called.includes(term));
    if (!left.length) {
      setMessage('Alle Wörter sind durch — keine Reihe? Dann neu mischen.');
      return;
    }
    const next = left[Math.floor(Math.random() * left.length)];
    setCalled((previous) => [...previous, next]);
    const index = card.indexOf(next);
    setMarked((previous) => (previous.includes(index) ? previous : [...previous, index]));
    setMessage(`„${next}"`);
    sfx.pick();
  };

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Gezogen <b>{called.length}</b></span>
          <span className="gstatus">Reihen <b>{lines}</b></span>
        </>
      }
    >
      <div className="ng-bingo">
        <div className="ng-bingo-card">
          {card.map((term, index) => (
            <button
              key={`${term}-${index}`}
              type="button"
              className={`ng-bingo-cell ${marked.includes(index) ? 'is-marked' : ''}`}
              onClick={() => {
                if (done) return;
                setMarked((previous) =>
                  previous.includes(index) ? previous.filter((value) => value !== index) : [...previous, index],
                );
              }}
            >
              {term}
            </button>
          ))}
        </div>
        <div className="ng-row">
          <button type="button" className="btn btn-primary" onClick={draw} disabled={done}>
            🎲 Ziehen
          </button>
          <span className="ng-message">{message}</span>
        </div>
        <p className="game-hint">
          Eigene Karte? Tippe Felder direkt an. Ziel: fünf in einer Reihe — waagerecht, senkrecht oder diagonal.
        </p>
      </div>
    </GameStage>
  );
}
