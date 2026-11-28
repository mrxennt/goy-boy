import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

type Suit = '♠' | '♥' | '♦' | '♣';
type Card = { id: string; suit: Suit; rank: string };

const SUITS: Suit[] = ['♠', '♥', '♦', '♣'];
const RANKS = ['7', '8', '9', '10', 'B', 'D', 'K', 'A'];
const HAND_SIZE = 5;

function newDeck(): Card[] {
  const deck: Card[] = [];
  SUITS.forEach((suit) => RANKS.forEach((rank) => deck.push({ id: `${suit}${rank}`, suit, rank })));
  return deck.sort(() => Math.random() - 0.5);
}

function drawCards(pile: Card[], count: number): { cards: Card[]; rest: Card[] } {
  return { cards: pile.slice(0, count), rest: pile.slice(count) };
}

export default function MauMau({ session, game }: GameProps) {
  const [phase, setPhase] = useState<'handoff' | 'play' | 'over'>('handoff');
  const [hands, setHands] = useState<[Card[], Card[]]>([[], []]);
  const [drawPile, setDrawPile] = useState<Card[]>([]);
  const [discard, setDiscard] = useState<Card[]>([]);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [handoffTo, setHandoffTo] = useState<1 | 2>(1);
  const [message, setMessage] = useState('Karte ablegen: gleiche Farbe oder gleicher Wert. 7 = +2 für den Nächsten, 8 = aussetzen.');
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  const reset = () => {
    const deck = newDeck();
    const first = drawCards(deck, HAND_SIZE * 2 + 1);
    setHands([first.cards.slice(0, HAND_SIZE), first.cards.slice(HAND_SIZE, HAND_SIZE * 2)]);
    setDiscard([first.cards[HAND_SIZE * 2]]);
    setDrawPile(first.rest);
    setTurn(1);
    setHandoffTo(1);
    setPhase('handoff');
    setMessage('Karte ablegen: gleiche Farbe oder gleicher Wert. 7 = +2, 8 = aussetzen.');
  };

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run]);

  const top = discard[discard.length - 1];
  const player = turn;
  const hand = hands[player - 1];
  const other = player === 1 ? 2 : 1;

  const canPlay = (card: Card) => Boolean(top) && (card.suit === top.suit || card.rank === top.rank);

  const refill = (pile: Card[], discarded: Card[]): Card[] => {
    if (pile.length) return pile;
    const rest = discarded.slice(0, -1);
    return rest.sort(() => Math.random() - 0.5);
  };

  const endTurn = (skip = false) => {
    const nextPlayer: 1 | 2 = skip ? player : other;
    setTurn(nextPlayer);
    setHandoffTo(nextPlayer);
    setPhase('handoff');
  };

  const checkWin = (nextHand: Card[], who: 1 | 2): boolean => {
    if (nextHand.length) return false;
    setPhase('over');
    setMessage(`Spieler ${who} hat alle Karten abgelegt und gewinnt!`);
    sfx.win();
    window.setTimeout(() => finishRef.current(0, `Spieler ${who} gewinnt Mau-Mau`), 600);
    return true;
  };

  const play = (card: Card) => {
    if (phase !== 'play' || !canPlay(card)) return;
    const nextHand = hand.filter((entry) => entry.id !== card.id);
    const nextHands: [Card[], Card[]] = player === 1 ? [nextHand, hands[1]] : [hands[0], nextHand];
    setHands(nextHands);
    setDiscard((previous) => [...previous, card]);
    sfx.pick();
    if (checkWin(nextHand, player)) return;

    if (card.rank === '7') {
      const target = other - 1;
      const drawn = drawCards(refill(drawPile, discard), 2);
      setDrawPile(drawn.rest);
      setHands((previous) => {
        const next: [Card[], Card[]] = [previous[0].slice(), previous[1].slice()];
        next[target] = [...next[target], ...drawn.cards];
        return next;
      });
      setMessage(`Sieben! Spieler ${other} zieht zwei Karten und setzt aus.`);
      endTurn(true);
      return;
    }
    if (card.rank === '8') {
      setMessage(`Acht! Spieler ${other} setzt aus.`);
      endTurn(true);
      return;
    }
    setMessage(`Spieler ${player} legt ${card.suit}${card.rank}.`);
    endTurn();
  };

  const drawOne = () => {
    if (phase !== 'play') return;
    const pile = refill(drawPile, discard);
    const drawn = drawCards(pile, 1);
    if (!drawn.cards.length) {
      setMessage('Keine Karten mehr im Stapel.');
      return;
    }
    setDrawPile(drawn.rest);
    setHands((previous) => {
      const next: [Card[], Card[]] = [previous[0].slice(), previous[1].slice()];
      next[player - 1] = [...next[player - 1], ...drawn.cards];
      return next;
    });
    setMessage(`Spieler ${player} zieht eine Karte.`);
    sfx.click();
    const card = drawn.cards[0];
    if (card && (card.suit === top.suit || card.rank === top.rank)) {
      setMessage(`Gezogen: ${card.suit}${card.rank} — die kannst du direkt legen.`);
      return;
    }
    endTurn();
  };

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus is-turn">Spieler {turn} dran</span>
          <span className="gstatus">Hand P1 <b>{hands[0].length}</b></span>
          <span className="gstatus">Hand P2 <b>{hands[1].length}</b></span>
        </>
      }
    >
      <div className="ng-cards">
        {phase === 'handoff' ? (
          <div className="ng-handoff">
            <p className="ng-handoff-kicker">Gerät weitergeben</p>
            <h3>Spieler {handoffTo} ist dran</h3>
            <p className="muted small">Der andere soll deine Karten nicht sehen.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setPhase('play');
                setMessage('Wähle eine Karte oder ziehe.');
              }}
            >
              Ich bin Spieler {handoffTo}
            </button>
          </div>
        ) : (
          <>
            <div className="ng-card-row">
              <div className="ng-card-pile">
                <span className="muted tiny">Ablage</span>
                <div className={`ng-card ${top?.suit === '♥' || top?.suit === '♦' ? 'is-red' : ''}`}>
                  <b>{top?.rank}</b>
                  <span>{top?.suit}</span>
                </div>
              </div>
              <div className="ng-card-pile">
                <span className="muted tiny">Stapel · {drawPile.length}</span>
                <button type="button" className="ng-card ng-card-back" onClick={drawOne} aria-label="Karte ziehen">
                  🂠
                </button>
              </div>
            </div>

            <p className="ng-message">{message}</p>

            <div className="ng-hand">
              {hand.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  className={`ng-card ${card.suit === '♥' || card.suit === '♦' ? 'is-red' : ''} ${canPlay(card) ? 'is-playable' : ''}`}
                  onClick={() => play(card)}
                  disabled={!canPlay(card)}
                >
                  <b>{card.rank}</b>
                  <span>{card.suit}</span>
                </button>
              ))}
            </div>
            <p className="game-hint">Gleiche Farbe oder gleicher Wert. Ziehen ist immer erlaubt, kostet aber den Zug.</p>
          </>
        )}
      </div>
    </GameStage>
  );
}
