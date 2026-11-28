import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { useKeys } from '../lib/hooks';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const COLS = 44;
const ROWS = 26;
const CELL = 16;
const TICK = 72;

type Dir = { x: number; y: number };
type Phase = 'ready' | 'running' | 'roundOver' | 'over';

const START_A = { x: 4, y: ROWS / 2 };
const START_B = { x: COLS - 5, y: ROWS / 2 };

const key = (x: number, y: number) => `${x},${y}`;

export default function Tron({ session, game }: GameProps) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [scores, setScores] = useState({ a: 0, b: 0 });
  const [message, setMessage] = useState('Zwei Lichtspuren, eine Wand: Wer zuerst anstößt, verliert die Runde.');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const bodies = useRef<{ a: { x: number; y: number }[]; b: { x: number; y: number }[] }>({ a: [], b: [] });
  const dirA = useRef<Dir>({ x: 1, y: 0 });
  const dirB = useRef<Dir>({ x: -1, y: 0 });
  const pendingA = useRef<Dir | null>(null);
  const pendingB = useRef<Dir | null>(null);
  const phaseRef = useRef<Phase>('ready');
  phaseRef.current = phase;
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const timer = useRef<number | null>(null);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  const paint = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#07070d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(139,92,246,0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= COLS; x += 1) {
      ctx.beginPath();
      ctx.moveTo(x * CELL, 0);
      ctx.lineTo(x * CELL, ROWS * CELL);
      ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y += 1) {
      ctx.beginPath();
      ctx.moveTo(0, y * CELL);
      ctx.lineTo(COLS * CELL, y * CELL);
      ctx.stroke();
    }
    const drawBody = (body: { x: number; y: number }[], color: string) => {
      ctx.fillStyle = color;
      body.forEach((part) => ctx.fillRect(part.x * CELL + 1, part.y * CELL + 1, CELL - 2, CELL - 2));
    };
    drawBody(bodies.current.a, '#22d3ee');
    drawBody(bodies.current.b, '#f472b6');
  };

  const stopClock = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => stopClock(), []);

  const roundStart = () => {
    stopClock();
    bodies.current = { a: [{ ...START_A }], b: [{ ...START_B }] };
    dirA.current = { x: 1, y: 0 };
    dirB.current = { x: -1, y: 0 };
    pendingA.current = null;
    pendingB.current = null;
    setPhase('running');
    setMessage('Los!');

    timer.current = window.setInterval(() => {
      if (pendingA.current) {
        dirA.current = pendingA.current;
        pendingA.current = null;
      }
      if (pendingB.current) {
        dirB.current = pendingB.current;
        pendingB.current = null;
      }
      const a = bodies.current.a[bodies.current.a.length - 1];
      const b = bodies.current.b[bodies.current.b.length - 1];
      const nextA = { x: a.x + dirA.current.x, y: a.y + dirA.current.y };
      const nextB = { x: b.x + dirB.current.x, y: b.y + dirB.current.y };

      const occupied = new Set<string>();
      bodies.current.a.forEach((part) => occupied.add(key(part.x, part.y)));
      bodies.current.b.forEach((part) => occupied.add(key(part.x, part.y)));
      const outside = (p: { x: number; y: number }) => p.x < 0 || p.y < 0 || p.x >= COLS || p.y >= ROWS;
      const crashA = outside(nextA) || occupied.has(key(nextA.x, nextA.y));
      const crashB = outside(nextB) || occupied.has(key(nextB.x, nextB.y));

      if (crashA || crashB) {
        stopClock();
        const next = { ...scoresRef.current };
        if (crashA && crashB) {
          setMessage('Beide gleichzeitig – Runde unentschieden.');
        } else if (crashA) {
          next.b += 1;
          setMessage('Blau gewinnt die Runde!');
          sfx.point();
        } else {
          next.a += 1;
          setMessage('Cyan gewinnt die Runde!');
          sfx.point();
        }
        setScores(next);
        if (next.a >= 3 || next.b >= 3) {
          setPhase('over');
          const label = next.a >= 3 ? `Cyan gewinnt ${next.a}:${next.b}` : `Blau gewinnt ${next.b}:${next.a}`;
          window.setTimeout(() => finishRef.current(0, label), 700);
        } else {
          setPhase('roundOver');
        }
        paint();
        return;
      }

      bodies.current.a.push(nextA);
      bodies.current.b.push(nextB);
      paint();
    }, TICK);
  };

  useEffect(() => {
    paint();
  }, []);

  useEffect(() => {
    if (session.status === 'playing' && phase === 'ready') roundStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status, session.run]);

  useKeys({
    active: session.status === 'playing' && phase === 'running',
    down: (raw) => {
      const dir = raw.toLowerCase();
      if (['w', 'arrowup'].includes(dir) && dirA.current.y === 0) pendingA.current = { x: 0, y: -1 };
      if (['s', 'arrowdown'].includes(dir) && dirA.current.y === 0) pendingA.current = { x: 0, y: 1 };
      if (['a', 'arrowleft'].includes(dir) && dirA.current.x === 0) pendingA.current = { x: -1, y: 0 };
      if (['d', 'arrowright'].includes(dir) && dirA.current.x === 0) pendingA.current = { x: 1, y: 0 };
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (session.status !== 'playing' || phaseRef.current !== 'running') return;
      const k = event.key.toLowerCase();
      if ((k === 'arrowup' || k === 'i') && dirB.current.y === 0) pendingB.current = { x: 0, y: -1 };
      if ((k === 'arrowdown' || k === 'k') && dirB.current.y === 0) pendingB.current = { x: 0, y: 1 };
      if ((k === 'arrowleft' || k === 'j') && dirB.current.x === 0) pendingB.current = { x: -1, y: 0 };
      if ((k === 'arrowright' || k === 'l') && dirB.current.x === 0) pendingB.current = { x: 1, y: 0 };
      if (k.startsWith('arrow')) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session.status]);

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Cyan <b>{scores.a}</b></span>
          <span className="gstatus">Blau <b>{scores.b}</b></span>
        </>
      }
    >
      <div className="ng-tron">
        <canvas ref={canvasRef} width={COLS * CELL} height={ROWS * CELL} className="ng-canvas" />
        <p className="game-hint">{message}</p>
        <div className="ng-row">
          <span className="ng-key">Cyan: WASD</span>
          <span className="ng-key">Blau: Pfeiltasten / IJKL</span>
        </div>
        {phase === 'roundOver' ? (
          <button type="button" className="btn btn-primary" onClick={roundStart}>
            Nächste Runde
          </button>
        ) : null}
      </div>
    </GameStage>
  );
}
