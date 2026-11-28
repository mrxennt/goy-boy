import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const ZONES = [
  'oben links',
  'oben mitte',
  'oben rechts',
  'unten links',
  'unten mitte',
  'unten rechts',
];

const SHOTS = 5;

export default function PenaltyDuel({ session, game }: GameProps) {
  const [shot, setShot] = useState(0);
  const [goals, setGoals] = useState(0);
  const [saved, setSaved] = useState(0);
  const [message, setMessage] = useState('Wähle eine Ecke. Der Torwart rät – aber er rät nicht immer schlecht.');
  const [keeperZone, setKeeperZone] = useState<number | null>(null);
  const [ballZone, setBallZone] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const timers = useRef<number[]>([]);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const goalsRef = useRef(goals);
  goalsRef.current = goals;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const shotRef = useRef(shot);
  shotRef.current = shot;

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };
  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  const reset = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setShot(0);
    setGoals(0);
    setSaved(0);
    setKeeperZone(null);
    setBallZone(null);
    setBusy(false);
    setMessage('Wähle eine Ecke. Der Torwart rät – aber er rät nicht immer schlecht.');
  };

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  const shoot = (zone: number) => {
    if (busy || session.status !== 'playing' || shotRef.current >= SHOTS) return;
    setBusy(true);
    setBallZone(zone);
    // the keeper picks late, like a real one: he leans to a side first
    const keeper = Math.floor(Math.random() * ZONES.length);
    setKeeperZone(keeper);

    later(() => {
      const scored = keeper !== zone;
      if (scored) {
        setGoals((value) => value + 1);
        setMessage(`Tor! Der Torwart lag in ${ZONES[keeper]}.`);
        sfx.win();
      } else {
        setSaved((value) => value + 1);
        setMessage(`Gehalten! Er stand genau in ${ZONES[keeper]}.`);
        sfx.lose();
      }
      const nextShot = shotRef.current + 1;
      setShot(nextShot);
      later(() => {
        setKeeperZone(null);
        setBallZone(null);
        setBusy(false);
        if (nextShot >= SHOTS) {
          const total = goalsRef.current + (scored ? 1 : 0);
          const label =
            total >= 4 ? `${total} von ${SHOTS} – kalte Nerven!` : total >= 2 ? `${total} von ${SHOTS} getroffen.` : `Nur ${total} von ${SHOTS} – der Torwart lacht.`;
          setMessage(label);
          later(() => finishRef.current(total, label), 600);
        } else {
          setMessage('Nächster Schuss.');
        }
      }, 900);
    }, 420);
  };

  const ballPosition = (zone: number | null) => {
    if (zone === null) return { left: '50%', top: '76%' };
    const col = zone % 3;
    const row = Math.floor(zone / 3);
    return { left: `${30 + col * 20}%`, top: row === 0 ? '30%' : '55%' };
  };

  const ball = ballPosition(ballZone);

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Schuss <b>{Math.min(shot + 1, SHOTS)}</b>/{SHOTS}</span>
          <span className="gstatus">Tore <b>{goals}</b></span>
          <span className="gstatus">Gehalten <b>{saved}</b></span>
        </>
      }
    >
      <div className="ng-penalty">
        <div className="ng-goal">
          <div className="ng-goal-net" />
          <div className="ng-goal-grid">
            {ZONES.map((zone, index) => (
              <button
                key={zone}
                type="button"
                className={`ng-goal-zone ${keeperZone === index ? 'is-keeper' : ''} ${ballZone === index ? 'is-target' : ''}`}
                onClick={() => shoot(index)}
                disabled={busy || shot >= SHOTS}
                aria-label={zone}
              />
            ))}
          </div>
          <div className="ng-keeper" data-zone={keeperZone ?? undefined}>
            {keeperZone !== null ? '🧤' : ''}
          </div>
          <div className="ng-ball" style={{ left: ball.left, top: ball.top }} />
        </div>
        <p className="ng-message">{message}</p>
        <div className="ng-row ng-goal-labels">
          {ZONES.map((zone) => (
            <span key={zone} className="ng-key">{zone}</span>
          ))}
        </div>
      </div>
    </GameStage>
  );
}
