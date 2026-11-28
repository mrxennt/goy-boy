import { useEffect, useMemo, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const SIZE = 8;
const FLEET = [4, 3, 3, 2];

type Board = { ships: number[][] };

type Phase = 'place1' | 'place2' | 'handoff' | 'fight' | 'over';

function randomBoard(): Board {
  const occupied = new Set<number>();
  const ships: number[][] = [];
  for (const length of FLEET) {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const horizontal = Math.random() < 0.5;
      const x = Math.floor(Math.random() * (horizontal ? SIZE - length + 1 : SIZE));
      const y = Math.floor(Math.random() * (horizontal ? SIZE : SIZE - length + 1));
      const cells: number[] = [];
      for (let i = 0; i < length; i += 1) cells.push((y + (horizontal ? 0 : i)) * SIZE + (x + (horizontal ? i : 0)));
      if (cells.some((cell) => occupied.has(cell))) continue;
      cells.forEach((cell) => occupied.add(cell));
      ships.push(cells);
      break;
    }
  }
  return { ships };
}

const sunk = (board: Board, shots: number[]) => board.ships.every((ship) => ship.every((cell) => shots.includes(cell)));

const label = (index: number) => `${String.fromCharCode(65 + (index % SIZE))}${Math.floor(index / SIZE) + 1}`;

export default function Battleship({ session, game }: GameProps) {
  const [phase, setPhase] = useState<Phase>('place1');
  const [boards, setBoards] = useState<[Board, Board]>([randomBoard(), randomBoard()]);
  const [shots, setShots] = useState<[number[], number[]]>([[], []]);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [handoffTo, setHandoffTo] = useState<1 | 2>(1);
  const [message, setMessage] = useState('Setzt eure Flotte. Danach wird das Gerät weitergegeben.');
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const reset = () => {
    setBoards([randomBoard(), randomBoard()]);
    setShots([[], []]);
    setTurn(1);
    setHandoffTo(1);
    setPhase('place1');
    setMessage('Spieler 1 setzt die Flotte. Danach weitergeben.');
  };

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  const own = (player: 1 | 2) => boards[player - 1];
  const incoming = (player: 1 | 2) => shots[(player === 1 ? 2 : 1) - 1];
  const outgoing = (player: 1 | 2) => shots[player - 1];

  const fire = (index: number) => {
    if (phase !== 'fight' || incoming(turn).includes(index)) return;
    const enemy = turn === 1 ? 2 : 1;
    const hit = own(enemy).ships.some((ship) => ship.includes(index));
    setShots((previous) => {
      const next: [number[], number[]] = [previous[0].slice(), previous[1].slice()];
      next[turn - 1].push(index);
      return next;
    });
    if (hit) sfx.hit();
    else sfx.click();

    const enemyBoard = own(enemy);
    const enemyShots = [...outgoing(turn), index];
    if (sunk(enemyBoard, enemyShots)) {
      setPhase('over');
      setMessage(`Spieler ${turn} versenkt die letzte Einheit und gewinnt!`);
      window.setTimeout(() => finishRef.current(0, `Spieler ${turn} gewinnt die Seeschlacht`), 700);
      return;
    }
    setMessage(hit ? `Treffer auf ${label(index)}!` : `Wasser bei ${label(index)}.`);
    window.setTimeout(() => {
      const next = enemy;
      setTurn(next);
      setHandoffTo(next);
      setPhase('handoff');
    }, 650);
  };

  const grid = (player: 1 | 2, revealShips: boolean) => {
    const board = own(player);
    const ownShots = incoming(player);
    const enemyShots = outgoing(player === 1 ? 2 : 1) === undefined ? [] : shots[player - 1];
    return (
      <div className="ng-bs-grid">
        {Array.from({ length: SIZE * SIZE }, (_, index) => {
          const ship = board.ships.some((entry) => entry.includes(index));
          const hit = ownShots.includes(index);
          const missed = enemyShots.includes(index);
          const clickable = phase === 'fight' && player !== turn && !enemyShots.includes(index);
          return (
            <button
              key={index}
              type="button"
              className={`ng-bs-cell ${revealShips && ship ? 'has-ship' : ''} ${hit && ship ? 'is-hit' : ''} ${hit && !ship ? 'is-miss' : ''} ${missed ? 'is-shot' : ''}`}
              disabled={!clickable}
              onClick={() => fire(index)}
              aria-label={label(index)}
            >
              {hit && ship ? '💥' : hit ? '·' : missed ? '×' : ''}
            </button>
          );
        })}
      </div>
    );
  };

  const shipsLeft = useMemo(() => {
    const board = own(turn === 1 ? 2 : 1);
    const fired = shots[turn - 1];
    return board.ships.flat().filter((cell) => !fired.includes(cell)).length;
  }, [boards, shots, turn]);

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus is-turn">Spieler {phase === 'handoff' ? handoffTo : turn} dran</span>
          <span className="gstatus">Gegner-Felder <b>{shipsLeft}</b></span>
        </>
      }
    >
      <div className="ng-bs">
        {phase === 'handoff' || phase === 'over' ? (
          <div className="ng-handoff">
            <p className="ng-handoff-kicker">Gerät weitergeben</p>
            <h3>Spieler {handoffTo} ist dran</h3>
            <p className="muted small">Nicht spicken — der andere soll die Flotte nicht sehen.</p>
            {phase === 'handoff' ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setPhase('fight');
                  setMessage(`Spieler ${handoffTo}: Feld wählen.`);
                }}
              >
                Ich bin Spieler {handoffTo}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <p className="ng-message">{message}</p>
            <div className="ng-bs-boards">
              <div>
                <span className="ng-bs-title">Deine Flotte · Spieler {phase === 'place2' ? 2 : phase === 'place1' ? 1 : turn}</span>
                {grid(phase === 'place2' ? 2 : phase === 'place1' ? 1 : turn, true)}
              </div>
              <div>
                <span className="ng-bs-title">Gegnerfeld</span>
                {grid(turn === 1 ? 2 : 1, false)}
              </div>
            </div>

            {phase === 'place1' || phase === 'place2' ? (
              <div className="ng-row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() =>
                    setBoards((previous) => {
                      const next: [Board, Board] = [previous[0], previous[1]];
                      next[phase === 'place2' ? 1 : 0] = randomBoard();
                      return next;
                    })
                  }
                >
                  🎲 Neu verteilen
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (phase === 'place1') {
                      setPhase('place2');
                      setMessage('Spieler 2 setzt jetzt die Flotte — Spieler 1 schaut weg.');
                    } else {
                      setTurn(1);
                      setHandoffTo(1);
                      setPhase('handoff');
                      setMessage('Beide Flotten stehen.');
                    }
                  }}
                >
                  {phase === 'place1' ? 'Weiter zu Spieler 2' : 'Flotten fertig'}
                </button>
              </div>
            ) : null}
          </>
        )}
        <p className="game-hint">Treffer werden mit 💥 markiert, Wasser mit ·, verfehlte Schüsse am eigenen Feld mit ×.</p>
      </div>
    </GameStage>
  );
}
