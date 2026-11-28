import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { ModeBar, OnlinePanel } from '../components/OnlinePanel';
import { useCanvasSize, useKeys, useRafLoop } from '../lib/hooks';
import { useOnlineRoom } from '../lib/online-room';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';
import { drawBackdrop, drawGrid, drawText, fillRound, glowCircle } from './lib/canvas';

const CELL = 30;
const COLS = 22;
const ROWS = 14;
const W = COLS * CELL;
const H = ROWS * CELL;
const STEP_MS = 145;

type Vec = { x: number; y: number };

type SnakeState = {
  body: Vec[];
  dir: Vec;
  queue: Vec[];
  alive: boolean;
  eaten: number;
  color: string;
  glow: string;
};

function createSnake(start: Vec, dir: Vec, color: string, glow: string): SnakeState {
  return {
    body: [start, { x: start.x - dir.x, y: start.y - dir.y }, { x: start.x - dir.x * 2, y: start.y - dir.y * 2 }],
    dir,
    queue: [],
    alive: true,
    eaten: 0,
    color,
    glow,
  };
}

function freeCells(a: Vec[], b: Vec[]): Vec[] {
  const cells: Vec[] = [];
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      const taken = [...a, ...b].some((segment) => segment.x === x && segment.y === y);
      if (!taken) cells.push({ x, y });
    }
  }
  return cells;
}

function spawnFood(a: Vec[], b: Vec[]): Vec {
  const cells = freeCells(a, b);
  return cells[Math.floor(Math.random() * cells.length)] ?? { x: 1, y: 1 };
}

function turn(snake: SnakeState, next: Vec) {
  const base = snake.queue.length ? snake.queue[snake.queue.length - 1] : snake.dir;
  if (next.x === -base.x && next.y === -base.y) return;
  if (next.x === base.x && next.y === base.y) return;
  if (snake.queue.length < 2) snake.queue.push(next);
}

type Snap = {
  t: string;
  b1: Vec[];
  d1: Vec;
  e1: number;
  a1: boolean;
  b2: Vec[];
  d2: Vec;
  e2: number;
  a2: boolean;
  food: Vec;
};

export default function SnakeDuel({ session, game }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useCanvasSize(canvasRef, W, H);

  const [mode, setMode] = useState<'local' | 'online'>('local');
  const room = useOnlineRoom(receive, 'snake');
  const online = mode === 'online';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';

  const p1 = useRef<SnakeState>(createSnake({ x: 4, y: 3 }, { x: 1, y: 0 }, '#4ade80', 'rgba(74, 222, 128, 0.75)'));
  const p2 = useRef<SnakeState>(createSnake({ x: COLS - 5, y: ROWS - 4 }, { x: -1, y: 0 }, '#f472b6', 'rgba(244, 114, 182, 0.75)'));
  const food = useRef<Vec>({ x: 10, y: 6 });
  const acc = useRef(0);
  const over = useRef(false);
  const tickCount = useRef(0);
  /* the HUD is state so a mirrored board updates the numbers too */
  const [hud, setHud] = useState({ p1: 0, p2: 0 });

  function sendSnapshot() {
    if (!online || !isHost) return;
    const a = p1.current;
    const b = p2.current;
    room.send({
      t: 's',
      b1: a.body,
      d1: a.dir,
      e1: a.eaten,
      a1: a.alive,
      b2: b.body,
      d2: b.dir,
      e2: b.eaten,
      a2: b.alive,
      food: food.current,
    });
  }

  function receive(raw: unknown) {
    const data = raw as (Snap & { t?: string; d?: Vec; label?: string }) | null;
    if (!data || typeof data !== 'object') return;

    if (data.t === 'hello' && isHost) {
      reset();
      sendSnapshot();
      return;
    }
    if (data.t === 'dir' && isHost && data.d) {
      turn(p2.current, { x: Math.sign(data.d.x), y: Math.sign(data.d.y) });
      return;
    }
    if (data.t === 's' && !isHost) {
      const body = (list: Vec[] | undefined) =>
        Array.isArray(list) ? list.map((segment) => ({ x: segment.x, y: segment.y })) : [];
      p1.current = { ...p1.current, body: body(data.b1), dir: data.d1 ?? p1.current.dir, eaten: data.e1 ?? 0, alive: data.a1 ?? true, queue: [] };
      p2.current = { ...p2.current, body: body(data.b2), dir: data.d2 ?? p2.current.dir, eaten: data.e2 ?? 0, alive: data.a2 ?? true, queue: [] };
      if (data.food) food.current = { x: data.food.x, y: data.food.y };
      setHud({ p1: p1.current.eaten, p2: p2.current.eaten });
      return;
    }
    if (data.t === 'over' && !isHost && data.label) {
      session.finish(0, data.label);
    }
  }

  function reset() {
    p1.current = createSnake({ x: 4, y: 3 }, { x: 1, y: 0 }, '#4ade80', 'rgba(74, 222, 128, 0.75)');
    p2.current = createSnake({ x: COLS - 5, y: ROWS - 4 }, { x: -1, y: 0 }, '#f472b6', 'rgba(244, 114, 182, 0.75)');
    food.current = spawnFood(p1.current.body, p2.current.body);
    acc.current = 0;
    over.current = false;
    tickCount.current = 0;
    session.setScore(0);
    setHud({ p1: 0, p2: 0 });
    draw();
  }

  function drawSnake(snake: SnakeState) {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const total = snake.body.length;
    snake.body.forEach((segment, index) => {
      const t = index / Math.max(1, total - 1);
      const x = segment.x * CELL + 2;
      const y = segment.y * CELL + 2;
      const size = CELL - 4;
      ctx.save();
      ctx.globalAlpha = snake.alive ? 0.98 - t * 0.35 : 0.35;
      if (index === 0) {
        ctx.shadowColor = snake.glow;
        ctx.shadowBlur = 16;
      }
      fillRound(ctx, x, y, size, size, index === 0 ? 9 : 6, snake.color);
      ctx.restore();
      if (index === 0) {
        ctx.fillStyle = '#0b1020';
        const cx = x + size / 2;
        const cy = y + size / 2;
        const dx = snake.dir.x * 5;
        const dy = snake.dir.y * 5;
        if (snake.dir.x !== 0) {
          ctx.beginPath();
          ctx.arc(cx + dx, cy - 5, 2.4, 0, Math.PI * 2);
          ctx.arc(cx + dx, cy + 5, 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(cx - 5, cy + dy, 2.4, 0, Math.PI * 2);
          ctx.arc(cx + 5, cy + dy, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  function draw() {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawBackdrop(ctx, W, H, 'rgba(76, 29, 149, 0.3)');
    drawGrid(ctx, W, H, CELL, 'rgba(255,255,255,0.035)');

    const fx = food.current.x * CELL + CELL / 2;
    const fy = food.current.y * CELL + CELL / 2;
    const pulse = 1 + Math.sin(performance.now() / 220) * 0.12;
    glowCircle(ctx, fx, fy, 9 * pulse, '#facc15', 22);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
    ctx.fill();

    drawSnake(p1.current);
    drawSnake(p2.current);

    drawText(ctx, `P1 ${p1.current.eaten}`, 14, 24, 16, 'rgba(74, 222, 128, 0.95)', 'left', '800');
    drawText(ctx, `P2 ${p2.current.eaten}`, W - 14, 24, 16, 'rgba(244, 114, 182, 0.95)', 'right', '800');

    if (!p1.current.alive || !p2.current.alive) {
      drawText(ctx, 'Runde beendet', W / 2, H / 2 + 6, 22, '#e9d5ff', 'center', '800');
    }
  }

  function finishRound() {
    if (over.current) return;
    over.current = true;
    const a = p1.current;
    const b = p2.current;
    let label: string;
    if (a.alive && !b.alive) label = `Spieler 1 gewinnt ${a.eaten}:${b.eaten}`;
    else if (b.alive && !a.alive) label = `Spieler 2 gewinnt ${b.eaten}:${a.eaten}`;
    else label = `Unentschieden ${a.eaten}:${b.eaten}`;
    if (a.alive !== b.alive) sfx.win();
    else sfx.lose();
    if (online && isHost) room.send({ t: 'over', label });
    session.setScore(Math.max(a.eaten, b.eaten) * 10);
    session.finish(Math.max(a.eaten, b.eaten) * 10, label);
  }

  function moveSnake(snake: SnakeState, other: SnakeState): 'ok' | 'dead' | 'ate' {
    const nextDirection = snake.queue.shift();
    if (nextDirection) snake.dir = nextDirection;
    const head = snake.body[0];
    const nx = head.x + snake.dir.x;
    const ny = head.y + snake.dir.y;

    if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return 'dead';
    if (other.body[0].x === nx && other.body[0].y === ny) return 'dead';
    if (other.body.some((segment) => segment.x === nx && segment.y === ny)) return 'dead';

    const eats = food.current.x === nx && food.current.y === ny;
    const limit = eats ? snake.body.length : snake.body.length - 1;
    for (let i = 0; i < limit; i += 1) {
      if (snake.body[i].x === nx && snake.body[i].y === ny) return 'dead';
    }

    snake.body = [{ x: nx, y: ny }, ...snake.body];
    if (eats) {
      snake.eaten += 1;
      food.current = spawnFood(p1.current.body, p2.current.body);
      return 'ate';
    }
    snake.body.pop();
    return 'ok';
  }

  function tick() {
    if (over.current) return;
    tickCount.current += 1;

    const aResult = moveSnake(p1.current, p2.current);
    const bResult = moveSnake(p2.current, p1.current);

    if (aResult === 'dead') p1.current.alive = false;
    if (bResult === 'dead') p2.current.alive = false;
    if (aResult === 'ate' || bResult === 'ate') {
      sfx.point();
      session.setScore(Math.max(p1.current.eaten, p2.current.eaten) * 10);
    } else if (aResult === 'dead' || bResult === 'dead') {
      sfx.hit();
    }
    setHud({ p1: p1.current.eaten, p2: p2.current.eaten });
    sendSnapshot();
    if (!p1.current.alive || !p2.current.alive) finishRound();
  }

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  // a fresh room starts on an empty field
  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current) {
      if (isHost) reset();
      else room.send({ t: 'hello' });
    }
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  const steer = (snake: 'p1' | 'p2', next: Vec) => {
    turn(snake === 'p1' ? p1.current : p2.current, next);
  };

  useKeys({
    active: session.status === 'playing',
    prevent: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'w', 'a', 's', 'd'],
    down: (key) => {
      const dir: Vec | null =
        key === 'w' || key === 'W' ? { x: 0, y: -1 }
          : key === 's' || key === 'S' ? { x: 0, y: 1 }
            : key === 'a' || key === 'A' ? { x: -1, y: 0 }
              : key === 'd' || key === 'D' ? { x: 1, y: 0 }
                : null;
      if (dir) {
        // Online both play on their own keyboard with WASD; the host owns P1.
        if (online && !isHost) {
          if (connected) room.send({ t: 'dir', d: dir });
          return;
        }
        steer('p1', dir);
        return;
      }
      const arrow: Vec | null =
        key === 'ArrowUp' ? { x: 0, y: -1 }
          : key === 'ArrowDown' ? { x: 0, y: 1 }
            : key === 'ArrowLeft' ? { x: -1, y: 0 }
              : key === 'ArrowRight' ? { x: 1, y: 0 }
                : null;
      if (!arrow) return;
      if (online) {
        if (!isHost && connected) room.send({ t: 'dir', d: arrow });
        return;
      }
      steer('p2', arrow);
    },
  });

  useRafLoop((dt) => {
    // the guest only renders the host's field
    if (online && !isHost) {
      draw();
      return;
    }
    if (!online || connected) {
      acc.current += dt;
      if (acc.current >= STEP_MS) {
        acc.current = 0;
        tick();
      }
    }
    draw();
  }, session.status === 'playing');

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus" style={{ color: '#4ade80' }}>
            P1 <b>{hud.p1}</b>
          </span>
          <span className="gstatus" style={{ color: '#f472b6' }}>
            P2 <b>{hud.p2}</b>
          </span>
          {online ? (
            <span className="gstatus">
              {connected ? `🌐 du steuerst ${isHost ? 'P1 (grün)' : 'P2 (pink)'}` : '🌐 nicht verbunden'}
            </span>
          ) : null}
        </>
      }
    >
      <div className="game-wrap">
        <canvas ref={canvasRef} className="game-canvas" style={{ maxWidth: W }} />
        <ModeBar
          online={online}
          onLocal={() => {
            room.leave();
            setMode('local');
            reset();
          }}
          onOnline={() => {
            setMode('online');
            reset();
          }}
        />
        {online ? (
          <OnlinePanel
            room={room}
            connected={
              <>
                Verbunden · du steuerst <b>{isHost ? 'P1 (WASD)' : 'P2 (WASD)'}</b> · Raum <b>{room.code}</b>
              </>
            }
          />
        ) : null}
        <p className="game-hint">
          {online
            ? 'Du steuerst nur deine Schlange mit WASD · Wer zuerst in Wand, sich selbst oder den Gegner läuft, verliert.'
            : 'Spieler 1: WASD · Spieler 2: Pfeiltasten · Wer zuerst in Wand, sich selbst oder den Gegner läuft, verliert.'}
        </p>
      </div>
    </GameStage>
  );
}
