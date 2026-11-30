import { useEffect, useRef, useState, type ReactElement } from 'react';
import { formatNumber } from '../lib/utils';
import {
  blackjackValue,
  cardValue,
  crashPoint,
  diceHand,
  kenoDraw,
  kenoReturn,
  newDeck,
  playBaccarat,
  pokerHand,
  randomSlotSymbol,
  rollDice,
  rollDie,
  rouletteWins,
  spinRoulette,
  spinSlots,
  type BaccaratResult,
  type PlayingCard,
  type RouletteBet,
} from '../lib/casino';
import { awardCoins, placeBet } from '../lib/store';
import { BetPicker, CardView, Die, NoteLine, PlayButton, useCasinoStake, type Note } from './CasinoUI';

const noCoins: Note = { tone: 'lose', text: 'Nicht genug Coins – hol dir den Tagesbonus im Casino.' };

/* --------------------------------------------------------------- Münzwurf */

function CoinFlipGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [pick, setPick] = useState<'kopf' | 'zahl'>('kopf');
  const [flipping, setFlipping] = useState(false);
  const [result, setResult] = useState<{ side: 'kopf' | 'zahl'; win: boolean } | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const flip = () => {
    if (flipping) return;
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setFlipping(true);
    setResult(null);
    setNote(null);
    window.setTimeout(() => {
      const win = Math.random() < 0.48;
      const side = win ? pick : pick === 'kopf' ? 'zahl' : 'kopf';
      awardCoins(win ? stake * 2 : 0);
      setResult({ side, win });
      setNote(
        win
          ? { tone: 'win', text: `Richtig – +${formatNumber(stake)} Coins.` }
          : { tone: 'lose', text: `Falsch – ${formatNumber(stake)} Coins weg.` },
      );
      setFlipping(false);
    }, 750);
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={flipping} />
      <div className="casino-choice-row">
        {(['kopf', 'zahl'] as const).map((side) => (
          <button
            key={side}
            type="button"
            className={`casino-choice ${pick === side ? 'is-active' : ''}`}
            onClick={() => setPick(side)}
            disabled={flipping}
          >
            {side === 'kopf' ? '👑 Kopf' : '🔢 Zahl'}
          </button>
        ))}
      </div>
      <div className={`casino-coin-stage ${flipping ? 'is-flipping' : ''}`}>
        <span className="casino-coin">{(result?.side ?? pick) === 'kopf' ? '👑' : '7'}</span>
      </div>
      <PlayButton onClick={flip} disabled={flipping}>
        {flipping ? 'Münze fliegt …' : '🪙 Münze werfen'}
      </PlayButton>
      <NoteLine note={note} />
    </div>
  );
}

/* ----------------------------------------------------------------- Würfel */

type DiceBet = 'over' | 'under' | 'seven';

function DiceGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [bet, setBet] = useState<DiceBet>('over');
  const [dice, setDice] = useState<[number, number] | null>(null);
  const [rolling, setRolling] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const roll = () => {
    if (rolling) return;
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setRolling(true);
    setDice(null);
    setNote(null);
    window.setTimeout(() => {
      const pair: [number, number] = [rollDie(), rollDie()];
      const sum = pair[0] + pair[1];
      const win = bet === 'seven' ? sum === 7 : bet === 'over' ? sum > 7 : sum < 7;
      const payout = win ? (bet === 'seven' ? stake * 5 : stake * 2) : 0;
      awardCoins(payout);
      setDice(pair);
      setNote(
        win
          ? {
              tone: 'win',
              text: `${sum} – gewonnen, +${formatNumber(payout - stake)} Coins.`,
            }
          : { tone: 'lose', text: `${sum} – verloren, ${formatNumber(stake)} Coins weg.` },
      );
      setRolling(false);
    }, 550);
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={rolling} />
      <div className="casino-choice-row">
        <button type="button" className={`casino-choice ${bet === 'over' ? 'is-active' : ''}`} onClick={() => setBet('over')}>
          Über 7 <small>2×</small>
        </button>
        <button type="button" className={`casino-choice ${bet === 'under' ? 'is-active' : ''}`} onClick={() => setBet('under')}>
          Unter 7 <small>2×</small>
        </button>
        <button type="button" className={`casino-choice ${bet === 'seven' ? 'is-active' : ''}`} onClick={() => setBet('seven')}>
          Genau 7 <small>5×</small>
        </button>
      </div>
      <div className="casino-dice-row">
        <Die value={dice?.[0] ?? 3} rolling={rolling} />
        <Die value={dice?.[1] ?? 4} rolling={rolling} />
      </div>
      <PlayButton onClick={roll} disabled={rolling}>
        {rolling ? 'Würfel rollen …' : '🎲 Würfeln'}
      </PlayButton>
      <NoteLine note={note} />
    </div>
  );
}

/* ---------------------------------------------------------------- Roulette */

function RouletteGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [bet, setBet] = useState<RouletteBet>({ kind: 'red' });
  const [value, setValue] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const spin = () => {
    if (spinning) return;
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setSpinning(true);
    setNote(null);
    let ticks = 0;
    const timer = window.setInterval(() => {
      setValue(spinRoulette());
      ticks += 1;
      if (ticks < 18) return;
      window.clearInterval(timer);
      const final = spinRoulette();
      const win = rouletteWins(bet, final);
      const payout = win ? (bet.kind === 'number' ? stake * 36 : stake * 2) : 0;
      awardCoins(payout);
      setValue(final);
      setNote(
        win
          ? { tone: 'win', text: `${final} – getroffen! +${formatNumber(payout - stake)} Coins.` }
          : { tone: 'lose', text: `${final} – nicht getroffen, ${formatNumber(stake)} Coins weg.` },
      );
      setSpinning(false);
    }, 70);
  };

  const red = value !== null && value !== 0 && rouletteWins({ kind: 'red' }, value);

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={spinning} />
      <div className="casino-choice-row">
        {(
          [
            ['red', '🔴 Rot'],
            ['black', '⚫ Schwarz'],
            ['even', 'Gerade'],
            ['odd', 'Ungerade'],
          ] as const
        ).map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className={`casino-choice ${bet.kind === kind ? 'is-active' : ''}`}
            onClick={() => setBet({ kind })}
            disabled={spinning}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`casino-choice ${bet.kind === 'number' ? 'is-active' : ''}`}
          onClick={() => setBet({ kind: 'number', number: bet.number ?? 7 })}
          disabled={spinning}
        >
          Zahl <small>36×</small>
        </button>
        {bet.kind === 'number' ? (
          <input
            type="number"
            min={0}
            max={36}
            className="casino-number-input"
            value={bet.number ?? 0}
            aria-label="Roulette-Zahl"
            onChange={(event) => setBet({ kind: 'number', number: Math.max(0, Math.min(36, Number(event.target.value) || 0)) })}
            disabled={spinning}
          />
        ) : null}
      </div>
      <div className={`casino-roulette-wheel ${spinning ? 'is-spinning' : ''}`}>
        <span className={`casino-roulette-number ${value === 0 ? 'is-green' : red ? 'is-red' : 'is-black'}`}>
          {value ?? '—'}
        </span>
      </div>
      <PlayButton onClick={spin} disabled={spinning}>
        {spinning ? 'Kugel läuft …' : '🎡 Drehen'}
      </PlayButton>
      <NoteLine note={note} />
    </div>
  );
}

/* --------------------------------------------------------------- Blackjack */

type BlackjackTable = {
  deck: PlayingCard[];
  player: PlayingCard[];
  dealer: PlayingCard[];
  phase: 'player' | 'over';
};

function BlackjackGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [table, setTable] = useState<BlackjackTable | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const deal = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    const deck = newDeck();
    const player = [deck.pop()!, deck.pop()!];
    const dealer = [deck.pop()!, deck.pop()!];
    const playerBlackjack = blackjackValue(player) === 21;
    const dealerBlackjack = blackjackValue(dealer) === 21;
    if (playerBlackjack || dealerBlackjack) {
      const payout = playerBlackjack && dealerBlackjack ? stake : playerBlackjack ? stake * 2.5 : 0;
      awardCoins(payout);
      setTable({ deck, player, dealer, phase: 'over' });
      setNote(
        playerBlackjack && !dealerBlackjack
          ? { tone: 'win', text: `Blackjack! +${formatNumber(stake * 1.5)} Coins.` }
          : dealerBlackjack && !playerBlackjack
            ? { tone: 'lose', text: 'Der Dealer hat Blackjack – Einsatz weg.' }
            : { tone: 'push', text: 'Beide Blackjack – Einsatz zurück.' },
      );
      return;
    }
    setTable({ deck, player, dealer, phase: 'player' });
    setNote(null);
  };

  const hit = () => {
    if (!table || table.phase !== 'player') return;
    const deck = [...table.deck];
    const player = [...table.player, deck.pop()!];
    const total = blackjackValue(player);
    if (total > 21) {
      setTable({ ...table, deck, player, phase: 'over' });
      setNote({ tone: 'lose', text: `Bust mit ${total} – ${formatNumber(stake)} Coins weg.` });
      return;
    }
    setTable({ ...table, deck, player });
  };

  const stand = () => {
    if (!table || table.phase !== 'player') return;
    const deck = [...table.deck];
    const dealer = [...table.dealer];
    while (blackjackValue(dealer) < 17) dealer.push(deck.pop()!);
    const mine = blackjackValue(table.player);
    const theirs = blackjackValue(dealer);
    const payout = theirs > 21 || mine > theirs ? stake * 2 : mine === theirs ? stake : 0;
    awardCoins(payout);
    setTable({ ...table, deck, dealer, phase: 'over' });
    setNote(
      payout === 0
        ? { tone: 'lose', text: `Dealer ${theirs} – du ${mine}. Einsatz weg.` }
        : payout === stake
          ? { tone: 'push', text: `Push bei ${mine} – Einsatz zurück.` }
          : { tone: 'win', text: `${mine} gegen ${theirs} – +${formatNumber(stake)} Coins.` },
    );
  };

  const active = table?.phase === 'player';

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={active} />
      {table ? (
        <div className="casino-blackjack">
          <div className="casino-hand">
            <span className="casino-hand-label">
              Dealer {table.phase === 'over' ? `· ${blackjackValue(table.dealer)}` : ''}
            </span>
            <div className="casino-hand-cards">
              {table.dealer.map((card, index) => (
                <CardView key={`dealer-${index}`} card={card} hidden={table.phase === 'player' && index === 1} />
              ))}
            </div>
          </div>
          <div className="casino-hand">
            <span className="casino-hand-label">Du · {blackjackValue(table.player)}</span>
            <div className="casino-hand-cards">
              {table.player.map((card, index) => (
                <CardView key={`player-${index}`} card={card} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="casino-hint">Der Dealer zieht bis 17. Ein Blackjack zahlt 3:2.</p>
      )}
      <div className="casino-action-row">
        {!table || table.phase === 'over' ? (
          <PlayButton onClick={deal}>🃏 {table ? 'Neue Runde' : 'Karten geben'}</PlayButton>
        ) : (
          <>
            <button type="button" className="btn btn-primary casino-play" onClick={hit}>
              Noch eine Karte
            </button>
            <button type="button" className="btn btn-outline casino-play" onClick={stand}>
              Stehen
            </button>
          </>
        )}
      </div>
      <NoteLine note={note} />
    </div>
  );
}

/* ------------------------------------------------------------ Video Poker */

const POKER_TABLE = [
  ['Royal Flush', '300×'],
  ['Straight Flush', '60×'],
  ['Vierling', '26×'],
  ['Full House', '10×'],
  ['Flush', '7×'],
  ['Straße', '5×'],
  ['Drilling', '4×'],
  ['Zwei Paare', '3×'],
  ['Paar Bube+', '2×'],
];

type PokerRound = {
  deck: PlayingCard[];
  hand: PlayingCard[];
  held: boolean[];
  phase: 'draw' | 'over';
  handName: string;
};

function VideoPokerGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [round, setRound] = useState<PokerRound | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const deal = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    const deck = newDeck();
    const hand = [deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!];
    setRound({ deck, hand, held: [false, false, false, false, false], phase: 'draw', handName: '' });
    setNote(null);
  };

  const toggleHold = (index: number) => {
    if (!round || round.phase !== 'draw') return;
    const held = round.held.map((value, slot) => (slot === index ? !value : value));
    setRound({ ...round, held });
  };

  const draw = () => {
    if (!round || round.phase !== 'draw') return;
    const deck = [...round.deck];
    const hand = round.hand.map((card, index) => (round.held[index] ? card : deck.pop()!));
    const result = pokerHand(hand);
    awardCoins(result.returnX * stake);
    setRound({ ...round, deck, hand, phase: 'over', handName: result.name });
    setNote(
      result.returnX >= 2
        ? { tone: 'win', text: `${result.name} – ${result.returnX}× zurück, +${formatNumber((result.returnX - 1) * stake)} Coins.` }
        : result.returnX === 1
          ? { tone: 'push', text: `${result.name} – Einsatz zurück.` }
          : { tone: 'lose', text: 'Keine Gewinnhand – Einsatz weg.' },
    );
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={round?.phase === 'draw'} />
      <div className="casino-poker-hand">
        {(round?.hand ?? []).map((card, index) => (
          <button
            key={index}
            type="button"
            className={`casino-hold ${round?.held[index] ? 'is-held' : ''}`}
            onClick={() => toggleHold(index)}
            disabled={round?.phase !== 'draw'}
            aria-label={`Karte ${index + 1} halten`}
          >
            <CardView card={card} />
            <span className="casino-hold-label">{round?.held[index] ? 'HALTEN' : 'tauschen'}</span>
          </button>
        ))}
        {!round ? <p className="casino-hint">Karten geben, dann die Karten halten, die bleiben sollen.</p> : null}
      </div>
      {round?.phase === 'draw' ? (
        <PlayButton onClick={draw}>🔄 Tauschen &amp; werten</PlayButton>
      ) : (
        <PlayButton onClick={deal}>♠️ {round ? 'Neue Runde' : 'Karten geben'}</PlayButton>
      )}
      <NoteLine note={note} />
      <div className="casino-paytable">
        {POKER_TABLE.map(([label, value]) => (
          <span key={label}>
            {label} <b>{value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Slots */

function SlotsGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [reels, setReels] = useState(['🍒', '🔔', '⭐']);
  const [spinning, setSpinning] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearInterval(timer.current), []);

  const spin = () => {
    if (spinning) return;
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setSpinning(true);
    setNote(null);
    timer.current = window.setInterval(() => {
      setReels([randomSlotSymbol(), randomSlotSymbol(), randomSlotSymbol()]);
    }, 80);
    window.setTimeout(() => {
      window.clearInterval(timer.current);
      const result = spinSlots();
      setReels(result.symbols);
      awardCoins(result.returnX * stake);
      setNote(
        result.returnX > 1
          ? { tone: 'win', text: `Gewinn! ${result.returnX}× – +${formatNumber((result.returnX - 1) * stake)} Coins.` }
          : result.returnX === 1
            ? { tone: 'push', text: 'Paar – Einsatz zurück.' }
            : { tone: 'lose', text: 'Keine Reihe – Einsatz weg.' },
      );
      setSpinning(false);
    }, 1000);
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={spinning} />
      <div className={`casino-slots ${spinning ? 'is-spinning' : ''}`}>
        {reels.map((symbol, index) => (
          <span key={index} className="casino-reel" aria-label={`Walze ${index + 1}: ${symbol}`}>
            {symbol}
          </span>
        ))}
      </div>
      <p className="casino-hint">Drei gleiche zahlen 5–40×. Zwei Siebenen zahlen 3×, ein Paar gibt den Einsatz zurück.</p>
      <PlayButton onClick={spin} disabled={spinning}>
        {spinning ? 'Walzen drehen …' : '🍒 Drehen'}
      </PlayButton>
      <NoteLine note={note} />
    </div>
  );
}

/* ------------------------------------------------------------- High / Low */

type HighLowRound = {
  deck: PlayingCard[];
  current: PlayingCard;
  next: PlayingCard | null;
  win: boolean | null;
};

function HighLowGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [round, setRound] = useState<HighLowRound | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const start = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    const deck = newDeck();
    const current = deck.pop()!;
    setRound({ deck, current, next: null, win: null });
    setNote(null);
  };

  const guess = (higher: boolean) => {
    if (!round || round.next) return;
    const deck = [...round.deck];
    const next = deck.pop()!;
    const currentValue = cardValue(round.current);
    const nextValue = cardValue(next);
    if (nextValue === currentValue) {
      awardCoins(stake);
      setRound({ ...round, deck, next, win: null });
      setNote({ tone: 'push', text: 'Gleiche Karte – Einsatz zurück.' });
      return;
    }
    const win = higher ? nextValue > currentValue : nextValue < currentValue;
    awardCoins(win ? stake * 2 : 0);
    setRound({ ...round, deck, next, win });
    setNote(
      win
        ? { tone: 'win', text: `Richtig – +${formatNumber(stake)} Coins.` }
        : { tone: 'lose', text: `Daneben – ${formatNumber(stake)} Coins weg.` },
    );
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={Boolean(round && !round.next)} />
      {round ? (
        <div className="casino-highlow">
          <CardView card={round.current} />
          <span className="casino-highlow-arrow" aria-hidden>
            →
          </span>
          {round.next ? <CardView card={round.next} /> : <span className="casino-pcard is-hidden">?</span>}
        </div>
      ) : (
        <p className="casino-hint">Eine Karte liegt offen. Tippe, ob die nächste höher oder tiefer ist.</p>
      )}
      {round && !round.next ? (
        <div className="casino-action-row">
          <button type="button" className="btn btn-primary casino-play" onClick={() => guess(true)}>
            ⬆ Höher
          </button>
          <button type="button" className="btn btn-outline casino-play" onClick={() => guess(false)}>
            ⬇ Tiefer
          </button>
        </div>
      ) : (
        <PlayButton onClick={start}>📈 {round ? 'Neue Runde' : 'Karte aufdecken'}</PlayButton>
      )}
      <NoteLine note={note} />
    </div>
  );
}

/* --------------------------------------------------------------- Baccarat */

type BaccaratBet = 'player' | 'banker' | 'tie';

function BaccaratGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [bet, setBet] = useState<BaccaratBet>('player');
  const [round, setRound] = useState<BaccaratResult | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const play = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    const result = playBaccarat();
    const win = result.winner === bet;
    const payout = win ? (bet === 'tie' ? stake * 8 : bet === 'banker' ? Math.round(stake * 1.95) : stake * 2) : 0;
    awardCoins(payout);
    setRound(result);
    setNote(
      win
        ? { tone: 'win', text: `${result.winner === 'player' ? 'Spieler' : result.winner === 'banker' ? 'Bank' : 'Unentschieden'} gewinnt – +${formatNumber(payout - stake)} Coins.` }
        : { tone: 'lose', text: `${result.playerTotal} gegen ${result.bankerTotal} – Einsatz weg.` },
    );
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} />
      <div className="casino-choice-row">
        <button type="button" className={`casino-choice ${bet === 'player' ? 'is-active' : ''}`} onClick={() => setBet('player')}>
          Spieler <small>2×</small>
        </button>
        <button type="button" className={`casino-choice ${bet === 'banker' ? 'is-active' : ''}`} onClick={() => setBet('banker')}>
          Bank <small>1,95×</small>
        </button>
        <button type="button" className={`casino-choice ${bet === 'tie' ? 'is-active' : ''}`} onClick={() => setBet('tie')}>
          Unentschieden <small>8×</small>
        </button>
      </div>
      {round ? (
        <div className="casino-baccarat">
          <div className="casino-hand">
            <span className="casino-hand-label">Spieler · {round.playerTotal}</span>
            <div className="casino-hand-cards">
              {round.player.map((card, index) => (
                <CardView key={`p-${index}`} card={card} />
              ))}
            </div>
          </div>
          <div className="casino-hand">
            <span className="casino-hand-label">Bank · {round.bankerTotal}</span>
            <div className="casino-hand-cards">
              {round.banker.map((card, index) => (
                <CardView key={`b-${index}`} card={card} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="casino-hint">Näher an 9 gewinnt. Zehner und Bilder zählen null, das Ass eins.</p>
      )}
      <PlayButton onClick={play}>{round ? '🏦 Neue Runde' : '🏦 Geben'}</PlayButton>
      <NoteLine note={note} />
    </div>
  );
}

/* ------------------------------------------------------------------ Crash */

type CrashRound = {
  phase: 'running' | 'over';
  multiplier: number;
  crash: number;
  cashed: boolean;
  cashMultiplier: number;
  payout: number;
};

function CrashGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [round, setRound] = useState<CrashRound | null>(null);

  useEffect(() => {
    if (round?.phase !== 'running') return;
    const timer = window.setInterval(() => {
      setRound((current) => {
        if (!current || current.phase !== 'running') return current;
        const next = Math.round((current.multiplier + 0.04) * 100) / 100;
        if (next >= current.crash) {
          return { ...current, phase: 'over', multiplier: current.crash };
        }
        return { ...current, multiplier: next };
      });
    }, 90);
    return () => window.clearInterval(timer);
  }, [round?.phase]);

  const start = () => {
    if (!placeBet(stake)) return;
    setRound({ phase: 'running', multiplier: 1, crash: crashPoint(), cashed: false, cashMultiplier: 1, payout: 0 });
  };

  const cashOut = () => {
    if (!round || round.phase !== 'running') return;
    const payout = Math.round(stake * round.multiplier);
    awardCoins(payout);
    setRound({ ...round, phase: 'over', cashed: true, cashMultiplier: round.multiplier, payout });
  };

  const note: Note | null = !round
    ? null
    : round.phase === 'running'
      ? { tone: 'info', text: `Bei ${round.multiplier.toFixed(2)}× – steig aus, bevor es knallt.` }
      : round.cashed
        ? { tone: 'win', text: `Ausgezahlt bei ${round.cashMultiplier.toFixed(2)}×: +${formatNumber(round.payout - stake)} Coins.` }
        : { tone: 'lose', text: `Crash bei ${round.crash.toFixed(2)}× – ${formatNumber(stake)} Coins weg.` };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={round?.phase === 'running'} />
      <div className={`casino-crash ${round?.phase === 'running' ? 'is-running' : ''}`}>
        <span className="casino-crash-value">{round ? `${round.multiplier.toFixed(2)}×` : '1.00×'}</span>
        <span className="casino-crash-track" aria-hidden>
          <span style={{ width: `${Math.min(100, ((round?.multiplier ?? 1) / 8) * 100)}%` }} />
        </span>
      </div>
      <div className="casino-action-row">
        {round?.phase === 'running' ? (
          <PlayButton onClick={cashOut}>💰 Auszahlen ({formatNumber(Math.round(stake * round.multiplier))})</PlayButton>
        ) : (
          <PlayButton onClick={start}>🚀 {round ? 'Neue Runde' : 'Start'}</PlayButton>
        )}
      </div>
      <NoteLine note={note} />
    </div>
  );
}

/* ------------------------------------------------------------------- Keno */

function KenoGame() {
  const { coins, stake, setStake } = useCasinoStake(20);
  const [picked, setPicked] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[] | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const toggle = (value: number) => {
    if (drawn) return;
    setPicked((current) =>
      current.includes(value)
        ? current.filter((entry) => entry !== value)
        : current.length >= 5
          ? current
          : [...current, value],
    );
  };

  const play = () => {
    if (!picked.length) {
      setNote({ tone: 'info', text: 'Wähle zuerst ein bis fünf Zahlen.' });
      return;
    }
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    const result = kenoDraw();
    const hits = result.filter((value) => picked.includes(value)).length;
    const returnX = kenoReturn(hits);
    awardCoins(Math.round(returnX * stake));
    setDrawn(result);
    setNote(
      hits >= 3
        ? { tone: 'win', text: `${hits} Treffer – +${formatNumber(Math.round(returnX * stake) - stake)} Coins.` }
        : hits === 2
          ? { tone: 'push', text: 'Zwei Treffer – halber Einsatz zurück.' }
          : { tone: 'lose', text: `${hits} Treffer – Einsatz weg.` },
    );
  };

  const reset = () => {
    setDrawn(null);
    setPicked([]);
    setNote(null);
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} disabled={Boolean(drawn)} />
      <div className="casino-keno-grid">
        {Array.from({ length: 12 }, (_value, index) => index + 1).map((value) => {
          const isPicked = picked.includes(value);
          const isDrawn = Boolean(drawn?.includes(value));
          const isHit = isDrawn && isPicked;
          return (
            <button
              key={value}
              type="button"
              className={`casino-keno-cell ${isPicked ? 'is-picked' : ''} ${isDrawn ? 'is-drawn' : ''} ${isHit ? 'is-hit' : ''}`}
              onClick={() => toggle(value)}
              disabled={Boolean(drawn)}
            >
              {value}
            </button>
          );
        })}
      </div>
      <p className="casino-hint">
        {drawn ? `${picked.length} Zahlen · ${drawn.filter((value) => picked.includes(value)).length} Treffer` : `${picked.length}/5 Zahlen gewählt · 3 Treffer zahlen 2×, 5 Treffer 25×`}
      </p>
      {drawn ? (
        <PlayButton onClick={reset}>🔢 Neue Runde</PlayButton>
      ) : (
        <PlayButton onClick={play} disabled={!picked.length}>
          🔢 Ziehen
        </PlayButton>
      )}
      <NoteLine note={note} />
    </div>
  );
}

/* -------------------------------------------------------------- Casino-Duell */

type CasinoDuel = {
  deck: PlayingCard[];
  scores: [number, number];
  round: number;
  c1: PlayingCard | null;
  c2: PlayingCard | null;
  phase: 'p1' | 'p2' | 'compare' | 'over';
  winner: 0 | 1 | null;
};

function CasinoDuelGame() {
  const { coins, stake, setStake } = useCasinoStake(50);
  const [duel, setDuel] = useState<CasinoDuel | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const start = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setDuel({ deck: newDeck(), scores: [0, 0], round: 1, c1: null, c2: null, phase: 'p1', winner: null });
    setNote(null);
  };

  const draw = (who: 0 | 1) => {
    if (!duel) return;
    if (who === 0 && duel.phase === 'p1') {
      const deck = [...duel.deck];
      setDuel({ ...duel, deck, c1: deck.pop()!, phase: 'p2' });
      return;
    }
    if (who !== 1 || duel.phase !== 'p2' || !duel.c1) return;
    const deck = [...duel.deck];
    const card = deck.pop()!;
    const scores: [number, number] = [duel.scores[0], duel.scores[1]];
    let roundWinner: 0 | 1 | null = null;
    if (duel.c1.rank > card.rank) {
      roundWinner = 0;
      scores[0] += 1;
    } else if (card.rank > duel.c1.rank) {
      roundWinner = 1;
      scores[1] += 1;
    }
    if (roundWinner !== null && scores[roundWinner] >= 3) {
      const payout = stake * 2;
      awardCoins(payout);
      setDuel({ ...duel, deck, c2: card, scores, phase: 'over', winner: roundWinner });
      setNote({
        tone: 'win',
        text: `Spieler ${roundWinner + 1} gewinnt das Duell und nimmt ${formatNumber(payout)} Coins aus der Kasse.`,
      });
      return;
    }
    setDuel({ ...duel, deck, c2: card, scores, phase: 'compare' });
  };

  const nextRound = () => {
    if (!duel) return;
    setDuel({ ...duel, c1: null, c2: null, phase: 'p1', round: duel.round + 1 });
  };

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} label="Startgeld" disabled={Boolean(duel && duel.phase !== 'over')} />
      <div className="casino-duel-board">
        <div className={`casino-duel-side ${duel?.phase === 'p1' ? 'is-turn' : ''}`}>
          <span className="casino-duel-name">Spieler 1</span>
          <b className="casino-duel-score">{duel?.scores[0] ?? 0}</b>
          <div className="casino-hand-cards">
            {duel?.c1 ? <CardView card={duel.c1} /> : <span className="casino-pcard is-hidden">?</span>}
          </div>
          {duel?.phase === 'p1' ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => draw(0)}>
              Karte ziehen
            </button>
          ) : null}
        </div>
        <span className="casino-duel-vs" aria-hidden>
          vs
        </span>
        <div className={`casino-duel-side ${duel?.phase === 'p2' ? 'is-turn' : ''}`}>
          <span className="casino-duel-name">Spieler 2</span>
          <b className="casino-duel-score">{duel?.scores[1] ?? 0}</b>
          <div className="casino-hand-cards">
            {duel?.c2 ? <CardView card={duel.c2} /> : <span className="casino-pcard is-hidden">?</span>}
          </div>
          {duel?.phase === 'p2' ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => draw(1)}>
              Karte ziehen
            </button>
          ) : null}
        </div>
      </div>
      {duel ? (
        <p className="casino-hint">
          Runde {duel.round} · Erster mit 3 gewonnenen Runden holt den Pot. Gerät nach jedem Zug weitergeben.
        </p>
      ) : (
        <p className="casino-hint">Beide Spieler setzen aus der Geräte-Kasse. Der Sieger bekommt den doppelten Einsatz.</p>
      )}
      <div className="casino-action-row">
        {!duel || duel.phase === 'over' ? (
          <PlayButton onClick={start}>⚔️ {duel ? 'Neues Duell' : 'Duell starten'}</PlayButton>
        ) : null}
        {duel?.phase === 'compare' ? (
          <button type="button" className="btn btn-primary casino-play" onClick={nextRound}>
            Nächste Runde →
          </button>
        ) : null}
      </div>
      <NoteLine note={note} />
    </div>
  );
}

/* -------------------------------------------------------------- Würfel-Duell */

type DiceDuel = {
  phase: 'p1' | 'p2' | 'over';
  d1: number[] | null;
  d2: number[] | null;
  winner: 0 | 1 | null;
};

function DiceDuelGame() {
  const { coins, stake, setStake } = useCasinoStake(50);
  const [duel, setDuel] = useState<DiceDuel | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const start = () => {
    if (!placeBet(stake)) {
      setNote(noCoins);
      return;
    }
    setDuel({ phase: 'p1', d1: null, d2: null, winner: null });
    setNote(null);
  };

  const roll = (who: 0 | 1) => {
    if (!duel) return;
    if (who === 0 && duel.phase === 'p1') {
      setDuel({ ...duel, d1: rollDice(5), phase: 'p2' });
      return;
    }
    if (who !== 1 || duel.phase !== 'p2' || !duel.d1) return;
    const d2 = rollDice(5);
    const hand1 = diceHand(duel.d1);
    const hand2 = diceHand(d2);
    const winner = hand1.rank > hand2.rank ? 0 : hand2.rank > hand1.rank ? 1 : hand1.sum > hand2.sum ? 0 : hand2.sum > hand1.sum ? 1 : null;
    if (winner === null) {
      awardCoins(stake);
      setDuel({ ...duel, d2, phase: 'over', winner: null });
      setNote({ tone: 'push', text: `Gleichstand (${hand1.label} gegen ${hand2.label}) – Einsatz zurück.` });
      return;
    }
    const payout = stake * 2;
    awardCoins(payout);
    setDuel({ ...duel, d2, phase: 'over', winner });
    setNote({
      tone: 'win',
      text: `Spieler ${winner + 1} gewinnt mit ${(winner === 0 ? hand1 : hand2).label} und nimmt ${formatNumber(payout)} Coins.`,
    });
  };

  const handOf = (dice: number[] | null) => (dice ? diceHand(dice) : null);

  return (
    <div className="casino-table">
      <BetPicker stake={stake} setStake={setStake} coins={coins} label="Startgeld" disabled={Boolean(duel && duel.phase !== 'over')} />
      <div className="casino-duel-board">
        <div className={`casino-duel-side ${duel?.phase === 'p1' ? 'is-turn' : ''}`}>
          <span className="casino-duel-name">Spieler 1</span>
          <div className="casino-dice-row is-small">
            {(duel?.d1 ?? [1, 2, 3, 4, 5]).map((value, index) => (
              <Die key={index} value={value} />
            ))}
          </div>
          <small className="casino-hand-label">{handOf(duel?.d1 ?? null)?.label ?? 'noch nicht gewürfelt'}</small>
          {duel?.phase === 'p1' ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => roll(0)}>
              5 Würfel werfen
            </button>
          ) : null}
        </div>
        <span className="casino-duel-vs" aria-hidden>
          vs
        </span>
        <div className={`casino-duel-side ${duel?.phase === 'p2' ? 'is-turn' : ''}`}>
          <span className="casino-duel-name">Spieler 2</span>
          <div className="casino-dice-row is-small">
            {(duel?.d2 ?? [1, 2, 3, 4, 5]).map((value, index) => (
              <Die key={index} value={value} />
            ))}
          </div>
          <small className="casino-hand-label">{handOf(duel?.d2 ?? null)?.label ?? 'noch nicht gewürfelt'}</small>
          {duel?.phase === 'p2' ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => roll(1)}>
              5 Würfel werfen
            </button>
          ) : null}
        </div>
      </div>
      <p className="casino-hint">Fünfling &gt; Vierling &gt; Full House &gt; Straße &gt; Drilling &gt; Zwei Paare &gt; Paar. Bei Gleichstand entscheidet die Augensumme.</p>
      {!duel || duel.phase === 'over' ? (
        <PlayButton onClick={start}>🎯 {duel ? 'Neues Duell' : 'Duell starten'}</PlayButton>
      ) : null}
      <NoteLine note={note} />
    </div>
  );
}

export const CASINO_VIEWS: Record<string, () => ReactElement> = {
  muenzwurf: CoinFlipGame,
  wuerfel: DiceGame,
  roulette: RouletteGame,
  blackjack: BlackjackGame,
  'video-poker': VideoPokerGame,
  slots: SlotsGame,
  'high-low': HighLowGame,
  baccarat: BaccaratGame,
  crash: CrashGame,
  keno: KenoGame,
  'casino-duell': CasinoDuelGame,
  'wuerfel-duell': DiceDuelGame,
};
