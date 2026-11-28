import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { ModeBar, OnlinePanel } from '../components/OnlinePanel';
import { useDifficulty } from '../lib/hooks';
import { useOnlineRoom } from '../lib/online-room';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

/** Leiterspiel — 4 players on one board, fixed 10×10 grid. */

const SNAKES: Record<number, number> = { 16: 6, 47: 26, 49: 11, 56: 53, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 98: 78 };
const LADDERS: Record<number, number> = { 1: 38, 4: 14, 9: 31, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 80: 100 };

const PLAYER_COLORS = ['#f472b6', '#38bdf8', '#facc15', '#4ade80'];
const PLAYER_NAMES = ['Rot', 'Blau', 'Gelb', 'Grün'];

/**
 * Classic layout: 1 in the bottom-right corner, the rows snake upwards and
 * 100 sits top-right. Cells are placed by explicit grid row/column, so the
 * board never reflows.
 */
function boardPlace(number: number) {
  const rank = Math.floor((number - 1) / 10);
  const within = (number - 1) % 10;
  return { row: 9 - rank, col: rank % 2 === 0 ? 9 - within : within };
}

type Snapshot = {
  positions: number[];
  turn: number;
  roll: number | null;
  busy: boolean;
  winner: number | null;
  message: string;
};

export default function SnakeLadders({ session, game }: GameProps) {
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const room = useOnlineRoom(receive, 'ladders');
  const online = mode === 'online';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';

  const [stored, setPlayers] = useDifficulty('snake-ladders', '2');
  const storedCount = stored === '3' || stored === '4' ? Number(stored) : 2;
  /** online is always one against one: host is red, guest is blue */
  const playerCount = online ? 2 : storedCount;
  const [positions, setPositions] = useState<number[]>(() =>
    Array(4).fill(1).map((value, index) => (index < storedCount ? value : 0)),
  );
  const [turn, setTurn] = useState(0);
  const [roll, setRoll] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Rot würfelt. Wer zuerst 100 erreicht, gewinnt.');
  const [winner, setWinner] = useState<number | null>(null);
  const timers = useRef<number[]>([]);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
  };

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };

  function resetBoard() {
    clearTimers();
    setPositions(Array(4).fill(1).map((value, index) => (index < playerCount ? value : 0)));
    setTurn(0);
    setRoll(null);
    setWinner(null);
    setBusy(false);
    setMessage(`${PLAYER_NAMES[0]} würfelt. Wer zuerst 100 erreicht, gewinnt.`);
  }

  useEffect(() => {
    resetBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run, playerCount]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((id) => window.clearTimeout(id));
  }, []);

  function receive(raw: unknown) {
    const data = raw as (Snapshot & { t?: string; label?: string; roll?: number | null }) | null;
    if (!data || typeof data !== 'object') return;

    if (data.t === 'roll' && isHost) {
      // the guest only ever rolls when it is its own turn
      if (turn === 1 && !busy) doRoll();
      return;
    }
    if (data.t === 's' && !isHost) {
      setPositions(data.positions);
      setTurn(data.turn);
      setRoll(data.roll ?? null);
      setBusy(Boolean(data.busy));
      setWinner(data.winner ?? null);
      setMessage(data.message);
      return;
    }
    if (data.t === 'over' && !isHost && data.label) {
      session.finish(400, data.label);
    }
  }

  // the host owns the dice and the board, the guest only asks to roll
  useEffect(() => {
    if (!online || !isHost || room.status !== 'connected') return;
    room.send({ t: 's', positions, turn, roll, busy, winner, message });
  }, [online, isHost, room.status, positions, turn, roll, busy, winner, message]);

  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current && isHost) resetBoard();
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  function doRoll() {
    if (busy || winner !== null || session.status !== 'playing') return;
    // only the host owns the dice; who may roll is decided in rollRequest
    if (online && (!connected || !isHost)) return;
    setBusy(true);
    const value = 1 + Math.floor(Math.random() * 6);
    setRoll(value);
    sfx.pick();
    later(() => {
      const current = positions[turn];
      let target = current + value;
      if (target > 100) {
        setMessage(`${PLAYER_NAMES[turn]} würfelt ${value} – zu weit, bleibt stehen.`);
        setBusy(false);
        setTurn((turn + 1) % playerCount);
        return;
      }
      const snake = SNAKES[target];
      const ladder = LADDERS[target];
      let landing = target;
      let note = `${PLAYER_NAMES[turn]} würfelt ${value}: Feld ${target}.`;
      if (ladder) {
        landing = ladder;
        note = `${PLAYER_NAMES[turn]} klettert die Leiter von ${target} auf ${ladder}!`;
      } else if (snake) {
        landing = snake;
        note = `${PLAYER_NAMES[turn]} rutscht die Schlange von ${target} auf ${snake}.`;
      }
      if (value === 6 && target < 100) note += ' Sechs = noch einmal würfeln.';
      const next = [...positions];
      next[turn] = landing;
      setPositions(next);
      setMessage(note);
      if (ladder) sfx.point();
      else if (snake) sfx.hit();
      else sfx.click();
      if (landing === 100) {
        setWinner(turn);
        sfx.win();
        session.setScore(100);
        const label = `${PLAYER_NAMES[turn]} gewinnt`;
        if (online && isHost) room.send({ t: 'over', label });
        later(() => finishRef.current(400, label), 700);
        setBusy(false);
        return;
      }
      setBusy(false);
      if (value !== 6) setTurn((turn + 1) % playerCount);
    }, 320);
  }

  const rollRequest = () => {
    if (online) {
      if (!connected) return;
      if (isHost) {
        if (turn === 0) doRoll();
      } else if (turn === 1) {
        room.send({ t: 'roll' });
      }
      return;
    }
    doRoll();
  };

  const myTurnOnline = turn === 0 ? isHost : !isHost;

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          {Array.from({ length: playerCount }, (_, index) => (
            <span key={index} className="gstatus" style={{ color: PLAYER_COLORS[index] }}>
              {online && index === 0 ? (isHost ? 'Du (Rot)' : 'Gegner (Rot)') : null}
              {online && index === 1 ? (isHost ? 'Gegner (Blau)' : 'Du (Blau)') : null}
              {online ? ' ' : `${PLAYER_NAMES[index]} `}
              <b>{positions[index]}</b>
            </span>
          ))}
          {online ? <span className="gstatus">{connected ? '🌐 verbunden' : '🌐 nicht verbunden'}</span> : null}
        </>
      }
    >
      <div className="game-wrap">
        {!online ? (
          <div className="game-toolbar">
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                type="button"
                className={`gbtn ${playerCount === count ? 'is-active' : ''}`}
                onClick={() => setPlayers(String(count))}
              >
                {count} Spieler
              </button>
            ))}
          </div>
        ) : null}
        <div className="ladders-board">
          {Array.from({ length: 100 }, (_, index) => index + 1).map((number) => {
            const { row, col } = boardPlace(number);
            const isSnake = number in SNAKES;
            const isLadder = number in LADDERS;
            const here = Array.from({ length: playerCount }, (_, player) => player).filter(
              (player) => positions[player] === number,
            );
            return (
              <div
                key={number}
                style={{ gridRow: row + 1, gridColumn: col + 1 }}
                className={`ladders-cell ${(row + col) % 2 === 0 ? 'is-a' : 'is-b'} ${isSnake ? 'is-snake' : ''} ${isLadder ? 'is-ladder' : ''}`}
              >
                <span className="ladders-number">{number}</span>
                {isSnake ? <span className="ladders-mark" aria-hidden>▼</span> : null}
                {isLadder ? <span className="ladders-mark" aria-hidden>▲</span> : null}
                <div className="ladders-tokens">
                  {here.map((player) => (
                    <span key={player} className="ladders-token" style={{ background: PLAYER_COLORS[player] }} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="ladders-actions">
          <span className="ladders-turn" style={{ color: PLAYER_COLORS[turn] }}>
            {winner !== null ? `${PLAYER_NAMES[winner]} hat gewonnen!` : `${PLAYER_NAMES[turn]} am Zug`}
          </span>
          <span className="ladders-die" aria-hidden>
            {roll ?? '–'}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={rollRequest}
            disabled={busy || winner !== null || (online && (!connected || !myTurnOnline))}
          >
            🎲 Würfeln
          </button>
        </div>
        <ModeBar
          online={online}
          onLocal={() => {
            room.leave();
            setMode('local');
            resetBoard();
          }}
          onOnline={() => {
            setMode('online');
            resetBoard();
          }}
        />
        {online ? (
          <OnlinePanel
            room={room}
            connected={
              <>
                Verbunden · du bist <b>{isHost ? 'Rot' : 'Blau'}</b> · Raum <b>{room.code}</b>
              </>
            }
          />
        ) : null}
        <p className="game-hint">{message}</p>
      </div>
    </GameStage>
  );
}
