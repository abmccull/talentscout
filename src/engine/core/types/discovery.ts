import type { Position } from "./player";
import type { GameDate } from "./player";

/** Public match and original scouting sources behind a single player's career find. */
export interface VerifiedScoutFind {
  scoutId: string;
  playerId: string;
  playerName: string;
  clubId: string;
  clubName: string;
  registrationId: string;
  sourceId: string;
  country?: string;
  employeeId?: string;
  employeeName?: string;
  /** Exact live observation named in the original introduction or report, when used as the discovery source. */
  observationId?: string;
  firstAppearance: GameDate & { fixtureId: string };
  /** Compact replay guard and running form for the active award season. */
  seasonForm: {
    season: number;
    appearances: number;
    minutes: number;
    ratingTotal: number;
    lastWeek: number;
    lastFixtureIds: string[];
  };
  /** Latest qualifying spell this season; the award itself is recorded in finances. */
  awardEvidence?: GameDate & { fixtureId: string; appearances: number; minutes: number; averageRating: number };
}

export function validVerifiedScoutFinds(value: unknown, scoutId?: string): value is Record<string, VerifiedScoutFind> {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const text = (v: unknown) => typeof v === "string" && !!v.trim();
  const positive = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;
  const date = (v: unknown): v is GameDate => object(v) && positive(v.week) && Number(v.week) < 1000 && positive(v.season);
  if (!object(value)) return false;
  return Object.entries(value).every(([id, r]) => {
    if (
      !object(r) ||
      r.playerId !== id ||
      ![r.playerId, r.scoutId, r.playerName, r.clubId, r.clubName, r.registrationId, r.sourceId].every(text) ||
      (scoutId !== undefined && r.scoutId !== scoutId) ||
      ![r.country, r.employeeId, r.employeeName, r.observationId].every((v) => v === undefined || text(v))
    )
      return false;
    const first = r.firstAppearance,
      form = r.seasonForm,
      award = r.awardEvidence;
    if (
      !object(first) ||
      !date(first) ||
      !text(first.fixtureId) ||
      !object(form) ||
      !date({ season: form.season, week: form.lastWeek }) ||
      Number(form.season) * 1000 + Number(form.lastWeek) < first.season * 1000 + first.week ||
      !positive(form.appearances) ||
      !positive(form.minutes) ||
      Number(form.minutes) > 90 * Number(form.appearances) ||
      typeof form.ratingTotal !== "number" ||
      !Number.isFinite(form.ratingTotal) ||
      form.ratingTotal < Number(form.appearances) ||
      form.ratingTotal > 10 * Number(form.appearances) ||
      !Array.isArray(form.lastFixtureIds) ||
      !form.lastFixtureIds.length ||
      form.lastFixtureIds.length > Number(form.appearances) ||
      !form.lastFixtureIds.every(text) ||
      new Set(form.lastFixtureIds).size !== form.lastFixtureIds.length
    )
      return false;
    if (award === undefined) return true;
    if (!object(award) || !date(award) || !text(award.fixtureId) || award.season !== form.season ||
      award.week > Number(form.lastWeek) || (award.season === first.season && award.week < first.week) ||
      (award.week === form.lastWeek && !form.lastFixtureIds.includes(award.fixtureId)) ||
      !positive(award.appearances) || !positive(award.minutes) || Number(award.appearances) < 5 ||
      Number(award.minutes) < 450 || Number(award.minutes) > 90 * Number(award.appearances) ||
      typeof award.averageRating !== "number" || !Number.isFinite(award.averageRating) ||
      award.averageRating < 7.2 || award.averageRating > 10) return false;
    const laterGames = Number(form.appearances) - Number(award.appearances);
    const laterMinutes = Number(form.minutes) - Number(award.minutes);
    const laterRatings = form.ratingTotal - award.averageRating * Number(award.appearances);
    return laterGames >= 0 && (award.week === form.lastWeek || laterGames > 0) &&
      laterMinutes >= laterGames && laterMinutes <= 90 * laterGames &&
      laterRatings >= laterGames - 0.0001 && laterRatings <= 10 * laterGames + 0.0001;
  });
}

/**
 * Tracks a player discovered by the scout across seasons.
 */
export interface DiscoveryRecord {
  /** Owner of this first sighting. Earlier saves scoped this record to the career. */
  scoutId?: string;
  /** Country of the original sighting, retained when the player changes clubs. */
  discoveryCountry?: string;
  /** Exact tournament at the player's first discovery, when one was attended. */
  tournamentId?: string;
  playerId: string;
  discoveredWeek: number;
  discoveredSeason: number;
  initialCA: number;
  initialPA?: number;
  careerSnapshots: CareerSnapshot[];
  wasWonderkid: boolean;
  predictionAccuracy?: number;
  placementClubId?: string;
  placementType?: "academyIntake" | "youthContract";
  placementWeek?: number;
  placementSeason?: number;
  careerOutcome?: "starPlayer" | "squadPlayer" | "released" | "retired";
}

export interface CareerSnapshot {
  season: number;
  clubId: string;
  currentAbility: number;
  position: Position;
  age: number;
}

export interface LeaderboardEntry {
  id: string;
  scoutName: string;
  score: number;
  season: number;
  reputation: number;
  totalDiscoveries: number;
  predictionAccuracy: number;
  submittedAt: number;
}
