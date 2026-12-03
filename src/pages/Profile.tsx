import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ACHIEVEMENTS,
  AVATARS,
  deriveStats,
  getState,
  levelProgress,
  updateProfile,
  useAppState,
} from '../lib/store';
import { GAMES, getGame } from '../data/games';
import { frameClassOf } from '../lib/shop';
import '../shop/shop.css';
import { Link } from '../lib/router';
import { formatDate, formatDuration, formatNumber } from '../lib/utils';
import { FavoriteButton } from '../components/FavoriteButton';
import { sfx } from '../lib/sound';
import { accountReady, chooseEmojiAvatar, prepareAvatar, removeAvatarPicture, uploadAvatar } from '../lib/avatar';

export function Profile() {
  const state = useAppState();
  const stats = deriveStats(state);
  const progress = levelProgress(state.xp);
  const [name, setName] = useState(state.profile.name);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarNote, setAvatarNote] = useState<string | null>(null);
  const [account, setAccount] = useState<boolean | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const frameClass = frameClassOf(state);
  const avatars = [...AVATARS, ...state.inventory.avatars.filter((avatar) => !AVATARS.includes(avatar))];

  const scores = Object.entries(state.records)
    .filter(([, record]) => record.best > 0)
    .map(([id, record]) => ({ game: getGame(id), record }))
    .filter((entry) => entry.game)
    .sort((a, b) => b.record.best - a.record.best)
    .slice(0, 10);

  useEffect(() => {
    let alive = true;
    void accountReady().then((ready) => {
      if (alive) setAccount(ready);
    });
    return () => {
      alive = false;
    };
  }, []);

  const chooseEmoji = (avatar: string) => {
    chooseEmojiAvatar(avatar);
    setAvatarNote(null);
    sfx.pick();
  };

  const removePicture = async () => {
    const result = await removeAvatarPicture();
    setAvatarNote(
      result.ok
        ? 'Profilbild entfernt. Dein Emoji ist wieder zu sehen.'
        : 'Lokal entfernt, aber der Server hat nicht geantwortet. Bitte versuche es noch einmal.',
    );
    sfx.pick();
  };

  const pickPicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    /* Empty the field so choosing the same file twice still fires a change. */
    event.target.value = '';
    if (!file) return;
    if (!account) {
      setAvatarNote('Für ein Profilbild melde dich im Chat an.');
      return;
    }

    setAvatarBusy(true);
    setAvatarNote(null);
    try {
      const prepared = await prepareAvatar(file);
      const localUrl = prepared.dataUrl;
      updateProfile({ avatarUrl: localUrl });
      const upload = await uploadAvatar(prepared.blob);
      if (upload.ok) {
        /* The user may have picked an emoji or another photo while the upload
           was running. Only the latest choice may win. */
        if (getState().profile.avatarUrl === localUrl) {
          updateProfile({ avatarUrl: upload.url });
          setAvatarNote('Profilbild gespeichert – es erscheint auch im Chat.');
          sfx.point();
        }
      } else if (upload.reason === 'signed_out') {
        setAvatarNote('Deine Sitzung ist abgelaufen. Das Bild ist nur auf diesem Gerät sichtbar – melde dich im Chat an und lade es erneut hoch.');
      } else {
        setAvatarNote('Bild nur auf diesem Gerät gespeichert. Hochladen war gerade nicht möglich.');
      }
    } catch (error) {
      setAvatarNote(error instanceof Error ? error.message : 'Das Bild konnte nicht geladen werden.');
      sfx.error();
    } finally {
      setAvatarBusy(false);
    }
  };

  return (
    <div className="page profile">
      <header className="profile-hero">
        <div className={`profile-avatar ${frameClass}`} aria-hidden>
          {state.profile.avatarUrl ? (
            <img className="avatar-photo" src={state.profile.avatarUrl} alt="" />
          ) : (
            state.profile.avatar
          )}
        </div>
        <div className="profile-id">
          <span className="eyebrow">Dein Profil</span>
          <div className="profile-name-row">
            <input
              className="profile-name-input"
              value={name}
              maxLength={24}
              aria-label="Benutzername"
              onChange={(event) => setName(event.target.value)}
              onBlur={() => {
                const trimmed = name.trim();
                if (trimmed && trimmed !== state.profile.name) updateProfile({ name: trimmed });
                else setName(state.profile.name);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
              }}
            />
            <span className="level-pill">Level {progress.level}</span>
          </div>
          <div className="xp-block">
            <div className="xp-meta">
              <span>
                {progress.into} / {progress.goal} XP
              </span>
              <span>{state.xp} XP gesamt</span>
            </div>
            <div className="xp-bar">
              <span style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        </div>
        <div className="profile-actions">
          <Link to="/shop" className="btn btn-outline btn-sm">
            🛍️ Zum Shop
          </Link>
          <Link to="/achievements" className="btn btn-outline btn-sm">
            Erfolge ansehen
          </Link>
          <Link to="/games" className="btn btn-primary btn-sm">
            Spiele entdecken
          </Link>
        </div>
      </header>

      <section className="avatar-row" aria-label="Profilbild wählen">
        <span className="muted small">Profilbild</span>
        {account === false ? (
          <Link to="/chat" className="btn btn-outline btn-sm">
            Im Chat anmelden
          </Link>
        ) : (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => fileInput.current?.click()}
            disabled={avatarBusy || account === null}
          >
            {avatarBusy ? 'Speichert…' : '📷 Bild hochladen'}
          </button>
        )}
        {state.profile.avatarUrl ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void removePicture()}
            disabled={avatarBusy}
          >
            Bild entfernen
          </button>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(event) => void pickPicture(event)}
        />
        <span className="avatar-row-sep" aria-hidden />
        {avatars.map((avatar) => (
          <button
            key={avatar}
            type="button"
            className={`avatar-option ${!state.profile.avatarUrl && state.profile.avatar === avatar ? 'is-active' : ''}`}
            onClick={() => chooseEmoji(avatar)}
            disabled={avatarBusy}
            aria-pressed={!state.profile.avatarUrl && state.profile.avatar === avatar}
            aria-label={`Avatar ${avatar}`}
          >
            {avatar}
          </button>
        ))}
        <Link to="/shop" className="avatar-shop-link">
          + Mehr im Shop
        </Link>
      </section>
      <p className="muted tiny avatar-note" role="status">
        {avatarNote ??
          (account === false
            ? 'Fotos als Profilbild gehören zum Chat-Konto. Melde dich dort an, dann kannst du eins hochladen.'
            : 'JPG, PNG, WebP oder GIF · quadratisch zugeschnitten · max. 12 MB · ein Foto ersetzt das Emoji')}
      </p>

      <section className="stat-grid">
        <article className="stat-card">
          <span>Runden gespielt</span>
          <b>{formatNumber(stats.totalPlays)}</b>
          <small>{stats.uniqueGames} von {GAMES.length} Spielen entdeckt</small>
        </article>
        <article className="stat-card">
          <span>Gesamtspielzeit</span>
          <b>{formatDuration(stats.totalMs)}</b>
          <small>über alle Spiele hinweg</small>
        </article>
        <article className="stat-card">
          <span>Persönliche Rekorde</span>
          <b>{stats.records}</b>
          <small>Spiele mit Highscore</small>
        </article>
        <article className="stat-card">
          <span>Favoriten</span>
          <b>{state.favorites.length}</b>
          <small>von {GAMES.length} Spielen</small>
        </article>
        <article className="stat-card">
          <span>Erfolge</span>
          <b>
            {state.achievements.length}/{ACHIEVEMENTS.length}
          </b>
          <small>{stats.exploredCategories} von 6 Kategorien ausprobiert</small>
        </article>
        <article className="stat-card">
          <span>XP</span>
          <b>{formatNumber(state.xp)}</b>
          <small>Level {progress.level}</small>
        </article>
      </section>

      <div className="profile-columns">
        <section className="panel">
          <header className="panel-head">
            <h2>Erfolge</h2>
            <Link to="/achievements" className="section-more">
              Alle →
            </Link>
          </header>
          <ul className="achievement-list">
            {ACHIEVEMENTS.map((achievement) => {
              const unlocked = state.achievements.includes(achievement.id);
              const value = achievement.value(state, stats);
              const pct = Math.min(100, Math.round((value / achievement.goal) * 100));
              return (
                <li key={achievement.id} className={`achievement ${unlocked ? 'is-unlocked' : ''}`}>
                  <span className="achievement-icon" aria-hidden>
                    {achievement.icon}
                  </span>
                  <div className="achievement-body">
                    <div className="achievement-top">
                      <b>{achievement.name}</b>
                      <span className="muted tiny">+{achievement.xp} XP</span>
                    </div>
                    <small className="muted">{achievement.desc}</small>
                    <div className="mini-bar">
                      <span style={{ width: `${unlocked ? 100 : pct}%` }} />
                    </div>
                  </div>
                  <span className="achievement-state">{unlocked ? '✓' : `${Math.min(value, achievement.goal)}/${achievement.goal}`}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="profile-side">
          <section className="panel">
            <header className="panel-head">
              <h2>Bestleistungen</h2>
            </header>
            {scores.length ? (
              <ol className="score-list">
                {scores.map((entry, index) => (
                  <li key={entry.game!.id}>
                    <span className="score-rank">{index + 1}</span>
                    <span className="score-icon" aria-hidden>
                      {entry.game!.icon}
                    </span>
                    <div className="score-body">
                      <Link to={`/game/${entry.game!.id}`}>{entry.game!.name}</Link>
                      <small className="muted">{entry.record.plays} Runden</small>
                    </div>
                    <b className="score-value">{formatNumber(entry.record.best)}</b>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted small">Noch kein Rekord. Spiele mit Highscore und dein Bestwert landet hier.</p>
            )}
          </section>

          <section className="panel">
            <header className="panel-head">
              <h2>Verlauf</h2>
              <Link to="/recent" className="section-more">
                Alle →
              </Link>
            </header>
            {state.history.length ? (
              <ul className="history-list">
                {state.history.slice(0, 8).map((entry, index) => {
                  const game = getGame(entry.id);
                  if (!game) return null;
                  return (
                    <li key={`${entry.id}-${entry.at}-${index}`}>
                      <span className="score-icon" aria-hidden>
                        {game.icon}
                      </span>
                      <div className="score-body">
                        <Link to={`/game/${game.id}`}>{game.name}</Link>
                        <small className="muted">{formatDate(entry.at)}</small>
                      </div>
                      <FavoriteButton gameId={game.id} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">Dein Verlauf ist leer.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
