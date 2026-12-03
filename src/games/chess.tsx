import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { OnlinePanel } from '../components/OnlinePanel';
import { useDifficulty } from '../lib/hooks';
import { useOnlineRoom } from '../lib/online-room';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

type Color = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
type Piece = { type: PieceType; color: Color };
type Square = { r: number; c: number };
type Move = { from: Square; to: Square; promotion?: PieceType; castle?: 'K' | 'Q'; enPassant?: boolean };
type Castling = { wK: boolean; wQ: boolean; bK: boolean; bQ: boolean };
type State = {
  board: (Piece | null)[][];
  turn: Color;
  castling: Castling;
  enPassant: Square | null;
};

/**
 * Solid glyphs for both colours: identical shapes keep every piece the same
 * size, while the colour classes decide white vs black. The U+FE0E variation
 * selector forces text presentation, so the glyphs never turn into the black
 * emoji chess pieces.
 */
const GLYPH: Record<PieceType, string> = {
  k: '♚\uFE0E',
  q: '♛\uFE0E',
  r: '♜\uFE0E',
  b: '♝\uFE0E',
  n: '♞\uFE0E',
  p: '♟\uFE0E',
};
const VALUE: Record<PieceType, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const KNIGHT_STEPS = [
  [1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1],
];
const KING_STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
const same = (a: Square, b: Square) => a.r === b.r && a.c === b.c;

function initialBoard(): (Piece | null)[][] {
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const board: (Piece | null)[][] = Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null));
  for (let c = 0; c < 8; c += 1) {
    board[0][c] = { type: back[c], color: 'b' };
    board[1][c] = { type: 'p', color: 'b' };
    board[6][c] = { type: 'p', color: 'w' };
    board[7][c] = { type: back[c], color: 'w' };
  }
  return board;
}

const initialState = (): State => ({
  board: initialBoard(),
  turn: 'w',
  castling: { wK: true, wQ: true, bK: true, bQ: true },
  enPassant: null,
});

const cloneBoard = (board: (Piece | null)[][]) => board.map((row) => [...row]);

export function isAttacked(board: (Piece | null)[][], r: number, c: number, by: Color): boolean {
  const pawnDir = by === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = r + pawnDir;
    const pc = c + dc;
    if (inside(pr, pc)) {
      const piece = board[pr][pc];
      if (piece && piece.color === by && piece.type === 'p') return true;
    }
  }
  for (const [dr, dc] of KNIGHT_STEPS) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inside(nr, nc)) continue;
    const piece = board[nr][nc];
    if (piece && piece.color === by && piece.type === 'n') return true;
  }
  for (const [dr, dc] of KING_STEPS) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inside(nr, nc)) continue;
    const piece = board[nr][nc];
    if (piece && piece.color === by && piece.type === 'k') return true;
  }
  const rays: [number, number, PieceType[]][] = [
    [1, 0, ['r', 'q']],
    [-1, 0, ['r', 'q']],
    [0, 1, ['r', 'q']],
    [0, -1, ['r', 'q']],
    [1, 1, ['b', 'q']],
    [1, -1, ['b', 'q']],
    [-1, 1, ['b', 'q']],
    [-1, -1, ['b', 'q']],
  ];
  for (const [dr, dc, types] of rays) {
    let nr = r + dr;
    let nc = c + dc;
    while (inside(nr, nc)) {
      const piece = board[nr][nc];
      if (piece) {
        if (piece.color === by && types.includes(piece.type)) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  return false;
}

function kingSquare(board: (Piece | null)[][], color: Color): Square | null {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (piece && piece.type === 'k' && piece.color === color) return { r, c };
    }
  }
  return null;
}

export function inCheck(state: State, color: Color): boolean {
  const king = kingSquare(state.board, color);
  if (!king) return false;
  return isAttacked(state.board, king.r, king.c, color === 'w' ? 'b' : 'w');
}

function pseudoMoves(state: State, color: Color): Move[] {
  const moves: Move[] = [];
  const { board } = state;
  const add = (from: Square, to: Square, extra: Partial<Move> = {}) => {
    if (!inside(to.r, to.c)) return;
    moves.push({ from, to, ...extra });
  };

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece || piece.color !== color) continue;
      const from = { r, c };

      if (piece.type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;
        const pushPawn = (to: Square, extra: Partial<Move> = {}) => {
          if (to.r === promoRow) {
            for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) add(from, to, { ...extra, promotion });
          } else add(from, to, extra);
        };
        const one = r + dir;
        if (inside(one, c) && !board[one][c]) {
          pushPawn({ r: one, c });
          const two = r + 2 * dir;
          if (r === startRow && !board[two][c]) add(from, { r: two, c });
        }
        for (const dc of [-1, 1]) {
          const nr = r + dir;
          const nc = c + dc;
          if (!inside(nr, nc)) continue;
          const target = board[nr][nc];
          if (target && target.color !== color) pushPawn({ r: nr, c: nc });
          else if (!target && state.enPassant && state.enPassant.r === nr && state.enPassant.c === nc) {
            add(from, { r: nr, c: nc }, { enPassant: true });
          }
        }
      } else if (piece.type === 'n' || piece.type === 'k') {
        const steps = piece.type === 'n' ? KNIGHT_STEPS : KING_STEPS;
        for (const [dr, dc] of steps) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inside(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color !== color) add(from, { r: nr, c: nc });
        }
        if (piece.type === 'k') {
          const homeRow = color === 'w' ? 7 : 0;
          if (r === homeRow && c === 4 && !isAttacked(board, r, c, color === 'w' ? 'b' : 'w')) {
            const enemy = color === 'w' ? 'b' : 'w';
            const kingSide = color === 'w' ? state.castling.wK : state.castling.bK;
            const queenSide = color === 'w' ? state.castling.wQ : state.castling.bQ;
            if (kingSide && !board[homeRow][5] && !board[homeRow][6]) {
              const rook = board[homeRow][7];
              if (rook && rook.type === 'r' && rook.color === color && !isAttacked(board, homeRow, 5, enemy) && !isAttacked(board, homeRow, 6, enemy)) {
                add(from, { r: homeRow, c: 6 }, { castle: 'K' });
              }
            }
            if (queenSide && !board[homeRow][3] && !board[homeRow][2] && !board[homeRow][1]) {
              const rook = board[homeRow][0];
              if (rook && rook.type === 'r' && rook.color === color && !isAttacked(board, homeRow, 3, enemy) && !isAttacked(board, homeRow, 2, enemy)) {
                add(from, { r: homeRow, c: 2 }, { castle: 'Q' });
              }
            }
          }
        }
      } else {
        const directions: [number, number][] = [];
        if (piece.type === 'r' || piece.type === 'q') directions.push([1, 0], [-1, 0], [0, 1], [0, -1]);
        if (piece.type === 'b' || piece.type === 'q') directions.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
        for (const [dr, dc] of directions) {
          let nr = r + dr;
          let nc = c + dc;
          while (inside(nr, nc)) {
            const target = board[nr][nc];
            if (!target) add(from, { r: nr, c: nc });
            else {
              if (target.color !== color) add(from, { r: nr, c: nc });
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }
  }
  return moves;
}

export function applyMove(state: State, move: Move): State {
  const board = cloneBoard(state.board);
  const piece = board[move.from.r][move.from.c];
  if (!piece) return state;
  board[move.from.r][move.from.c] = null;
  board[move.to.r][move.to.c] = move.promotion ? { type: move.promotion, color: piece.color } : piece;

  if (move.enPassant) board[move.from.r][move.to.c] = null;

  if (move.castle === 'K') {
    board[move.to.r][5] = board[move.to.r][7];
    board[move.to.r][7] = null;
  } else if (move.castle === 'Q') {
    board[move.to.r][3] = board[move.to.r][0];
    board[move.to.r][0] = null;
  }

  const castling: Castling = { ...state.castling };
  if (piece.type === 'k') {
    if (piece.color === 'w') {
      castling.wK = false;
      castling.wQ = false;
    } else {
      castling.bK = false;
      castling.bQ = false;
    }
  }
  if (piece.type === 'r') {
    if (move.from.r === 7 && move.from.c === 0) castling.wQ = false;
    if (move.from.r === 7 && move.from.c === 7) castling.wK = false;
    if (move.from.r === 0 && move.from.c === 0) castling.bQ = false;
    if (move.from.r === 0 && move.from.c === 7) castling.bK = false;
  }
  if (move.to.r === 7 && move.to.c === 0) castling.wQ = false;
  if (move.to.r === 7 && move.to.c === 7) castling.wK = false;
  if (move.to.r === 0 && move.to.c === 0) castling.bQ = false;
  if (move.to.r === 0 && move.to.c === 7) castling.bK = false;

  const enPassant =
    piece.type === 'p' && Math.abs(move.to.r - move.from.r) === 2
      ? { r: (move.to.r + move.from.r) / 2, c: move.from.c }
      : null;

  return { board, turn: state.turn === 'w' ? 'b' : 'w', castling, enPassant };
}

export function legalMoves(state: State, color: Color): Move[] {
  const result: Move[] = [];
  for (const move of pseudoMoves(state, color)) {
    const next = applyMove(state, move);
    if (!inCheck(next, color)) result.push(move);
  }
  return result;
}

/**
 * The castling move a click on the player's own home rook should trigger.
 * The king must be selected on its home square; legality (rights, empty and
 * unattacked squares) still comes from the engine's move list.
 */
export function castlingMoveForRook(
  state: State,
  color: Color,
  king: Square,
  rook: Square,
): Move | null {
  const homeRow = color === 'w' ? 7 : 0;
  if (king.r !== homeRow || king.c !== 4) return null;
  if (rook.r !== homeRow || (rook.c !== 0 && rook.c !== 7)) return null;
  const kingPiece = state.board[king.r][king.c];
  const rookPiece = state.board[rook.r][rook.c];
  if (kingPiece?.type !== 'k' || kingPiece.color !== color) return null;
  if (rookPiece?.type !== 'r' || rookPiece.color !== color) return null;
  const targetC = rook.c === 7 ? 6 : 2;
  return (
    legalMoves(state, color).find(
      (move) => same(move.from, king) && Boolean(move.castle) && move.to.r === homeRow && move.to.c === targetC,
    ) ?? null
  );
}

/**
 * The online host only trusts its own legal move list. The guest's message
 * picks the move; flags like castle and enPassant come from the referee's
 * candidate, never from the message.
 */
export function acceptGuestMove(state: State, guest: Move): Move | null {
  if (!guest || !guest.from || !guest.to) return null;
  if (![guest.from.r, guest.from.c, guest.to.r, guest.to.c].every(Number.isInteger)) return null;
  if (state.turn !== 'b') return null;
  return (
    legalMoves(state, 'b').find(
      (candidate) =>
        same(candidate.from, guest.from) &&
        same(candidate.to, guest.to) &&
        (candidate.promotion ?? null) === (guest.promotion ?? null),
    ) ?? null
  );
}

function evaluateBoard(board: (Piece | null)[][], color: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece) continue;
      const sign = piece.color === color ? 1 : -1;
      let value = VALUE[piece.type];
      const center = 3.5;
      value += Math.round((3.5 - Math.abs(r - center)) * 3 + (3.5 - Math.abs(c - center)) * 3);
      if (piece.type === 'p') value += piece.color === 'w' ? (6 - r) * 8 : (r - 1) * 8;
      score += sign * value;
    }
  }
  return score;
}

function negamax(state: State, depth: number, alpha: number, beta: number): number {
  if (depth === 0) return evaluateBoard(state.board, state.turn);
  const moves = legalMoves(state, state.turn);
  if (!moves.length) return inCheck(state, state.turn) ? -90000 - depth : 0;
  moves.sort((a, b) => {
    const targetA = state.board[a.to.r][a.to.c];
    const targetB = state.board[b.to.r][b.to.c];
    return (targetB ? VALUE[targetB.type] : 0) - (targetA ? VALUE[targetA.type] : 0);
  });
  let best = -Infinity;
  for (const move of moves) {
    const next = applyMove(state, move);
    const score = -negamax(next, depth - 1, -beta, -alpha);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

/* Menschliche Ungenauigkeit: ungefähr jeder fünfte Zug ist nicht der beste,
   sondern ein plausibler Alternativzug, der bis zu etwa einen Bauern kostet.
   Mehr lässt sie nicht liegen, Matt- und Verluststellungen spielt sie exakt. */
const NEAR_BEST = 4;
const SLIP_MIN_LOSS = 25;
const SLIP_MAX_LOSS = 110;

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

type Level = 'easy' | 'normal' | 'hard';

const LEVELS: Record<Level, { label: string; depth: number; slip: number; base: number }> = {
  easy: { label: 'Leicht', depth: 1, slip: 0.4, base: 620 },
  normal: { label: 'Mittel', depth: 2, slip: 0.2, base: 700 },
  hard: { label: 'Stark', depth: 3, slip: 0.07, base: 780 },
};

function levelOf(id: string): Level {
  return id === 'easy' || id === 'hard' ? id : 'normal';
}

function chooseAiMove(state: State, level: Level = 'normal'): Move | null {
  const { depth, slip } = LEVELS[level];
  const moves = legalMoves(state, 'b');
  if (!moves.length) return null;
  const scored = moves.map((move) => ({
    move,
    score: -negamax(applyMove(state, move), depth, -Infinity, Infinity),
  }));
  const bestScore = Math.max(...scored.map((entry) => entry.score));

  const maySlip = bestScore < 10000 && Math.random() < slip;
  if (maySlip) {
    const plausible = scored.filter((entry) => {
      const loss = bestScore - entry.score;
      return loss >= SLIP_MIN_LOSS && loss <= SLIP_MAX_LOSS;
    });
    if (plausible.length) return pickRandom(plausible).move;
  }

  const nearBest = scored.filter((entry) => Math.abs(entry.score - bestScore) <= NEAR_BEST);
  return nearBest.length ? pickRandom(nearBest).move : moves[0];
}

/* Bedenkzeit wie bei einem Menschen: Grundzeit plus mehr Zeit, wenn es viele
   Zugmöglichkeiten, Schlagoptionen oder ein Schach zu bedenken gibt – plus
   etwas Streuung, damit es nie mechanisch wirkt. */
function thinkingDelayFor(state: State, level: Level = 'normal'): number {
  const moves = legalMoves(state, 'b');
  const captures = moves.filter((move) => state.board[move.to.r][move.to.c] || move.enPassant).length;
  const base = LEVELS[level].base;
  const complexity = Math.min(moves.length * 26, 420) + captures * 55 + (inCheck(state, 'b') ? 320 : 0);
  const jitter = Math.random() * 500;
  const hesitation = Math.random() < 0.15 ? 400 + Math.random() * 800 : 0;
  return Math.min(Math.round(base + complexity + jitter + hesitation), 2800);
}

const CASTLE_HINT = 'Rochade: König anklicken, dann zwei Felder Richtung Turm oder den Turm selbst.';
const FILE_NAMES = 'abcdefgh';
const PIECE_LETTER: Record<PieceType, string> = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };
const FULL_SET: Record<PieceType, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };

/** Short algebraic notation, good enough for a readable move list. */
function moveNotation(state: State, move: Move, next: State): string {
  const piece = state.board[move.from.r][move.from.c];
  if (!piece) return '–';
  const suffix = inCheck(next, next.turn) ? (legalMoves(next, next.turn).length ? '+' : '#') : '';
  if (move.castle === 'K') return `O-O${suffix}`;
  if (move.castle === 'Q') return `O-O-O${suffix}`;

  const capture = Boolean(state.board[move.to.r][move.to.c]) || Boolean(move.enPassant);
  const target = `${FILE_NAMES[move.to.c]}${8 - move.to.r}`;

  if (piece.type === 'p') {
    const promotion = move.promotion ? `=${PIECE_LETTER[move.promotion]}` : '';
    return `${capture ? `${FILE_NAMES[move.from.c]}x` : ''}${target}${promotion}${suffix}`;
  }

  const rivals = legalMoves(state, piece.color).filter(
    (other) =>
      other.to.r === move.to.r &&
      other.to.c === move.to.c &&
      !(other.from.r === move.from.r && other.from.c === move.from.c) &&
      state.board[other.from.r][other.from.c]?.type === piece.type,
  );
  let disambiguation = '';
  if (rivals.length) {
    const sameFile = rivals.some((other) => other.from.c === move.from.c);
    const sameRank = rivals.some((other) => other.from.r === move.from.r);
    disambiguation = !sameFile
      ? FILE_NAMES[move.from.c]
      : !sameRank
        ? String(8 - move.from.r)
        : `${FILE_NAMES[move.from.c]}${8 - move.from.r}`;
  }
  return `${PIECE_LETTER[piece.type]}${disambiguation}${capture ? 'x' : ''}${target}${suffix}`;
}

function missingPieces(board: (Piece | null)[][], color: Color): PieceType[] {
  const counts: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
  for (const row of board) {
    for (const piece of row) {
      if (piece && piece.color === color) counts[piece.type] += 1;
    }
  }
  const order: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
  const missing: PieceType[] = [];
  for (const type of order) {
    for (let i = counts[type]; i < FULL_SET[type]; i += 1) missing.push(type);
  }
  return missing;
}

/** Positive value = white is ahead on material. */
function materialBalance(board: (Piece | null)[][]): number {
  const value = (types: PieceType[]) => types.reduce((sum, type) => sum + VALUE[type], 0);
  return value(missingPieces(board, 'b')) - value(missingPieces(board, 'w'));
}

function outcomeOf(state: State): string | null {
  const moves = legalMoves(state, state.turn);
  if (moves.length) return null;
  if (inCheck(state, state.turn)) {
    return state.turn === 'w' ? 'Schachmatt – Schwarz gewinnt' : 'Schachmatt – Weiß gewinnt';
  }
  return 'Remis – Patt, keine Züge mehr';
}

export default function Chess({ session, game }: GameProps) {
  const [mode, setMode] = useState<'local' | 'ai' | 'online'>('ai');
  const [history, setHistory] = useState<State[]>([initialState()]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<Move | null>(null);
  const [thinking, setThinking] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [notation, setNotation] = useState<string[]>([]);
  const [level, setLevel] = useDifficulty('chess', 'normal');
  const aiLevel = levelOf(level);
  const state = history[history.length - 1];

  const room = useOnlineRoom(receive, 'chess');
  const online = mode === 'online';
  const vsAi = mode === 'ai';
  const isHost = room.role === 'host';
  const connected = online && room.status === 'connected';
  /** Online the host is white; solo white is the human; local both share the screen. */
  const seat: Color = isHost ? 'w' : 'b';
  const myColor: Color | null = online ? seat : vsAi ? 'w' : null;
  const mover: Color = myColor ?? state.turn;

  const stateRef = useRef(state);
  stateRef.current = state;
  const notationRef = useRef(notation);
  notationRef.current = notation;
  const lastMoveRef = useRef(lastMove);
  lastMoveRef.current = lastMove;
  const resultRef = useRef(result);
  resultRef.current = result;

  const captured = useMemo(
    () => ({
      white: missingPieces(state.board, 'w'),
      black: missingPieces(state.board, 'b'),
      balance: materialBalance(state.board),
    }),
    [state.board],
  );

  const boardMoves = useMemo(() => legalMoves(state, mover), [state, mover]);

  const checkedKing = useMemo(() => {
    if (!inCheck(state, state.turn)) return null;
    return kingSquare(state.board, state.turn);
  }, [state]);

  const reset = useCallback(() => {
    setHistory([initialState()]);
    setSelected(null);
    setLastMove(null);
    setThinking(false);
    setResult(null);
    setPromotion(null);
    setNotation([]);
  }, []);

  useEffect(() => {
    reset();
    // A restart on the guest's screen has to reset the host's board as well.
    if (online && !isHost && room.status === 'connected') room.send({ t: 'restart' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.run, reset]);

  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;

  const finishWith = useCallback((label: string) => {
    setResult(label);
    setThinking(false);
    finishRef.current(0, label);
  }, []);

  /** The host keeps the board, the guest sends moves and mirrors snapshots. */
  function receive(raw: unknown) {
    const data = raw as
      | { t?: string; state?: State; notation?: string[]; lastMove?: Move | null; result?: string | null; move?: Move }
      | null;
    if (!data || typeof data !== 'object') return;

    if (data.t === 'hello' && isHost) {
      room.send({
        t: 'state',
        state: stateRef.current,
        notation: notationRef.current,
        lastMove: lastMoveRef.current,
        result: resultRef.current,
      });
      return;
    }

    if (data.t === 'restart' && isHost) {
      session.restart();
      return;
    }

    if (data.t === 'move' && isHost) {
      const move = data.move;
      if (!move || !move.from || !move.to) return;
      if (resultRef.current) return;
      const accepted = acceptGuestMove(stateRef.current, move);
      if (accepted) commitMove(accepted);
      return;
    }

    if (data.t === 'state' && !isHost) {
      const remote = data.state;
      if (!remote || !Array.isArray(remote.board) || remote.board.length !== 8) return;
      if (!remote.board.every((row) => Array.isArray(row) && row.length === 8)) return;
      setHistory([remote]);
      setNotation(Array.isArray(data.notation) ? data.notation : []);
      setLastMove(data.lastMove ?? null);
      setSelected(null);
      setPromotion(null);
      if (data.result) {
        if (!resultRef.current) finishWith(data.result);
      } else {
        setResult(null);
        // The host started a new game while this screen still showed the old one.
        if (session.status === 'over') session.restart();
      }
    }
  }

  // Every move the referee makes is mirrored to the guest.
  useEffect(() => {
    if (!online || !isHost || room.status !== 'connected') return;
    room.send({ t: 'state', state, notation, lastMove, result });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, isHost, room.status, state, notation, lastMove, result]);

  // A fresh connection starts both boards empty; the guest asks for the snapshot.
  const wasConnected = useRef(false);
  useEffect(() => {
    const nowConnected = online && room.status === 'connected';
    if (nowConnected && !wasConnected.current) {
      reset();
      if (!isHost) room.send({ t: 'hello' });
    }
    wasConnected.current = nowConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, room.status, isHost]);

  const commitMove = useCallback(
    (move: Move) => {
      if (online && !isHost) {
        room.send({ t: 'move', move });
        setSelected(null);
        setPromotion(null);
        return;
      }
      const next = applyMove(state, move);
      setHistory((list) => [...list, next]);
      setNotation((list) => [...list, moveNotation(state, move, next)]);
      setLastMove(move);
      setSelected(null);
      setPromotion(null);
      const piece = state.board[move.from.r][move.from.c];
      if (state.board[move.to.r][move.to.c] || move.enPassant) sfx.hit();
      else if (piece?.type === 'k') sfx.click();
      else sfx.pick();
      const outcome = outcomeOf(next);
      if (outcome) finishWith(outcome);
    },
    [state, finishWith, online, isHost, room.send],
  );

  useEffect(() => {
    if (!vsAi || session.status !== 'playing' || result) return;
    if (state.turn !== 'b') return;
    setThinking(true);
    const timer = window.setTimeout(() => {
      const move = chooseAiMove(state, aiLevel);
      setThinking(false);
      if (!move) {
        finishWith(outcomeOf(state) ?? 'Partie beendet');
        return;
      }
      const next = applyMove(state, move);
      setHistory((list) => [...list, next]);
      setNotation((list) => [...list, moveNotation(state, move, next)]);
      setLastMove(move);
      if (state.board[move.to.r][move.to.c] || move.enPassant) sfx.hit();
      else sfx.pick();
      const outcome = outcomeOf(next);
      if (outcome) finishWith(outcome);
    }, thinkingDelayFor(state, aiLevel));
    return () => {
      window.clearTimeout(timer);
      setThinking(false);
    };
  }, [state, session.status, result, finishWith, aiLevel, vsAi]);

  function handleSquare(r: number, c: number) {
    if (session.status !== 'playing' || result || thinking || promotion) return;
    if (online && !connected) return;
    // Local play lets whoever is on the move pick their own pieces.
    const color = myColor ?? state.turn;
    if (state.turn !== color) return;
    const piece = state.board[r][c];
    if (selected) {
      const candidates = boardMoves.filter((move) => same(move.from, selected) && move.to.r === r && move.to.c === c);
      if (candidates.length) {
        const withPromotion = candidates.filter((move) => move.promotion);
        if (withPromotion.length) {
          setPromotion({ from: selected, to: { r, c } });
          return;
        }
        commitMove(candidates[0]);
        return;
      }
      /* Many players castle by clicking the rook after the king. */
      const castle = castlingMoveForRook(state, color, selected, { r, c });
      if (castle) {
        commitMove(castle);
        return;
      }
    }
    if (piece && piece.color === color) {
      setSelected({ r, c });
      sfx.click();
    } else {
      setSelected(null);
    }
  }

  function undo() {
    if (online || thinking || session.status !== 'playing') return;
    // Solo takes back the pair of moves, a shared board only the last one.
    const drop = vsAi ? 2 : 1;
    setHistory((list) => (list.length > drop ? list.slice(0, list.length - drop) : list));
    setNotation((list) => (list.length > drop ? list.slice(0, list.length - drop) : list));
    setLastMove(null);
    setSelected(null);
    setResult(null);
    setPromotion(null);
    sfx.click();
  }

  const turnLabel = result
    ? result
    : online
      ? !connected
        ? 'Noch nicht verbunden'
        : state.turn === seat
          ? inCheck(state, seat)
            ? 'Schach! Du bist am Zug.'
            : 'Du bist am Zug'
          : 'Gegner ist am Zug'
      : state.turn === 'w'
        ? inCheck(state, 'w')
          ? 'Schach! Weiß ist am Zug.'
          : vsAi
            ? 'Du bist am Zug (Weiß)'
            : 'Weiß am Zug'
        : thinking
          ? 'KI denkt…'
          : vsAi
            ? 'KI ist am Zug'
            : 'Schwarz am Zug';

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className={`gstatus ${state.turn === 'w' ? 'is-turn' : ''}`}>
            ⚪ {online ? (isHost ? 'Du (Weiß)' : 'Gegner') : vsAi ? 'Du' : 'Weiß'}
          </span>
          <span className={`gstatus ${state.turn === 'b' ? 'is-turn' : ''}`}>
            ⚫ {online ? (isHost ? 'Gegner' : 'Du (Schwarz)') : vsAi ? 'KI' : 'Schwarz'}
          </span>
          {inCheck(state, state.turn) && !result ? <span className="gstatus warn">Schach</span> : null}
        </>
      }
    >
      <div className="game-wrap chess-wrap">
        <div className="game-toolbar">
          <button
            type="button"
            className={`gbtn ${mode === 'local' ? 'is-active' : ''}`}
            onClick={() => {
              room.leave();
              setMode('local');
              reset();
            }}
          >
            👥 Lokal
          </button>
          <button
            type="button"
            className={`gbtn ${vsAi ? 'is-active' : ''}`}
            onClick={() => {
              room.leave();
              setMode('ai');
              reset();
            }}
          >
            🤖 Gegen KI
          </button>
          <button
            type="button"
            className={`gbtn ${online ? 'is-active' : ''}`}
            onClick={() => {
              setMode('online');
              reset();
            }}
          >
            🌐 Online
          </button>
          {!online ? (
            <button type="button" className="gbtn" onClick={undo} disabled={history.length <= 1}>
              ↶ Zug zurück
            </button>
          ) : null}
          <span className="gstatus">{turnLabel}</span>
          {vsAi ? (
            <div className="diff-row" role="group" aria-label="Schwierigkeit">
              {(Object.keys(LEVELS) as Level[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`gbtn diff-btn ${aiLevel === id ? 'is-active' : ''}`}
                  onClick={() => {
                    setLevel(id);
                    sfx.click();
                  }}
                  aria-pressed={aiLevel === id}
                >
                  {LEVELS[id].label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="chess-board" role="grid" aria-label="Schachbrett">
          {Array.from({ length: 8 }, (_, r) =>
            Array.from({ length: 8 }, (_, c) => {
              const piece = state.board[r][c];
              const isSelected = selected?.r === r && selected?.c === c;
              const isTarget = selected ? boardMoves.some((move) => same(move.from, selected) && move.to.r === r && move.to.c === c) : false;
              const isLast = lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c));
              const isChecked = checkedKing?.r === r && checkedKing?.c === c;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  role="gridcell"
                  className={[
                    'chess-square',
                    (r + c) % 2 === 0 ? 'is-light' : 'is-dark',
                    isSelected ? 'is-selected' : '',
                    isLast ? 'is-last' : '',
                    isChecked ? 'is-check' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => handleSquare(r, c)}
                  aria-label={`${'abcdefgh'[c]}${8 - r}`}
                >
                  {piece ? (
                    <span className={`chess-piece ${piece.color === 'w' ? 'is-white' : 'is-black'}`}>{GLYPH[piece.type]}</span>
                  ) : null}
                  {isTarget ? <span className={`chess-target ${piece ? 'is-capture' : ''}`} /> : null}
                  {c === 0 ? <span className="chess-coord rank">{8 - r}</span> : null}
                  {r === 7 ? <span className="chess-coord file">{'abcdefgh'[c]}</span> : null}
                </button>
              );
            }),
          )}
        </div>

        {online ? (
          <OnlinePanel
            room={room}
            connected={
              <>
                Verbunden · du spielst <b>{isHost ? 'Weiß' : 'Schwarz'}</b> · Raum <b>{room.code}</b>
              </>
            }
          />
        ) : null}

        {promotion ? (
          <div className="promotion-bar">
            <span>Umwandlung wählen:</span>
            {(['q', 'r', 'b', 'n'] as PieceType[]).map((type) => (
              <button
                key={type}
                type="button"
                className="promotion-btn"
                onClick={() => {
                  const move = boardMoves.find(
                    (candidate) =>
                      same(candidate.from, promotion.from) &&
                      candidate.to.r === promotion.to.r &&
                      candidate.to.c === promotion.to.c &&
                      candidate.promotion === type,
                  );
                  if (move) commitMove(move);
                }}
              >
                {GLYPH[type]}
              </button>
            ))}
          </div>
        ) : null}

        <div className="chess-meta">
          <div className="chess-material" aria-label="Geschlagene Figuren">
            <span className="material-side">
              ⚫
              {captured.black.length ? (
                <span className="material-pieces">
                  {captured.black.map((type, index) => (
                    <span key={`${type}-${index}`} className="chess-piece is-white material-piece">
                      {GLYPH[type]}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="muted tiny">noch nichts geschlagen</span>
              )}
            </span>
            <span className="material-side">
              ⚪
              {captured.white.length ? (
                <span className="material-pieces">
                  {captured.white.map((type, index) => (
                    <span key={`${type}-${index}`} className="chess-piece is-black material-piece">
                      {GLYPH[type]}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="muted tiny">noch nichts geschlagen</span>
              )}
            </span>
            <span className="material-balance">
              {captured.balance === 0 ? 'Material ausgeglichen' : captured.balance > 0 ? `+${captured.balance} für Weiß` : `+${-captured.balance} für Schwarz`}
            </span>
          </div>

          <div className="chess-moves" aria-label="Zugliste">
            <span className="chess-moves-title">Züge</span>
            {notation.length ? (
              <ol className="move-list">
                {notation.map((san, index) => (
                  <li key={`${san}-${index}`} className={index % 2 === 0 ? 'is-white' : 'is-black'}>
                    <span className="move-no">{Math.floor(index / 2) + 1}{index % 2 === 0 ? '.' : '…'}</span>
                    {san}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted tiny">Noch keine Züge – du beginnst mit Weiß.</p>
            )}
          </div>
        </div>

        <p className="game-hint">
          {online
            ? `Der Host spielt Weiß, der Gast Schwarz. Figur anklicken, Zielfeld anklicken – ${CASTLE_HINT} Alle Regeln inklusive En Passant und Umwandlung.`
            : mode === 'local'
              ? `Abwechselnd am selben Gerät: Figur anklicken, Zielfeld anklicken. ${CASTLE_HINT} Alle Regeln inklusive En Passant und Umwandlung.`
              : `Klicke eine weiße Figur und dann das Zielfeld. ${CASTLE_HINT} Alle Regeln inklusive En Passant und Umwandlung.`}
        </p>
      </div>
    </GameStage>
  );
}
