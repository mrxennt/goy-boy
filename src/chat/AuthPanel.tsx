import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { authError, normalizeUsername, USERNAME_PATTERN, usernameToEmail } from '../lib/auth';
import { sfx } from '../lib/sound';

export function AuthPanel({ client }: { client: SupabaseClient }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = normalizeUsername(username);
    if (!USERNAME_PATTERN.test(name)) {
      setError('3–20 Zeichen: nur a–z, 0–9 und _.');
      return;
    }
    if (password.length < 8) {
      setError('Das Passwort braucht mindestens 8 Zeichen.');
      return;
    }
    if (mode === 'signup' && password !== repeat) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') {
        const { error: createError } = await client.rpc('create_account', {
          p_username: name,
          p_password: password,
        });
        if (createError) throw createError;
      }
      const { error: signInError } = await client.auth.signInWithPassword({
        email: usernameToEmail(name),
        password,
      });
      if (signInError) throw signInError;
      sfx.point();
    } catch (failure) {
      setError(authError(failure instanceof Error ? failure.message : String(failure)));
      sfx.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-auth panel">
      <span className="eyebrow">Chat</span>
      <h1>{mode === 'signup' ? 'Konto anlegen' : 'Willkommen zurück'}</h1>
      <p className="muted">
        Nur Name und Passwort – keine E-Mail, keine Bestätigungsmail, keine Werbung. Dein Name ist der, unter dem dich
        andere im Chat finden.
      </p>

      <div className="chat-auth-tabs" role="tablist" aria-label="Anmelden oder registrieren">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          className={`chat-auth-tab ${mode === 'signin' ? 'is-active' : ''}`}
          onClick={() => {
            setMode('signin');
            setError(null);
          }}
        >
          Anmelden
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          className={`chat-auth-tab ${mode === 'signup' ? 'is-active' : ''}`}
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
        >
          Registrieren
        </button>
      </div>

      <form onSubmit={submit} className="chat-auth-form">
        <label className="field">
          <span>Benutzername</span>
          <input
            value={username}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="z. B. oskar"
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className="field">
          <span>Passwort</span>
          <input
            type="password"
            required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            placeholder="mindestens 8 Zeichen"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {mode === 'signup' ? (
          <label className="field">
            <span>Passwort wiederholen</span>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
            />
          </label>
        ) : null}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Einen Moment…' : mode === 'signup' ? 'Konto anlegen' : 'Anmelden'}
        </button>
      </form>

      {error ? <p className="chat-error">{error}</p> : null}
      <p className="muted tiny">
        Mit der Anmeldung akzeptierst du, dass Nachrichten auf dem Server gespeichert werden. Private Chats werden
        nicht automatisch moderiert – Melden und Blockieren sind deshalb eingebaut. Ohne E-Mail gibt es keinen
        Passwort-Reset: Passwort sicher aufbewahren.
      </p>
    </div>
  );
}
