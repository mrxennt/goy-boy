import { useEffect, useRef } from 'react';
import { GameStage } from '../components/GameStage';
import { useCanvasSize, useKeys, useRafLoop } from '../lib/hooks';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';
import { drawBackdrop, drawText, fillRound } from './lib/canvas';

/** Top-down circuit race: three laps against three AI cars. */

const W = 900;
const H = 600;
const HALF = 54;
const LAPS = 3;
const CAR_L = 30;
const CAR_W = 19;
const MAX_SPEED = 250;
const GRASS_SPEED = 115;
const COUNTDOWN = 3.2;

type Pt = { x: number; y: number };

type Car = {
  id: number;
  x: number;
  y: number;
  angle: number;
  speed: number;
  index: number;
  progress: number;
  color: string;
  player: boolean;
  skill: number;
};

/* A wide stadium circuit: no two parts of the road come near each other, so
   off-track checks and lap counting stay unambiguous. */
const CONTROLS: Pt[] = [
  { x: 260, y: 110 },
  { x: 450, y: 108 },
  { x: 640, y: 110 },
  { x: 779, y: 240 },
  { x: 780, y: 360 },
  { x: 640, y: 490 },
  { x: 450, y: 492 },
  { x: 260, y: 490 },
  { x: 121, y: 360 },
  { x: 120, y: 240 },
];

function catmullRom(points: Pt[], steps: number): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return out;
}

/** Even spacing around the lap keeps index math and lap counting simple. */
function resample(points: Pt[], count: number): Pt[] {
  const lengths: number[] = [0];
  let total = 0;
  for (let i = 1; i <= points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i % points.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    lengths.push(total);
  }
  const out: Pt[] = [];
  let cursor = 1;
  for (let k = 0; k < count; k += 1) {
    const target = (total * k) / count;
    while (cursor < lengths.length - 1 && lengths[cursor] < target) cursor += 1;
    const a = points[cursor - 1];
    const b = points[cursor % points.length];
    const span = lengths[cursor] - lengths[cursor - 1] || 1;
    const t = (target - lengths[cursor - 1]) / span;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

const PATH = resample(catmullRom(CONTROLS, 40), 460);
const N = PATH.length;

function angleAt(index: number): number {
  const a = PATH[(index + N) % N];
  const b = PATH[(index + 6) % N];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function nearestIndex(x: number, y: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < N; i += 1) {
    const dx = PATH[i].x - x;
    const dy = PATH[i].y - y;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function offTrack(x: number, y: number): boolean {
  const i = nearestIndex(x, y);
  return Math.hypot(PATH[i].x - x, PATH[i].y - y) > HALF - CAR_W * 0.6;
}

function curveSlowdown(index: number): number {
  const turn = Math.abs(normalizeAngle(angleAt(index + 14) - angleAt(index)));
  return 1 - Math.min(0.25, turn * 0.85);
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

function makeCar(id: number, lane: number): Car {
  const startIndex = (N - 4 - lane * 3 + N) % N;
  const center = PATH[startIndex];
  const heading = angleAt(startIndex);
  const lateral = lane % 2 === 0 ? -22 : 22;
  return {
    id,
    x: center.x + Math.cos(heading + Math.PI / 2) * lateral,
    y: center.y + Math.sin(heading + Math.PI / 2) * lateral,
    angle: heading,
    speed: 0,
    index: startIndex,
    progress: -(N - startIndex),
    color: id === 0 ? '#22d3ee' : ['#f472b6', '#facc15', '#4ade80'][id - 1],
    player: id === 0,
    skill: id === 0 ? 1 : [0.965, 0.985, 1.005][id - 1],
  };
}

export default function GrandPrix({ session, game }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useCanvasSize(canvasRef, W, H);

  const cars = useRef<Car[]>([]);
  const keys = useRef<Set<string>>(new Set());
  const countdown = useRef(COUNTDOWN);
  const raceTime = useRef(0);
  const finished = useRef(false);
  const lastTick = useRef(4);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  function reset() {
    /* The player starts at the back of the grid and has to work forward. */
    cars.current = [makeCar(0, 3), makeCar(1, 0), makeCar(2, 1), makeCar(3, 2)];
    countdown.current = COUNTDOWN;
    raceTime.current = 0;
    finished.current = false;
    lastTick.current = 4;
    keys.current.clear();
    session.setScore(0);
  }

  function placeOf(player: Car): number {
    return 1 + cars.current.filter((car) => !car.player && car.progress > player.progress).length;
  }

  function finishRace(player: Car) {
    if (finished.current) return;
    finished.current = true;
    const place = placeOf(player);
    const seconds = raceTime.current;
    const score = Math.max(50, Math.round(1200 - seconds * 8 + (4 - place) * 250));
    session.setScore(score);
    sfx.win();
    finishRef.current(score, place === 1 ? 'Sieg! Platz 1 von 4' : `Zieleinlauf · Platz ${place} von 4`);
  }

  function advanceProgress(car: Car) {
    const index = nearestIndex(car.x, car.y);
    const delta = normalizeAngle(((index - car.index) / N) * Math.PI * 2) * (N / (Math.PI * 2));
    car.progress += delta;
    car.index = index;
  }

  function drivePlayer(car: Car, dt: number) {
    const holding = keys.current;
    const gas = holding.has('ArrowUp') || holding.has('w');
    const brake = holding.has('ArrowDown') || holding.has('s');
    const steer = (holding.has('ArrowRight') || holding.has('d') ? 1 : 0) - (holding.has('ArrowLeft') || holding.has('a') ? 1 : 0);

    const cap = offTrack(car.x, car.y) ? GRASS_SPEED : MAX_SPEED;
    if (gas) car.speed += 210 * dt;
    if (brake) car.speed -= 320 * dt;
    car.speed -= car.speed * 0.55 * dt;
    car.speed = Math.max(0, Math.min(cap, car.speed));

    if (car.speed > 8) {
      const grip = 0.55 + 0.45 * Math.min(1, car.speed / 140);
      car.angle += steer * 3 * grip * dt;
    }
    car.x += Math.cos(car.angle) * car.speed * dt;
    car.y += Math.sin(car.angle) * car.speed * dt;
  }

  function driveAi(car: Car, player: Car, dt: number) {
    const lookahead = 12 + Math.round(car.speed * 0.07);
    const target = PATH[(car.index + lookahead) % N];
    const targetAngle = Math.atan2(target.y - car.y, target.x - car.x);
    const diff = normalizeAngle(targetAngle - car.angle);
    car.angle += Math.max(-2.9 * dt, Math.min(2.9 * dt, diff * 3.4 * dt));

    const gap = car.progress - player.progress;
    const rubber = gap < -50 ? 1.12 : gap > 55 ? 0.93 : 1;
    const targetSpeed = 238 * car.skill * curveSlowdown(car.index) * rubber;
    if (car.speed < targetSpeed) car.speed += 190 * dt;
    else car.speed -= 260 * dt;
    car.speed = Math.max(0, Math.min(MAX_SPEED, car.speed));

    car.x += Math.cos(car.angle) * car.speed * dt;
    car.y += Math.sin(car.angle) * car.speed * dt;
  }

  function separateCars(dt: number) {
    for (let i = 0; i < cars.current.length; i += 1) {
      for (let j = i + 1; j < cars.current.length; j += 1) {
        const a = cars.current[i];
        const b = cars.current[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const min = 26;
        if (dist > 0 && dist < min) {
          const push = (min - dist) / 2;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          /* A bump costs speed per second, not per frame: touching a rival
             for a moment must not stop the car dead. */
          const damp = 1 - Math.min(0.5, 2.2 * dt);
          a.speed *= damp;
          b.speed *= damp;
        }
      }
    }
  }

  function update(dtMs: number) {
    const dt = Math.min(48, dtMs) / 1000;
    const player = cars.current[0];
    if (!player) return;

    if (countdown.current > 0) {
      const before = Math.ceil(countdown.current);
      countdown.current -= dt;
      const after = Math.ceil(countdown.current);
      if (after !== before && after > 0 && after < lastTick.current) {
        lastTick.current = after;
        sfx.pick();
      }
      if (countdown.current <= 0) sfx.start();
      return;
    }

    raceTime.current += dt;

    for (const car of cars.current) {
      if (car.player) drivePlayer(car, dt);
      else driveAi(car, player, dt);
      advanceProgress(car);
    }
    separateCars(dt);

    if (player.progress >= LAPS * N) finishRace(player);
  }

  function drawTrack(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const trace = () => {
      ctx.beginPath();
      PATH.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      ctx.closePath();
    };

    trace();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = HALF * 2 + 22;
    ctx.stroke();

    trace();
    ctx.strokeStyle = '#0c1020';
    ctx.lineWidth = HALF * 2 + 8;
    ctx.stroke();

    trace();
    ctx.strokeStyle = '#171a2e';
    ctx.lineWidth = HALF * 2;
    ctx.stroke();

    trace();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
    ctx.lineWidth = HALF * 2 - 6;
    ctx.setLineDash([26, 20]);
    ctx.stroke();
    ctx.setLineDash([]);

    trace();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([16, 22]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Start / finish line.
    const start = PATH[0];
    const heading = angleAt(0);
    ctx.save();
    ctx.translate(start.x, start.y);
    ctx.rotate(heading);
    const cell = 9;
    const rows = 2;
    const cols = Math.floor((HALF * 2) / cell);
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#f8fafc' : '#0b1020';
        ctx.fillRect(-rows * cell * 0.5 + row * cell, -HALF + col * cell, cell, cell);
      }
    }
    ctx.restore();
    ctx.restore();
  }

  function drawCar(ctx: CanvasRenderingContext2D, car: Car, isPlayer: boolean) {
    ctx.save();
    ctx.translate(car.x, car.y);
    /* The sprite's nose points along +y in local space, so subtract a quarter
       turn: the car faces the direction it actually drives. */
    ctx.rotate(car.angle - Math.PI / 2);
    ctx.shadowColor = car.color;
    ctx.shadowBlur = isPlayer ? 18 : 10;
    fillRound(ctx, -CAR_W / 2, -CAR_L / 2, CAR_W, CAR_L, 5, car.color);
    ctx.shadowBlur = 0;
    fillRound(ctx, -CAR_W / 2 + 3, CAR_L / 2 - 15, CAR_W - 6, 10, 3, 'rgba(6, 9, 20, 0.8)');
    fillRound(ctx, -CAR_W / 2 + 3, -CAR_L / 2 + 4, CAR_W - 6, 5, 2, 'rgba(6, 9, 20, 0.55)');
    ctx.restore();

    if (isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - CAR_L / 2 - 7);
      ctx.fillStyle = '#e9d5ff';
      ctx.beginPath();
      ctx.moveTo(0, 5);
      ctx.lineTo(-5, -3);
      ctx.lineTo(5, -3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function draw() {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;

    drawBackdrop(ctx, W, H, 'rgba(14, 116, 144, 0.28)', '#05070f');

    // Grass texture.
    ctx.fillStyle = 'rgba(34, 197, 94, 0.045)';
    for (let y = 0; y < H; y += 44) {
      for (let x = (y / 44) % 2 === 0 ? 0 : 22; x < W; x += 44) {
        ctx.fillRect(x, y, 22, 44);
      }
    }

    drawTrack(ctx);

    const player = cars.current[0];
    if (!player) return;
    for (const car of cars.current) drawCar(ctx, car, car.player);

    // HUD
    ctx.fillStyle = 'rgba(6, 9, 20, 0.72)';
    fillRound(ctx, 16, 14, 196, 74, 14, 'rgba(6, 9, 20, 0.72)');
    drawText(ctx, `RUNDE ${Math.min(LAPS, Math.max(1, Math.floor(player.progress / N) + 1))}/${LAPS}`, 30, 36, 15, '#e9d5ff', 'left', '800');
    drawText(ctx, `PLATZ ${placeOf(player)}/4`, 30, 60, 15, '#22d3ee', 'left', '800');
    drawText(ctx, formatTime(raceTime.current), 198, 36, 15, '#f8fafc', 'right', '800');
    const onGrass = offTrack(player.x, player.y);
    drawText(ctx, onGrass ? 'Gras' : 'Asphalt', 198, 60, 12, onGrass ? '#fbbf24' : '#94a3b8', 'right', '700');

    if (countdown.current > 0) {
      const label = countdown.current > 3 ? '3' : countdown.current > 2 ? '2' : countdown.current > 1 ? '1' : 'GO!';
      ctx.fillStyle = 'rgba(3, 6, 15, 0.45)';
      ctx.fillRect(0, 0, W, H);
      drawText(ctx, label, W / 2, H / 2 - 10, 96, label === 'GO!' ? '#4ade80' : '#f8fafc', 'center', '900');
      drawText(ctx, 'Pfeiltasten oder WASD', W / 2, H / 2 + 62, 16, '#c4b5fd', 'center', '700');
    }
  }

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  useKeys({
    active: session.status === 'playing',
    prevent: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '],
    down: (key) => keys.current.add(key.length === 1 ? key.toLowerCase() : key),
    up: (key) => keys.current.delete(key.length === 1 ? key.toLowerCase() : key),
  });

  useEffect(() => {
    if (session.status !== 'playing') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') session.pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session.status, session.pause]);

  useRafLoop((dt) => {
    update(dt);
    draw();
  }, session.status === 'playing');

  const control = (key: string, down: boolean) => {
    if (down) keys.current.add(key);
    else keys.current.delete(key);
  };

  return (
    <GameStage game={game} session={session}>
      <div className="game-wrap">
        <canvas ref={canvasRef} className="game-canvas" style={{ maxWidth: W }} />
        <div className="drift-pad">
          <button
            type="button"
            className="touch-btn"
            onPointerDown={() => control('ArrowLeft', true)}
            onPointerUp={() => control('ArrowLeft', false)}
            onPointerLeave={() => control('ArrowLeft', false)}
            aria-label="Links lenken"
          >
            ◀
          </button>
          <button
            type="button"
            className="touch-btn"
            onPointerDown={() => control('ArrowUp', true)}
            onPointerUp={() => control('ArrowUp', false)}
            onPointerLeave={() => control('ArrowUp', false)}
            aria-label="Gas"
          >
            ▲
          </button>
          <button
            type="button"
            className="touch-btn"
            onPointerDown={() => control('ArrowDown', true)}
            onPointerUp={() => control('ArrowDown', false)}
            onPointerLeave={() => control('ArrowDown', false)}
            aria-label="Bremse"
          >
            ▼
          </button>
          <button
            type="button"
            className="touch-btn"
            onPointerDown={() => control('ArrowRight', true)}
            onPointerUp={() => control('ArrowRight', false)}
            onPointerLeave={() => control('ArrowRight', false)}
            aria-label="Rechts lenken"
          >
            ▶
          </button>
        </div>
        <p className="game-hint">↑ Gas · ↓ Bremse · ← → lenken · ESC pausiert. Gras kostet Tempo, drei Runden entscheiden.</p>
      </div>
    </GameStage>
  );
}
