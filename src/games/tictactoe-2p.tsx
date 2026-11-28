import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { useDifficulty } from '../lib/hooks';
import { sfx } from '../lib/sound';
import { CODE_LENGTH, normalizeCode, useOnlineRoom } from '../lib/online-room';
import { LEVELS, aiPick, type Level } from './lib/tictactoe';
import type { GameProps } from './types';

type Mark = 'X' | 'O';
type Cell = Mark | null;
type Mode = 'local' | 'ai' | 'online';
type Wins = { X: number; O: number };

type Round = {
  cells: Cell[];
  turn: Mark;
  wins: Wins;
  winLine: number[];
  roundOver: boolean;
  matchOver: boolean;
  message: string;
};

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const LOCAL_START = 'X beginnt. Klickt abwechselnd ein Feld.';
const AI_START = 'Gegen die KI – du spielst X und beginnst.';
const MATCH_POINT = 3;

function freshRound(message: string, wins: Wins = { X: 0, O: 0 }): Round {
  return {
    cells: Array<Cell>(9).fill(null),
    turn: 'X',
    wins,
    winLine: [],
    roundOver: false,
    matchOver: false,
    message,
  };
}

function getWinner(board: Cell[]): { mark: Mark; line: number[] } | null {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return { mark: board[a] as Mark, line };
  }
  return null;
}

export default function TicTacToe2P({ session, game }: GameProps) {
  const [mode, setMode] = useState<Mode>('local');
  const [stored, setStored] = useDifficulty('tictactoe-2p', 'normal');
  const level = (stored in LEVELS ? stored : 'normal') as Level;
  const [round, setRound] = useState<Round>(() => freshRound(LOCAL_START));
  const [codeInput, setCodeInput] = useState('');

  const roundRef = useRef(round);
  roundRef.current = round;

  const room = useOnlineRoom(receive);

  const online = mode === 'online';
  const vsAi = mode === 'ai';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';
  const myMark: Mark | null = connected ? (isHost ? 'X' : 'O') : null;

  /* ------------------------------------------------ host is the referee */

  function push(next: Round) {
    setRound(next);
    if (online && isHost) room.send({ t: 'state', round: next });
  }

  function receive(raw: unknown) {
    const data = raw as { t?: string; round?: Round; i?: number } | null;
    if (!data || typeof data !== 'object') return;

    if (data.t === 'state' && data.round && !isHost) {
      setRound(data.round);
      return;
    }
    if (data.t === 'hello' && isHost) {
      room.send({ t: 'state', round: roundRef.current });
      return;
    }
    if (data.t === 'move' && isHost) {
      if (roundRef.current.turn !== 'O') return;
      applyMove(Number(data.i));
      return;
    }
    if (data.t === 'reset' && isHost) {
      push(freshRound('Neue Runde – X beginnt.', roundRef.current.wins));
    }
  }

  function applyMove(index: number, sound: 'pick' | 'click' = 'pick') {
    const current = roundRef.current;
    if (!Number.isInteger(index) || index < 0 || index > 8) return;
    if (current.roundOver || current.matchOver || current.cells[index]) return;

    const cells = [...current.cells];
    cells[index] = current.turn;
    if (sound === 'click') sfx.click();
    else sfx.pick();

    const result = getWinner(cells);
    if (result) {
      const wins: Wins = { ...current.wins, [result.mark]: current.wins[result.mark] + 1 };
      const matchOver = wins[result.mark] >= MATCH_POINT;
      const message = matchOver
        ? vsAi
          ? result.mark === 'X'
            ? 'Du gewinnst das Match mit 3 Runden!'
            : 'Die KI gewinnt das Match mit 3 Runden.'
          : `${result.mark} gewinnt das Match mit 3 Runden!`
        : vsAi
          ? `${result.mark === 'X' ? 'Runde für dich' : 'Runde an die KI'}! Zwischenstand ${wins.X}:${wins.O}`
          : `Runde an ${result.mark}! Zwischenstand ${wins.X}:${wins.O}`;
      push({
        ...current,
        cells,
        wins,
        winLine: result.line,
        roundOver: true,
        matchOver,
        message,
      });
      return;
    }

    if (cells.every(Boolean)) {
      push({ ...current, cells, roundOver: true, message: 'Unentschieden – neue Runde.' });
      return;
    }

    push({ ...current, cells, turn: current.turn === 'X' ? 'O' : 'X' });
  }

  function handleCell(index: number) {
    if (session.status !== 'playing') return;
    const current = roundRef.current;
    if (current.roundOver || current.matchOver || current.cells[index]) return;

    if (!online) {
      // against the machine only the human's X is clickable
      if (vsAi && current.turn !== 'X') return;
      applyMove(index);
      return;
    }
    if (!connected) return;

    if (isHost) {
      if (current.turn !== 'X') return;
      applyMove(index);
      return;
    }
    if (current.turn !== 'O') return;
    sfx.pick();
    room.send({ t: 'move', i: index });
  }

  function newRound() {
    if (online) {
      if (isHost) push(freshRound('Neue Runde – X beginnt.', roundRef.current.wins));
      else room.send({ t: 'reset' });
      return;
    }
    setRound(freshRound(vsAi ? 'Neue Runde – du beginnst.' : 'Neue Runde – X beginnt.', roundRef.current.wins));
  }

  /* ----------------------------------------------------------- lifecycle */

  // A fresh session (start / restart) always begins on an empty board.
  useEffect(() => {
    const next = freshRound(vsAi ? AI_START : LOCAL_START);
    setRound(next);
    if (online && isHost) room.send({ t: 'state', round: next });
    if (online && room.role === 'guest' && room.status === 'connected') room.send({ t: 'reset' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  // The machine answers as O, once per turn.
  useEffect(() => {
    if (!vsAi || session.status !== 'playing') return;
    if (round.roundOver || round.matchOver || round.turn !== 'O') return;
    const timer = window.setTimeout(() => {
      const move = aiPick(roundRef.current.cells, level);
      if (move >= 0) applyMove(move, 'click');
    }, (420 + Math.random() * 600) * LEVELS[level].pace);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, vsAi, level, session.status]);

  // A guest joining gets a clean board, whoever pressed start first.
  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current) {
      if (isHost) push(freshRound('Gegner verbunden – X beginnt.'));
      else {
        setRound(freshRound('Verbunden – du spielst O.'));
        room.send({ t: 'hello' });
      }
    }
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  // Only the referee rolls the next round; the guest just receives it.
  useEffect(() => {
    if (!round.roundOver || round.matchOver || session.status !== 'playing') return;
    if (online && !isHost) return;
    const timer = window.setTimeout(() => {
      push(freshRound('Neue Runde – X beginnt.', roundRef.current.wins));
    }, 1600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round.roundOver, round.matchOver, session.status, online, isHost]);

  // Both sides end the match off the same board state.
  useEffect(() => {
    if (!round.matchOver || session.status !== 'playing') return;
    const timer = window.setTimeout(() => session.finish(0, round.message), 900);
    return () => window.clearTimeout(timer);
  }, [round.matchOver, round.message, session.status, session.finish]);

  /* ---------------------------------------------------------------- view */

  const myTurn = vsAi ? round.turn === 'X' && !round.roundOver : !online || round.turn === myMark;
  const turnLabel = round.roundOver
    ? 'Runde beendet'
    : vsAi
      ? round.turn === 'X'
        ? 'Du bist dran'
        : 'KI denkt nach'
      : !online
        ? `${round.turn} am Zug`
        : !connected
          ? 'Noch nicht verbunden'
          : round.turn === myMark
            ? 'Du bist dran'
            : 'Gegner ist dran';

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus" style={{ color: '#38bdf8' }}>X <b>{round.wins.X}</b></span>
          <span className="gstatus" style={{ color: '#f472b6' }}>O <b>{round.wins.O}</b></span>
          <span className={`gstatus ${myTurn ? 'is-turn' : ''}`}>{turnLabel}</span>
          {online ? (
            <span className="gstatus">
              {room.status === 'connected'
                ? `🌐 Raum ${room.code}`
                : room.status === 'waiting'
                  ? '🌐 Warte auf Gegner'
                  : '🌐 Offline-Modus'}
            </span>
          ) : null}
          {vsAi ? <span className="gstatus">🤖 {LEVELS[level].label}</span> : null}
        </>
      }
    >
      <div className="game-wrap">
        <div className="board-wrap">
          <div className="board square ttt-board">
            {round.cells.map((cell, index) => (
              <button
                key={index}
                type="button"
                className={`ttt-cell ${cell ? `is-${cell.toLowerCase()}` : ''} ${round.winLine.includes(index) ? 'is-win' : ''}`}
                onClick={() => handleCell(index)}
                aria-label={`Feld ${index + 1}`}
              >
                {cell}
              </button>
            ))}
          </div>
        </div>

        {online ? (
          <div className="online-panel">
            {room.status === 'connected' ? (
              <>
                <p className="online-line">
                  <span className="online-dot" /> Verbunden · du spielst <b>{isHost ? 'X' : 'O'}</b> · Raum{' '}
                  <b>{room.code}</b>
                </p>
                <button type="button" className="gbtn" onClick={room.leave}>
                  Verbindung trennen
                </button>
              </>
            ) : room.status === 'waiting' ? (
              <>
                <p className="online-line">Code für deinen Gegner:</p>
                <div className="room-code">{room.code}</div>
                <p className="game-hint">
                  Dein Gegenüber öffnet dasselbe Spiel, wählt Online und gibt den Code ein.
                </p>
                <button type="button" className="gbtn" onClick={room.leave}>
                  Raum schließen
                </button>
              </>
            ) : room.status === 'opening' || room.status === 'connecting' ? (
              <p className="online-line">
                {room.status === 'opening' ? 'Raum wird geöffnet …' : `Verbinde mit ${room.code} …`}
              </p>
            ) : room.status === 'closed' ? (
              <>
                <p className="online-line">Der Gegner hat den Raum verlassen.</p>
                <button type="button" className="gbtn" onClick={room.leave}>
                  Raum schließen
                </button>
              </>
            ) : (
              <>
                <button type="button" className="gbtn primary" onClick={room.host}>
                  Raum erstellen
                </button>
                <form
                  className="online-join"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (codeInput.length === CODE_LENGTH) room.join(codeInput);
                  }}
                >
                  <input
                    className="room-input"
                    value={codeInput}
                    onChange={(event) => setCodeInput(normalizeCode(event.target.value))}
                    placeholder="CODE"
                    maxLength={CODE_LENGTH}
                    aria-label="Raum-Code"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" className="gbtn" disabled={codeInput.length !== CODE_LENGTH}>
                    Beitreten
                  </button>
                </form>
              </>
            )}
            {room.error ? <p className="online-error">{room.error}</p> : null}
          </div>
        ) : null}

        {vsAi ? (
          <div className="game-toolbar">
            {(Object.keys(LEVELS) as Level[]).map((entry) => (
              <button
                key={entry}
                type="button"
                className={`gbtn ${level === entry ? 'is-active' : ''}`}
                onClick={() => {
                  setStored(entry);
                  setRound(freshRound(AI_START));
                }}
              >
                {LEVELS[entry].label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="game-toolbar">
          <button
            type="button"
            className={`gbtn ${mode === 'local' ? 'is-active' : ''}`}
            onClick={() => {
              room.leave();
              setMode('local');
              setRound(freshRound(LOCAL_START));
            }}
          >
            👥 Lokal
          </button>
          <button
            type="button"
            className={`gbtn ${vsAi ? 'is-active' : ''}`}
            onClick={() => {
              room.leave();
              setMode('ai');
              setRound(freshRound(AI_START));
            }}
          >
            🤖 Gegen KI
          </button>
          <button
            type="button"
            className={`gbtn ${online ? 'is-active' : ''}`}
            onClick={() => {
              setMode('online');
              setRound(freshRound('Online: Raum erstellen oder Code eingeben.'));
            }}
          >
            🌐 Online
          </button>
          <button type="button" className="gbtn" onClick={newRound}>
            Neue Runde
          </button>
        </div>
        <p className="game-hint">{round.message} Best of five – wer zuerst drei Runden holt, gewinnt.</p>
      </div>
    </GameStage>
  );
}
