import { useState, type ReactNode } from 'react';
import { clamp, formatNumber } from '../lib/utils';
import { useAppState } from '../lib/store';
import { MAX_BET, MIN_BET, cardLabel, rankLabel, type PlayingCard } from '../lib/casino';

export type NoteTone = 'win' | 'lose' | 'push' | 'info';
export type Note = { tone: NoteTone; text: string };

/** Stake state for one game; it never leaves the wallet by itself. */
export function useCasinoStake(initial = 20) {
  const { coins } = useAppState();
  const [stake, setStakeValue] = useState(initial);
  const setStake = (value: number) => {
    const parsed = Number.isFinite(value) ? Math.round(value) : MIN_BET;
    setStakeValue(clamp(parsed, MIN_BET, MAX_BET));
  };
  return { coins, stake, setStake };
}

const BET_CHIPS = [10, 20, 50, 100, 250];

export function BetPicker({
  stake,
  setStake,
  coins,
  disabled = false,
  label = 'Einsatz',
}: {
  stake: number;
  setStake: (value: number) => void;
  coins: number;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="casino-bet">
      <div className="casino-bet-row">
        <span className="casino-bet-label">{label}</span>
        {BET_CHIPS.map((value) => (
          <button
            key={value}
            type="button"
            className={`casino-chip ${stake === value ? 'is-active' : ''}`}
            onClick={() => setStake(value)}
            disabled={disabled}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="casino-bet-row">
        <button type="button" className="casino-chip is-ghost" onClick={() => setStake(stake / 2)} disabled={disabled}>
          ½
        </button>
        <button type="button" className="casino-chip is-ghost" onClick={() => setStake(stake * 2)} disabled={disabled}>
          2×
        </button>
        <span className="casino-bet-value">🪙 {formatNumber(stake)}</span>
        <span className="casino-bet-wallet">Kasse: {formatNumber(coins)}</span>
      </div>
    </div>
  );
}

export function NoteLine({ note }: { note: Note | null }) {
  if (!note) return null;
  return (
    <p className={`casino-note is-${note.tone}`} role="status">
      {note.text}
    </p>
  );
}

export function CardView({
  card,
  hidden = false,
  small = false,
}: {
  card: PlayingCard;
  hidden?: boolean;
  small?: boolean;
}) {
  if (hidden) {
    return (
      <span className={`casino-pcard is-hidden ${small ? 'is-small' : ''}`} aria-label="verdeckte Karte">
        <span aria-hidden>🂠</span>
      </span>
    );
  }
  const red = card.suit === '♥' || card.suit === '♦';
  return (
    <span className={`casino-pcard ${red ? 'is-red' : ''} ${small ? 'is-small' : ''}`} aria-label={cardLabel(card)}>
      <b>{rankLabel(card.rank)}</b>
      <small aria-hidden>{card.suit}</small>
    </span>
  );
}

const DIE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function Die({ value, rolling = false }: { value: number; rolling?: boolean }) {
  return (
    <span className={`casino-die ${rolling ? 'is-rolling' : ''}`} aria-label={`Würfel ${value}`}>
      {DIE_FACES[value - 1] ?? '⚀'}
    </span>
  );
}

export function GameCardLine({ children }: { children: ReactNode }) {
  return <p className="casino-hint">{children}</p>;
}

export function PlayButton({
  onClick,
  disabled = false,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className="btn btn-primary btn-lg casino-play" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
