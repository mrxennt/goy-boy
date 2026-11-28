import { useState, type ReactNode } from 'react';
import { CODE_LENGTH, normalizeCode, type OnlineRoom } from '../lib/online-room';

/**
 * The room UI every game shares: create/join a code, show who is connected.
 * The game only supplies the line describing what you play.
 */
export function OnlinePanel({ room, connected }: { room: OnlineRoom; connected?: ReactNode }) {
  const [codeInput, setCodeInput] = useState('');

  return (
    <div className="online-panel">
      {room.status === 'connected' ? (
        <>
          <p className="online-line">
            <span className="online-dot" />{' '}
            {connected ?? (
              <>
                Verbunden · Raum <b>{room.code}</b>
              </>
            )}
          </p>
          <button type="button" className="gbtn" onClick={room.leave}>
            Verbindung trennen
          </button>
        </>
      ) : room.status === 'waiting' ? (
        <>
          <p className="online-line">Code für deinen Gegner:</p>
          <div className="room-code">{room.code}</div>
          <p className="game-hint">Dein Gegenüber öffnet dasselbe Spiel, wählt Online und gibt den Code ein.</p>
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
  );
}

/** Lokal / Online switch that every online-capable game shares. */
export function ModeBar({
  online,
  onLocal,
  onOnline,
}: {
  online: boolean;
  onLocal: () => void;
  onOnline: () => void;
}) {
  return (
    <div className="game-toolbar">
      <button type="button" className={`gbtn ${!online ? 'is-active' : ''}`} onClick={onLocal}>
        👥 Lokal
      </button>
      <button type="button" className={`gbtn ${online ? 'is-active' : ''}`} onClick={onOnline}>
        🌐 Online
      </button>
    </div>
  );
}
