import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { ModeBar, OnlinePanel } from '../components/OnlinePanel';
import { useOnlineRoom } from '../lib/online-room';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

/** One-minute micro duels: five puzzles in a row, tap the answer. */

type Round = {
  prompt: string;
  options: string[];
  answer: string;
  kind: string;
};

const ROUNDS: ((level: number) => Round)[] = [
  // biggest number wins
  (level) => {
    const max = level < 2 ? 20 : level < 4 ? 60 : 400;
    const numbers = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * max));
    return { prompt: 'Welche Zahl ist am größten?', options: numbers.map(String), answer: String(Math.max(...numbers)), kind: 'Vergleichen' };
  },
  // count the dots, shown as a fixed-length dot row
  (level) => {
    const count = 3 + Math.floor(Math.random() * Math.min(9, 3 + level * 2));
    const wrong = new Set<number>();
    while (wrong.size < 3) {
      const candidate = Math.max(1, count + (Math.floor(Math.random() * 5) - 2));
      if (candidate !== count) wrong.add(candidate);
    }
    const options = [String(count), ...Array.from(wrong).map(String)];
    return { prompt: `Wie viele Punkte?  ${'● '.repeat(count).trim()}`, options: shuffle(options), answer: String(count), kind: 'Zählen' };
  },
  // name the colour of the word, not the word (Stroop)
  (level) => {
    const colors = [
      { name: 'Rot', hex: '#ef4444' },
      { name: 'Grün', hex: '#22c55e' },
      { name: 'Blau', hex: '#3b82f6' },
      { name: 'Gelb', hex: '#eab308' },
    ];
    const pick = colors[Math.floor(Math.random() * colors.length)];
    const others = colors.filter((color) => color.name !== pick.name).map((color) => color.name);
    const word = level > 2 && Math.random() < 0.7 ? colors.filter((color) => color.name !== pick.name)[0].name : pick.name;
    return { prompt: `In welcher Farbe steht „${word}"?`, options: shuffle([pick.name, ...others.slice(0, 3)]), answer: pick.name, kind: 'Farbe', };
  },
  // mental arithmetic
  (level) => {
    const a = 2 + Math.floor(Math.random() * (level < 2 ? 8 : 18));
    const b = 2 + Math.floor(Math.random() * (level < 2 ? 8 : 14));
    const plus = Math.random() < 0.6;
    const answer = plus ? a + b : Math.max(a, b) - Math.min(a, b);
    const wrong = new Set<number>();
    while (wrong.size < 3) {
      const candidate = answer + (Math.floor(Math.random() * 7) - 3);
      if (candidate !== answer && candidate > 0) wrong.add(candidate);
    }
    return {
      prompt: plus ? `${a} + ${b} = ?` : `${Math.max(a, b)} − ${Math.min(a, b)} = ?`,
      options: shuffle([String(answer), ...Array.from(wrong).map(String)]),
      answer: String(answer),
      kind: 'Rechnen',
    };
  },
  // only one of these is a real German word
  () => {
    const pairs = [
      ['Haus', 'Huas', 'Hauss', 'Hasu'],
      ['Tisch', 'Tisxh', 'Tishc', 'Tisc'],
      ['Wolke', 'Wolge', 'Wloke', 'Wolke'],
      ['Apfel', 'Affel', 'Apfl', 'Appel'],
      ['Sonne', 'Sone', 'Sonnen', 'Sohne'],
      ['Fenster', 'Fentser', 'Fenstr', 'Fenster'],
    ];
    const entry = pairs[Math.floor(Math.random() * pairs.length)];
    // randomise which decoy spelling is shown around the real word
    const wrong = shuffle(entry.slice(1)).slice(0, 3).map((word) => (word === entry[0] ? word + 'x' : word));
    return { prompt: 'Welches Wort ist richtig geschrieben?', options: shuffle([entry[0], ...wrong]), answer: entry[0], kind: 'Rechtschreibung' };
  },
];

function shuffle<T>(items: T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const POINTS_PER_ROUND = 100;
const SECONDS = 90;

export default function RapidDuel({ session, game }: GameProps) {
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const room = useOnlineRoom(receive, 'rapid');
  const online = mode === 'online';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';

  const [roundIndex, setRoundIndex] = useState(0);
  const [round, setRound] = useState<Round>(() => ROUNDS[0](0));
  const [scores, setScores] = useState({ p1: 0, p2: 0 });
  const [turn, setTurn] = useState<1 | 2>(1);
  const [timeLeft, setTimeLeft] = useState(SECONDS);
  const [message, setMessage] = useState('Spieler 1 beginnt. Tippt die richtige Antwort an.');
  const [flash, setFlash] = useState<'ok' | 'bad' | null>(null);
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const over = useRef(false);
  /* one answer per round: a double tap must not count twice */
  const locked = useRef(false);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  function newRound(index: number, difficulty: number) {
    const kind = index % ROUNDS.length;
    setRound(ROUNDS[kind](difficulty));
  }

  function resetDuel() {
    over.current = false;
    locked.current = false;
    setScores({ p1: 0, p2: 0 });
    scoresRef.current = { p1: 0, p2: 0 };
    setRoundIndex(0);
    setTimeLeft(SECONDS);
    setTurn(1);
    setFlash(null);
    newRound(0, 0);
    setMessage('Spieler 1 beginnt. Tippt die richtige Antwort an.');
  }

  useEffect(() => {
    resetDuel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  // the host runs the clock and the questions; the guest just plays along
  useEffect(() => {
    if (session.status !== 'playing' || over.current) return;
    if (online && !isHost) return;
    const timer = window.setInterval(() => {
      setTimeLeft((value) => {
        if (value <= 1) {
          window.clearInterval(timer);
          over.current = true;
          const current = scoresRef.current;
          const label =
            current.p1 === current.p2
              ? `Unentschieden ${current.p1}:${current.p2}`
              : current.p1 > current.p2
                ? `Spieler 1 gewinnt ${current.p1}:${current.p2}`
                : `Spieler 2 gewinnt ${current.p2}:${current.p1}`;
          setMessage(`Zeit! ${label}`);
          if (current.p1 === current.p2) sfx.lose();
          else sfx.win();
          if (online && isHost) room.send({ t: 'over', label });
          window.setTimeout(() => finishRef.current(Math.max(current.p1, current.p2), label), 600);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status, online, isHost]);

  useEffect(() => {
    if (!online || !isHost || room.status !== 'connected') return;
    room.send({ t: 's', roundIndex, round, p1: scores.p1, p2: scores.p2, turn, timeLeft, message, flash });
  }, [online, isHost, room.status, roundIndex, round, scores, turn, timeLeft, message, flash]);

  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current && isHost) resetDuel();
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  function receive(raw: unknown) {
    const data = raw as
      | {
          t?: string;
          option?: string;
          roundIndex?: number;
          round?: Round;
          p1?: number;
          p2?: number;
          turn?: 1 | 2;
          timeLeft?: number;
          message?: string;
          flash?: 'ok' | 'bad' | null;
          label?: string;
        }
      | null;
    if (!data || typeof data !== 'object') return;

    if (data.t === 'a' && isHost && data.option) {
      answer(data.option, 2);
      return;
    }
    if (data.t === 's' && !isHost) {
      if (data.round) setRound(data.round);
      if (typeof data.roundIndex === 'number') setRoundIndex(data.roundIndex);
      const next = { p1: data.p1 ?? 0, p2: data.p2 ?? 0 };
      scoresRef.current = next;
      setScores(next);
      if (data.turn) setTurn(data.turn);
      if (typeof data.timeLeft === 'number') setTimeLeft(data.timeLeft);
      if (data.message) setMessage(data.message);
      setFlash(data.flash ?? null);
      return;
    }
    if (data.t === 'over' && !isHost && data.label) {
      session.finish(0, data.label);
    }
  }

  function answer(option: string, player: 1 | 2 = turn) {
    if (over.current || locked.current || session.status !== 'playing') return;
    if (online && player !== turnRef.current) return;
    locked.current = true;
    const correct = option === round.answer;
    if (correct) {
      sfx.point();
      const next = { ...scoresRef.current };
      if (player === 1) next.p1 += POINTS_PER_ROUND;
      else next.p2 += POINTS_PER_ROUND;
      scoresRef.current = next;
      setScores(next);
      session.setScore(Math.max(next.p1, next.p2));
      setFlash('ok');
      setMessage(`Richtig für Spieler ${player}!`);
      const nextIndex = roundIndex + 1;
      const difficulty = Math.floor(nextIndex / 3);
      window.setTimeout(() => {
        setRoundIndex(nextIndex);
        newRound(nextIndex, difficulty);
        setFlash(null);
        setMessage(`Spieler ${player === 1 ? 2 : 1} ist dran.`);
        setTurn(player === 1 ? 2 : 1);
        locked.current = false;
      }, 500);
    } else {
      sfx.error();
      setFlash('bad');
      setMessage(`Falsch – die Antwort wäre „${round.answer}". Spieler ${player === 1 ? 2 : 1} ist dran.`);
      window.setTimeout(() => {
        setFlash(null);
        setTurn(player === 1 ? 2 : 1);
        locked.current = false;
      }, 520);
    }
  }

  const pick = (option: string) => {
    if (online && !isHost) {
      if (!connected) return;
      room.send({ t: 'a', option });
      return;
    }
    answer(option);
  };

  const names: [string, string] = online
    ? isHost
      ? ['Du', 'Gegner']
      : ['Gegner', 'Du']
    : ['S1', 'S2'];
  const myTurn = !online || (turn === 1) === isHost;

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus" style={{ color: flash === 'ok' && turn === 1 ? '#86efac' : '#f472b6' }}>{names[0]} <b>{scores.p1}</b></span>
          <span className="gstatus" style={{ color: flash === 'ok' && turn === 2 ? '#86efac' : '#38bdf8' }}>{names[1]} <b>{scores.p2}</b></span>
          <span className={`gstatus ${timeLeft <= 15 ? 'warn' : ''}`}>⏱ <b>{Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}</b></span>
          {online ? (
            <span className={`gstatus ${myTurn ? 'is-turn' : ''}`}>{connected ? (myTurn ? 'Du bist dran' : 'Gegner ist dran') : 'nicht verbunden'}</span>
          ) : null}
        </>
      }
    >
      <div className={`rapid ${flash === 'ok' ? 'is-ok' : flash === 'bad' ? 'is-bad' : ''}`}>
        <p className="rapid-kicker">
          {round.kind} · {online ? (myTurn ? 'Du' : 'Gegner') : `Spieler ${turn}`} · Runde {roundIndex + 1}
        </p>
        <p className="rapid-prompt">{round.prompt}</p>
        <div className="rapid-options">
          {round.options.map((option) => (
            <button
              key={option}
              type="button"
              className="rapid-option"
              onClick={() => pick(option)}
              disabled={online && (!connected || !myTurn)}
            >
              {option}
            </button>
          ))}
        </div>
        <p className="rapid-message">{message}</p>
      </div>
      <div className="game-wrap" style={{ marginTop: 12 }}>
        <ModeBar
          online={online}
          onLocal={() => {
            room.leave();
            setMode('local');
            resetDuel();
          }}
          onOnline={() => {
            setMode('online');
            resetDuel();
          }}
        />
        {online ? (
          <OnlinePanel
            room={room}
            connected={
              <>
                Verbunden · du bist <b>{isHost ? 'Spieler 1' : 'Spieler 2'}</b> · Raum <b>{room.code}</b>
              </>
            }
          />
        ) : null}
        <p className="game-hint" style={{ marginTop: 10 }}>
          90 Sekunden, abwechselnd · richtige Antwort = 100 Punkte, danach ist der andere dran.
        </p>
      </div>
    </GameStage>
  );
}
