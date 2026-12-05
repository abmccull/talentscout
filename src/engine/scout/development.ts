import type { Scout, ScoutDevelopmentLesson, ScoutSkill } from "@/engine/core/types";
import { applyScoutSkillXp } from "./progression";

export const TACTICAL_COMPARISON_LEVEL = 12;
export const PHYSICAL_CONTEXT_LEVEL = 10;
export const DEVELOPMENT_FOCUSES: ReadonlyArray<{ skill: ScoutSkill; label: string; benefit: string }> = [
  { skill: "technicalEye", label: "Technical eye", benefit: "Read first touches, passing and finishing more precisely." },
  { skill: "physicalAssessment", label: "Physical assessment", benefit: "Judge physical traits and compare known age context in the film room at level 10." },
  { skill: "psychologicalRead", label: "Psychological read", benefit: "Read mental traits across contrasting situations." },
  { skill: "tacticalUnderstanding", label: "Tactical understanding", benefit: "Assess off-ball movement and compare two passages together at level 12." },
  { skill: "dataLiteracy", label: "Data literacy", benefit: "Interpret scouting data and prepare statistical evidence." },
  { skill: "playerJudgment", label: "Player judgment", benefit: "Separate lasting ability from a player's run of form." },
  { skill: "potentialAssessment", label: "Potential assessment", benefit: "Narrow projected potential when independent observations support it." },
];

export function getScoutObservationTools(scout: Pick<Scout, "skills">) {
  return {
    compareMovement: scout.skills.tacticalUnderstanding >= TACTICAL_COMPARISON_LEVEL,
    physicalContext: scout.skills.physicalAssessment >= PHYSICAL_CONTEXT_LEVEL,
  };
}

/** Clamp claimed gains to actual remaining XP room, including the final level. */
function remainingSkillXp(scout: Scout, skill: ScoutSkill): number {
  const level = scout.skills[skill];
  return Math.max(0, 5 * (20 - level) * (19 + level) - (scout.skillXp?.[skill] ?? 0));
}

/** Called after a watch, source observation or pathway checkpoint has qualified once. */
export function awardDevelopmentLesson(scout: Scout, lesson: ScoutDevelopmentLesson): Scout {
  const history = scout.development?.lessons ?? [];
  if (history.some((item) => item.id === lesson.id)) return scout;
  const skillXp: Partial<Record<ScoutSkill, number>> = {};
  for (const { skill } of DEVELOPMENT_FOCUSES) {
    const xp = Math.min(remainingSkillXp(scout, skill), Math.floor(lesson.skillXp[skill] ?? 0));
    if (xp > 0) skillXp[skill] = xp;
  }
  if (!Object.keys(skillXp).length) return scout;
  return {
    ...applyScoutSkillXp(scout, skillXp),
    development: {
      ...scout.development,
      lessons: [{ ...lesson, skillXp }, ...history].slice(0, 12),
    },
  };
}

interface JudgmentPractice {
  sessionId: string;
  season: number;
  week: number;
  playerId: string;
  skill: ScoutSkill;
  independentTest: boolean;
  withheld?: boolean;
  description: string;
}

/** The observation finisher supplies a first-hand, player-authored mark. */
export function recordJudgmentPractice(scout: Scout, work: JudgmentPractice): Scout {
  const previous = scout.development?.watchWeek;
  if (previous && (previous.season > work.season || (previous.season === work.season && previous.week > work.week))) return scout;
  const log = previous?.season === work.season && previous.week === work.week
    ? previous
    : { season: work.season, week: work.week, playerIds: [], sessionIds: [] };
  if (log.playerIds.length >= 3 || log.playerIds.includes(work.playerId) || log.sessionIds.includes(work.sessionId)) return scout;

  const skillXp: Partial<Record<ScoutSkill, number>> = { playerJudgment: work.independentTest ? 3 : 1 };
  if (!work.withheld) skillXp[work.skill] = (skillXp[work.skill] ?? 0) + 2;
  const learned = awardDevelopmentLesson(scout, {
    id: `watch:${work.sessionId}:${work.playerId}`,
    source: "watch",
    season: work.season,
    week: work.week,
    playerId: work.playerId,
    description: work.description,
    skillXp,
  });
  if (learned === scout) return scout;
  return {
    ...learned,
    development: {
      ...learned.development!,
      watchWeek: { ...log, playerIds: [...log.playerIds, work.playerId], sessionIds: [...log.sessionIds, work.sessionId] },
    },
  };
}
