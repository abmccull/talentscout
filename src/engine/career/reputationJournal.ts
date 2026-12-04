import type { ReputationEntry, ReputationJournal, Scout } from "../core/types/career";
import type { GameState } from "../core/types";

type Cause = Omit<ReputationEntry, "before" | "after" | "delta">;
type CareerDate = { season: number; week: number };
const recentEntries = 160;
const precision = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export function openReputationJournal(scout: Scout, season: number, knownOpening: boolean): Scout {
  if (scout.reputationJournal) return scout;
  return {
    ...scout,
    reputationJournal: {
      entries: [],
      balance: scout.reputation,
      sequence: 0,
      seasons: [knownOpening ? { season, opening: scout.reputation } : { season }],
    },
  };
}

function append(journal: ReputationJournal, cause: Cause, after: number): ReputationJournal {
  const before = journal.balance;
  const entry = { ...cause, before, after, delta: precision(after - before) };
  return {
    ...journal,
    entries: [...journal.entries.slice(1 - recentEntries), entry],
    balance: after,
    sequence: journal.sequence + 1,
  };
}

/** Record an already-applied transition at the boundary of a career action or simulation phase. */
export function reconcileReputation(scout: Scout, date: CareerDate, label: string, prior: number): Scout {
  const balance = scout.reputationJournal?.balance ?? prior;
  if (balance === scout.reputation) return scout;
  const journal = scout.reputationJournal ?? openReputationJournal({ ...scout, reputation: prior }, date.season, false).reputationJournal!;
  const id = `standing:${date.season}:${date.week}:${journal.sequence + 1}`;
  return { ...scout, reputationJournal: append(journal, { ...date, id, label }, scout.reputation) };
}

export function careerDate(state: Pick<GameState, "currentSeason" | "currentWeek">): CareerDate {
  return { season: state.currentSeason, week: state.currentWeek };
}

/** Event producers own durable one-time settlement. Entries keep the displayed history bounded. */
export function recordReputationChange(scout: Scout, cause: Cause, delta: number): Scout {
  if (!Number.isFinite(delta) || delta === 0) return scout;
  const after = precision(Math.max(0, Math.min(100, scout.reputation + delta)));
  if (after === scout.reputation || scout.reputationJournal?.entries.some(entry => entry.id === cause.id)) return scout;
  const previous = reconcileReputation(scout, { season: cause.season, week: cause.week }, "Other career activity", scout.reputation);
  const journal = previous.reputationJournal ?? openReputationJournal(previous, cause.season, false).reputationJournal!;
  return { ...previous, reputation: after, reputationJournal: append(journal, cause, after) };
}

export function closeReputationSeason(scout: Scout, completedSeason: number, nextSeason: number): Scout {
  const journal = scout.reputationJournal ?? openReputationJournal(scout, completedSeason, false).reputationJournal!;
  if (journal.seasons.some(row => row.season === nextSeason) || nextSeason <= completedSeason) return scout;
  const completed = journal.seasons.find(row => row.season === completedSeason);
  return {
    ...scout,
    reputationJournal: {
      ...journal,
      seasons: [
        ...journal.seasons.filter(row => row.season !== completedSeason),
        { ...completed, season: completedSeason, closing: scout.reputation },
        { season: nextSeason, opening: scout.reputation },
      ],
    },
  };
}
