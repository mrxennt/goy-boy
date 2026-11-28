import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { chatRedirectUrl, supabase, supabaseConfigured } from '../lib/supabase';
import { sfx } from '../lib/sound';
import { pushToast } from '../lib/toast';
import {
  displayName,
  friendlyError,
  initials,
  type Conversation,
  type Member,
  type MessageRow,
  type ProfileRow,
} from './types';
import { NewChatDialog, ProfileDialog, ReportDialog } from './dialogs';
import './chat.css';

type MemberRow = {
  conversation_id: string;
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  profiles: ProfileRow | ProfileRow[] | null;
};

type MembershipRow = {
  conversation_id: string;
  role: 'owner' | 'admin' | 'member';
  last_read_at: string;
  conversations: { id: string; kind: 'dm' | 'group'; title: string | null };
};

function timeLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const sameDay =
    date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
  if (sameDay) return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

function byRecency(a: Conversation, b: Conversation): number {
  const at = (conversation: Conversation) =>
    new Date(conversation.lastMessage?.created_at ?? '1970-01-01T00:00:00Z').getTime();
  return at(b) - at(a);
}

function one<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export function ChatPage() {
  if (!supabaseConfigured || !supabase) return <SetupNotice />;
  return <ChatApp client={supabase} />;
}

/* ------------------------------------------------------------------ setup */

function SetupNotice() {
  return (
    <div className="page chat-page">
      <div className="chat-setup panel">
        <span className="eyebrow">Chat</span>
        <h1>Fast fertig – der Chat braucht noch sein Backend</h1>
        <p className="muted">
          Der Code ist gebaut, aber dieses Projekt hat noch kein verbundenes Supabase-Projekt. Drei Schritte, dann läuft
          er:
        </p>
        <ol className="chat-setup-steps">
          <li>
            <b>Supabase-Projekt anlegen oder entsperren</b>
            <span>Das kostenlose Kontingent reicht für den Anfang. Ein pausiertes Projekt zuerst im Dashboard wecken.</span>
          </li>
          <li>
            <b>SQL ausführen</b>
            <span>
              <code>supabase/migrations/20261128000100_chat_schema.sql</code> und danach{' '}
              <code>20261128000200_chat_realtime.sql</code> im SQL Editor ausführen.
            </span>
          </li>
          <li>
            <b>Zugangsdaten eintragen</b>
            <span>
              <code>.env</code> mit <code>VITE_SUPABASE_URL</code> und <code>VITE_SUPABASE_ANON_KEY</code> füllen
              (Vorlage: <code>.env.example</code>) und neu bauen.
            </span>
          </li>
        </ol>
        <p className="muted tiny">
          Der Anon-Key ist öffentlich und wird durch RLS abgesichert. Der Service-Role-Key gehört niemals in dieses
          Projekt.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- auth */

function AuthPanel({ client }: { client: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!address) return;
    setState('sending');
    setError(null);
    const { error: authError } = await client.auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: chatRedirectUrl() },
    });
    if (authError) {
      setError(
        authError.message.toLowerCase().includes('rate limit')
          ? 'Zu viele Anmelde-Mails in kurzer Zeit. Warte ein paar Minuten.'
          : authError.message,
      );
      setState('idle');
      return;
    }
    sfx.point();
    setState('sent');
  };

  return (
    <div className="chat-auth panel">
      <span className="eyebrow">Chat</span>
      <h1>Reden statt nur zocken</h1>
      <p className="muted">
        Ein Konto braucht nur deine E-Mail. Wir schicken dir einen Anmelde-Link – kein Passwort, keine Werbung, keine
        Weitergabe.
      </p>

      {state === 'sent' ? (
        <div className="chat-sent">
          <span aria-hidden>📬</span>
          <div>
            <b>Link unterwegs</b>
            <p className="muted small">
              Öffne die Mail an <b>{email.trim()}</b> und klicke den Link. Der Chat öffnet sich danach von selbst.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="chat-auth-form">
          <label className="field">
            <span>E-Mail</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              placeholder="du@example.com"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={state === 'sending'}>
            {state === 'sending' ? 'Wird gesendet…' : 'Anmelde-Link schicken'}
          </button>
        </form>
      )}

      {error ? <p className="chat-error">{error}</p> : null}
      <p className="muted tiny">
        Mit der Anmeldung akzeptierst du, dass Nachrichten auf dem Server gespeichert werden. Private Chats werden nicht
        automatisch moderiert – Melden und Blockieren sind deshalb eingebaut.
      </p>
    </div>
  );
}

function ChatApp({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void client.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setReady(true);
    });
    const { data: subscription } = client.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => {
      alive = false;
      subscription.subscription.unsubscribe();
    };
  }, [client]);

  if (!ready) {
    return (
      <div className="page chat-page">
        <p className="muted">Sitzung wird geladen…</p>
      </div>
    );
  }
  if (!session) {
    return (
      <div className="page chat-page">
        <AuthPanel client={client} />
      </div>
    );
  }
  return <Workspace client={client} session={session} />;
}

/* -------------------------------------------------------------- workspace */

function Workspace({ client, session }: { client: SupabaseClient; session: Session }) {
  const userId = session.user.id;
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [dialog, setDialog] = useState<null | 'dm' | 'group' | 'profile'>(null);
  const [reportTarget, setReportTarget] = useState<MessageRow | null>(null);
  const [typing, setTyping] = useState<string | null>(null);

  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingChannel = useRef<ReturnType<SupabaseClient['channel']> | null>(null);
  const typingSentAt = useRef(0);
  const typingTimer = useRef<number | null>(null);

  const toast = useCallback((title: string, body: string) => {
    pushToast({ kind: 'info', title, body, icon: '💬' });
  }, []);

  const loadProfile = useCallback(async () => {
    const { data, error } = await client
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      toast('Profil nicht geladen', friendlyError(error.message));
      return;
    }
    if (!data) {
      setProfileMissing(true);
      return;
    }
    setProfileMissing(false);
    setProfile(data as ProfileRow);
  }, [client, userId, toast]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await client
        .from('conversation_members')
        .select('conversation_id, role, last_read_at, conversations!inner(id, kind, title)')
        .eq('user_id', userId);
      if (error) throw error;

      const rows = (data ?? []) as unknown as MembershipRow[];
      if (!rows.length) {
        setConversations([]);
        setActiveId(null);
        return;
      }

      const ids = rows.map((row) => row.conversation_id);
      const [membersResult, messagesResult] = await Promise.all([
        client
          .from('conversation_members')
          .select('conversation_id, user_id, role, profiles(id, username, display_name, avatar_url)')
          .in('conversation_id', ids),
        client
          .from('messages')
          .select('*')
          .in('conversation_id', ids)
          .order('created_at', { ascending: false })
          .limit(300),
      ]);
      if (membersResult.error) throw membersResult.error;
      if (messagesResult.error) throw messagesResult.error;

      const membersByConversation = new Map<string, Member[]>();
      for (const row of (membersResult.data ?? []) as unknown as MemberRow[]) {
        const member = one(row.profiles);
        if (!member) continue;
        const list = membersByConversation.get(row.conversation_id) ?? [];
        list.push({ ...member, role: row.role });
        membersByConversation.set(row.conversation_id, list);
      }

      const lastByConversation = new Map<string, MessageRow>();
      for (const message of (messagesResult.data ?? []) as MessageRow[]) {
        if (!lastByConversation.has(message.conversation_id)) lastByConversation.set(message.conversation_id, message);
      }

      const next: Conversation[] = rows.map((row) => {
        const members = membersByConversation.get(row.conversation_id) ?? [];
        const other = members.find((member) => member.id !== userId);
        const lastMessage = lastByConversation.get(row.conversation_id) ?? null;
        return {
          id: row.conversation_id,
          kind: row.conversations.kind,
          title: row.conversations.kind === 'group' ? row.conversations.title ?? 'Gruppe' : displayName(other ?? { username: 'Chat', display_name: null }),
          role: row.role,
          members,
          lastMessage,
          lastReadAt: row.last_read_at,
          unread:
            Boolean(lastMessage) &&
            lastMessage!.sender_id !== userId &&
            new Date(lastMessage!.created_at).getTime() > new Date(row.last_read_at).getTime(),
        };
      });

      next.sort(byRecency);
      setConversations(next);
      setActiveId((current) => (current && next.some((item) => item.id === current) ? current : next[0]?.id ?? null));
    } catch (failure) {
      toast('Chats nicht geladen', friendlyError(failure instanceof Error ? failure.message : String(failure)));
    } finally {
      setLoading(false);
    }
  }, [client, userId, toast]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  /* Inbox: any visible insert can change the order or the unread dot. */
  useEffect(() => {
    const channel = client
      .channel('chat:inbox')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload.new as MessageRow;
        setConversations((previous) => {
          const index = previous.findIndex((item) => item.id === row.conversation_id);
          if (index === -1) {
            void loadConversations();
            return previous;
          }
          const next = [...previous];
          const conversation = next[index];
          next[index] = {
            ...conversation,
            lastMessage: row,
            unread: row.sender_id !== userId && row.conversation_id !== activeRef.current,
          };
          return next.sort(byRecency);
        });
      })
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, userId, loadConversations]);

  /* Thread: history, live inserts/updates, read marker and typing channel. */
  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setThreadLoading(true);
    setTyping(null);

    void client
      .from('messages')
      .select('*')
      .eq('conversation_id', activeId)
      .order('created_at', { ascending: false })
      .limit(80)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          toast('Nachrichten nicht geladen', friendlyError(error.message));
        } else {
          setMessages(((data ?? []) as MessageRow[]).slice().reverse());
        }
        setThreadLoading(false);
      });

    void client.rpc('mark_read', { p_conversation: activeId });
    setConversations((previous) =>
      previous.map((item) =>
        item.id === activeId ? { ...item, unread: false, lastReadAt: new Date().toISOString() } : item,
      ),
    );

    const channel = client
      .channel(`messages:${activeId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeId}` },
        (payload) => {
          const row = payload.new as MessageRow;
          setMessages((previous) => (previous.some((item) => item.id === row.id) ? previous : [...previous, row]));
          if (row.sender_id !== userId) void client.rpc('mark_read', { p_conversation: activeId });
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeId}` },
        (payload) => {
          const row = payload.new as MessageRow;
          setMessages((previous) => previous.map((item) => (item.id === row.id ? row : item)));
        },
      )
      .subscribe();

    const typing = client.channel(`conv:${activeId}`, { config: { private: true } });
    typing.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const name = (payload as { name?: string } | null)?.name;
      if (!name) return;
      setTyping(name);
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => setTyping(null), 2600);
    });
    typing.subscribe();
    typingChannel.current = typing;

    return () => {
      cancelled = true;
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      typingChannel.current = null;
      void client.removeChannel(channel);
      void client.removeChannel(typing);
    };
  }, [client, activeId, userId, toast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, activeId]);

  const active = useMemo(
    () => conversations.find((item) => item.id === activeId) ?? null,
    [conversations, activeId],
  );
  const membersById = useMemo(() => {
    const map = new Map<string, Member>();
    active?.members.forEach((member) => map.set(member.id, member));
    return map;
  }, [active]);

  const openConversation = (id: string) => {
    setActiveId(id);
    setConversations((previous) =>
      previous.map((item) => (item.id === id ? { ...item, unread: false } : item)),
    );
    sfx.click();
  };

  const notifyTyping = () => {
    const channel = typingChannel.current;
    if (!channel || channel.state !== 'joined') return;
    const now = Date.now();
    if (now - typingSentAt.current < 1400) return;
    typingSentAt.current = now;
    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { name: profile ? displayName(profile) : 'Jemand' },
    });
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !activeId) return;
    setDraft('');
    const { error } = await client
      .from('messages')
      .insert({ conversation_id: activeId, sender_id: userId, body: body.slice(0, 4000) });
    if (error) {
      setDraft(body);
      toast('Nicht gesendet', friendlyError(error.message));
      sfx.error();
      return;
    }
    sfx.click();
  };

  const blockPartner = async () => {
    if (!active || active.kind !== 'dm') return;
    const other = active.members.find((member) => member.id !== userId);
    if (!other) return;
    if (!window.confirm(`@${other.username} blockieren? Danach könnt ihr euch keine Nachrichten mehr schicken.`)) return;
    const { error } = await client.from('blocks').insert({ blocker_id: userId, blocked_id: other.id });
    if (error) {
      toast('Blockieren fehlgeschlagen', friendlyError(error.message));
      return;
    }
    toast('Blockiert', `@${other.username} kann dir keine Nachrichten mehr schicken.`);
  };

  const leave = async () => {
    if (!active) return;
    if (!window.confirm(active.kind === 'dm' ? 'Diesen Chat für beide löschen?' : `„${active.title}" verlassen?`)) return;
    const { error } = await client.rpc('leave_conversation', { p_conversation: active.id });
    if (error) {
      toast('Verlassen nicht möglich', friendlyError(error.message));
      return;
    }
    setActiveId(null);
    void loadConversations();
  };

  const signOut = async () => {
    await client.auth.signOut();
    setConversations([]);
    setMessages([]);
  };

  if (profileMissing) {
    return (
      <div className="page chat-page">
        <div className="panel chat-setup">
          <h1>Profil wird angelegt</h1>
          <p className="muted">Der Datenbank-Trigger ist noch nicht durch. Lade die Seite in einem Moment neu.</p>
          <button type="button" className="btn btn-outline" onClick={() => void loadProfile()}>
            Erneut prüfen
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page chat-page">
      <header className="chat-head">
        <div>
          <span className="eyebrow">Chat</span>
          <h1>Deine Runden, deine Leute</h1>
        </div>
        <p className="muted small chat-head-note">
          Nachrichten liegen bei Supabase, nicht in diesem Browser. Spiele und Rekorde bleiben weiter lokal.
        </p>
      </header>

      <div className="chat-shell">
        <aside className="chat-sidebar panel">
          <div className="chat-me">
            <span className="chat-avatar">{profile ? initials(displayName(profile)) : '…'}</span>
            <div className="chat-me-body">
              <b>{profile ? displayName(profile) : 'Lade Profil…'}</b>
              <span className="muted tiny">@{profile?.username ?? '…'}</span>
            </div>
            <button type="button" className="icon-btn" aria-label="Profil bearbeiten" title="Profil bearbeiten" onClick={() => setDialog('profile')}>
              ✎
            </button>
          </div>

          <div className="chat-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog('dm')}>
              ✉ Direkt
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setDialog('group')}>
              ＋ Gruppe
            </button>
          </div>

          <div className="chat-list">
            {loading ? <p className="muted small chat-list-note">Lade Chats…</p> : null}
            {!loading && !conversations.length ? (
              <p className="muted small chat-list-note">
                Noch keine Unterhaltung. Starte eine Direktnachricht über den Benutzernamen oder gründe eine Gruppe.
              </p>
            ) : null}
            {conversations.map((conversation) => {
              const other = conversation.kind === 'dm' ? conversation.members.find((member) => member.id !== userId) : null;
              const label = conversation.kind === 'dm' ? displayName(other ?? { username: conversation.title, display_name: null }) : conversation.title;
              return (
                <button
                  key={conversation.id}
                  type="button"
                  className={`chat-item ${conversation.id === activeId ? 'is-active' : ''}`}
                  onClick={() => openConversation(conversation.id)}
                >
                  <span className="chat-avatar chat-avatar-sm">
                    {conversation.kind === 'group' ? '👥' : initials(label)}
                  </span>
                  <span className="chat-item-body">
                    <span className="chat-item-top">
                      <b>{label}</b>
                      <small className="muted tiny">
                        {conversation.lastMessage ? timeLabel(conversation.lastMessage.created_at) : ''}
                      </small>
                    </span>
                    <span className="chat-item-preview muted tiny">
                      {conversation.lastMessage
                        ? `${conversation.lastMessage.sender_id === userId ? 'Du: ' : ''}${
                            conversation.lastMessage.deleted_at ? 'Nachricht gelöscht' : conversation.lastMessage.body ?? ''
                          }`
                        : 'Noch keine Nachricht'}
                    </span>
                  </span>
                  {conversation.unread ? <span className="chat-dot" aria-label="ungelesen" /> : null}
                </button>
              );
            })}
          </div>

          <div className="chat-sidebar-foot">
            <span className="muted tiny">{session.user.email}</span>
            <button type="button" className="chat-link" onClick={() => void signOut()}>
              Abmelden
            </button>
          </div>
        </aside>

        <section className="chat-main panel">
          {active ? (
            <>
              <header className="chat-main-head">
                <div>
                  <b>{active.kind === 'dm' ? active.title : `👥 ${active.title}`}</b>
                  <span className="muted tiny">
                    {active.kind === 'dm'
                      ? 'Direktnachricht'
                      : `${active.members.length} Mitglieder · du bist ${active.role}`}
                  </span>
                </div>
                <div className="chat-main-actions">
                  {active.kind === 'dm' ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void blockPartner()}>
                      Blockieren
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void leave()}>
                    Verlassen
                  </button>
                </div>
              </header>

              <div className="chat-thread">
                {threadLoading ? <p className="muted small">Lade Nachrichten…</p> : null}
                {!threadLoading && !messages.length ? (
                  <p className="muted small chat-thread-empty">Noch keine Nachricht – mach den Anfang.</p>
                ) : null}
                {messages.map((message) => {
                  const mine = message.sender_id === userId;
                  const sender = message.sender_id ? membersById.get(message.sender_id) : null;
                  return (
                    <article key={message.id} className={`chat-msg ${mine ? 'is-mine' : ''}`}>
                      {!mine ? (
                        <span className="chat-avatar chat-avatar-xs">{sender ? initials(displayName(sender)) : '?'}</span>
                      ) : null}
                      <div className="chat-bubble-wrap">
                        {!mine && active.kind === 'group' ? (
                          <span className="chat-sender">{sender ? displayName(sender) : 'Unbekannt'}</span>
                        ) : null}
                        <div className={`chat-bubble ${message.deleted_at ? 'is-deleted' : ''}`}>
                          {message.deleted_at ? <em className="muted">Nachricht gelöscht</em> : message.body}
                        </div>
                        <span className="chat-msg-meta muted tiny">{timeLabel(message.created_at)}</span>
                      </div>
                      {!mine && message.sender_id && !message.deleted_at ? (
                        <button
                          type="button"
                          className="chat-report"
                          title="Nachricht melden"
                          aria-label="Nachricht melden"
                          onClick={() => setReportTarget(message)}
                        >
                          ⚑
                        </button>
                      ) : null}
                    </article>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {typing ? <p className="chat-typing muted tiny">{typing} tippt…</p> : null}

              <div className="chat-composer">
                <textarea
                  value={draft}
                  rows={1}
                  maxLength={4000}
                  placeholder={`Nachricht an ${active.kind === 'dm' ? active.title : active.title}…`}
                  aria-label="Nachricht schreiben"
                  onChange={(event) => {
                    setDraft(event.target.value);
                    notifyTyping();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                />
                <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={!draft.trim()}>
                  Senden
                </button>
              </div>
              <p className="muted tiny chat-hint">Enter sendet, Shift+Enter macht eine neue Zeile. Max. 4000 Zeichen.</p>
            </>
          ) : (
            <div className="chat-empty">
              <span aria-hidden>💬</span>
              <h2>Wähle einen Chat</h2>
              <p className="muted small">Links siehst du deine Unterhaltungen. Neue startest du über den Benutzernamen.</p>
            </div>
          )}
        </section>
      </div>

      {dialog === 'dm' || dialog === 'group' ? (
        <NewChatDialog
          client={client}
          mode={dialog}
          onClose={() => setDialog(null)}
          onCreated={(id) => {
            setDialog(null);
            void loadConversations().then(() => setActiveId(id));
          }}
        />
      ) : null}

      {dialog === 'profile' && profile ? (
        <ProfileDialog client={client} profile={profile} onClose={() => setDialog(null)} onSaved={setProfile} />
      ) : null}

      {reportTarget && activeId ? (
        <ReportDialog
          client={client}
          message={reportTarget}
          conversationId={activeId}
          onClose={() => setReportTarget(null)}
        />
      ) : null}
    </div>
  );
}
