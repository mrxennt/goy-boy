import { useEffect, useRef, useState } from 'react';
import { GameStage } from '../components/GameStage';
import { sfx } from '../lib/sound';
import type { GameProps } from './types';

const POOL = 'ABCDEFGHIKLMNOPRSTUWZ';
const ROUND_SECONDS = 90;

function drawLetters(): string[] {
  const vowels = 'AEIOU';
  const letters: string[] = [];
  for (let i = 0; i < 2; i += 1) letters.push(vowels[Math.floor(Math.random() * vowels.length)]);
  while (letters.length < 7) {
    letters.push(POOL[Math.floor(Math.random() * POOL.length)]);
  }
  return letters.sort(() => Math.random() - 0.5);
}

export default function LetterHunt({ session, game }: GameProps) {
  const [letters, setLetters] = useState<string[]>(drawLetters);
  const [word, setWord] = useState('');
  const [found, setFound] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(ROUND_SECONDS);
  const timer = useRef<number | null>(null);
  const finishRef = useRef(session.finish);
  finishRef.current = session.finish;
  const foundRef = useRef(found);
  foundRef.current = found;

  const score = found.reduce((sum, entry) => sum + entry.length, 0);

  const stop = () => {
    if (timer.current) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => stop(), []);

  useEffect(() => {
    stop();
    setLetters(drawLetters());
    setWord('');
    setFound([]);
    setError(null);
    setLeft(ROUND_SECONDS);
    if (session.status !== 'playing') return;
    timer.current = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          stop();
          const words = foundRef.current;
          const total = words.reduce((sum, entry) => sum + entry.length, 0);
          finishRef.current(total, words.length ? `${words.length} Wörter · ${total} Buchstaben` : 'Keine Wörter gefunden.');
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return stop;
  }, [session.status, session.run]);

  const submit = () => {
    const clean = word.trim().toUpperCase();
    setError(null);
    if (clean.length < 3) {
      setError('Mindestens drei Buchstaben.');
      return;
    }
    if (found.includes(clean)) {
      setError('Das hast du schon.');
      return;
    }
    const available = [...letters];
    for (const letter of clean) {
      const index = available.indexOf(letter);
      if (index === -1) {
        setError(`„${letter}" ist nicht in deinem Vorrat.`);
        sfx.error();
        return;
      }
      available.splice(index, 1);
    }
    setFound((previous) => [...previous, clean]);
    setWord('');
    sfx.point();
  };

  return (
    <GameStage
      game={game}
      session={session}
      hud={
        <>
          <span className="gstatus">Buchstaben <b>{score}</b></span>
          <span className="gstatus">Wörter <b>{found.length}</b></span>
          <span className="gstatus warn">{left}s</span>
        </>
      }
    >
      <div className="ng-letters">
        <div className="ng-letter-tiles">
          {letters.map((letter, index) => (
            <span key={`${letter}-${index}`} className="ng-letter-tile">
              {letter}
            </span>
          ))}
        </div>

        <div className="ng-row">
          <input
            className="ng-input"
            value={word}
            maxLength={18}
            placeholder="Wort aus diesen Buchstaben …"
            onChange={(event) => setWord(event.target.value.replace(/[^a-zA-ZäöüÄÖÜß]/g, ''))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
            }}
          />
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!word.trim()}>
            Eintragen
          </button>
        </div>

        {error ? <p className="chat-error">{error}</p> : null}

        <div className="ng-word-list">
          {found.length ? (
            found.map((entry) => (
              <span key={entry} className="ng-word-chip">
                {entry} <b>+{entry.length}</b>
              </span>
            ))
          ) : (
            <p className="game-hint">Jeder Buchstabe nur einmal benutzen. Längere Wörter geben mehr Punkte.</p>
          )}
        </div>
      </div>
    </GameStage>
  );
}
