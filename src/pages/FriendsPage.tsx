import { useCallback, useEffect, useMemo, useState } from 'react';
import { GAMES, getGame } from '../data/games';
import { Link } from '../lib/router';
import { useAppState } from '../lib/store';
import { formatNumber } from '../lib/utils';
import {
  fetchFriendBests,
  fetchFriends,
  fetchPending,
  removeFriend,
  requestFriend,
  respondFriend,
  type Friend,
  type FriendBest,
  type PendingLists,
  type RequestCode,
} from '../lib/friends';
import './friends.css';

const EMPTY_PENDING: PendingLists = { incoming: [], outgoing: [] };

const REQUEST_NOTICE: Record<RequestCode, { ok: boolean; text: string }> = {
  ok: { ok: true, text: 'Anfrage gesendet. Sobald sie angenommen ist, taucht die Person hier auf.' },
  not_found: { ok: false, text: 'Kein Konto mit diesem Namen gefunden. Frag nach dem genauen Benutzernamen.' },
  self: { ok: false, text: 'Das ist dein eigener Name – mit dir selbst kann man nicht befreundet sein.' },
  exists: { ok: false, text: 'Du hast dieser Person schon eine Anfrage geschickt.' },
  already_friends: { ok: false, text: 'Ihr seid schon befreundet.' },
};

type Access = 'checking' | 'ready' | 'signed-out' | 'unavailable';

function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

function dateLabel(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function FriendsPage() {
  const state = useAppState();
  const [access, setAccess] = useState<Access>('checking');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [pending, setPending] = useState<PendingLists>(EMPTY_PENDING);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [addName, setAddName] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);

  const scoreGames = useMemo(() => GAMES.filter((game) => game.score), []);
  const [gameId, setGameId] = useState(() => scoreGames.find((game) => game.id === 'snake')?.id ?? scoreGames[0]?.id ?? '');
  const [bests, setBests] = useState<FriendBest[]>([]);
  const [bestsLoading, setBestsLoading] = useState(false);
  const [bestsError, setBestsError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    const [friendList, pendingLists] = await Promise.all([fetchFriends(), fetchPending()]);
    setRefreshing(false);

    if (!friendList.ok) {
      if (friendList.reason === 'signed-out' || friendList.reason === 'unavailable') {
        setAccess(friendList.reason);
        return;
      }
      setLoadError('Die Freundesliste konnte nicht geladen werden. Versuch es gleich noch einmal.');
      setAccess('ready');
      return;
    }

    if (!pendingLists.ok) {
      if (pendingLists.reason === 'signed-out' || pendingLists.reason === 'unavailable') {
        setAccess(pendingLists.reason);
        return;
      }
      setLoadError('Offene Anfragen konnten nicht geladen werden.');
    } else {
      setLoadError(null);
      setPending(pendingLists.data);
    }

    setFriends(friendList.data);
    setAccess('ready');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedGame = getGame(gameId);

  useEffect(() => {
    if (access !== 'ready' || !gameId) {
      setBests([]);
      return;
    }
    let alive = true;
    setBestsLoading(true);
    setBestsError(null);
    void fetchFriendBests(gameId).then((result) => {
      if (!alive) return;
      setBestsLoading(false);
      if (!result.ok) {
        setBests([]);
        if (result.reason === 'error') setBestsError('Die Rekorde konnten nicht geladen werden.');
        return;
      }
      setBests(result.data);
    });
    return () => {
      alive = false;
    };
  }, [access, gameId, friends.length]);

  const submitRequest = async () => {
    const name = addName.trim();
    if (!name || addBusy) return;
    setAddBusy(true);
    setNotice(null);
    const result = await requestFriend(name);
    setAddBusy(false);
    if (!result.ok) {
      setNotice({
        ok: false,
        text:
          result.reason === 'signed-out'
            ? 'Deine Sitzung ist abgelaufen. Melde dich im Chat neu an.'
            : result.reason === 'unavailable'
              ? 'Die Chat-Datenbank ist nicht eingerichtet.'
              : 'Die Anfrage konnte nicht gesendet werden. Versuch es noch einmal.',
      });
      return;
    }
    const code: RequestCode = result.code === 'removed' ? 'ok' : result.code;
    setNotice(REQUEST_NOTICE[code] ?? REQUEST_NOTICE.ok);
    if (code === 'ok') setAddName('');
    void load();
  };

  const respond = async (requester: string, accept: boolean) => {
    setBusyId(requester);
    const result = await respondFriend(requester, accept);
    setBusyId(null);
    if (!result.ok) {
      setNotice({
        ok: false,
        text: 'Die Anfrage konnte nicht bearbeitet werden. Versuch es noch einmal.',
      });
      return;
    }
    setNotice({
      ok: true,
      text: accept ? 'Anfrage angenommen.' : 'Anfrage abgelehnt.',
    });
    void load();
  };

  const remove = async (friend: Friend) => {
    if (!window.confirm(`${friend.name} aus deiner Freundesliste entfernen?`)) return;
    setBusyId(friend.id);
    const result = await removeFriend(friend.id);
    setBusyId(null);
    if (!result.ok) {
      setNotice({ ok: false, text: 'Entfernen hat nicht geklappt. Versuch es noch einmal.' });
      return;
    }
    setNotice({ ok: true, text: `${friend.name} wurde entfernt.` });
    void load();
  };

  const myBest = state.records[gameId]?.best ?? 0;
  const comparison = useMemo(() => {
    const rows: { id: string; name: string; username: string; score: number; me: boolean }[] = bests.map((entry) => ({
      id: entry.id,
      name: entry.name,
      username: entry.username,
      score: entry.score,
      me: false,
    }));
    rows.push({ id: 'me', name: state.profile.name || 'Du', username: 'du', score: myBest, me: true });
    return rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
  }, [bests, myBest, state.profile.name]);

  return (
    <div className="page friends-page">
      <header className="page-head">
        <span className="eyebrow">Klasse</span>
        <h1>Freunde</h1>
        <p className="muted small">
          Freunde brauchen ein Chat-Konto – darüber werden Anfragen zugestellt. Verglichen werden nur Nickname und
          Bestwert, niemals Chats oder Spielstände.
        </p>
      </header>

      {access === 'checking' ? (
        <div className="friends-state panel">
          <span className="spinner" aria-hidden />
          <p className="muted small">Freunde werden geladen …</p>
        </div>
      ) : null}

      {access === 'unavailable' ? (
        <section className="panel friends-state">
          <h2>Datenbank nicht eingerichtet</h2>
          <p className="muted small">
            Für Freunde muss die Chat-Datenbank verbunden sein. Im Chat findest du die Einrichtungshinweise.
          </p>
          <Link to="/chat" className="btn btn-primary btn-sm">
            Zum Chat
          </Link>
        </section>
      ) : null}

      {access === 'signed-out' ? (
        <section className="panel friends-state">
          <h2>Erst anmelden</h2>
          <p className="muted small">
            Deine Freundesliste hängt am Konto, damit sie auf jedem Gerät dieselbe ist. Der Chat ist optional; Spiele
            laufen weiter ohne Anmeldung.
          </p>
          <Link to="/chat" className="btn btn-primary btn-sm">
            Im Chat anmelden
          </Link>
        </section>
      ) : null}

      {access === 'ready' ? (
        <>
          <section className="panel friends-add">
            <div className="friends-add-copy">
              <h2>Freund hinzufügen</h2>
              <p className="muted tiny">Benutzername oder Anzeigename – Groß- und Kleinschreibung ist egal.</p>
            </div>
            <form
              className="friends-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitRequest();
              }}
            >
              <input
                type="text"
                value={addName}
                maxLength={40}
                placeholder="z. B. oskar"
                aria-label="Benutzername der Person"
                onChange={(event) => setAddName(event.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={addBusy || !addName.trim()}>
                {addBusy ? 'Sendet …' : 'Anfragen'}
              </button>
            </form>
            {notice ? (
              <p className={`friends-notice ${notice.ok ? 'is-ok' : 'is-error'}`} role="status" aria-live="polite">
                {notice.text}
              </p>
            ) : null}
            {loadError ? (
              <p className="friends-notice is-error" role="status">
                {loadError}
              </p>
            ) : null}
          </section>

          {pending.incoming.length ? (
            <section className="panel friends-section">
              <div className="friends-section-head">
                <h2>Anfragen an dich</h2>
                <span className="friends-count">{pending.incoming.length}</span>
              </div>
              <ul className="friends-list">
                {pending.incoming.map((entry) => (
                  <li key={entry.id} className="friends-row">
                    <span className="friends-avatar" aria-hidden>
                      {initialOf(entry.name)}
                    </span>
                    <div className="friends-body">
                      <b>{entry.name}</b>
                      <small className="muted">@{entry.username}</small>
                    </div>
                    <div className="friends-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === entry.id}
                        onClick={() => void respond(entry.id, true)}
                      >
                        Annehmen
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyId === entry.id}
                        onClick={() => void respond(entry.id, false)}
                      >
                        Ablehnen
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="panel friends-section">
            <div className="friends-section-head">
              <h2>Deine Freunde</h2>
              <span className="friends-count">{friends.length}</span>
              {refreshing ? <span className="muted tiny">aktualisiert …</span> : null}
            </div>
            {friends.length ? (
              <ul className="friends-list">
                {friends.map((friend) => (
                  <li key={friend.id} className="friends-row">
                    <span className="friends-avatar" aria-hidden>
                      {initialOf(friend.name)}
                    </span>
                    <div className="friends-body">
                      <b>{friend.name}</b>
                      <small className="muted">
                        @{friend.username}
                        {friend.since ? ` · seit ${dateLabel(friend.since)}` : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === friend.id}
                      onClick={() => void remove(friend)}
                    >
                      Entfernen
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">
                Noch keine Freunde. Schick oben eine Anfrage – sobald sie angenommen ist, erscheint die Person hier.
              </p>
            )}
            {pending.outgoing.length ? (
              <div className="friends-outgoing">
                <h3>Gesendet · warten auf Antwort</h3>
                <ul className="friends-chips">
                  {pending.outgoing.map((entry) => (
                    <li key={entry.id} className="friends-chip">
                      {entry.name}
                      <small className="muted">@{entry.username}</small>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="panel friends-compare">
            <div className="friends-section-head friends-compare-head">
              <div>
                <h2>Rekord-Vergleich</h2>
                <p className="muted tiny">Dein bester Lauf gegen die Bestwerte deiner Freunde.</p>
              </div>
              <select
                className="friends-select"
                aria-label="Spiel für den Vergleich wählen"
                value={gameId}
                onChange={(event) => setGameId(event.target.value)}
              >
                {scoreGames.map((game) => (
                  <option key={game.id} value={game.id}>
                    {game.icon} {game.name}
                  </option>
                ))}
              </select>
            </div>

            {bestsLoading ? <p className="muted small">Rekorde werden geladen …</p> : null}
            {bestsError ? <p className="muted small">{bestsError}</p> : null}

            {!bestsLoading && !bestsError ? (
              <>
                <ol className="friends-board">
                  {comparison.map((row, index) => (
                    <li key={row.id} className={`friends-board-row ${row.me ? 'is-me' : ''}`}>
                      <span className="friends-board-rank">{index + 1}</span>
                      <span className="friends-avatar friends-avatar-sm" aria-hidden>
                        {initialOf(row.name)}
                      </span>
                      <span className="friends-board-name">
                        {row.name}
                        {row.me ? <em className="friends-you">du</em> : null}
                      </span>
                      <span className="friends-board-score">{row.score > 0 ? formatNumber(row.score) : '—'}</span>
                    </li>
                  ))}
                </ol>
                {myBest === 0 && !bests.length ? (
                  <p className="muted small">
                    Noch kein Ergebnis in {selectedGame?.name ?? 'diesem Spiel'}. Spiel eine Runde – dein Bestwert
                    erscheint sofort, der deiner Freunde nach ihrem nächsten Lauf.
                  </p>
                ) : null}
                {selectedGame ? (
                  <Link to={`/game/${selectedGame.id}`} className="btn btn-ghost btn-sm friends-play">
                    {selectedGame.icon} {selectedGame.name} spielen
                  </Link>
                ) : null}
              </>
            ) : null}
          </section>

          <p className="muted tiny friends-footnote">
            Freundschaften sind gegenseitig: Entfernt jemand dich, verschwindet er auch aus deiner Liste. Deine
            Bestwerte stammen aus deinen gespeicherten Rekorden.
          </p>
        </>
      ) : null}
    </div>
  );
}
