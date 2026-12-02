import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, isActive, navigate, useRoute } from '../lib/router';
import { levelOf, useAppState } from '../lib/store';
import { SettingsDialog } from './SettingsDialog';
import { Toasts } from './Toasts';
import { sfx } from '../lib/sound';
import { supabase } from '../lib/supabase';
import { CHAT_NOTIFY_KEY, UNREAD_EVENT, chatNotifyEnabled } from '../chat/unreadBus';
import { startAccountSync } from '../lib/sync';
import { refreshCasinoBoost } from '../lib/casino-boost';
import { refreshEvents } from '../lib/events';
import { useOnline } from '../lib/pwa';
import { formatNumber } from '../lib/utils';

const NAV_ITEMS = [
  { to: '/', label: 'Home' },
  { to: '/games', label: 'Alle Spiele' },
  { to: '/casino', label: 'Casino' },
  { to: '/categories', label: 'Kategorien' },
  { to: '/favorites', label: 'Favoriten' },
  { to: '/recent', label: 'Zuletzt gespielt' },
  { to: '/chat', label: 'Chat' },
  { to: '/season', label: 'Saison' },
  { to: '/leaderboard', label: 'Rangliste' },
];

export function Layout({ children }: { children: ReactNode }) {
  const route = useRoute();
  const { profile, xp, settings, coins } = useAppState();
  const online = useOnline();
  const searchRef = useRef<HTMLInputElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState(route.query.get('q') ?? '');
  const [unreadTotal, setUnreadTotal] = useState(0);
  const mutedRef = useRef(new Map<string, number>());
  const userIdRef = useRef<string | null>(null);

  /* Progress follows the chat account, so a new phone is not a new start. */
  useEffect(() => startAccountSync(), []);

  /* The owner can raise the casino payout; payouts read the cached value. */
  useEffect(() => {
    void refreshCasinoBoost();
    void refreshEvents();
  }, []);
  const routeRef = useRef(route.path);
  routeRef.current = route.path;

  /* Unread counts run in the shell, not in the chat page, so a message is
     visible from the games list too. RLS decides which rows are counted. */
  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let alive = true;

    const refreshMuted = async () => {
      const { data } = await db.from('conversation_members').select('conversation_id, muted_until');
      const next = new Map<string, number>();
      for (const row of (data ?? []) as { conversation_id: string; muted_until: string | null }[]) {
        if (row.muted_until) next.set(row.conversation_id, new Date(row.muted_until).getTime());
      }
      mutedRef.current = next;
    };

    const refresh = async () => {
      const { data: sessionData } = await db.auth.getSession();
      userIdRef.current = sessionData.session?.user.id ?? null;
      if (!userIdRef.current) {
        if (alive) setUnreadTotal(0);
        return;
      }
      const { data, error } = await db.rpc('unread_counts');
      if (error || !alive) return;
      const rows = (data ?? []) as { unread_count: number }[];
      setUnreadTotal(rows.reduce((sum, row) => sum + (Number(row.unread_count) || 0), 0));
    };

    void refresh();
    void refreshMuted();

    const onUnread = () => {
      void refresh();
      void refreshMuted();
    };
    window.addEventListener(UNREAD_EVENT, onUnread);

    const { data: authSub } = db.auth.onAuthStateChange(() => {
      void refresh();
      void refreshMuted();
    });

    const channel = db
      .channel('shell:inbox')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload.new as { conversation_id?: string; sender_id?: string | null; body?: string | null };
        if (!row.conversation_id || row.sender_id === userIdRef.current) return;
        void refresh();

        const mutedUntil = mutedRef.current.get(row.conversation_id) ?? 0;
        if (mutedUntil > Date.now()) return;
        if (!chatNotifyEnabled()) return;
        if (!document.hidden && routeRef.current === '/chat') return;

        sfx.message();
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          try {
            const note = new Notification('Neue Nachricht', {
              body: (row.body ?? 'Jemand hat geschrieben.').slice(0, 120),
              icon: `${import.meta.env.BASE_URL}icon-192.png`,
              tag: `chat-${row.conversation_id}`,
            });
            note.onclick = () => {
              window.focus();
              note.close();
            };
          } catch {
            /* some browsers block constructor notifications */
          }
        }
      })
      .subscribe();

    return () => {
      alive = false;
      window.removeEventListener(UNREAD_EVENT, onUnread);
      authSub.subscription.unsubscribe();
      void db.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    document.title = unreadTotal > 0 ? `(${unreadTotal > 99 ? '99+' : unreadTotal}) GOY BOY` : 'GOY BOY — Click. Play. Have Fun.';
  }, [unreadTotal]);

  useEffect(() => {
    setMenuOpen(false);
  }, [route.path]);

  useEffect(() => {
    if (route.path === '/games') setQuery(route.query.get('q') ?? '');
  }, [route.path, route.search]);

  /* Effects preference drives a data attribute that CSS uses to drop blur,
     glow and transitions (also auto-detected from prefers-reduced-motion). */
  useEffect(() => {
    document.documentElement.dataset.effects = settings.effects;
  }, [settings.effects]);

  /* "/" jumps to the search field, like on most content sites. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submitSearch = (value: string) => {
    setQuery(value);
    const target = value.trim() ? `/games?q=${encodeURIComponent(value.trim())}` : '/games';
    navigate(target, { replace: route.path === '/games' });
  };

  return (
    <div className="app-shell">
      <div className="bg-orbs" aria-hidden>
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
      </div>

      <header className="nav">
        <div className="nav-inner">
          <Link to="/" className="brand" aria-label="GOY BOY Startseite">
            <span className="brand-mark" aria-hidden>
              <span className="brand-eye" />
            </span>
            <span className="brand-text">
              GOY<span> BOY</span>
            </span>
          </Link>

          <nav className="nav-links" aria-label="Hauptnavigation">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`nav-link ${isActive(route.path, item.to) ? 'is-active' : ''}`}
                onMouseEnter={() => sfx.hover()}
              >
                {item.label}
                {item.to === '/chat' && unreadTotal > 0 ? (
                  <span className="nav-badge" aria-label={`${unreadTotal} ungelesene Nachrichten`}>
                    {unreadTotal > 99 ? '99+' : unreadTotal}
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>

          <div className="nav-tools">
            <div className="nav-search">
              <span aria-hidden>⌕</span>
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="Spiele suchen… ( / )"
                aria-label="Spiele suchen"
                onChange={(event) => submitSearch(event.target.value)}
              />
              {query ? (
                <button type="button" className="search-clear" onClick={() => submitSearch('')} aria-label="Suche leeren">
                  ✕
                </button>
              ) : null}
            </div>

            <Link to="/shop" className="icon-btn nav-shop" aria-label="Shop öffnen" title="Shop">
              🛍
            </Link>

            <Link to="/casino" className="nav-coins" aria-label={`Casino, ${coins} Coins in der Kasse`} title="Casino & Coins">
              🪙 {formatNumber(coins)}
            </Link>

            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                sfx.click();
                setSettingsOpen(true);
              }}
              aria-label="Einstellungen öffnen"
              title="Einstellungen"
            >
              ⚙
            </button>

            <Link to="/profile" className="nav-profile" aria-label="Profil öffnen" title="Profil">
              <span className="nav-avatar">{profile.avatar}</span>
              <span className="nav-level">Lv {levelOf(xp)}</span>
            </Link>

            <button
              type="button"
              className="icon-btn nav-burger"
              aria-label="Menü"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? '✕' : '☰'}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div className="mobile-menu">
            <div className="mobile-search">
              <input
                type="search"
                value={query}
                placeholder="Spiele suchen…"
                aria-label="Spiele suchen"
                onChange={(event) => submitSearch(event.target.value)}
              />
            </div>
            {NAV_ITEMS.map((item) => (
              <Link key={item.to} to={item.to} className="mobile-link" onClick={() => setMenuOpen(false)}>
                {item.label}
                {item.to === '/chat' && unreadTotal > 0 ? (
                  <span className="nav-badge">{unreadTotal > 99 ? '99+' : unreadTotal}</span>
                ) : null}
              </Link>
            ))}
            <Link to="/chat" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Chat
            </Link>
            <Link to="/shop" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Shop
            </Link>
            <Link to="/quests" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Tagesquests
            </Link>
            <Link to="/party" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Party-Spiele
            </Link>
            <Link to="/friends" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Freunde
            </Link>
            <Link to="/profile" className="mobile-link" onClick={() => setMenuOpen(false)}>
              Profil & Erfolge
            </Link>
            <button
              type="button"
              className="mobile-link as-button"
              onClick={() => {
                setMenuOpen(false);
                setSettingsOpen(true);
              }}
            >
              Einstellungen
            </button>
          </div>
        ) : null}
      </header>

      {!online ? (
        <div className="offline-bar" role="status">
          <span aria-hidden>📡</span> Offline – spielbar, Fortschritt bleibt auf diesem Gerät.
        </div>
      ) : null}

      <main className="main">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <div>
            <p className="footer-brand">
              GOY<span> BOY</span>
            </p>
            <p className="muted small">Click. Play. Have Fun. Spiele direkt im Browser.</p>
          </div>
          <div className="footer-links">
            <Link to="/games">Alle Spiele</Link>
            <Link to="/casino">Casino</Link>
            <Link to="/shop">Shop</Link>
            <Link to="/quests">Quests</Link>
            <Link to="/party">Party</Link>
            <Link to="/friends">Freunde</Link>
            <Link to="/categories">Kategorien</Link>
            <Link to="/favorites">Favoriten</Link>
            <Link to="/profile">Profil</Link>
          </div>
          <p className="muted tiny">
            Spiele ohne Anmeldung, Spielstände lokal im Browser. Der Chat ist optional und braucht ein Konto.
          </p>
        </div>
      </footer>

      <Toasts />
      {settingsOpen ? <SettingsDialog onClose={() => setSettingsOpen(false)} /> : null}
    </div>
  );
}
