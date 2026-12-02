import { dailyGameFor, dateKey } from './daily';
import { hashString, makeRng, shuffled } from './rng';
import { awardQuestReward, getState } from './store';
import type { State } from './store';
import { sfx } from './sound';

/**
 * Three small goals per day, picked from a fixed pool with the date as seed:
 * everybody gets the same quests, and tomorrow's are different.
 */

export type QuestKind = 'plays' | 'bests' | 'casino' | 'coinsWon' | 'daily';

export type Quest = {
  /** Stable per kind + goal, so a claim survives a reload. */
  id: string;
  kind: QuestKind;
  goal: number;
  title: string;
  desc: string;
  icon: string;
  coins: number;
  xp: number;
};

type QuestTemplate = Omit<Quest, 'id'>;

const POOL: QuestTemplate[] = [
  { kind: 'plays', goal: 3, title: 'Aufwärmrunde', desc: 'Starte heute 3 Runden.', icon: '🎮', coins: 150, xp: 40 },
  { kind: 'plays', goal: 6, title: 'Spiellaune', desc: 'Starte heute 6 Runden.', icon: '🕹️', coins: 220, xp: 55 },
  { kind: 'plays', goal: 10, title: 'Dauerbetrieb', desc: 'Starte heute 10 Runden.', icon: '🔥', coins: 320, xp: 80 },
  { kind: 'bests', goal: 1, title: 'Neue Marke', desc: 'Stelle heute einen neuen Rekord auf.', icon: '🏆', coins: 250, xp: 60 },
  { kind: 'bests', goal: 3, title: 'Rekordserie', desc: 'Stelle heute 3 neue Rekorde auf.', icon: '📈', coins: 400, xp: 100 },
  { kind: 'casino', goal: 3, title: 'Kurzer Abstecher', desc: 'Spiele heute 3 Casino-Runden.', icon: '🎲', coins: 150, xp: 40 },
  { kind: 'casino', goal: 8, title: 'Am Tisch', desc: 'Spiele heute 8 Casino-Runden.', icon: '🃏', coins: 280, xp: 70 },
  { kind: 'coinsWon', goal: 500, title: 'Kleine Beute', desc: 'Gewinne heute 500 Coins im Casino.', icon: '🪙', coins: 250, xp: 60 },
  { kind: 'coinsWon', goal: 1500, title: 'Große Beute', desc: 'Gewinne heute 1.500 Coins im Casino.', icon: '💰', coins: 400, xp: 110 },
  { kind: 'daily', goal: 1, title: 'Tages-Challenge', desc: 'Spiele heute die Tages-Challenge.', icon: '📅', coins: 200, xp: 70 },
  { kind: 'daily', goal: 1, title: 'Serie halten', desc: 'Spiele heute die Tages-Challenge für deine Serie.', icon: '❄️', coins: 260, xp: 60 },
  { kind: 'plays', goal: 4, title: 'Vier gewinnt', desc: 'Starte heute 4 Runden.', icon: '4️⃣', coins: 180, xp: 45 },
];

/** The three quests of a day — same for everyone, different every day. */
export function questsFor(day = dateKey()): Quest[] {
  const rng = makeRng(hashString(`quests:${day}`));
  const pool = shuffled(rng, POOL);
  const picked: QuestTemplate[] = [];
  for (const quest of pool) {
    if (picked.length >= 3) break;
    if (picked.some((entry) => entry.kind === quest.kind)) continue;
    picked.push(quest);
  }
  for (const quest of pool) {
    if (picked.length >= 3) break;
    if (!picked.includes(quest)) picked.push(quest);
  }
  return picked.map((quest) => ({ ...quest, id: `${quest.kind}-${quest.goal}` }));
}

export function questProgress(state: State, quest: Quest): number {
  const today = dateKey();
  const stats = state.dailyStats[today];
  switch (quest.kind) {
    case 'plays':
      return stats?.plays ?? 0;
    case 'bests':
      return stats?.bests ?? 0;
    case 'casino':
      return stats?.casino ?? 0;
    case 'coinsWon':
      return stats?.coinsWon ?? 0;
    case 'daily': {
      const game = dailyGameFor(today);
      return state.daily.results[`${today}|${game.id}`] !== undefined ? 1 : 0;
    }
    default:
      return 0;
  }
}

export function isClaimed(state: State, questId: string, day = dateKey()): boolean {
  return state.quests.day === day && state.quests.claimed.includes(questId);
}

export function questDone(state: State, quest: Quest): boolean {
  return questProgress(state, quest) >= quest.goal;
}

/** Pays a finished quest once per day. Returns false when it is not claimable. */
export function claimQuest(id: string): boolean {
  const day = dateKey();
  const state = getState();
  const quest = questsFor(day).find((entry) => entry.id === id);
  if (!quest || isClaimed(state, id, day)) return false;
  if (!questDone(state, quest)) {
    sfx.play('error');
    return false;
  }
  return awardQuestReward(quest.id, quest.coins, quest.xp, quest.title, quest.icon);
}

/** Home strip summary: quests, progress and how many rewards still wait. */
export function questSummary(state: State, day = dateKey()): {
  quests: Quest[];
  done: number;
  claimable: number;
  claimed: number;
} {
  const quests = questsFor(day);
  const done = quests.filter((quest) => questDone(state, quest)).length;
  const claimed = quests.filter((quest) => isClaimed(state, quest.id, day)).length;
  const claimable = quests.filter((quest) => questDone(state, quest) && !isClaimed(state, quest.id, day)).length;
  return { quests, done, claimable, claimed };
}
