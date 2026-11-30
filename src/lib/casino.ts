import { shuffle } from './utils';

/**
 * The casino section uses its own currency, completely separate from XP and
 * scores. Coins are play money only: nothing can be bought, deposited or paid
 * out. All randomness lives here so the games stay thin and the rules are in
 * one readable place.
 */

export const START_COINS = 500;
export const MIN_BET = 10;
export const MAX_BET = 500;
export const DAILY_COINS = 200;
export const BAILOUT_COINS = 100;

export type CasinoKind = 'solo' | 'duell';

export type CasinoGameMeta = {
  id: string;
  name: string;
  desc: string;
  icon: string;
  from: string;
  to: string;
  kind: CasinoKind;
};

export const CASINO_GAMES: CasinoGameMeta[] = [
  {
    id: 'muenzwurf',
    name: 'Münzwurf',
    desc: 'Kopf oder Zahl – doppelt oder nichts.',
    icon: '🪙',
    from: '#facc15',
    to: '#f97316',
    kind: 'solo',
  },
  {
    id: 'wuerfel',
    name: 'Würfel',
    desc: 'Über, unter oder genau sieben wetten.',
    icon: '🎲',
    from: '#f472b6',
    to: '#8b5cf6',
    kind: 'solo',
  },
  {
    id: 'roulette',
    name: 'Roulette',
    desc: 'Rot, Schwarz, Gerade oder eine Zahl.',
    icon: '🎡',
    from: '#ef4444',
    to: '#111827',
    kind: 'solo',
  },
  {
    id: 'blackjack',
    name: 'Blackjack',
    desc: 'Näher an 21 als der Dealer – ohne Bust.',
    icon: '🃏',
    from: '#22c55e',
    to: '#065f46',
    kind: 'solo',
  },
  {
    id: 'video-poker',
    name: 'Video Poker',
    desc: 'Fünf Karten halten, tauschen, kassieren.',
    icon: '♠️',
    from: '#38bdf8',
    to: '#1e3a8a',
    kind: 'solo',
  },
  {
    id: 'slots',
    name: 'Slots',
    desc: 'Drei Walzen, ein Jackpot.',
    icon: '🍒',
    from: '#f43f5e',
    to: '#7c3aed',
    kind: 'solo',
  },
  {
    id: 'high-low',
    name: 'Höher oder tiefer',
    desc: 'Sag die nächste Karte voraus.',
    icon: '📈',
    from: '#34d399',
    to: '#0ea5e9',
    kind: 'solo',
  },
  {
    id: 'baccarat',
    name: 'Baccarat',
    desc: 'Spieler oder Bank – wer kommt näher an die 9?',
    icon: '🏦',
    from: '#a78bfa',
    to: '#4c1d95',
    kind: 'solo',
  },
  {
    id: 'crash',
    name: 'Crash',
    desc: 'Steig aus, bevor der Multiplikator abstürzt.',
    icon: '🚀',
    from: '#f97316',
    to: '#dc2626',
    kind: 'solo',
  },
  {
    id: 'keno',
    name: 'Keno',
    desc: 'Fünf Zahlen wählen, fünf Treffer hoffen.',
    icon: '🔢',
    from: '#22d3ee',
    to: '#2563eb',
    kind: 'solo',
  },
  {
    id: 'casino-duell',
    name: 'Casino-Duell',
    desc: 'Zwei Spieler, höhere Karte, ein Pot.',
    icon: '⚔️',
    from: '#fbbf24',
    to: '#b45309',
    kind: 'duell',
  },
  {
    id: 'wuerfel-duell',
    name: 'Würfel-Duell',
    desc: 'Fünf Würfel gegen fünf Würfel.',
    icon: '🎯',
    from: '#f472b6',
    to: '#7c3aed',
    kind: 'duell',
  },
];

export const CASINO_MAP: Record<string, CasinoGameMeta> = Object.fromEntries(
  CASINO_GAMES.map((game) => [game.id, game]),
);

export function getCasinoGame(id: string | undefined): CasinoGameMeta | undefined {
  return id ? CASINO_MAP[id] : undefined;
}

/* ------------------------------------------------------------------- stats */

export type CasinoStats = {
  lastBonus: string | null;
  lastBailout: string | null;
  wagered: number;
  won: number;
  biggestWin: number;
  rounds: number;
};

export function emptyCasinoStats(): CasinoStats {
  return { lastBonus: null, lastBailout: null, wagered: 0, won: 0, biggestWin: 0, rounds: 0 };
}

/* ------------------------------------------------------------------- cards */

export type Suit = '♠' | '♥' | '♦' | '♣';
export type PlayingCard = { rank: number; suit: Suit };

const SUITS: Suit[] = ['♠', '♥', '♦', '♣'];

/** rank 1 = Ass, 11/12/13 = Bube/Dame/König. */
export function newDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank += 1) deck.push({ rank, suit });
  }
  return shuffle(deck);
}

export function rankLabel(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

export function cardLabel(card: PlayingCard): string {
  return `${rankLabel(card.rank)}${card.suit}`;
}

/** For higher/lower: the ace counts high, a king only 13. */
export function cardValue(card: PlayingCard): number {
  return card.rank === 1 ? 14 : card.rank;
}

export function blackjackValue(cards: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 1) {
      aces += 1;
      total += 11;
    } else {
      total += Math.min(10, card.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

/** Baccarat counts tens and pictures as zero, the ace as one. */
export function baccaratValue(cards: PlayingCard[]): number {
  const total = cards.reduce((sum, card) => {
    if (card.rank === 1) return sum + 1;
    if (card.rank >= 10) return sum + 0;
    return sum + card.rank;
  }, 0);
  return total % 10;
}

export type PokerResult = { name: string; returnX: number };

/**
 * Jacks or Better paytable. `returnX` is the total amount returned per coin:
 * 2 = stake back plus one stake, 0 = lost.
 */
export function pokerHand(cards: PlayingCard[]): PokerResult {
  const ranks = cards.map((card) => card.rank).sort((a, b) => a - b);
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const unique = [...counts.keys()].sort((a, b) => a - b);
  const flush = cards.length === 5 && cards.every((card) => card.suit === cards[0].suit);
  const straight =
    unique.length === 5 &&
    (unique[4] - unique[0] === 4 || unique.join(',') === '1,10,11,12,13');
  const pairRank = groups[0] === 2 ? Math.max(...[...counts.entries()].filter(([, n]) => n === 2).map(([rank]) => rank)) : 0;

  if (flush && straight && unique.join(',') === '1,10,11,12,13') return { name: 'Royal Flush', returnX: 300 };
  if (flush && straight) return { name: 'Straight Flush', returnX: 60 };
  if (groups[0] === 4) return { name: 'Vierling', returnX: 26 };
  if (groups[0] === 3 && groups[1] === 2) return { name: 'Full House', returnX: 10 };
  if (flush) return { name: 'Flush', returnX: 7 };
  if (straight) return { name: 'Straße', returnX: 5 };
  if (groups[0] === 3) return { name: 'Drilling', returnX: 4 };
  if (groups[0] === 2 && groups[1] === 2) return { name: 'Zwei Paare', returnX: 3 };
  if (groups[0] === 2 && pairRank >= 11) return { name: 'Paar (Bube oder besser)', returnX: 2 };
  return { name: groups[0] === 2 ? 'Kleines Paar' : 'Nichts', returnX: 0 };
}

/* -------------------------------------------------------------------- dice */

export function rollDie(): number {
  return 1 + Math.floor(Math.random() * 6);
}

export function rollDice(count: number): number[] {
  return Array.from({ length: count }, rollDie);
}

export type DiceHand = { label: string; rank: number; sum: number };

/** Poker-like ranking for five dice, used by the dice duel. */
export function diceHand(dice: number[]): DiceHand {
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const unique = [...counts.keys()].sort((a, b) => a - b);
  const straight = unique.length === 5 && unique[4] - unique[0] === 4;
  const sum = dice.reduce((total, die) => total + die, 0);
  if (groups[0] === 5) return { label: 'Fünfling', rank: 8, sum };
  if (groups[0] === 4) return { label: 'Vierling', rank: 7, sum };
  if (groups[0] === 3 && groups[1] === 2) return { label: 'Full House', rank: 6, sum };
  if (straight) return { label: 'Straße', rank: 5, sum };
  if (groups[0] === 3) return { label: 'Drilling', rank: 4, sum };
  if (groups[0] === 2 && groups[1] === 2) return { label: 'Zwei Paare', rank: 3, sum };
  if (groups[0] === 2) return { label: 'Paar', rank: 2, sum };
  return { label: 'Hohe Hand', rank: 1, sum };
}

/* ---------------------------------------------------------------- roulette */

export const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function spinRoulette(): number {
  return Math.floor(Math.random() * 37);
}

export type RouletteBetKind = 'red' | 'black' | 'even' | 'odd' | 'number';
export type RouletteBet = { kind: RouletteBetKind; number?: number };

export function rouletteWins(bet: RouletteBet, value: number): boolean {
  if (bet.kind === 'number') return bet.number === value;
  if (value === 0) return false;
  if (bet.kind === 'red') return ROULETTE_RED.has(value);
  if (bet.kind === 'black') return !ROULETTE_RED.has(value);
  if (bet.kind === 'even') return value % 2 === 0;
  return value % 2 === 1;
}

/* ------------------------------------------------------------------- slots */

export const SLOT_SYMBOLS = [
  { symbol: '🍒', weight: 30, triple: 5 },
  { symbol: '🍋', weight: 26, triple: 6 },
  { symbol: '🔔', weight: 18, triple: 8 },
  { symbol: '⭐', weight: 11, triple: 12 },
  { symbol: '💎', weight: 9, triple: 18 },
  { symbol: '7️⃣', weight: 6, triple: 40 },
];

export function randomSlotSymbol(): string {
  const total = SLOT_SYMBOLS.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of SLOT_SYMBOLS) {
    roll -= entry.weight;
    if (roll <= 0) return entry.symbol;
  }
  return SLOT_SYMBOLS[0].symbol;
}

/** `returnX` is the total payout per coin: 0 lost, 1 stake back, 5 = fivefold. */
export function spinSlots(): { symbols: string[]; returnX: number } {
  const symbols = [randomSlotSymbol(), randomSlotSymbol(), randomSlotSymbol()];
  const [a, b, c] = symbols;
  if (a === b && b === c) {
    const triple = SLOT_SYMBOLS.find((entry) => entry.symbol === a)?.triple ?? 5;
    return { symbols, returnX: triple };
  }
  if (symbols.filter((symbol) => symbol === '7️⃣').length === 2) return { symbols, returnX: 3 };
  if (a === b || b === c || a === c) return { symbols, returnX: 1 };
  return { symbols, returnX: 0 };
}

/* ------------------------------------------------------------------- crash */

/**
 * A fairness-style crash curve: the chance of surviving a cash-out target `m`
 * is 0.97 / m, so every strategy has the same 97 % return in the long run.
 */
export function crashPoint(): number {
  const raw = 0.97 / (1 - Math.random());
  return Math.max(1, Math.min(100, Math.floor(raw * 100) / 100));
}

/* -------------------------------------------------------------------- keno */

export function kenoDraw(count = 5, max = 12): number[] {
  return shuffle(Array.from({ length: max }, (_value, index) => index + 1))
    .slice(0, count)
    .sort((a, b) => a - b);
}

export function kenoReturn(hits: number): number {
  if (hits >= 5) return 25;
  if (hits === 4) return 6;
  if (hits === 3) return 2;
  if (hits === 2) return 0.5;
  return 0;
}

/* ---------------------------------------------------------------- baccarat */

export type BaccaratResult = {
  player: PlayingCard[];
  banker: PlayingCard[];
  playerTotal: number;
  bankerTotal: number;
  winner: 'player' | 'banker' | 'tie';
};

/** Punto Banco with the standard third-card rules. */
export function playBaccarat(): BaccaratResult {
  const deck = newDeck();
  const player = [deck.pop()!, deck.pop()!];
  const banker = [deck.pop()!, deck.pop()!];
  let playerTotal = baccaratValue(player);
  let bankerTotal = baccaratValue(banker);

  if (playerTotal < 8 && bankerTotal < 8) {
    let third: PlayingCard | null = null;
    if (playerTotal <= 5) {
      third = deck.pop()!;
      player.push(third);
      playerTotal = baccaratValue(player);
    }
    const thirdValue = third ? baccaratValue([third]) : null;
    const bankerDraws =
      thirdValue === null
        ? bankerTotal <= 5
        : bankerTotal <= 2 ||
          (bankerTotal === 3 && thirdValue !== 8) ||
          (bankerTotal === 4 && thirdValue >= 2 && thirdValue <= 7) ||
          (bankerTotal === 5 && thirdValue >= 4 && thirdValue <= 7) ||
          (bankerTotal === 6 && (thirdValue === 6 || thirdValue === 7));
    if (bankerDraws) {
      banker.push(deck.pop()!);
      bankerTotal = baccaratValue(banker);
    }
  }

  return {
    player,
    banker,
    playerTotal,
    bankerTotal,
    winner: playerTotal > bankerTotal ? 'player' : bankerTotal > playerTotal ? 'banker' : 'tie',
  };
}
