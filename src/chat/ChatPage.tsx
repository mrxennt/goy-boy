import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { Link, navigate, useRoute } from '../lib/router';
import { AuthPanel } from './AuthPanel';
import { ChatAvatar } from './Avatar';
import { sfx } from '../lib/sound';
import { pushToast } from '../lib/toast';
import {
  displayName,
  friendlyError,
  initials,
  type Conversation,
  type Member,
  type MessageRow,
  type Poll,
  type ProfileRow,
  type ReactionRow,
} from './types';
import { InviteDialog, NewChatDialog, PollDialog, ProfileDialog, ReportDialog } from './dialogs';
import { CHAT_NOTIFY_KEY, announceUnreadChange, chatNotifyEnabled } from './unreadBus';
import { clearExplicitSignOut, markExplicitSignOut } from '../lib/session';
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
  muted_until: string | null;
  conversations: { id: string; kind: 'dm' | 'group'; title: string | null; pinned_message_id: string | null };
};

type UnreadCountRow = {
  conversation_id: string;
  unread_count: number;
};

const BASE_TITLE = 'GOY BOY — Click. Play. Have Fun.';
const QUICK_EMOJI = ['👍', '❤️', '😂', '🔥'];

function timeLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const sameDay =
    date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
  if (sameDay) return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

function isFuture(iso: string | null): boolean {
  return Boolean(iso) && new Date(iso!).getTime() > Date.now();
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
          Der Code ist gebaut, aber dieses Projekt hat noch kein verbundenes Supabase-Projekt. Trage die URL und den
          Anon-Key in <code>.env</code> ein und spiele die Migrationen aus <code>supabase/migrations</code> ein.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- auth */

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
  const route = useRoute();
  const joinToken = route.query.get('join');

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
  const [isAdmin, setIsAdmin] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'thread'>('list');
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reactions, setReactions] = useState<ReactionRow[]>([]);
  const [pinned, setPinned] = useState<MessageRow | null>(null);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);
  const [votingOption, setVotingOption] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [notifyOn, setNotifyOn] = useState(chatNotifyEnabled());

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
    void client.rpc('is_admin_user').then(({ data }) => setIsAdmin(Boolean(data)));
  }, [loadProfile, client]);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await client
        .from('conversation_members')
        .select('conversation_id, role, last_read_at, muted_until, conversations!inner(id, kind, title, pinned_message_id)')
        .eq('user_id', userId);
      if (error) throw error;

      const rows = (data ?? []) as unknown as MembershipRow[];
      if (!rows.length) {
        setConversations([]);
        setActiveId(null);
        return;
      }

      const ids = rows.map((row) => row.conversation_id);
      const [membersResult, messagesResult, countsResult] = await Promise.all([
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
        client.rpc('unread_counts'),
      ]);
      if (membersResult.error) throw membersResult.error;
      if (messagesResult.error) throw messagesResult.error;
      if (countsResult.error) throw countsResult.error;

      const unreadByConversation = new Map<string, number>();
      for (const row of (countsResult.data ?? []) as UnreadCountRow[]) {
        unreadByConversation.set(row.conversation_id, Number(row.unread_count) || 0);
      }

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
        // The open chat marks itself read; never show it as unread.
        const unreadCount =
          row.conversation_id === activeRef.current ? 0 : unreadByConversation.get(row.conversation_id) ?? 0;
        return {
          id: row.conversation_id,
          kind: row.conversations.kind,
          title:
            row.conversations.kind === 'group'
              ? row.conversations.title ?? 'Gruppe'
              : displayName(other ?? { username: 'Chat', display_name: null }),
          role: row.role,
          members,
          lastMessage,
          lastReadAt: row.last_read_at,
          unreadCount,
          mutedUntil: row.muted_until,
          pinnedMessageId: row.conversations.pinned_message_id,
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

  /* Inbox: inserts change order, unread counts and pinned state. */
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
          const incoming = row.sender_id !== userId && row.conversation_id !== activeRef.current;
          next[index] = {
            ...conversation,
            lastMessage: row,
            unreadCount: incoming ? conversation.unreadCount + 1 : conversation.unreadCount,
          };
          return next.sort(byRecency);
        });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, (payload) => {
        const row = payload.new as { id: string; pinned_message_id: string | null };
        setConversations((previous) =>
          previous.map((item) => (item.id === row.id ? { ...item, pinnedMessageId: row.pinned_message_id } : item)),
        );
      })
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, userId, loadConversations]);

  /* Pull-to-refresh-free read marker: only when the tab is actually visible. */
  const markActiveRead = useCallback(() => {
    const cid = activeRef.current;
    if (!cid) return;
    if (document.visibilityState !== 'visible') return;
    setConversations((previous) =>
      previous.map((item) => (item.id === cid ? { ...item, unreadCount: 0, lastReadAt: new Date().toISOString() } : item)),
    );
    // Refresh the shell only after the marker is stored, otherwise the old
    // count comes straight back from the server.
    void client.rpc('mark_read', { p_conversation: cid }).then(() => announceUnreadChange());
  }, [client]);

  /* Thread: history, live inserts/updates, reactions and typing. */
  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      setReactions([]);
      return;
    }
    let cancelled = false;
    setThreadLoading(true);
    setTyping(null);
    setReplyTo(null);
    setEditingId(null);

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
          setThreadLoading(false);
          return;
        }
        const rows = ((data ?? []) as MessageRow[]).slice().reverse();
        setMessages(rows);
        setThreadLoading(false);
        if (rows.length) {
          void client
            .from('message_reactions')
            .select('message_id, user_id, emoji')
            .in('message_id', rows.map((row) => row.id))
            .then(({ data: reactionRows }) => {
              if (!cancelled) setReactions((reactionRows ?? []) as ReactionRow[]);
            });
        } else {
          setReactions([]);
        }
      });

    markActiveRead();

    const channel = client
      .channel(`messages:${activeId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeId}` },
        (payload) => {
          const row = payload.new as MessageRow;
          setMessages((previous) => (previous.some((item) => item.id === row.id) ? previous : [...previous, row]));
          if (row.sender_id !== userId) markActiveRead();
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

    const reactionsChannel = client
      .channel(`reactions:${activeId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, (payload) => {
        const row = payload.new as ReactionRow;
        setReactions((previous) =>
          previous.some(
            (item) => item.message_id === row.message_id && item.user_id === row.user_id && item.emoji === row.emoji,
          )
            ? previous
            : [...previous, row],
        );
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, (payload) => {
        const row = payload.old as ReactionRow;
        setReactions((previous) =>
          previous.filter(
            (item) => !(item.message_id === row.message_id && item.user_id === row.user_id && item.emoji === row.emoji),
          ),
        );
      })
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
      void client.removeChannel(reactionsChannel);
      void client.removeChannel(typing);
    };
  }, [client, activeId, userId, toast, markActiveRead]);

  /* Re-open the reader when the tab comes back to the foreground. */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') markActiveRead();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [markActiveRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, activeId]);

  /* Pinned message of the open chat. */
  const active = useMemo(
    () => conversations.find((item) => item.id === activeId) ?? null,
    [conversations, activeId],
  );

  useEffect(() => {
    const pinnedId = active?.pinnedMessageId ?? null;
    if (!pinnedId) {
      setPinned(null);
      return;
    }
    let cancelled = false;
    void client
      .from('messages')
      .select('*')
      .eq('id', pinnedId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setPinned((data as MessageRow) ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, active?.pinnedMessageId]);

  /* Polls of the open chat. */
  const loadPolls = useCallback(
    async (cid: string) => {
      const { data: pollRows, error: pollLoadError } = await client
        .from('polls')
        .select('id, question, created_at')
        .eq('conversation_id', cid)
        .order('created_at', { ascending: false });
      /* A slow answer for a chat that is no longer open must not overwrite it. */
      if (activeRef.current !== cid) return;
      if (pollLoadError) {
        setPollError('Umfragen konnten nicht geladen werden.');
        return;
      }
      setPollError(null);
      const rows = (pollRows ?? []) as { id: string; question: string; created_at: string }[];
      if (!rows.length) {
        setPolls([]);
        return;
      }
      const ids = rows.map((row) => row.id);
      const [optionsResult, votesResult] = await Promise.all([
        client.from('poll_options').select('id, poll_id, label, position').in('poll_id', ids).order('position'),
        client.from('poll_votes').select('poll_id, option_id, user_id').in('poll_id', ids),
      ]);
      const options = (optionsResult.data ?? []) as { id: string; poll_id: string; label: string }[];
      const votes = (votesResult.data ?? []) as { poll_id: string; option_id: string; user_id: string }[];
      if (activeRef.current !== cid) return;
      setPolls(
        rows.map((row) => {
          const pollVotes = votes.filter((vote) => vote.poll_id === row.id);
          return {
            id: row.id,
            question: row.question,
            created_at: row.created_at,
            totalVotes: pollVotes.length,
            options: options
              .filter((option) => option.poll_id === row.id)
              .map((option) => ({
                id: option.id,
                label: option.label,
                votes: pollVotes.filter((vote) => vote.option_id === option.id).length,
                mine: pollVotes.some((vote) => vote.option_id === option.id && vote.user_id === userId),
              })),
          };
        }),
      );
    },
    [client, userId],
  );

  useEffect(() => {
    if (!activeId) {
      setPolls([]);
      return;
    }
    void loadPolls(activeId);
    const channel = client
      .channel(`polls:${activeId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes' }, () => void loadPolls(activeId))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'polls' }, () => void loadPolls(activeId))
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, activeId, loadPolls]);

  /* Presence: small online dots in the sidebar. */
  useEffect(() => {
    const channel = client.channel('presence:chat', { config: { presence: { key: userId } } });
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState() as Record<string, unknown[]>;
      const ids = new Set<string>();
      Object.values(state).forEach((entries) => {
        entries.forEach((entry) => {
          const id = (entry as { user_id?: string }).user_id;
          if (id) ids.add(id);
        });
      });
      setOnline(ids);
    });
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') void channel.track({ user_id: userId, at: Date.now() });
    });
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, userId]);

  /* Invite links land on #/chat?join=<token>. */
  useEffect(() => {
    if (!joinToken) return;
    let cancelled = false;
    void client.rpc('join_via_invite', { p_token: joinToken }).then(({ error }) => {
      if (cancelled) return;
      if (error) toast('Einladung ungültig', friendlyError(error.message));
      else {
        toast('Willkommen', 'Du bist der Gruppe beigetreten.');
        sfx.point();
      }
      navigate('/chat', { replace: true });
      void loadConversations();
    });
    return () => {
      cancelled = true;
    };
  }, [client, joinToken, loadConversations, toast]);

  const membersById = useMemo(() => {
    const map = new Map<string, Member>();
    active?.members.forEach((member) => map.set(member.id, member));
    return map;
  }, [active]);

  const openConversation = (id: string) => {
    setActiveId(id);
    setMobileView('thread');
    setConversations((previous) => previous.map((item) => (item.id === id ? { ...item, unreadCount: 0 } : item)));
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
    const { error } = await client.from('messages').insert({
      conversation_id: activeId,
      sender_id: userId,
      body: body.slice(0, 4000),
      reply_to: replyTo?.id ?? null,
    });
    if (error) {
      setDraft(body);
      toast('Nicht gesendet', friendlyError(error.message));
      sfx.error();
      return;
    }
    setReplyTo(null);
    sfx.click();
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    const mine = reactions.some(
      (item) => item.message_id === messageId && item.user_id === userId && item.emoji === emoji,
    );
    if (mine) {
      await client.from('message_reactions').delete().match({ message_id: messageId, user_id: userId, emoji });
      return;
    }
    const { error } = await client
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: userId, emoji });
    if (error) toast('Reaktion fehlgeschlagen', friendlyError(error.message));
  };

  const startEdit = (message: MessageRow) => {
    setEditingId(message.id);
    setEditDraft(message.body ?? '');
  };

  const saveEdit = async (message: MessageRow) => {
    const body = editDraft.trim();
    if (!body) return;
    const { error } = await client
      .from('messages')
      .update({ body: body.slice(0, 4000), edited_at: new Date().toISOString() })
      .eq('id', message.id);
    if (error) {
      toast('Bearbeiten fehlgeschlagen', friendlyError(error.message));
      return;
    }
    setEditingId(null);
  };

  const removeMessage = async (message: MessageRow) => {
    if (!window.confirm('Diese Nachricht für alle entfernen?')) return;
    const { error } = await client
      .from('messages')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', message.id);
    if (error) toast('Löschen fehlgeschlagen', friendlyError(error.message));
  };

  const pinMessage = async (message: MessageRow | null) => {
    if (!active) return;
    const { error } = await client.rpc('pin_message', {
      p_conversation: active.id,
      p_message: message ? message.id : null,
    });
    if (error) {
      toast('Anpinnen fehlgeschlagen', friendlyError(error.message));
      return;
    }
    setConversations((previous) =>
      previous.map((item) =>
        item.id === active.id ? { ...item, pinnedMessageId: message ? message.id : null } : item,
      ),
    );
    if (!message) setPinned(null);
  };

  const vote = async (pollId: string, optionId: string) => {
    /* vote_poll replaces the caller's own vote, so picking another answer is
       a change of mind, not a second vote. */
    if (votingOption) return;
    setVotingOption(optionId);
    const { error } = await client.rpc('vote_poll', { p_poll: pollId, p_option: optionId });
    setVotingOption(null);
    if (error) {
      toast('Abstimmung fehlgeschlagen', friendlyError(error.message));
      return;
    }
    if (activeId) void loadPolls(activeId);
  };

  const toggleMute = async () => {
    if (!active) return;
    const next = isFuture(active.mutedUntil) ? null : new Date(Date.now() + 8 * 3600 * 1000).toISOString();
    const { error } = await client
      .from('conversation_members')
      .update({ muted_until: next })
      .eq('conversation_id', active.id)
      .eq('user_id', userId);
    if (error) {
      toast('Stummschalten fehlgeschlagen', friendlyError(error.message));
      return;
    }
    setConversations((previous) =>
      previous.map((item) => (item.id === active.id ? { ...item, mutedUntil: next } : item)),
    );
    announceUnreadChange();
  };

  const toggleNotify = async () => {
    if (notifyOn) {
      try {
        window.localStorage.setItem(CHAT_NOTIFY_KEY, '0');
      } catch {
        /* ignore */
      }
      setNotifyOn(false);
      return;
    }
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        /* permission prompt can be unavailable */
      }
    }
    try {
      window.localStorage.setItem(CHAT_NOTIFY_KEY, '1');
    } catch {
      /* ignore */
    }
    setNotifyOn(true);
    sfx.point();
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
    setMobileView('list');
    void loadConversations();
  };

  const signOut = async () => {
    /* Recorded first: this is the one case that may clear the local profile. */
    markExplicitSignOut();
    const { error } = await client.auth.signOut();
    if (error) {
      /* If the local session is already gone, the sign-out still happened: keep
         the marker so the profile on this device is cleared after all. */
      const { data } = await client.auth.getSession();
      if (data.session) {
        clearExplicitSignOut();
        toast('Abmelden fehlgeschlagen', friendlyError(error.message));
        return;
      }
    }
    setConversations([]);
    setMessages([]);
    document.title = BASE_TITLE;
  };

  const reactionChips = (messageId: string) => {
    const list = reactions.filter((reaction) => reaction.message_id === messageId);
    if (!list.length) return null;
    const groups = new Map<string, { count: number; mine: boolean }>();
    for (const reaction of list) {
      const group = groups.get(reaction.emoji) ?? { count: 0, mine: false };
      group.count += 1;
      if (reaction.user_id === userId) group.mine = true;
      groups.set(reaction.emoji, group);
    }
    return (
      <div className="chat-reactions">
        {[...groups.entries()].map(([emoji, group]) => (
          <button
            key={emoji}
            type="button"
            className={`chat-reaction ${group.mine ? 'is-mine' : ''}`}
            onClick={() => void toggleReaction(messageId, emoji)}
            aria-label={`${emoji} ${group.count}`}
          >
            {emoji} {group.count}
          </button>
        ))}
      </div>
    );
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

  const canModerate = Boolean(active && active.kind === 'group' && active.role !== 'member');
  const muted = Boolean(active && isFuture(active.mutedUntil));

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

      <div className="chat-shell" data-view={mobileView}>
        <aside className="chat-sidebar panel">
          <div className="chat-me">
            <ChatAvatar className="chat-avatar" url={profile?.avatar_url} userId={userId}>
              {profile ? initials(displayName(profile)) : '…'}
            </ChatAvatar>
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
              const isOnline = Boolean(other && online.has(other.id));
              return (
                <button
                  key={conversation.id}
                  type="button"
                  className={`chat-item ${conversation.id === activeId ? 'is-active' : ''}`}
                  onClick={() => openConversation(conversation.id)}
                >
                  <ChatAvatar
                    className="chat-avatar chat-avatar-sm"
                    url={other?.avatar_url}
                    userId={other?.id}
                    badge={isOnline ? <span className="chat-online-dot" aria-label="online" /> : null}
                  >
                    {conversation.kind === 'group' ? '👥' : initials(label)}
                  </ChatAvatar>
                  <span className="chat-item-body">
                    <span className="chat-item-top">
                      <b>
                        {label}
                        {isFuture(conversation.mutedUntil) ? <span className="chat-muted-mark" title="stumm"> 🔕</span> : null}
                      </b>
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
                  {conversation.unreadCount > 0 ? (
                    <span
                      className="chat-unread-badge"
                      aria-label={`${conversation.unreadCount} ungelesene Nachrichten`}
                    >
                      {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="chat-sidebar-foot">
            <span className="muted tiny">{profile ? `@${profile.username}` : '…'}</span>
            <span className="chat-foot-links">
              <button
                type="button"
                className={`icon-btn chat-bell ${notifyOn ? 'is-on' : ''}`}
                onClick={() => void toggleNotify()}
                title={notifyOn ? 'Benachrichtigungen aus' : 'Benachrichtigungen an'}
                aria-label={notifyOn ? 'Benachrichtigungen ausschalten' : 'Benachrichtigungen einschalten'}
              >
                {notifyOn ? '🔔' : '🔕'}
              </button>
              {isAdmin ? (
                <Link to="/admin" className="chat-link">
                  Admin
                </Link>
              ) : null}
              <button type="button" className="chat-link" onClick={() => void signOut()}>
                Abmelden
              </button>
            </span>
          </div>
        </aside>

        <section className="chat-main panel">
          {active ? (
            <>
              <header className="chat-main-head">
                <button type="button" className="chat-back btn btn-ghost btn-sm" onClick={() => setMobileView('list')} aria-label="Zurück zur Liste">
                  ←
                </button>
                <div className="chat-main-title">
                  <b>
                    {active.kind === 'dm' ? active.title : `👥 ${active.title}`}
                    {active.kind === 'dm' && active.members.some((member) => member.id !== userId && online.has(member.id)) ? (
                      <span className="chat-presence-text"> · online</span>
                    ) : null}
                  </b>
                  <span className="muted tiny">
                    {active.kind === 'dm'
                      ? 'Direktnachricht'
                      : `${active.members.length} Mitglieder · du bist ${active.role}`}
                  </span>
                </div>
                <div className="chat-main-actions">
                  {active.kind === 'group' ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInviteOpen(true)}>
                      Einladen
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPollOpen(true)}>
                    📊 Umfrage
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleMute()}>
                    {muted ? 'Laut' : 'Stumm'}
                  </button>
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

              {pinned ? (
                <div className="chat-pinned">
                  <span className="chat-pinned-mark" aria-hidden>
                    📌
                  </span>
                  <div className="chat-pinned-body">
                    <span className="muted tiny">Angepinnt</span>
                    <span>{pinned.deleted_at ? 'Nachricht gelöscht' : pinned.body}</span>
                  </div>
                  {canModerate ? (
                    <button type="button" className="chat-link" onClick={() => void pinMessage(null)}>
                      Lösen
                    </button>
                  ) : null}
                </div>
              ) : null}

              {pollError ? <p className="chat-poll-error muted tiny">{pollError}</p> : null}

              {polls.length ? (
                <div className="chat-polls" aria-label="Umfragen">
                  {polls.map((poll) => {
                    const myVote = poll.options.find((option) => option.mine) ?? null;
                    return (
                      <article className="chat-poll" key={poll.id}>
                        <b>{poll.question}</b>
                        <div className="chat-poll-options">
                          {poll.options.map((option) => {
                            const share = poll.totalVotes ? Math.round((option.votes / poll.totalVotes) * 100) : 0;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                className={`chat-poll-option ${option.mine ? 'is-mine' : ''}`}
                                onClick={() => void vote(poll.id, option.id)}
                                aria-pressed={option.mine}
                                aria-label={`${option.label}: ${option.votes} ${option.votes === 1 ? 'Stimme' : 'Stimmen'}, ${share} Prozent`}
                                disabled={votingOption !== null}
                                title={
                                  myVote
                                    ? 'Tippe eine andere Antwort, um deine Stimme zu ändern.'
                                    : 'Für diese Antwort stimmen'
                                }
                              >
                                <span className="chat-poll-fill" style={{ width: `${share}%` }} aria-hidden />
                                <span className="chat-poll-label">
                                  {option.mine ? '✓ ' : ''}
                                  {option.label}
                                </span>
                                <span className="chat-poll-count">
                                  {option.votes} · {share}%
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <span className="muted tiny">
                          {poll.totalVotes} {poll.totalVotes === 1 ? 'Stimme' : 'Stimmen'}
                          {myVote ? ' · deine Stimme ist markiert' : ' · tippe eine Antwort zum Abstimmen'}
                        </span>
                      </article>
                    );
                  })}
                </div>
              ) : null}

              <div className="chat-thread">
                {threadLoading ? <p className="muted small">Lade Nachrichten…</p> : null}
                {!threadLoading && !messages.length ? (
                  <p className="muted small chat-thread-empty">Noch keine Nachricht – mach den Anfang.</p>
                ) : null}
                {messages.map((message) => {
                  const mine = message.sender_id === userId;
                  const sender = message.sender_id ? membersById.get(message.sender_id) : null;
                  const parent = message.reply_to ? messages.find((item) => item.id === message.reply_to) ?? null : null;
                  const parentSender = parent?.sender_id ? membersById.get(parent.sender_id) : null;
                  const editable = mine && !message.deleted_at && Date.now() - new Date(message.created_at).getTime() < 15 * 60 * 1000;
                  return (
                    <article key={message.id} className={`chat-msg ${mine ? 'is-mine' : ''}`}>
                      {!mine ? (
                        <ChatAvatar
                          className="chat-avatar chat-avatar-xs"
                          url={sender?.avatar_url}
                          userId={sender?.id}
                        >
                          {sender ? initials(displayName(sender)) : '?'}
                        </ChatAvatar>
                      ) : null}
                      <div className="chat-bubble-wrap">
                        {!mine && active.kind === 'group' ? (
                          <span className="chat-sender">{sender ? displayName(sender) : 'Unbekannt'}</span>
                        ) : null}
                        {editingId === message.id ? (
                          <div className="chat-edit">
                            <textarea
                              value={editDraft}
                              rows={2}
                              maxLength={4000}
                              onChange={(event) => setEditDraft(event.target.value)}
                            />
                            <div className="chat-edit-actions">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>
                                Abbrechen
                              </button>
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit(message)}>
                                Speichern
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className={`chat-bubble ${message.deleted_at ? 'is-deleted' : ''}`}>
                            {message.reply_to ? (
                              <span className="chat-reply-quote">
                                ↩ {parent ? `${parentSender ? displayName(parentSender) : 'Unbekannt'}: ${parent.body?.slice(0, 90) ?? 'Nachricht'}` : 'Nachricht'}
                              </span>
                            ) : null}
                            {message.deleted_at ? <em className="muted">Nachricht gelöscht</em> : message.body}
                          </div>
                        )}
                        {reactionChips(message.id)}
                        <span className="chat-msg-meta muted tiny">
                          {timeLabel(message.created_at)}
                          {message.edited_at && !message.deleted_at ? ' · bearbeitet' : ''}
                        </span>
                      </div>

                      {!message.deleted_at && editingId !== message.id ? (
                        <>
                          <button
                            type="button"
                            className="chat-tool chat-msg-more"
                            aria-label="Nachrichtenaktionen"
                            aria-expanded={menuFor === message.id}
                            onClick={() => setMenuFor((current) => (current === message.id ? null : message.id))}
                          >
                            ⋯
                          </button>
                          <div className={`chat-msg-tools ${menuFor === message.id ? 'is-open' : ''}`}>
                          {QUICK_EMOJI.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              className="chat-tool"
                              aria-label={`Mit ${emoji} reagieren`}
                              onClick={() => void toggleReaction(message.id, emoji)}
                            >
                              {emoji}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="chat-tool"
                            aria-label="Antworten"
                            onClick={() => {
                              setReplyTo(message);
                              setEditingId(null);
                            }}
                          >
                            ↩
                          </button>
                          {editable ? (
                            <button type="button" className="chat-tool" aria-label="Bearbeiten" onClick={() => startEdit(message)}>
                              ✎
                            </button>
                          ) : null}
                          {editable ? (
                            <button type="button" className="chat-tool" aria-label="Löschen" onClick={() => void removeMessage(message)}>
                              🗑
                            </button>
                          ) : null}
                          {canModerate ? (
                            <button type="button" className="chat-tool" aria-label="Anpinnen" onClick={() => void pinMessage(message)}>
                              📌
                            </button>
                          ) : null}
                          {!mine ? (
                            <button
                              type="button"
                              className="chat-tool"
                              title="Nachricht melden"
                              aria-label="Nachricht melden"
                              onClick={() => setReportTarget(message)}
                            >
                              ⚑
                            </button>
                          ) : null}
                          </div>
                        </>
                      ) : null}
                    </article>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {typing ? <p className="chat-typing muted tiny">{typing} tippt…</p> : null}

              {replyTo ? (
                <div className="chat-reply-bar">
                  <span className="chat-reply-text">
                    Antwort an <b>{replyTo.sender_id === userId ? 'dich' : displayName(membersById.get(replyTo.sender_id ?? '') ?? { username: 'Unbekannt', display_name: null })}</b>: {replyTo.body?.slice(0, 70)}
                  </span>
                  <button type="button" className="chat-link" onClick={() => setReplyTo(null)}>
                    ✕
                  </button>
                </div>
              ) : null}

              <div className="chat-composer">
                <textarea
                  value={draft}
                  rows={1}
                  maxLength={4000}
                  placeholder={`Nachricht an ${active.title}…`}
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
                <button
                  type="button"
                  className="chat-poll-add"
                  onClick={() => setPollOpen(true)}
                  aria-label="Umfrage erstellen"
                  title="Umfrage erstellen"
                >
                  📊
                </button>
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
            void loadConversations().then(() => {
              setActiveId(id);
              setMobileView('thread');
            });
          }}
        />
      ) : null}

      {dialog === 'profile' && profile ? (
        <ProfileDialog client={client} profile={profile} onClose={() => setDialog(null)} onSaved={setProfile} />
      ) : null}

      {inviteOpen && active ? (
        <InviteDialog
          client={client}
          conversationId={active.id}
          title={active.title}
          onClose={() => setInviteOpen(false)}
        />
      ) : null}

      {pollOpen && active ? (
        <PollDialog
          client={client}
          conversationId={active.id}
          onClose={() => setPollOpen(false)}
          onCreated={() => void loadPolls(active.id)}
        />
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
