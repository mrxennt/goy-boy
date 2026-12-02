import type { ReactNode } from 'react';
import { Layout } from './components/Layout';
import { Link, useRoute } from './lib/router';
import { Home } from './pages/Home';
import { Library } from './pages/Library';
import { Categories } from './pages/Categories';
import { Player } from './pages/Player';
import { Profile } from './pages/Profile';
import { Achievements } from './pages/Achievements';
import { ChatPage } from './chat/ChatPage';
import { AdminPage } from './chat/AdminPage';
import { Season } from './pages/Season';
import { Leaderboard } from './pages/Leaderboard';
import { HallOfFame } from './pages/HallOfFame';
import { Beamer } from './pages/Beamer';
import { DuelPage } from './pages/Duel';
import { CasinoPage } from './casino/CasinoPage';
import { CasinoGamePage } from './casino/CasinoGame';
import { OwnerPage } from './owner/OwnerPage';
import { ShopPage } from './shop/ShopPage';
import { Quests } from './pages/Quests';
import { PartyPage } from './party/PartyPage';
import { FriendsPage } from './pages/FriendsPage';

export function App() {
  const route = useRoute();
  let page: ReactNode;

  /* The projector view is one screen without navigation. */
  if (route.path === '/beamer') return <Beamer />;

  if (route.path === '/') page = <Home />;
  else if (route.path === '/games') page = <Library mode="all" />;
  else if (route.path === '/favorites') page = <Library mode="favorites" />;
  else if (route.path === '/recent') page = <Library mode="recent" />;
  else if (route.path === '/categories') page = <Categories />;
  else if (route.path === '/profile') page = <Profile />;
  else if (route.path === '/achievements') page = <Achievements />;
  else if (route.path === '/chat') page = <ChatPage />;
  else if (route.path === '/admin') page = <AdminPage />;
  else if (route.path === '/owner') page = <OwnerPage />;
  else if (route.path === '/season') page = <Season />;
  else if (route.path === '/leaderboard') page = <Leaderboard />;
  else if (route.path === '/hall-of-fame') page = <HallOfFame />;
  else if (route.path === '/shop') page = <ShopPage />;
  else if (route.path === '/quests') page = <Quests />;
  else if (route.path === '/party') page = <PartyPage />;
  else if (route.path === '/friends') page = <FriendsPage />;
  else if (route.path === '/casino') page = <CasinoPage />;
  else if (route.path.startsWith('/casino/')) page = <CasinoGamePage id={decodeURIComponent(route.path.slice(8))} />;
  else if (route.path.startsWith('/duell/')) page = <DuelPage id={decodeURIComponent(route.path.slice(7))} />;
  else if (route.path.startsWith('/game/')) page = <Player id={decodeURIComponent(route.path.slice(6))} />;
  else
    page = (
      <div className="page">
        <div className="empty-state">
          <span className="empty-icon" aria-hidden>
            🛸
          </span>
          <h2>Seite nicht gefunden</h2>
          <p className="muted">Diese Adresse führt nirgendwo hin – aber viele Spiele warten schon.</p>
          <Link to="/" className="btn btn-primary">
            Zur Startseite
          </Link>
        </div>
      </div>
    );

  return <Layout>{page}</Layout>;
}
