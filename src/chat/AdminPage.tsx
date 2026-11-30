import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { friendlyError } from './types';
import { sfx } from '../lib/sound';
import { Link } from '../lib/router';
import './chat.css';

type AdminUser = {
  user_id: string;
  username: string;
  display_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
  muted_until: string | null;
  message_count: number;
  is_admin: boolean;
};

type AdminReport = {
  report_id: string;
  reason: string;
  note: string | null;
  status: 'open' | 'reviewing' | 'actioned' | 'dismissed';
  created_at: string;
  reporter: string | null;
  reported: string | null;
  reported_id: string | null;
  message_id: string | null;
  body: string | null;
  conversation_id: string | null;
};

const REASON_LABELS: Record<string, string> = {
  spam: 'Spam',
  harassment: 'Belästigung',
  hate: 'Hassrede',
  sexual: 'Sexuelle Inhalte',
  violence: 'Gewalt',
  other: 'Sonstiges',
};

function dateLabel(iso: string | null): string {
  if (!iso) return '–';
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

function isFuture(iso: string | null): boolean {
  return Boolean(iso) && new Date(iso!).getTime() > Date.now();
}

export function AdminPage() {
  if (!supabaseConfigured || !supabase) {
    return (
      <div className="page chat-page">
        <div className="panel chat-setup">
          <h1>Admin</h1>
          <p className="muted">Supabase ist in diesem Build nicht konfiguriert.</p>
        </div>
      </div>
    );
  }
  return <AdminApp client={supabase} />;
}

function AdminApp({ client }: { client: SupabaseClient }) {
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) {
      setAllowed(false);
      setReady(true);
      return;
    }

    const { data: isAdmin, error: adminError } = await client.rpc('is_admin_user');
    if (adminError) {
      setError(friendlyError(adminError.message));
      setReady(true);
      return;
    }
    if (!isAdmin) {
      setAllowed(false);
      setReady(true);
      return;
    }

    const [usersResult, reportsResult] = await Promise.all([
      client.rpc('admin_users'),
      client.rpc('admin_reports'),
    ]);

    if (usersResult.error) setError(friendlyError(usersResult.error.message));
    else setUsers((usersResult.data ?? []) as AdminUser[]);

    if (reportsResult.error) setError(friendlyError(reportsResult.error.message));
    else setReports((reportsResult.data ?? []) as AdminReport[]);

    setAllowed(true);
    setReady(true);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (call: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    try {
      const { error: failure } = await call();
      if (failure) {
        setError(friendlyError(failure.message));
        sfx.error();
      } else {
        sfx.point();
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <div className="page chat-page">
        <p className="muted">Lade Adminbereich…</p>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="page chat-page">
        <div className="panel chat-setup">
          <span className="eyebrow">Admin</span>
          <h1>Kein Zugriff</h1>
          <p className="muted">Dieser Bereich gehört nur Konten mit Adminrechten.</p>
          <Link to="/chat" className="btn btn-outline">
            Zum Chat
          </Link>
        </div>
      </div>
    );
  }

  const openReports = reports.filter((report) => report.status === 'open' || report.status === 'reviewing').length;

  return (
    <div className="page chat-page admin-page">
      <header className="chat-head">
        <div>
          <span className="eyebrow">Admin</span>
          <h1>Moderation</h1>
        </div>
        <p className="muted small chat-head-note">
          {users.length} Konten · {openReports} offene Meldungen
        </p>
        <Link to="/owner" className="btn btn-outline btn-sm">
          Owner-Panel
        </Link>
      </header>

      {error ? (
        <p className="chat-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="panel">
        <header className="panel-head">
          <h2>Konten</h2>
        </header>
        <div className="admin-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Registriert</th>
                <th>Letzter Login</th>
                <th>Nachrichten</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.user_id}>
                  <td>
                    <b>@{user.username}</b>
                    {user.display_name && user.display_name !== user.username ? (
                      <span className="muted tiny"> · {user.display_name}</span>
                    ) : null}
                  </td>
                  <td className="muted">{dateLabel(user.created_at)}</td>
                  <td className="muted">{dateLabel(user.last_sign_in_at)}</td>
                  <td>{user.message_count}</td>
                  <td>
                    <div className="admin-badges">
                      {user.is_admin ? <span className="admin-badge is-admin">Admin</span> : null}
                      {isFuture(user.banned_until) ? <span className="admin-badge is-banned">gebannt</span> : null}
                      {isFuture(user.muted_until) ? <span className="admin-badge is-muted">stumm</span> : null}
                    </div>
                  </td>
                  <td>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setTarget(user)}>
                      Aktionen
                    </button>
                  </td>
                </tr>
              ))}
              {!users.length ? (
                <tr>
                  <td colSpan={6} className="muted small">
                    Noch keine Konten.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <header className="panel-head">
          <h2>Meldungen</h2>
        </header>
        {!reports.length ? <p className="muted small">Keine Meldungen vorhanden.</p> : null}
        <div className="admin-reports">
          {reports.map((report) => (
            <article key={report.report_id} className={`admin-report status-${report.status}`}>
              <div className="admin-report-top">
                <span className="admin-badge">{REASON_LABELS[report.reason] ?? report.reason}</span>
                <span className={`admin-badge status-${report.status}`}>{report.status}</span>
                <span className="muted tiny">{dateLabel(report.created_at)}</span>
              </div>
              <p className="small">
                <b>@{report.reporter ?? 'unbekannt'}</b> meldet <b>@{report.reported ?? 'unbekannt'}</b>
              </p>
              {report.body ? <blockquote className="admin-quote">{report.body}</blockquote> : null}
              {report.note ? <p className="muted tiny">Notiz: {report.note}</p> : null}
              <div className="admin-report-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => void run(() => client.rpc('admin_set_report_status', { p_report: report.report_id, p_status: 'actioned' }))}
                >
                  Erledigt
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => void run(() => client.rpc('admin_set_report_status', { p_report: report.report_id, p_status: 'dismissed' }))}
                >
                  Verwerfen
                </button>
                {report.message_id ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm('Nachricht für alle entfernen?')) return;
                      void run(() => client.rpc('admin_delete_message', { p_message: report.message_id }));
                    }}
                  >
                    Nachricht löschen
                  </button>
                ) : null}
                {report.reported_id ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    onClick={() => {
                      const match = users.find((user) => user.user_id === report.reported_id);
                      if (match) setTarget(match);
                    }}
                  >
                    Konto öffnen
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </section>

      {target ? (
        <UserActionsDialog
          client={client}
          user={target}
          busy={busy}
          onClose={() => setTarget(null)}
          onRun={async (call) => {
            await run(call);
          }}
        />
      ) : null}
    </div>
  );
}

function UserActionsDialog({
  client,
  user,
  busy,
  onClose,
  onRun,
}: {
  client: SupabaseClient;
  user: AdminUser;
  busy: boolean;
  onClose: () => void;
  onRun: (call: () => PromiseLike<{ error: { message: string } | null }>) => Promise<void>;
}) {
  const [banMinutes, setBanMinutes] = useState('1440');
  const [muteMinutes, setMuteMinutes] = useState('60');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState(false);

  const act = async (call: () => PromiseLike<{ error: { message: string } | null }>) => {
    setLocalBusy(true);
    setNote(null);
    await onRun(call);
    setLocalBusy(false);
  };

  const resetPassword = async () => {
    if (password.length < 8) {
      setNote('Das neue Passwort braucht mindestens 8 Zeichen.');
      return;
    }
    setLocalBusy(true);
    await onRun(() => client.rpc('admin_set_password', { p_user: user.user_id, p_password: password }));
    setBusyStateDone();
  };

  const setBusyStateDone = () => {
    setLocalBusy(false);
    setPassword('');
    setNote('Passwort geändert. Teile es der Person über einen anderen Kanal mit.');
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Aktionen für ${user.username}`} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>@{user.username}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>

        <div className="admin-actions-form">
          <section className="admin-action-group">
            <h3>Sperren</h3>
            <div className="admin-row">
              <select value={banMinutes} onChange={(event) => setBanMinutes(event.target.value)}>
                <option value="60">1 Stunde</option>
                <option value="1440">24 Stunden</option>
                <option value="10080">7 Tage</option>
                <option value="">Dauerhaft</option>
              </select>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy || localBusy}
                onClick={() =>
                  void act(() =>
                    client.rpc('admin_set_ban', {
                      p_user: user.user_id,
                      p_minutes: banMinutes === '' ? null : Number(banMinutes),
                    }),
                  )
                }
              >
                Bannen
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy || localBusy}
                onClick={() => void act(() => client.rpc('admin_unban', { p_user: user.user_id }))}
              >
                Entbannen
              </button>
            </div>
          </section>

          <section className="admin-action-group">
            <h3>Stummschalten</h3>
            <div className="admin-row">
              <select value={muteMinutes} onChange={(event) => setMuteMinutes(event.target.value)}>
                <option value="60">1 Stunde</option>
                <option value="1440">24 Stunden</option>
                <option value="10080">7 Tage</option>
                <option value="">Dauerhaft</option>
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy || localBusy}
                onClick={() =>
                  void act(() =>
                    client.rpc('admin_set_mute', {
                      p_user: user.user_id,
                      p_minutes: muteMinutes === '' ? null : Number(muteMinutes),
                    }),
                  )
                }
              >
                Stumm schalten
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy || localBusy}
                onClick={() => void act(() => client.rpc('admin_set_mute', { p_user: user.user_id, p_minutes: 0 }))}
              >
                Aufheben
              </button>
            </div>
          </section>

          <section className="admin-action-group">
            <h3>Passwort zurücksetzen</h3>
            <div className="admin-row">
              <input
                type="password"
                value={password}
                autoComplete="new-password"
                placeholder="neues Passwort (min. 8)"
                onChange={(event) => setPassword(event.target.value)}
              />
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || localBusy} onClick={() => void resetPassword()}>
                Setzen
              </button>
            </div>
            <p className="muted tiny">Die Person bleibt eingeloggt, bis ihr Token abläuft. Sag ihr das neue Passwort persönlich.</p>
          </section>

          <section className="admin-action-group">
            <h3>Rolle</h3>
            <div className="admin-row">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy || localBusy}
                onClick={() => void act(() => client.rpc('admin_set_admin', { p_user: user.user_id, p_make: !user.is_admin }))}
              >
                {user.is_admin ? 'Adminrechte entziehen' : 'Zum Admin machen'}
              </button>
            </div>
          </section>

          <section className="admin-action-group">
            <h3>Rangliste</h3>
            <div className="admin-row">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy || localBusy}
                onClick={() => {
                  if (!window.confirm(`Alle Ranglisten-Einträge von @${user.username} löschen?`)) return;
                  void act(() => client.rpc('admin_clear_scores', { p_user: user.user_id }));
                }}
              >
                Einträge löschen
              </button>
            </div>
            <p className="muted tiny">Entfernt die Spiel- und Tageswerte dieses Kontos. Der lokale Fortschritt auf dem Gerät bleibt.</p>
          </section>

          <section className="admin-action-group is-danger">
            <h3>Konto löschen</h3>
            <div className="admin-row">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy || localBusy}
                onClick={() => {
                  if (!window.confirm(`@${user.username} endgültig löschen? Das lässt sich nicht rückgängig machen.`)) return;
                  void act(() => client.rpc('admin_delete_user', { p_user: user.user_id }));
                }}
              >
                Endgültig löschen
              </button>
            </div>
          </section>

          {note ? <p className="chat-error">{note}</p> : null}
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
}
