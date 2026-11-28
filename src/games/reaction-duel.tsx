import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { ModeBar, OnlinePanel } from '../components/OnlinePanel';
import { useKeys } from '../lib/hooks';
import { useOnlineRoom } from '../lib/online-room';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

type Phase = 'idle' | 'waiting' | 'go' | 'over';

export default function ReactionDuel({ session, game }: GameProps) {
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const room = useOnlineRoom(receive, 'reaction');
  const online = mode === 'online';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';

  const [phase, setPhase] = useState<Phase>('idle');
  const [scores, setScores] = useState({ p1: 0, p2: 0 });
  const [message, setMessage] = useState('Drückt eine der Tasten, um die erste Runde zu starten.');
  const [lastTime, setLastTime] = useState<number | null>(null);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const startAt = useRef(0);
  const timers = useRef<number[]>([]);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  function resetDuel() {
    clearTimers();
    setScores({ p1: 0, p2: 0 });
    scoresRef.current = { p1: 0, p2: 0 };
    setPhase('idle');
    setMessage('Drückt eine der Tasten, um die erste Runde zu starten.');
    setLastTime(null);
  }

  function startRound() {
    clearTimers();
    setLastTime(null);
    setMessage('Warte auf Grün …');
    setPhase('waiting');
    const delay = 900 + Math.random() * 2300;
    later(() => {
      startAt.current = performance.now();
      setPhase('go');
      setMessage('JETZT!');
      sfx.point();
    }, delay);
  }

  function award(player: 1 | 2, note: string) {
    const next = { ...scoresRef.current };
    if (player === 1) next.p1 += 1;
    else next.p2 += 1;
    scoresRef.current = next;
    setScores(next);
    setPhase('over');
    setMessage(note);
    if (next.p1 >= 3 || next.p2 >= 3) {
      const label =
        next.p1 >= 3 ? `Spieler 1 gewinnt ${next.p1}:${next.p2}` : `Spieler 2 gewinnt ${next.p2}:${next.p1}`;
      if (online && isHost) room.send({ t: 'over', label });
      later(() => {
        finishRef.current(0, label);
      }, 900);
    } else {
      later(startRound, 1700);
    }
  }

  function press(player: 1 | 2) {
    if (session.status !== 'playing') return;
    if (phaseRef.current === 'idle' || phaseRef.current === 'over') return;
    if (phaseRef.current === 'waiting') {
      const other = player === 1 ? 2 : 1;
      sfx.error();
      award(other, `Zu früh gedrückt! Punkt für Spieler ${other}.`);
      return;
    }
    if (phaseRef.current === 'go') {
      const ms = Math.round(performance.now() - startAt.current);
      setLastTime(ms);
      sfx.win();
      award(player, `Spieler ${player} war in ${ms} ms schnell!`);
    }
  }

  function receive(raw: unknown) {
    const data = raw as
      | { t?: string; phase?: Phase; p1?: number; p2?: number; message?: string; lastTime?: number | null; label?: string }
      | null;
    if (!data || typeof data !== 'object') return;

    // everything is decided by the host; the guest only asks and reports
    if (data.t === 'start' && isHost) {
      startRound();
      return;
    }
    if (data.t === 'press' && isHost) {
      press(2);
      return;
    }
    if (data.t === 's' && !isHost) {
      if (data.phase) {
        if (data.phase === 'go' && phaseRef.current !== 'go') sfx.point();
        setPhase(data.phase);
      }
      const next = { p1: data.p1 ?? 0, p2: data.p2 ?? 0 };
      scoresRef.current = next;
      setScores(next);
      if (data.message) setMessage(data.message);
      setLastTime(data.lastTime ?? null);
      return;
    }
    if (data.t === 'over' && !isHost && data.label) {
      session.finish(0, data.label);
    }
  }

  // the host keeps the guest in sync with the round it is running
  useEffect(() => {
    if (!online || !isHost || room.status !== 'connected') return;
    room.send({ t: 's', phase, p1: scores.p1, p2: scores.p2, message, lastTime });
  }, [online, isHost, room.status, phase, scores, message, lastTime]);

  useEffect(() => {
    resetDuel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  // a new room always starts from zero on both sides
  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current && isHost) resetDuel();
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  useKeys({
    active: session.status === 'playing',
    down: (key) => {
      const normalised = key.toLowerCase();
      if (online) {
        if (!connected) return;
        if (isHost) {
          if (normalised === 'f') press(1);
        } else if (normalised === 'f' || normalised === 'k') {
          room.send({ t: 'press' });
        }
        return;
      }
      if (normalised === 'f') press(1);
      else if (normalised === 'k') press(2);
    },
  });

  const waiting = phase === 'waiting';
  const go = phase === 'go';
  const names: [string, string] = online
    ? isHost
      ? ['Du', 'Gegner']
      : ['Gegner', 'Du']
    : ['Spieler 1', 'Spieler 2'];
  const keyLabels: [string, string] = online ? ['F', 'F'] : ['F', 'K'];
  const roundStart = () => {
    if (online && !isHost) {
      room.send({ t: 'start' });
      return;
    }
    startRound();
  };

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">{names[0]} <b>{scores.p1}</b></span>
          <span className="gstatus">{names[1]} <b>{scores.p2}</b></span>
          {online ? (
            <span className="gstatus">{connected ? '🌐 verbunden' : '🌐 nicht verbunden'}</span>
          ) : null}
        </>
      }
    >
      <div className={`duel ${waiting ? 'is-waiting' : ''} ${go ? 'is-go' : ''}`}>
        <div className="duel-stage">
          <p className="duel-kicker">{waiting ? 'Noch nicht drücken' : go ? 'Drück jetzt!' : 'Bereit?'}</p>
          <h3 className="duel-title">
            {waiting ? '🔴' : go ? '🟢' : phase === 'over' ? '⏱' : '⚡'}
          </h3>
          <p className="duel-message">{message}</p>
          {lastTime !== null ? <p className="duel-time">{lastTime} ms</p> : null}
          {phase === 'idle' ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={roundStart}
              disabled={online && !connected}
            >
              Runde starten
            </button>
          ) : null}
        </div>
        <div className="duel-players">
          <div className="duel-player">
            <span className="duel-key">{keyLabels[0]}</span>
            <div>
              <b>{names[0]}</b>
              <div className="duel-dots">
                {[0, 1, 2].map((index) => (
                  <span key={index} className={scores.p1 > index ? 'is-on' : ''} />
                ))}
              </div>
            </div>
          </div>
          <div className="duel-player">
            <span className="duel-key">{keyLabels[1]}</span>
            <div>
              <b>{names[1]}</b>
              <div className="duel-dots p2">
                {[0, 1, 2].map((index) => (
                  <span key={index} className={scores.p2 > index ? 'is-on' : ''} />
                ))}
              </div>
            </div>
          </div>
        </div>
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
                Verbunden · du bist <b>{isHost ? names[0] : names[1]}</b> · Raum <b>{room.code}</b>
              </>
            }
          />
        ) : null}
        <p className="game-hint" style={{ marginTop: 10 }}>
          {online
            ? 'Beide drücken F · Best of five · zu früh drücken gibt den Punkt ab · der Host startet die Runden.'
            : 'Best of five · zu früh drücken gibt den Punkt ab'}
        </p>
      </div>
    </GameStage>
  );
}
