import type { RNG } from "@/engine/rng";
import type { PlayerAttribute } from "@/engine/core/types";
import type { DataPoint, ObservationSession, SessionPlayer } from "./types";
import { measureAnalysisMetric, type AnalysisSource, type PlayerMetric } from "./analysisMetrics";
export { collectAnalysisSubjects, readAnalysisMetric } from "./analysisMetrics";

type DataPointTemplate = { label: string; category: DataPoint["category"]; relatedAttributes?: PlayerAttribute[] };
const metrics: Record<PlayerMetric, DataPointTemplate> = {
  age: { label: "Age", category: "statistical" },
  position: { label: "Registered position", category: "statistical" },
  registration: { label: "Registration status", category: "statistical" },
  contract: { label: "Seasons remaining on contract", category: "statistical" },
  appearances: { label: "Rated appearances this season", category: "statistical" },
  minutes: { label: "Recorded minutes this season", category: "statistical" },
  rating: { label: "Average match rating", category: "statistical" },
  goals: { label: "Goals per 90", category: "statistical", relatedAttributes: ["finishing", "shooting"] },
  assists: { label: "Assists per 90", category: "statistical", relatedAttributes: ["passing", "vision"] },
  shots: { label: "Recorded shots per 90", category: "statistical", relatedAttributes: ["shooting"] },
  keyPasses: { label: "Recorded key passes per 90", category: "statistical", relatedAttributes: ["passing", "vision"] },
  dribbles: { label: "Recorded dribbles per 90", category: "statistical", relatedAttributes: ["dribbling"] },
  crosses: { label: "Recorded crosses per 90", category: "statistical", relatedAttributes: ["crossing"] },
  tackles: { label: "Recorded tackles per 90", category: "statistical", relatedAttributes: ["tackling"] },
  interceptions: { label: "Recorded interceptions per 90", category: "statistical", relatedAttributes: ["anticipation"] },
  aerialDuelsWon: { label: "Recorded aerial duels won per 90", category: "statistical", relatedAttributes: ["heading"] },
  passing: { label: "Estimated pass completion", category: "comparison", relatedAttributes: ["passing", "firstTouch"] },
  duels: { label: "Estimated duel win rate", category: "comparison", relatedAttributes: ["tackling", "strength"] },
  aerialDuels: { label: "Estimated aerial duel win rate", category: "comparison", relatedAttributes: ["heading", "jumping"] },
  xG: { label: "Expected goals per 90", category: "statistical" },
  shotsOnTarget: { label: "Shots on target %", category: "statistical" },
  progressivePasses: { label: "Progressive passes per 90", category: "statistical" },
  leagueTrajectory: { label: "Recorded league tiers by season", category: "trend" },
  minutesByTier: { label: "Recorded minutes by league tier this season", category: "statistical" },
  ratingTrend: { label: "Last two season averages", category: "trend" },
  validatedReports: { label: "Your validated reports on this player", category: "statistical" },
  accuracy: { label: "Mean validated attribute accuracy", category: "comparison" },
  lastFee: { label: "Last recorded transfer fee", category: "statistical" },
  clubGoalsFor: { label: "Current club goals scored per game", category: "statistical" },
  clubGoalsAgainst: { label: "Current club goals conceded per game", category: "statistical" },
};

export const DATA_POINT_TEMPLATES: Record<string, PlayerMetric[]> = {
  databaseQuery: ["minutes", "rating", "goals", "assists", "shots", "keyPasses", "tackles", "interceptions",
    "passing", "progressivePasses", "leagueTrajectory", "minutesByTier", "age", "position"],
  watchVideo: ["appearances", "rating", "minutes", "shots", "goals", "crosses", "dribbles", "tackles", "duels", "shotsOnTarget"],
  deepVideoAnalysis: ["rating", "minutes", "shots", "goals", "xG", "keyPasses", "dribbles", "aerialDuelsWon", "passing", "ratingTrend"],
  algorithmCalibration: ["validatedReports", "accuracy", "ratingTrend", "minutes", "appearances", "rating", "goals", "assists", "passing"],
  marketInefficiency: ["age", "registration", "contract", "lastFee", "leagueTrajectory", "minutesByTier", "appearances", "ratingTrend", "rating", "goals", "assists"],
  oppositionAnalysis: ["position", "appearances", "minutes", "rating", "clubGoalsFor", "clubGoalsAgainst", "tackles", "interceptions", "crosses", "aerialDuels", "aerialDuelsWon", "goals"],
};

const phasePrompts: Record<string, string[]> = {
  databaseQuery: [
    "Check which players have minutes on record before comparing their figures.",
    "Look for a performance worth following up in person.",
    "Compare the recorded league level with the player's match sample.",
  ],
  watchVideo: [
    "Choose a recorded action to look for on film.",
    "Look at the player's minutes alongside the per-90 figures.",
    "Which action would you want to see repeated in a live match?",
  ],
  deepVideoAnalysis: [
    "Compare the volume of shots and chances created with the player's minutes.",
    "Check which actions have enough coverage to support a conclusion.",
    "Choose a question to bring to the next watch.",
  ],
  algorithmCalibration: [
    "Compare an earlier assessment with any validated report on this player.",
    "Check the size of the match sample behind the estimate.",
    "Which part of the assessment needs another source?",
  ],
  marketInefficiency: [
    "Review the player's registration and remaining contract.",
    "Compare the level of competition with the player's recorded performances.",
    "Choose what you would need to know before making an approach.",
  ],
  oppositionAnalysis: [
    "Check which opposition players have recorded match minutes.",
    "Review the defensive events before deciding which player to watch.",
    "Choose an opponent to follow more closely in the next match.",
  ],
};

export function generateDataPoints(
  rng: RNG, activityType: string, phaseIndex: number, players: SessionPlayer[], subjects: AnalysisSource = {},
): DataPoint[] {
  const poolSize: DataPoint = {
    id: "dp-p" + phaseIndex + "-sample", label: "Players in this session",
    value: new Set(players.map((player) => player.playerId)).size, category: "statistical", isHighlighted: false,
  };
  if (!players.length) return [poolSize];
  const bank = DATA_POINT_TEMPLATES[activityType] ?? DATA_POINT_TEMPLATES.databaseQuery;
  const shuffled = rng.shuffle(bank);
  const cards: DataPoint[] = [];
  const gaps: DataPoint[] = [];
  const targetCount = rng.nextInt(3, phaseIndex >= 2 ? 8 : 6);
  for (const metric of shuffled) {
    const player = rng.pick(players);
    const template = metrics[metric];
    const reading = measureAnalysisMetric(metric, subjects[player.playerId]);
    const hasEvidence = typeof reading !== "object";
    const point: DataPoint = {
      id: "dp-p" + phaseIndex + "-" + metric, playerId: player.playerId, playerName: player.name,
      label: template.label, category: template.category,
      value: hasEvidence ? reading : reading.missing,
      hasEvidence,
      isHighlighted: typeof reading === "number" && (
        (metric === "rating" && reading >= 7.5) || ((metric === "goals" || metric === "assists") && reading >= 0.5)),
      relatedAttributes: hasEvidence ? template.relatedAttributes : undefined,
    };
    (hasEvidence ? cards : gaps).push(point);
  }
  // A missing measurement can explain the limit of the sample, without crowding out recorded facts.
  if (!cards.length) cards.push(poolSize);
  return gaps.length ? [...cards.slice(0, targetCount - 1), gaps[0]] : cards.slice(0, targetCount);
}

export function populateAnalysisPhases(
  session: ObservationSession, rng: RNG, subjects: AnalysisSource = {},
): ObservationSession {
  if (session.state !== "setup" || session.mode !== "analysis") return session;
  const prompts = phasePrompts[session.activityType] ?? phasePrompts.databaseQuery;
  return {
    ...session,
    phases: session.phases.map((phase) => ({
      ...phase,
      dataPoints: generateDataPoints(rng, session.activityType, phase.index, session.players, subjects),
      description: prompts[phase.index % prompts.length],
    })),
  };
}
