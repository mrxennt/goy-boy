import { buyInventoryItem, equipFrame, getState, updateProfile, useAppState } from './store';
import type { State } from './store';
import { pushToast } from './toast';
import { sfx } from './sound';

/**
 * The shop turns casino coins into something that stays: profile pictures,
 * frames and a streak freeze. Prices are set so a good evening at the casino
 * buys one thing, not the whole catalogue.
 */

export type ShopKind = 'avatar' | 'frame' | 'boost';

export type ShopItem = {
  id: string;
  kind: ShopKind;
  name: string;
  desc: string;
  price: number;
  /** Emoji shown on the card; frames use their CSS ring instead. */
  preview: string;
  /** Only for frames: the CSS class that draws it. */
  frameClass?: string;
};

export const SHOP_ITEMS: ShopItem[] = [
  /* ------------------------------------------------------------- avatars */
  { id: '🦖', kind: 'avatar', name: 'Rextro', desc: 'Ein Saurier mit Zeitmanagement-Problemen.', price: 350, preview: '🦖' },
  { id: '🐙', kind: 'avatar', name: 'Okto', desc: 'Acht Arme, acht Tasten, keine Ausreden.', price: 350, preview: '🐙' },
  { id: '🐼', kind: 'avatar', name: 'Bambus', desc: 'Gelassen bis zur letzten Runde.', price: 450, preview: '🐼' },
  { id: '🐸', kind: 'avatar', name: 'Frosch', desc: 'Springt weiter, als du denkst.', price: 450, preview: '🐸' },
  { id: '🦁', kind: 'avatar', name: 'Mähne', desc: 'Rekorde sind sein Revier.', price: 650, preview: '🦁' },
  { id: '🐳', kind: 'avatar', name: 'Tiefgang', desc: 'Taucht erst auf, wenn es zählt.', price: 650, preview: '🐳' },
  { id: '🦋', kind: 'avatar', name: 'Flatter', desc: 'Kein Muster, nur Timing.', price: 750, preview: '🦋' },
  { id: '👽', kind: 'avatar', name: 'Besuch', desc: 'Spielt seit 400 Jahren Snake.', price: 900, preview: '👽' },
  { id: '🧟', kind: 'avatar', name: 'Untot', desc: 'Verliert nie, hört nie auf.', price: 900, preview: '🧟' },
  { id: '🐲', kind: 'avatar', name: 'Drache', desc: 'Hortet Coins statt Gold.', price: 1200, preview: '🐲' },
  { id: '💀', kind: 'avatar', name: 'Schädel', desc: 'Für die ganz schlechten Verlierer.', price: 1200, preview: '💀' },
  { id: '🛸', kind: 'avatar', name: 'Abduct', desc: 'Nimmt deine Bestleistung mit.', price: 1500, preview: '🛸' },

  /* -------------------------------------------------------------- frames */
  {
    id: 'neon',
    kind: 'frame',
    name: 'Neon-Rahmen',
    desc: 'Cyan und Pink, wie die Plattform selbst.',
    price: 700,
    preview: '◍',
    frameClass: 'frame-neon',
  },
  {
    id: 'gold',
    kind: 'frame',
    name: 'Gold-Rahmen',
    desc: 'Für Leute, die ihre Coins zeigen wollen.',
    price: 1100,
    preview: '◉',
    frameClass: 'frame-gold',
  },
  {
    id: 'aurora',
    kind: 'frame',
    name: 'Polarlicht',
    desc: 'Grün, Türkis, Violett – weich und teuer.',
    price: 1400,
    preview: '❂',
    frameClass: 'frame-aurora',
  },
  {
    id: 'ember',
    kind: 'frame',
    name: 'Glut-Rahmen',
    desc: 'Rot und Orange für heiße Serien.',
    price: 1700,
    preview: '✹',
    frameClass: 'frame-ember',
  },
  {
    id: 'ice',
    kind: 'frame',
    name: 'Eis-Rahmen',
    desc: 'Blau und weiß, kalt wie dein Pokerface.',
    price: 2000,
    preview: '❄',
    frameClass: 'frame-ice',
  },

  /* -------------------------------------------------------------- boosts */
  {
    id: 'streak-freeze',
    kind: 'boost',
    name: 'Streak-Freeze',
    desc: 'Deckt einen verpassten Tages-Challenge-Tag ab. Mehrere halten länger.',
    price: 400,
    preview: '❄️',
  },
];

export const SHOP_MAP: Record<string, ShopItem> = Object.fromEntries(SHOP_ITEMS.map((item) => [item.id, item]));

export function shopItems(kind: ShopKind): ShopItem[] {
  return SHOP_ITEMS.filter((item) => item.kind === kind);
}

export function isOwned(state: State, item: ShopItem): boolean {
  if (item.kind === 'avatar') return state.inventory.avatars.includes(item.id);
  if (item.kind === 'frame') return state.inventory.frames.includes(item.id);
  return false;
}

export function isEquipped(state: State, item: ShopItem): boolean {
  if (item.kind === 'avatar') return state.profile.avatar === item.id;
  if (item.kind === 'frame') return state.frame === item.id;
  return false;
}

export function frameClassOf(state: State): string {
  const frame = state.frame ? SHOP_MAP[state.frame] : null;
  return frame?.kind === 'frame' && state.inventory.frames.includes(frame.id) ? frame.frameClass ?? '' : '';
}

/**
 * Buys one item and equips it right away, because nothing is more annoying
 * than paying for a frame and then hunting for the equip button.
 */
export function buyItem(id: string): 'ok' | 'owned' | 'poor' | 'unknown' {
  const item = SHOP_MAP[id];
  if (!item) return 'unknown';
  const result = buyInventoryItem({ id: item.id, kind: item.kind, price: item.price });
  if (result === 'poor') {
    sfx.play('error');
    return result;
  }
  if (result === 'owned') return result;
  sfx.play('win');
  pushToast({
    kind: 'achievement',
    title: 'Gekauft',
    body: `${item.name} · −${item.price} Coins`,
    icon: item.preview,
  });
  if (item.kind === 'avatar') updateProfile({ avatar: item.id });
  if (item.kind === 'frame') equipFrame(item.id);
  return 'ok';
}

/** True when this avatar may be worn (free ones or bought ones). */
export function ownsAvatar(state: State, avatar: string, freeAvatars: string[]): boolean {
  return freeAvatars.includes(avatar) || state.inventory.avatars.includes(avatar);
}

export function useShopState(): State {
  return useAppState();
}

export function shopBalance(): number {
  return getState().coins;
}
