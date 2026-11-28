import { useState, type FormEvent, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { friendlyError, REPORT_REASONS, type MessageRow, type ProfileRow, type ReportReason } from './types';
import { sfx } from '../lib/sound';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function NewChatDialog({
  client,
  mode,
  onClose,
  onCreated,
}: {
  client: SupabaseClient;
  mode: 'dm' | 'group';
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [names, setNames] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const list = names
      .split(/[,;\s]+/)
      .map((name) => name.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean);

    if (!list.length) {
      setError('Mindestens einen Benutzernamen angeben.');
      return;
    }
    if (mode === 'group' && !title.trim()) {
      setError('Die Gruppe braucht einen Namen.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { data: found, error: lookupError } = await client
        .from('profiles')
        .select('id, username')
        .in('username', list);
      if (lookupError) throw lookupError;

      const ids = (found ?? []).map((row) => row.id as string);
      if (!ids.length) throw new Error('no_user');
      if (ids.length < list.length) {
        const known = new Set((found ?? []).map((row) => row.username as string));
        const missing = list.filter((name) => !known.has(name));
        if (mode === 'dm') throw new Error(`Unbekannt: ${missing.join(', ')}`);
        setError(`Unbekannt und übersprungen: ${missing.join(', ')}`);
      }

      if (mode === 'dm') {
        const { data, error: rpcError } = await client.rpc('create_dm', { other: ids[0] });
        if (rpcError) throw rpcError;
        sfx.point();
        onCreated(data as string);
      } else {
        const { data, error: rpcError } = await client.rpc('create_group', {
          p_title: title.trim(),
          p_members: ids,
        });
        if (rpcError) throw rpcError;
        sfx.point();
        onCreated(data as string);
      }
      onClose();
    } catch (failure) {
      setError(friendlyError(failure instanceof Error ? failure.message : String(failure)));
      sfx.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={mode === 'dm' ? 'Neue Direktnachricht' : 'Neue Gruppe'} onClose={onClose}>
      <form onSubmit={submit} className="chat-form">
        {mode === 'group' ? (
          <label className="field">
            <span>Gruppenname</span>
            <input value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} placeholder="z. B. Freitagsrunde" />
          </label>
        ) : null}
        <label className="field">
          <span>{mode === 'dm' ? 'Benutzername' : 'Mitglieder (kommagetrennt)'}</span>
          <input
            value={names}
            onChange={(event) => setNames(event.target.value)}
            placeholder={mode === 'dm' ? 'z. B. oskar' : 'z. B. oskar, mia, ben'}
            autoFocus
          />
        </label>
        {error ? <p className="chat-error">{error}</p> : null}
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Einen Moment…' : mode === 'dm' ? 'Chat starten' : 'Gruppe erstellen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ProfileDialog({
  client,
  profile,
  onClose,
  onSaved,
}: {
  client: SupabaseClient;
  profile: ProfileRow;
  onClose: () => void;
  onSaved: (profile: ProfileRow) => void;
}) {
  const [username, setUsername] = useState(profile.username);
  const [name, setName] = useState(profile.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
      setError('3–20 Zeichen: nur a–z, 0–9 und _.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: updateError } = await client
        .from('profiles')
        .update({ username: cleanUsername, display_name: name.trim().slice(0, 40) })
        .eq('id', profile.id);
      if (updateError) throw updateError;
      onSaved({ ...profile, username: cleanUsername, display_name: name.trim().slice(0, 40) });
      sfx.point();
      onClose();
    } catch (failure) {
      setError(friendlyError(failure instanceof Error ? failure.message : String(failure)));
      sfx.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Chat-Profil" onClose={onClose}>
      <form onSubmit={submit} className="chat-form">
        <label className="field">
          <span>Benutzername (öffentlich, eindeutig)</span>
          <input value={username} maxLength={20} onChange={(event) => setUsername(event.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Anzeigename</span>
          <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="Wie dich andere sehen" />
        </label>
        <p className="muted tiny">Deine E-Mail-Adresse sehen andere nie. Der Benutzername ist der Weg, über den man dich findet.</p>
        {error ? <p className="chat-error">{error}</p> : null}
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Speichern
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ReportDialog({
  client,
  message,
  conversationId,
  onClose,
}: {
  client: SupabaseClient;
  message: MessageRow;
  conversationId: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason>('spam');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: insertError } = await client.from('reports').insert({
      reporter_id: (await client.auth.getUser()).data.user?.id,
      reported_user_id: message.sender_id,
      message_id: message.id,
      conversation_id: conversationId,
      reason,
      note: note.trim() ? note.trim().slice(0, 1000) : null,
    });
    setBusy(false);
    if (insertError) {
      setError(friendlyError(insertError.message));
      return;
    }
    setDone(true);
  };

  return (
    <Modal title="Nachricht melden" onClose={onClose}>
      {done ? (
        <div className="chat-form">
          <p className="small">Danke – die Meldung liegt jetzt bei der Moderation.</p>
          <div className="modal-foot">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Schließen
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="chat-form">
          <label className="field">
            <span>Grund</span>
            <select value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
              {REPORT_REASONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Notiz (optional)</span>
            <textarea value={note} maxLength={1000} rows={3} onChange={(event) => setNote(event.target.value)} />
          </label>
          {error ? <p className="chat-error">{error}</p> : null}
          <div className="modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy}>
              {busy ? 'Sendet…' : 'Melden'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
