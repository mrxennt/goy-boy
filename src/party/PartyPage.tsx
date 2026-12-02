import { useEffect, useMemo, useRef, useState } from 'react';
import { sfx } from '../lib/sound';
import './party.css';

type Term = { word: string; forbidden: string[] };
type Phase = 'setup' | 'handover' | 'round' | 'summary' | 'done';
type Mode = 'tabu' | 'teams';

const ROUND_SECONDS = 60;
const ROUNDS_PER_TEAM = 3;
const TEAMS = 2;

/** Class-friendly terms: the word on the card, three words that are not allowed. */
const TERMS: Term[] = [
  { word: 'Kreide', forbidden: ['Tafel', 'Lehrer', 'weiß'] },
  { word: 'Pausenhof', forbidden: ['Schule', 'Pause', 'spielen'] },
  { word: 'Schulranzen', forbidden: ['Rucksack', 'Bücher', 'tragen'] },
  { word: 'Hausaufgaben', forbidden: ['Schule', 'zuhause', 'lernen'] },
  { word: 'Tafel', forbidden: ['Kreide', 'grün', 'schreiben'] },
  { word: 'Schwamm', forbidden: ['Tafel', 'nass', 'putzen'] },
  { word: 'Zensur', forbidden: ['Note', 'Lehrer', 'Zeugnis'] },
  { word: 'Klassenfahrt', forbidden: ['Bus', 'Jugendherberge', 'Ausflug'] },
  { word: 'Stundenplan', forbidden: ['Fächer', 'Montag', 'Zeit'] },
  { word: 'Pausenbrot', forbidden: ['essen', 'Brot', 'Pause'] },
  { word: 'Federmappe', forbidden: ['Stift', 'Schule', 'Reißverschluss'] },
  { word: 'Radiergummi', forbidden: ['Bleistift', 'Fehler', 'wegradieren'] },
  { word: 'Spitzer', forbidden: ['Bleistift', 'Holz', 'drehen'] },
  { word: 'Lineal', forbidden: ['messen', 'gerade', 'Zentimeter'] },
  { word: 'Winkelmesser', forbidden: ['Grad', 'Geometrie', 'Halbkreis'] },
  { word: 'Zirkel', forbidden: ['Kreis', 'Mathe', 'Stachel'] },
  { word: 'Taschenrechner', forbidden: ['Mathe', 'Zahlen', 'tippen'] },
  { word: 'Heft', forbidden: ['Seiten', 'schreiben', 'Schule'] },
  { word: 'Atlas', forbidden: ['Karte', 'Länder', 'Geografie'] },
  { word: 'Lexikon', forbidden: ['nachschlagen', 'Wissen', 'Buch'] },
  { word: 'Bücherei', forbidden: ['Bücher', 'leise', 'ausleihen'] },
  { word: 'Sportplatz', forbidden: ['rennen', 'Fußball', 'Rasen'] },
  { word: 'Turnhalle', forbidden: ['Sport', 'Bälle', 'umziehen'] },
  { word: 'Basketball', forbidden: ['Korb', 'werfen', 'orange'] },
  { word: 'Fußball', forbidden: ['Tor', 'Elfmeter', 'Rasen'] },
  { word: 'Volleyball', forbidden: ['Netz', 'werfen', 'Mannschaft'] },
  { word: 'Staffellauf', forbidden: ['Stab', 'rennen', 'Team'] },
  { word: 'Seilspringen', forbidden: ['Seil', 'springen', 'zählen'] },
  { word: 'Liegestütze', forbidden: ['Sport', 'Boden', 'Arme'] },
  { word: 'Klimmzug', forbidden: ['Stange', 'Arme', 'hoch'] },
  { word: 'Bundesjugendspiele', forbidden: ['Sport', 'Urkunde', 'Schule'] },
  { word: 'Zeugnis', forbidden: ['Noten', 'Papier', 'Eltern'] },
  { word: 'Elternabend', forbidden: ['Eltern', 'Lehrer', 'Abend'] },
  { word: 'Sekretariat', forbidden: ['Büro', 'Schule', 'Anmeldung'] },
  { word: 'Rektor', forbidden: ['Chef', 'Schule', 'Büro'] },
  { word: 'Hausmeister', forbidden: ['Schlüssel', 'reparieren', 'Schule'] },
  { word: 'Vertretung', forbidden: ['Lehrer', 'krank', 'Stundenplan'] },
  { word: 'Nachsitzen', forbidden: ['Strafe', 'Schule', 'nachmittags'] },
  { word: 'Klausur', forbidden: ['Test', 'schreiben', 'Punkte'] },
  { word: 'Vokabeln', forbidden: ['Englisch', 'lernen', 'Wörter'] },
  { word: 'Diktat', forbidden: ['schreiben', 'Fehler', 'Lehrer'] },
  { word: 'Referat', forbidden: ['vortragen', 'Plakat', 'Klasse'] },
  { word: 'Gruppenarbeit', forbidden: ['Team', 'Tisch', 'Aufgabe'] },
  { word: 'Projektwoche', forbidden: ['Schule', 'Projekt', 'Woche'] },
  { word: 'Wandertag', forbidden: ['laufen', 'Ausflug', 'Klasse'] },
  { word: 'Sommerferien', forbidden: ['frei', 'Sonne', 'Wochen'] },
  { word: 'Winterferien', forbidden: ['Schnee', 'frei', 'kalt'] },
  { word: 'Wochenende', forbidden: ['Samstag', 'frei', 'Sonntag'] },
  { word: 'Wecker', forbidden: ['klingeln', 'früh', 'aufstehen'] },
  { word: 'Schulbus', forbidden: ['fahren', 'Haltestelle', 'gelb'] },
  { word: 'Fahrrad', forbidden: ['Räder', 'klingeln', 'treten'] },
  { word: 'Roller', forbidden: ['fahren', 'Straße', 'Trittbrett'] },
  { word: 'Brotdose', forbidden: ['Essen', 'Deckel', 'Tasche'] },
  { word: 'Trinkflasche', forbidden: ['Wasser', 'Durst', 'Deckel'] },
  { word: 'Turnbeutel', forbidden: ['Sport', 'Schuhe', 'Tasche'] },
  { word: 'Sportschuhe', forbidden: ['Turnhalle', 'Sohlen', 'anziehen'] },
  { word: 'Spind', forbidden: ['Schloss', 'Fach', 'Schule'] },
  { word: 'Klassenzimmer', forbidden: ['Tische', 'Stühle', 'Tafel'] },
  { word: 'Fenster', forbidden: ['Glas', 'öffnen', 'draußen'] },
  { word: 'Jalousie', forbidden: ['Fenster', 'Sonne', 'Rollo'] },
  { word: 'Lehrerpult', forbidden: ['vorne', 'Lehrer', 'Tisch'] },
  { word: 'Papierkorb', forbidden: ['Müll', 'werfen', 'Boden'] },
  { word: 'Klingel', forbidden: ['Pause', 'Ton', 'Schule'] },
  { word: 'Schulglocke', forbidden: ['läuten', 'Pause', 'Turm'] },
  { word: 'Notenheft', forbidden: ['Musik', 'singen', 'Lieder'] },
  { word: 'Chor', forbidden: ['singen', 'Stimmen', 'Musik'] },
  { word: 'Theater', forbidden: ['Bühne', 'Rollen', 'Aufführung'] },
  { word: 'Kunstunterricht', forbidden: ['malen', 'Farben', 'Pinsel'] },
  { word: 'Wasserfarben', forbidden: ['malen', 'Pinsel', 'bunt'] },
  { word: 'Tonpapier', forbidden: ['basteln', 'bunt', 'schneiden'] },
  { word: 'Schere', forbidden: ['schneiden', 'Papier', 'Griffe'] },
  { word: 'Kleber', forbidden: ['kleben', 'Flasche', 'Papier'] },
  { word: 'Knete', forbidden: ['formen', 'bunt', 'weich'] },
  { word: 'Malkasten', forbidden: ['Farben', 'Pinsel', 'Kunst'] },
  { word: 'Schulhof', forbidden: ['Pause', 'draußen', 'spielen'] },
  { word: 'Doppelstunde', forbidden: ['Unterricht', 'lang', 'zweimal'] },
  { word: 'Nachhilfe', forbidden: ['lernen', 'bezahlen', 'Lehrer'] },
  { word: 'Abitur', forbidden: ['Abschluss', 'Prüfung', 'Gymnasium'] },
  { word: 'Ausbildung', forbidden: ['Beruf', 'lernen', 'Betrieb'] },
  { word: 'Praktikum', forbidden: ['Betrieb', 'Erfahrung', 'Wochen'] },
];

function shuffle<T>(items: T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = list[i];
    const b = list[j];
    list[i] = b;
    list[j] = a;
  }
  return list;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function PartyPage() {
  const [mode, setMode] = useState<Mode>('tabu');

  return (
    <div className="page party-page">
      <header className="page-head">
        <span className="eyebrow">Party &amp; Pause</span>
        <h1>Klassen-Party</h1>
        <p className="page-sub">
          Zwei Spiele für den Beamer oder ein Gerät in der Runde: erst das Wort-Ratespiel für zwei Teams, darunter
          der Team-Mischer für alles, was als Nächstes ansteht. Ohne Anmeldung, ohne Punkte für die Rangliste.
        </p>
      </header>

      <div className="party-tabs" role="tablist" aria-label="Party-Spiel wählen">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'tabu'}
          className={`party-tab ${mode === 'tabu' ? 'is-active' : ''}`}
          onClick={() => {
            sfx.click();
            setMode('tabu');
          }}
        >
          🗣️ Tabu
          <small>60 Sekunden, zwei Teams</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'teams'}
          className={`party-tab ${mode === 'teams' ? 'is-active' : ''}`}
          onClick={() => {
            sfx.click();
            setMode('teams');
          }}
        >
          🎲 Teams mischen
          <small>Namen rein, Gruppen raus</small>
        </button>
      </div>

      {mode === 'tabu' ? <TabuGame /> : <TeamMixer />}
    </div>
  );
}

function TabuGame() {
  const [teamNames, setTeamNames] = useState<[string, string]>(['Team Blau', 'Team Pink']);
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [phase, setPhase] = useState<Phase>('setup');
  const [roundIndex, setRoundIndex] = useState(0);
  const [deck, setDeck] = useState<Term[]>(() => shuffle(TERMS));
  const [cursor, setCursor] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [running, setRunning] = useState(false);
  const [roundHits, setRoundHits] = useState(0);
  const [roundSkips, setRoundSkips] = useState(0);

  const team = roundIndex % TEAMS;
  const roundNumber = Math.floor(roundIndex / TEAMS) + 1;
  const totalRounds = ROUNDS_PER_TEAM * TEAMS;
  const term = deck[cursor % deck.length];

  useEffect(() => {
    if (phase !== 'round' || !running) return;
    const timer = window.setInterval(() => {
      setTimeLeft((value) => (value > 0 ? value - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, running]);

  useEffect(() => {
    if (phase !== 'round' || timeLeft > 0) return;
    setRunning(false);
    setPhase('summary');
    sfx.win();
  }, [phase, timeLeft]);

  const setTeamName = (index: 0 | 1, value: string) => {
    setTeamNames(([a, b]) => (index === 0 ? [value, b] : [a, value]));
  };

  const beginMatch = () => {
    sfx.pick();
    setScores([0, 0]);
    setRoundIndex(0);
    setDeck(shuffle(TERMS));
    setCursor(0);
    setTimeLeft(ROUND_SECONDS);
    setRoundHits(0);
    setRoundSkips(0);
    setRunning(false);
    setPhase('handover');
  };

  const startRound = () => {
    sfx.pick();
    setTimeLeft(ROUND_SECONDS);
    setRoundHits(0);
    setRoundSkips(0);
    setRunning(true);
    setPhase('round');
  };

  const advanceTerm = () => {
    if (cursor + 1 >= deck.length) {
      setDeck(shuffle(TERMS));
      setCursor(0);
      return;
    }
    setCursor((value) => value + 1);
  };

  const markCorrect = () => {
    setScores(([a, b]) => (team === 0 ? [a + 1, b] : [a, b + 1]));
    setRoundHits((value) => value + 1);
    advanceTerm();
    sfx.point();
  };

  const markSkip = () => {
    setRoundSkips((value) => value + 1);
    advanceTerm();
    sfx.click();
  };

  const continueAfterSummary = () => {
    sfx.click();
    if (roundIndex + 1 >= totalRounds) {
      setPhase('done');
      return;
    }
    setRoundIndex((value) => value + 1);
    setPhase('handover');
  };

  const resetAll = () => {
    sfx.click();
    setScores([0, 0]);
    setRoundIndex(0);
    setPhase('setup');
  };

  return (
    <section className="tabu" aria-label="Tabu-Wortspiel">
      <div className="tabu-scoreboard">
        {[0, 1].map((index) => (
          <div
            key={index}
            className={`tabu-team team-${index} ${phase !== 'setup' && phase !== 'done' && team === index ? 'is-active' : ''}`}
          >
            {phase === 'setup' ? (
              <input
                className="tabu-team-input"
                value={teamNames[index]}
                maxLength={18}
                aria-label={`Name von Team ${index + 1}`}
                onChange={(event) => setTeamName(index as 0 | 1, event.target.value)}
              />
            ) : (
              <b>{teamNames[index] || `Team ${index + 1}`}</b>
            )}
            <span className="tabu-team-score">{scores[index]}</span>
            <small className="muted tiny">Punkte</small>
          </div>
        ))}
      </div>

      {phase === 'setup' ? (
        <div className="party-panel tabu-intro">
          <h2>So läuft’s</h2>
          <ol className="tabu-rules">
            <li>Zwei Teams, je 3 Runden à 60 Sekunden.</li>
            <li>Eine Person beschreibt den Begriff, ohne die drei verbotenen Wörter zu sagen.</li>
            <li>„Richtig“ gibt einen Punkt, „Skip“ kostet nichts – zählt aber auch nicht.</li>
            <li>Nach jeder Runde wird das Gerät weitergegeben, dann ist das andere Team dran.</li>
          </ol>
          <button type="button" className="btn btn-primary btn-lg" onClick={beginMatch}>
            ▶ Spiel starten
          </button>
        </div>
      ) : null}

      {phase === 'handover' ? (
        <div className="party-panel tabu-handover">
          <span className="eyebrow">Runde {roundNumber} von {ROUNDS_PER_TEAM}</span>
          <h2>{teamNames[team] || `Team ${team + 1}`} ist dran</h2>
          <p className="muted small">
            Gerät weitergeben. Erst wenn alle bereit sind, die Runde starten – der Timer läuft sofort los.
          </p>
          <button type="button" className="btn btn-primary btn-lg" onClick={startRound}>
            ⏱️ 60 Sekunden starten
          </button>
        </div>
      ) : null}

      {phase === 'round' && term ? (
        <div className="tabu-stage">
          <div className="tabu-round-head">
            <span className={`tabu-timer ${timeLeft <= 10 ? 'is-low' : ''}`} aria-live="polite">
              {pad(Math.floor(timeLeft / 60))}:{pad(timeLeft % 60)}
            </span>
            <div className="tabu-round-meta">
              <b>{teamNames[team] || `Team ${team + 1}`}</b>
              <small className="muted tiny">
                Runde {roundNumber} · {roundHits} richtig · {roundSkips} geskippt
              </small>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                sfx.click();
                setRunning((value) => !value);
              }}
            >
              {running ? '⏸ Pause' : '▶ Weiter'}
            </button>
          </div>

          <div className="tabu-card">
            <span className="tabu-word">{term.word}</span>
            <div className="tabu-forbidden">
              <span className="muted tiny">Verboten</span>
              {term.forbidden.map((word) => (
                <span key={word} className="tabu-forbidden-word">
                  {word}
                </span>
              ))}
            </div>
          </div>

          <div className="tabu-actions">
            <button type="button" className="btn btn-ghost tabu-skip" onClick={markSkip} disabled={!running}>
              ⏭️ Skip
            </button>
            <button type="button" className="btn btn-primary tabu-hit" onClick={markCorrect} disabled={!running}>
              ✅ Richtig
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'summary' ? (
        <div className="party-panel tabu-handover">
          <span className="eyebrow">Zeit um</span>
          <h2>{teamNames[team] || `Team ${team + 1}`}: {roundHits} Punkte</h2>
          <p className="muted small">
            {roundSkips} {roundSkips === 1 ? 'Begriff' : 'Begriffe'} geskippt. Stand:{' '}
            {teamNames[0] || 'Team 1'} {scores[0]} : {scores[1]} {teamNames[1] || 'Team 2'}.
          </p>
          <button type="button" className="btn btn-primary btn-lg" onClick={continueAfterSummary}>
            {roundIndex + 1 >= totalRounds ? 'Ergebnis ansehen' : 'Nächstes Team'}
          </button>
        </div>
      ) : null}

      {phase === 'done' ? (
        <div className="party-panel tabu-handover">
          <span className="eyebrow">Endstand</span>
          <h2>
            {scores[0] === scores[1]
              ? 'Unentschieden!'
              : `${scores[0] > scores[1] ? teamNames[0] || 'Team 1' : teamNames[1] || 'Team 2'} gewinnt!`}
          </h2>
          <p className="tabu-final">
            <span className={scores[0] >= scores[1] ? 'is-winner' : ''}>
              {teamNames[0] || 'Team 1'} · {scores[0]}
            </span>
            <span className={scores[1] >= scores[0] ? 'is-winner' : ''}>
              {teamNames[1] || 'Team 2'} · {scores[1]}
            </span>
          </p>
          <div className="tabu-final-actions">
            <button type="button" className="btn btn-primary" onClick={beginMatch}>
              ↻ Nochmal
            </button>
            <button type="button" className="btn btn-outline" onClick={resetAll}>
              Namen ändern
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function TeamMixer() {
  const [raw, setRaw] = useState('');
  const [count, setCount] = useState(2);
  const [teams, setTeams] = useState<string[][]>([]);
  const [copied, setCopied] = useState<number | 'all' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  const names = useMemo(
    () =>
      raw
        .split(/[\n,;]+/)
        .map((name) => name.trim())
        .filter(Boolean),
    [raw],
  );

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const flashCopied = (value: number | 'all') => {
    setCopied(value);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
  };

  const mix = () => {
    if (names.length < count) {
      setError(`Du brauchst mindestens ${count} Namen für ${count} Teams.`);
      return;
    }
    setError(null);
    const shuffled = shuffle(names);
    const next: string[][] = Array.from({ length: count }, () => []);
    shuffled.forEach((name, index) => next[index % count].push(name));
    setTeams(next);
    sfx.pick();
  };

  const copy = async (target: number | 'all') => {
    const text =
      target === 'all'
        ? teams.map((members, index) => `Team ${index + 1}: ${members.join(', ')}`).join('\n')
        : teams[target].join(', ');
    try {
      await navigator.clipboard.writeText(text);
      flashCopied(target);
    } catch {
      setError('Kopieren hat nicht geklappt – markiere den Text und kopiere ihn von Hand.');
    }
  };

  return (
    <section className="party-panel mixer" aria-label="Teams mischen">
      <div className="mixer-form">
        <label className="mixer-label" htmlFor="party-names">
          Namen
          <small className="muted tiny">Ein Name pro Zeile – oder mit Komma getrennt.</small>
        </label>
        <textarea
          id="party-names"
          className="mixer-input"
          value={raw}
          rows={7}
          placeholder={'Anna\nBen\nClara\nDavid\nEmil\nFrida'}
          onChange={(event) => setRaw(event.target.value)}
        />

        <div className="mixer-row">
          <span className="mixer-label">
            Teams
            <small className="muted tiny">2 bis 6 Gruppen</small>
          </span>
          <div className="mixer-count" role="group" aria-label="Anzahl Teams">
            {[2, 3, 4, 5, 6].map((value) => (
              <button
                key={value}
                type="button"
                className={`mixer-count-btn ${count === value ? 'is-active' : ''}`}
                aria-pressed={count === value}
                onClick={() => {
                  sfx.click();
                  setCount(value);
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <div className="mixer-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={mix}>
            🎲 Teams mischen
          </button>
          {teams.length ? (
            <button type="button" className="btn btn-outline" onClick={() => void copy('all')}>
              {copied === 'all' ? '✓ Kopiert' : 'Alle kopieren'}
            </button>
          ) : null}
        </div>
        {error ? <p className="mixer-error">{error}</p> : null}
        <p className="muted tiny">
          {names.length} {names.length === 1 ? 'Name' : 'Namen'} erkannt. Gemischt wird zufällig – bei
          ungerader Anzahl hat ein Team eine Person mehr.
        </p>
      </div>

      {teams.length ? (
        <div className="mixer-teams">
          {teams.map((members, index) => (
            <article key={index} className={`mixer-team team-${index % 2}`}>
              <header>
                <h3>Team {index + 1}</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void copy(index)}
                >
                  {copied === index ? '✓' : 'Kopieren'}
                </button>
              </header>
              <ul>
                {members.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      ) : (
        <div className="mixer-empty">
          <span aria-hidden>🎲</span>
          <b>Noch keine Teams</b>
          <p className="muted small">Namen eintragen, Anzahl wählen, mischen – fertig.</p>
        </div>
      )}
    </section>
  );
}
