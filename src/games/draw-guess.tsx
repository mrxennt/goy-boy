import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const WORDS = [
  'Pizza', 'Elefant', 'Schule', 'Rakete', 'Handy', 'Brille', 'Fahrrad', 'Regenschirm',
  'Pinguin', 'Tafel', 'Schneemann', 'Gitarre', 'Kaktus', 'Burg', 'Drache', 'Eiscreme',
  'Roboter', 'Sonne', 'Brücke', 'Krokodil', 'Zahnbürste', 'Geist', 'Vulkan', 'Baseball',
  'Kaffee', 'Wolkenkratzer', 'Mond', 'Fisch', 'Katze', 'Zug', 'Hubschrauber', 'Kürbis',
  'Schmetterling', 'Ritter', 'Ufo', 'Banane', 'Schlüssel', 'Trommel', 'Taucher', 'Kirche',
];

const COLORS = ['#f8fafc', '#22d3ee', '#f472b6', '#facc15', '#4ade80', '#8b5cf6'];
const SECONDS = 60;

export default function DrawGuess({ session, game }: GameProps) {
  const [phase, setPhase] = useState<'setup' | 'draw' | 'score' | 'over'>('setup');
  const [players, setPlayers] = useState(3);
  const [drawer, setDrawer] = useState(0);
  const [round, setRound] = useState(0);
  const [word, setWord] = useState('Pizza');
  const [left, setLeft] = useState(SECONDS);
  const [color, setColor] = useState(COLORS[0]);
  const [brush, setBrush] = useState(6);
  const [guessed, setGuessed] = useState<number[]>([]);
  const [scores, setScores] = useState<number[]>(Array.from({ length: 8 }, () => 0));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<number | null>(null);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const drawerRef = useRef(drawer);
  drawerRef.current = drawer;
  const playersRef = useRef(players);
  playersRef.current = players;

  const stop = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => () => stop(), []);

  const clearCanvas = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !canvasRef.current) return;
    ctx.fillStyle = '#0b0b14';
    ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
  };

  useEffect(() => {
    clearCanvas();
  }, [drawer, phase]);

  const startTurn = (who: number) => {
    stop();
    setDrawer(who);
    setWord(WORDS[Math.floor(Math.random() * WORDS.length)]);
    setGuessed([]);
    setLeft(SECONDS);
    setPhase('draw');
    clearCanvas();
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          stop();
          setPhase('score');
          sfx.point();
          return 0;
        }
        return value - 1;
      });
    }, 1000);
  };

  const startGame = () => {
    setScores(Array.from({ length: 8 }, () => 0));
    setRound(1);
    startTurn(0);
  };

  const finishRound = () => {
    const drawerPoints = guessed.length ? 2 : 0;
    const nextScores = scoresRef.current.map((value, index) => {
      if (index === drawerRef.current) return value + drawerPoints;
      return value + (guessed.includes(index) ? 1 : 0);
    });
    setScores(nextScores);
    const nextRound = round + 1;
    setRound(nextRound);
    if (nextRound > playersRef.current) {
      const max = Math.max(...nextScores.slice(0, playersRef.current));
      let winner = 0;
      nextScores.slice(0, playersRef.current).forEach((value, index) => {
        if (value === max) winner = index;
      });
      setPhase('over');
      const label = `Spieler ${winner + 1} gewinnt mit ${max} Punkten`;
      window.setTimeout(() => finishRef.current(max, label), 500);
      return;
    }
    startTurn((drawerRef.current + 1) % playersRef.current);
  };

  const position = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'draw') return;
    drawing.current = true;
    last.current = position(event);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || phase !== 'draw') return;
    const point = position(event);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !last.current) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = brush;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    last.current = point;
  };

  const up = () => {
    drawing.current = false;
    last.current = null;
  };

  const minutes = Math.floor(left / 60);
  const seconds = String(left % 60).padStart(2, '0');

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Zeichner <b>P{drawer + 1}</b></span>
          <span className="gstatus">Runde <b>{round}</b>/{players}</span>
          {phase === 'draw' ? <span className="gstatus warn">{minutes}:{seconds}</span> : null}
        </>
      }
    >
      <div className="ng-draw">
        {phase === 'setup' ? (
          <div className="ng-panel">
            <h3>Wer malt?</h3>
            <div className="ng-row">
              <button type="button" className="btn btn-ghost" onClick={() => setPlayers((value) => Math.max(3, value - 1))}>
                −
              </button>
              <b className="ng-count">{players}</b>
              <button type="button" className="btn btn-ghost" onClick={() => setPlayers((value) => Math.min(8, value + 1))}>
                +
              </button>
            </div>
            <p className="muted small">
              Jeder malt einmal. Der Zeichner sieht das Wort, die anderen raten laut — danach wird ehrlich angekreuzt, wer es hatte.
            </p>
            <button type="button" className="btn btn-primary" onClick={startGame}>
              Losmalen
            </button>
          </div>
        ) : null}

        {phase === 'draw' ? (
          <div className="ng-draw-body">
            <div className="ng-draw-word">
              <span className="muted tiny">Nur für Spieler {drawer + 1}</span>
              <b>{word}</b>
            </div>
            <canvas
              ref={canvasRef}
              width={640}
              height={360}
              className="ng-canvas ng-draw-canvas"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerLeave={up}
            />
            <div className="ng-row">
              {COLORS.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  className={`ng-swatch ${color === entry ? 'is-active' : ''}`}
                  style={{ background: entry }}
                  onClick={() => setColor(entry)}
                  aria-label={`Farbe ${entry}`}
                />
              ))}
              <select className="ng-input ng-select" value={brush} onChange={(event) => setBrush(Number(event.target.value))}>
                <option value={3}>dünn</option>
                <option value={6}>mittel</option>
                <option value={12}>dick</option>
              </select>
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearCanvas}>
                🧽 Löschen
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPhase('score')}>
                Zeit vorbei
              </button>
            </div>
          </div>
        ) : null}

        {phase === 'score' ? (
          <div className="ng-panel">
            <p className="ng-message">
              Das Wort war <b>{word}</b>. Wer hat es erraten?
            </p>
            <div className="ng-row ng-wrap">
              {Array.from({ length: players }, (_, index) => index)
                .filter((index) => index !== drawer)
                .map((index) => (
                  <button
                    key={index}
                    type="button"
                    className={`btn ${guessed.includes(index) ? 'btn-primary' : 'btn-outline'} btn-sm`}
                    onClick={() =>
                      setGuessed((previous) =>
                        previous.includes(index) ? previous.filter((value) => value !== index) : [...previous, index],
                      )
                    }
                  >
                    Spieler {index + 1}
                  </button>
                ))}
            </div>
            <button type="button" className="btn btn-primary" onClick={finishRound}>
              Punkte vergeben
            </button>
            <p className="muted small">Zeichner bekommt 2 Punkte, wenn mindestens einer geraten hat. Jeder Treffer zählt 1.</p>
          </div>
        ) : null}

        {phase === 'over' ? (
          <div className="ng-panel">
            <p className="ng-message">Spiel beendet. Neustart über den Neustart-Button oben.</p>
            <div className="ng-row ng-wrap">
              {scores.slice(0, players).map((value, index) => (
                <span key={index} className="ng-word-chip">
                  P{index + 1}: <b>{value}</b>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </GameStage>
  );
}
