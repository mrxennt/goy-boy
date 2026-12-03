import { useState } from 'react';
import { Link } from '../lib/router';
import { equipFrame, useAppState } from '../lib/store';
import { chooseEmojiAvatar } from '../lib/avatar';
import type { State } from '../lib/store';
import { SHOP_ITEMS, buyItem, isEquipped, isOwned, shopItems, type ShopItem } from '../lib/shop';
import { formatNumber } from '../lib/utils';
import { sfx } from '../lib/sound';
import './shop.css';

function ItemCard({ item, state, onBuy }: { item: ShopItem; state: State; onBuy: (id: string) => void }) {
  const owned = isOwned(state, item);
  const equipped = isEquipped(state, item);
  const maxed = item.kind === 'boost' && state.inventory.freezes >= 99;
  const poor = state.coins < item.price;

  const action = () => {
    if (!owned) {
      onBuy(item.id);
      return;
    }
    if (item.kind === 'avatar' && !equipped) {
      chooseEmojiAvatar(item.id);
      sfx.pick();
      return;
    }
    if (item.kind === 'frame') {
      equipFrame(equipped ? null : item.id);
      sfx.pick();
    }
  };

  const label = !owned
    ? 'Kaufen'
    : item.kind === 'avatar'
      ? equipped
        ? 'Ausgerüstet'
        : 'Tragen'
      : item.kind === 'frame'
        ? equipped
          ? 'Ablegen'
          : 'Ausrüsten'
        : 'Kaufen';

  return (
    <article className={`shop-card ${owned ? 'is-owned' : ''} ${equipped ? 'is-equipped' : ''}`}>
      <span className={`shop-swatch ${item.frameClass ?? ''}`} aria-hidden>
        {item.preview}
      </span>
      <div className="shop-card-body">
        <b>{item.name}</b>
        <small className="muted">{item.desc}</small>
        {!owned && poor ? (
          <small className="shop-missing">Noch {formatNumber(item.price - state.coins)} Coins fehlen</small>
        ) : null}
      </div>
      <div className="shop-card-foot">
        {item.kind === 'boost' ? (
          <span className="shop-own">❄️ {state.inventory.freezes} im Bestand</span>
        ) : owned ? (
          <span className="shop-own">{equipped ? 'Aktiv' : 'Gekauft'}</span>
        ) : (
          <span className={`shop-price ${poor ? 'is-poor' : ''}`}>🪙 {formatNumber(item.price)}</span>
        )}
        <button
          type="button"
          className={`btn btn-sm ${equipped || !owned ? 'btn-primary' : 'btn-outline'}`}
          onClick={action}
          disabled={(!owned && poor) || (equipped && item.kind === 'avatar') || maxed}
        >
          {maxed ? 'Maximal' : label}
        </button>
      </div>
    </article>
  );
}

export function ShopPage() {
  const state = useAppState();
  const [notice, setNotice] = useState<string | null>(null);

  const onBuy = (id: string) => {
    const result = buyItem(id);
    if (result === 'poor') {
      setNotice('Dafür reichen die Coins nicht. Im Casino gibt es Tagesbonus und Notgroschen – oder erst ein paar Runden spielen.');
      return;
    }
    setNotice(null);
  };

  return (
    <div className="page shop-page">
      <header className="page-head shop-head">
        <div>
          <span className="eyebrow">Coins-Shop</span>
          <h1>Shop</h1>
          <p className="page-sub">
            Coins aus dem Casino werden hier zu Sachen, die bleiben: neue Emoji-Avatare, Rahmen fürs Profil und
            Streak-Freezes für die Tages-Challenge.
          </p>
        </div>
        <div className="shop-wallet">
          <span className="muted tiny">Deine Kasse</span>
          <b>🪙 {formatNumber(state.coins)}</b>
          <Link to="/casino" className="btn btn-outline btn-sm">
            Ins Casino
          </Link>
        </div>
      </header>

      {notice ? <p className="shop-notice">{notice}</p> : null}

      <section className="shop-section">
        <div className="section-head">
          <h2>Emoji-Avatare</h2>
          <span className="muted small">
            {state.inventory.avatars.length} von {shopItems('avatar').length} gekauft
          </span>
        </div>
        <div className="shop-grid">
          {shopItems('avatar').map((item) => (
            <ItemCard key={item.id} item={item} state={state} onBuy={onBuy} />
          ))}
        </div>
      </section>

      <section className="shop-section">
        <div className="section-head">
          <h2>Rahmen</h2>
          <span className="muted small">
            {state.inventory.frames.length} von {shopItems('frame').length} gekauft
          </span>
        </div>
        <p className="muted small shop-hint">Der Rahmen liegt um dein Profilbild – Foto oder Emoji – im Profil und in der Navigation.</p>
        <div className="shop-grid">
          {shopItems('frame').map((item) => (
            <ItemCard key={item.id} item={item} state={state} onBuy={onBuy} />
          ))}
        </div>
      </section>

      <section className="shop-section">
        <div className="section-head">
          <h2>Boosts</h2>
        </div>
        <div className="shop-grid shop-grid-boosts">
          {shopItems('boost').map((item) => (
            <ItemCard key={item.id} item={item} state={state} onBuy={onBuy} />
          ))}
        </div>
        <p className="muted tiny">
          Ein Freeze deckt genau einen verpassten Tag ab. Wer zwei Tage fehlt, braucht zwei Freezes – sonst startet
          die Serie wieder bei 1.
        </p>
      </section>

      <p className="muted tiny shop-foot">
        Gekaufte Sachen gehören zum Profil und werden mit dem Chat-Konto synchronisiert. {SHOP_ITEMS.length} Artikel im
        Sortiment.
      </p>
    </div>
  );
}
