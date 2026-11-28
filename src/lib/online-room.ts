/**
 * Two-player rooms without a server of our own.
 *
 * PeerJS only brokers the handshake; after that the two browsers talk directly
 * over an encrypted WebRTC channel. Rooms live exactly as long as both tabs are
 * open — nothing is stored, nothing is hosted.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Peer from 'peerjs';
import type { DataConnection } from 'peerjs';

export type RoomRole = 'host' | 'guest';
export type RoomStatus =
  | 'idle'
  | 'opening'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'closed'
  | 'error';

/** Every game gets its own id namespace so a code can never open the wrong board. */
export type RoomPrefix = 'ttt' | 'pong' | 'reaction' | 'ladders' | 'rapid' | 'snake' | 'arena' | 'hockey' | 'race' | 'chess';
/** No I, O, 0 or 1: codes get read out loud and typed by hand. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const CODE_LENGTH = 5;

const PING_MS = 3000;
const SILENCE_MS = 10000;

export function newRoomCode(): string {
  const bytes = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}

function describe(failure: { type?: string } | null | undefined): string {
  switch (failure?.type) {
    case 'peer-unavailable':
      return 'Kein Raum mit diesem Code. Prüf die fünf Zeichen.';
    case 'unavailable-id':
      return 'Der Code ist gerade vergeben – bitte nochmal versuchen.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Der Vermittlungsserver antwortet gerade nicht. Versuch es später nochmal.';
    case 'browser-incompatible':
      return 'Dieser Browser kann keine direkten Verbindungen aufbauen.';
    default:
      return 'Die Verbindung ist fehlgeschlagen.';
  }
}

export type OnlineRoom = {
  role: RoomRole | null;
  code: string;
  status: RoomStatus;
  error: string | null;
  host: () => void;
  join: (code: string) => void;
  leave: () => void;
  send: (message: unknown) => void;
};

export function useOnlineRoom(onMessage: (message: unknown) => void, prefix: RoomPrefix = 'ttt'): OnlineRoom {
  const [role, setRole] = useState<RoomRole | null>(null);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<RoomStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  /** When the last message arrived, so a vanished opponent can be noticed. */
  const lastSeen = useRef(0);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const hostRef = useRef<() => void>(() => {});
  const attempts = useRef(0);

  const teardown = useCallback(() => {
    const conn = connRef.current;
    connRef.current = null;
    if (conn) {
      try {
        conn.close();
      } catch {
        /* already gone */
      }
    }
    const peer = peerRef.current;
    peerRef.current = null;
    if (peer) {
      try {
        peer.destroy();
      } catch {
        /* already gone */
      }
    }
  }, []);

  const attach = useCallback((conn: DataConnection) => {
    connRef.current = conn;
    conn.on('open', () => {
      setError(null);
      setStatus('connected');
    });
    conn.on('data', (data) => {
      lastSeen.current = Date.now();
      const kind = (data as { t?: string } | null)?.t;
      // Keepalive stays inside the room layer; the game never sees it.
      if (kind === 'ping') {
        try {
          conn.send({ t: 'pong' });
        } catch {
          /* channel already closing */
        }
        return;
      }
      if (kind === 'pong') return;
      handler.current(data);
    });
    conn.on('close', () => {
      if (connRef.current !== conn) return;
      connRef.current = null;
      setStatus((current) => (current === 'connected' ? 'closed' : current));
    });
  }, []);

  const host = useCallback(() => {
    teardown();
    attempts.current += 1;
    setRole('host');
    setError(null);
    const room = newRoomCode();
    setCode(room);
    setStatus('opening');

    const peer = new Peer(`goyboy-${prefix}-${room}`);
    peerRef.current = peer;
    peer.on('open', () => setStatus((current) => (current === 'opening' ? 'waiting' : current)));
    peer.on('connection', (conn) => {
      if (connRef.current) {
        conn.close();
        return;
      }
      attach(conn);
    });
    peer.on('disconnected', () => {
      if (!connRef.current && peerRef.current === peer) peer.reconnect();
    });
    peer.on('error', (failure) => {
      if (peerRef.current !== peer) return;
      // A taken code just means somebody else is already hosting: roll a new one.
      if (failure.type === 'unavailable-id' && attempts.current < 3) {
        hostRef.current();
        return;
      }
      setError(describe(failure));
      setStatus('error');
    });
  }, [attach, teardown, prefix]);
  hostRef.current = host;

  const join = useCallback(
    (raw: string) => {
      const room = normalizeCode(raw);
      teardown();
      attempts.current = 0;
      setError(null);
      setRole('guest');
      setCode(room);
      if (room.length !== CODE_LENGTH) {
        setError(`Der Code hat ${CODE_LENGTH} Zeichen.`);
        setStatus('error');
        return;
      }
      setStatus('connecting');

      const peer = new Peer();
      peerRef.current = peer;
      peer.on('open', () => {
        if (peerRef.current !== peer) return;
        attach(peer.connect(`goyboy-${prefix}-${room}`, { reliable: true }));
      });
      peer.on('error', (failure) => {
        if (peerRef.current !== peer) return;
        setError(describe(failure));
        setStatus('error');
      });
    },
    [attach, teardown, prefix],
  );

  const leave = useCallback(() => {
    teardown();
    setRole(null);
    setCode('');
    setError(null);
    setStatus('idle');
  }, [teardown]);

  const send = useCallback((message: unknown) => {
    const conn = connRef.current;
    if (!conn || !conn.open) return;
    try {
      conn.send(message);
    } catch {
      /* the channel closed between the check and the send */
    }
  }, []);

  // A closed tab does not always close the data channel in time, so both sides
  // ping each other and give up once nothing has arrived for a while. Hidden
  // tabs are exempt: browsers throttle their timers and would cry wolf.
  useEffect(() => {
    if (status !== 'connected') return;
    lastSeen.current = Date.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSeen.current > SILENCE_MS) {
        teardown();
        setStatus('closed');
        return;
      }
      send({ t: 'ping' });
    }, PING_MS);
    return () => window.clearInterval(timer);
  }, [status, send, teardown]);

  useEffect(() => teardown, [teardown]);

  return { role, code, status, error, host, join, leave, send };
}
