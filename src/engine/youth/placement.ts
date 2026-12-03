/**
 * Placement pipeline — the core loop for recommending unsigned youth to clubs.
 *
 * Design notes:
 *  - Pure functions: no side effects, no mutation.
 *  - All randomness flows through the RNG instance.
 *  - The placement system converts unsigned youth into signed players.
 */

import type { RNG } from "@/engine/rng";
import type {
  UnsignedYouth,
  GameState,
  PlacementReport,
  Club,
  Scout,
  ScoutReport,
  Observation,
  Player,
  ConvictionLevel,
  League,
} from "@/engine/core/types";
import { indexLatestPlayerReports } from "@/engine/reports/reportAccountability";
import { canPitchPlacementReport, countPlacementPositionCompetition, getPlacementReportAudience } from "./placementOffers";
import { normalizeCountryKey } from "@/lib/country";
import { getTransferFlowProbability } from "@/engine/world/transfers";
import { calculatePlayerWeeklyWage } from "@/engine/finance/wages";

// =============================================================================
// HELPERS
// =============================================================================

/**
 * Compute the average confidence across all attribute readings in an
 * observation set that are relevant to the given youth player.
 */
function averageConfidence(observations: Observation[], youthPlayerId: string): number {
  const readings = observations
    .filter((obs) => obs.playerId === youthPlayerId)
    .flatMap((obs) => obs.attributeReadings);

  if (readings.length === 0) return 0;

  const total = readings.reduce((sum, r) => sum + r.confidence, 0);
  return total / readings.length;
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Create a placement report from scout observations of an unsigned youth.
 *
 * Conviction level rules (in descending priority):
 *  - 6+ observations with avg confidence > 0.6  → "tablePound"
 *  - 4–5 observations with avg confidence > 0.5  → "strongRecommend"
 *  - 2–3 observations                             → "recommend"
 *  - 1 observation                                → "note"
 *
 * Quality score (0–100) is a weighted combination of:
 *  - Observation count  (40%): min(count / 6, 1) * 40
 *  - Average confidence (30%): avgConfidence * 30
 *  - Scout reputation   (15%): (scout.reputation / 100) * 15
 *  - Youth buzz level   (15%): (youth.buzzLevel / 100) * 15
 */
export function generatePlacementReport(
  _rng: RNG,
  youth: UnsignedYouth,
  targetClub: Club,
  observations: Observation[],
  scout: Scout,
  week: number,
  season: number,
): PlacementReport {
  const youthObservations = observations.filter((obs) => obs.playerId === youth.player.id);
  const count = youthObservations.length;
  const avgConfidence = averageConfidence(observations, youth.player.id);

  // Derive conviction level
  let conviction: ConvictionLevel;
  if (count >= 6 && avgConfidence > 0.6) {
    conviction = "tablePound";
  } else if (count >= 4 && avgConfidence > 0.5) {
    conviction = "strongRecommend";
  } else if (count >= 2) {
    conviction = "recommend";
  } else {
    conviction = "note";
  }

  // Quality score (0–100)
  const countFactor = Math.min(count / 6, 1) * 40;
  const confidenceFactor = avgConfidence * 30;
  const reputationFactor = (scout.reputation / 100) * 15;
  const buzzFactor = (youth.buzzLevel / 100) * 15;
  const qualityScore = Math.round(countFactor + confidenceFactor + reputationFactor + buzzFactor);

  // Generate a stable deterministic id from the constituent ids
  const id = `pr_${youth.id}_${targetClub.id}_${scout.id}_s${season}w${week}`;

  return {
    id,
    unsignedYouthId: youth.id,
    targetClubId: targetClub.id,
    scoutId: scout.id,
    conviction,
    clubResponse: "pending",
    qualityScore,
    week,
    season,
  };
}

/**
 * Roll the placement outcome and, on success, convert the unsigned youth to a
 * signed player at the target club.
 *
 * Placement type:
 *   age 14–15 → "academyIntake"
 *   age 16+   → "youthContract"
 *
 * Wage follows the destination club's ability/reputation market context.
 * Contract expiry: report.season + 3
 */
export function processPlacementOutcome(
  rng: RNG,
  report: PlacementReport,
  chance: number,
  youth: UnsignedYouth,
  club: Club,
): {
  success: boolean;
  placementType: "academyIntake" | "youthContract" | null;
  updatedYouth: UnsignedYouth;
  newPlayer?: Player;
} {
  const success = rng.chance(chance);

  if (!success) {
    return {
      success: false,
      placementType: null,
      updatedYouth: { ...youth, placed: false },
    };
  }

  // Determine placement type by age
  const placementType: "academyIntake" | "youthContract" =
    youth.player.age <= 15 ? "academyIntake" : "youthContract";

  // Build the signed player
  const newPlayer: Player = {
    ...youth.player,
    clubId: club.id,
    contractClubId: club.id,
    contractExpiry: report.season + 3,
    wage: Math.max(100, calculatePlayerWeeklyWage(youth.player.currentAbility, club.reputation)),
  };

  // Mark youth as placed
  const updatedYouth: UnsignedYouth = {
    ...youth,
    placed: true,
    placedClubId: club.id,
  };

  return {
    success: true,
    placementType,
    updatedYouth,
    newPlayer,
  };
}

/**
 * Return clubs that are reasonable targets for placing this youth.
 *
 * Filters:
 *  - youthAcademyRating >= 5
 *  - playerIds.length < 30 (squad not full)
 *
 * An eligible preferred audience from an authored report appears first. The
 * scout's own club (if any) is otherwise prioritized regardless of academy
 * rating. Remaining results are ordered by route credibility and academy
 * quality, then capped at 10 for presentation.
 */
export function getEligibleClubsForPlacement(
  youth: UnsignedYouth,
  clubs: Club[],
  scout: Scout,
  leagues: Record<string, League> = {},
  options: { preferredClubId?: string; limit?: number } = {},
): Club[] {
  const youthCountry = normalizeCountryKey(youth.country);
  const clubCountry = (club: Club) => normalizeCountryKey(leagues[club.leagueId]?.country);
  const routeScore = (club: Club) => {
    const destinationCountry = clubCountry(club);
    if (!youthCountry || !destinationCountry) return 0.5;
    return getTransferFlowProbability(youthCountry, destinationCountry);
  };
  const isForeign = (club: Club) => {
    const destinationCountry = clubCountry(club);
    return !!youthCountry && !!destinationCountry && youthCountry !== destinationCountry;
  };
  const eligible = clubs.filter((club) => {
    if (
      club.youthAcademyRating < 5 ||
      club.playerIds.length + (club.academyPlayerIds?.length ?? 0) >= 40
    ) {
      return false;
    }
    if (isForeign(club)) {
      if (youth.player.age < 16) return false;
      if (routeScore(club) < 0.06) return false;
    }
    return true;
  });

  return [...eligible]
    .sort((a, b) => {
      // A filed report may already have a real intended audience (most notably
      // a club-issued academy brief). Keep that eligible club inside the
      // bounded shortlist even when stronger academies would otherwise push it
      // below the presentation cap. Preference never bypasses the eligibility
      // checks above.
      if (a.id === options.preferredClubId && b.id !== options.preferredClubId) return -1;
      if (b.id === options.preferredClubId && a.id !== options.preferredClubId) return 1;
      if (a.id === scout.currentClubId) return -1;
      if (b.id === scout.currentClubId) return 1;
      return (
        Number(isForeign(a)) - Number(isForeign(b)) ||
        routeScore(b) - routeScore(a) ||
        b.youthAcademyRating - a.youthAcademyRating
      );
    })
    .slice(0, options.limit ?? 10);
}

/** Preserve the current judgment for each recipient. A newer pass supersedes earlier recommendations in that scope. */
export function getPlacementSourceReport(state: GameState, youth: UnsignedYouth, clubId?: string): ScoutReport | undefined {
  const authored = Object.values(state.reports).filter(report => report.playerId === youth.player.id
    && (!clubId || canPitchPlacementReport(state, report, clubId)));
  return indexLatestPlayerReports(authored, state.scout.id).get(youth.player.id);
}

export function getPlacementPitchOptions(state: GameState, targetId: string) {
  const youth = state.unsignedYouth[targetId]
    ?? Object.values(state.unsignedYouth).find(entry => entry.player.id === targetId);
  if (!youth || youth.placed || youth.retired) return undefined;
  const reports = Object.values(state.reports).filter(report => report.playerId === youth.player.id && report.scoutId === state.scout.id);
  const report = indexLatestPlayerReports(reports, state.scout.id).get(youth.player.id);
  if (!report) return undefined;
  const general: ScoutReport[] = [];
  const named = new Map<string, ScoutReport[]>();
  for (const authored of reports) {
    const audience = getPlacementReportAudience(state, authored);
    if (audience.restriction) continue;
    if (!audience.targetClubId) general.push(authored);
    else {
      const list = named.get(audience.targetClubId) ?? [];
      list.push(authored);
      named.set(audience.targetClubId, list);
    }
  }
  const latest = (versions: ScoutReport[]) => indexLatestPlayerReports(versions, state.scout.id).get(youth.player.id);
  const generalSource = latest(general);
  const busy = new Set<string>();
  const previouslyPitched = new Map<string, Set<string>>();
  for (const proposal of Object.values(state.placementReports ?? {})) {
    if (proposal.unsignedYouthId !== youth.id) continue;
    if (proposal.clubResponse === "pending") busy.add(proposal.targetClubId);
    if (!proposal.reportId) continue;
    const previous = previouslyPitched.get(proposal.targetClubId) ?? new Set<string>();
    previous.add(proposal.reportId);
    previouslyPitched.set(proposal.targetClubId, previous);
  }
  const sources: Record<string, ScoutReport> = {};
  for (const club of Object.values(state.clubs)) {
    if (busy.has(club.id)) continue;
    const scoped = named.get(club.id);
    const source = scoped ? latest([...general, ...scoped]) : generalSource;
    if (!source || source.recommendedAction === "pass" || previouslyPitched.get(club.id)?.has(source.id)) continue;
    sources[club.id] = source;
  }
  const ranked = getEligibleClubsForPlacement(youth, Object.keys(sources).map(id => state.clubs[id]), state.scout, state.leagues,
    { limit: Number.POSITIVE_INFINITY });
  const clubs = ranked.slice(0, 10);
  if (ranked.length > clubs.length) {
    // Give the strongest less-crowded route a place beside the highest-rated academies.
    let fewest = countPlacementPositionCompetition(state, ranked[0], youth.player.position);
    let pathwayClub = ranked[0];
    for (const club of ranked.slice(1)) {
      const count = countPlacementPositionCompetition(state, club, youth.player.position);
      if (count < fewest) { fewest = count; pathwayClub = club; }
    }
    if (!clubs.includes(pathwayClub)) clubs[clubs.length - 1] = pathwayClub;
    // Keep every expressly named eligible audience visible, including a busy league's smaller employer.
    const mandate = state.finances?.goalkeeperMandate;
    const trialClub = mandate?.advice?.alternative?.prospect.playerId === youth.player.id && mandate.vacancy !== "filled"
      && mandate.season === state.currentSeason && state.currentWeek <= mandate.closingWeek ? mandate.clubId : undefined;
    for (const club of ranked) if ((named.has(club.id) || club.id === trialClub) && !clubs.includes(club)) clubs.push(club);
  }
  if (!clubs.length && report.recommendedAction === "pass") return undefined;
  const reportByClubId = Object.fromEntries(clubs.map(club => [club.id, sources[club.id]]));
  return { youth, clubs, report, reportByClubId };
}
