import type { AgencyEmployee, GameDate, Player, SeasonRatingRecord, StaffScoutingSignal, StaffScoutingWorkProduct, UnsignedYouth } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { createRNG, type RNG } from "../rng";
import { normalizeCountryKey } from "@/lib/country";
import { readSeasonRatings } from "../players/seasonRatings";

export function staffFieldSkills(employee: AgencyEmployee, country?: string) {
  const region = normalizeCountryKey(country);
  const specialist = Boolean(region && normalizeCountryKey(employee.regionSpecialization) === region);
  const weeks = region ? employee.regionalExperience?.[region] ?? (specialist ? employee.regionFocusWeeks : 0) : 0;
  const familiarity = Math.min(1, (specialist ? 0.6 : 0) + (weeks || 0) / 24);
  const experience = Math.min(1, (employee.experience || 0) / 1_500);
  const coverage = employee.skills?.skill1 ?? employee.quality;
  const accuracy = employee.skills?.skill2 ?? employee.quality;
  const youthEye = employee.skills?.skill3 ?? employee.quality;
  return {
    coverage, accuracy, youthEye, familiarity, experience,
    readingSkill: Math.min(20, Math.max(1, Math.round(accuracy * 0.85 + experience * 2 + familiarity * 2))),
    sampleSize: 1 + Math.floor(coverage / 6 + familiarity * 1.5 + experience),
  };
}

interface StaffEvidence {
  score: number;
  performance: StaffScoutingSignal;
  nextLook: StaffScoutingWorkProduct["suggestedConviction"];
  advice: string;
}

const coachedAction = {
  receive: "received across the body under pressure",
  recover: "recovered position in time for the second shot",
  intercept: "cut out the pass before it reached the runner",
  finish: "finished after losing the marker",
};

export function describeCoachDrill(note: NonNullable<UnsignedYouth["localCoachNote"]>) {
  return `Local coach, S${note.season} W${note.week}: ${coachedAction[note.action]} on ${note.succeeded} of ${note.attempts} attempts in one drill.`;
}

function assessCandidate(
  player: Player, youth: UnsignedYouth | undefined, skills: ReturnType<typeof staffFieldSkills>, date: GameDate,
): StaffEvidence {
  const seasonRecord = readSeasonRatings(player).reduce<SeasonRatingRecord | undefined>((best, row) =>
    row.season <= date.season && row.appearances > 0 && (!best || row.season > best.season) ? row : best, undefined);
  const recent = (player.recentMatchRatings ?? []).filter(row => row.season === date.season && row.week <= date.week);
  const useRecent = recent.length > 0 && seasonRecord?.season !== date.season;
  const latest = useRecent ? { appearances: recent.length, season: date.season,
    avgRating: recent.reduce((sum, row) => sum + row.rating, 0) / recent.length } : seasonRecord;
  if (latest) {
    // Shrink a one-off rating toward an ordinary outing. Experienced readers put
    // progressively less weight on a single result when comparing two files.
    const baselineGames = 1 + skills.accuracy / 3;
    const supportedRating = (latest.avgRating - 6.5) * latest.appearances / (latest.appearances + baselineGames);
    const current = latest.season === date.season;
    const score = supportedRating + (current ? 0.12 : -0.12);
    const repeated = latest.appearances >= 6;
    const nextLook = current && score >= 0.45 && repeated ? "priorityFollowUp" : score > 0 ? "investigate" : "monitor";
    const advice = nextLook === "priorityFollowUp" ? "Book a live look against comparable opposition."
      : repeated ? "Check the role and opposition before advancing." : "A second outing would help test that first impression.";
    return { score, nextLook, advice, performance: {
      id: `performance:${player.id}:s${latest.season}`, category: "performance", source: "competitionRecord",
      evidenceDate: { season: latest.season },
      confidence: latest.appearances >= 12 ? "strong" : "working",
      statement: `${latest.appearances} ${useRecent ? "recent" : "recorded"} appearances at ${latest.avgRating.toFixed(2)} in season ${latest.season}.`,
    } };
  }
  const note = youth?.localCoachNote;
  if (note && gameDateOrdinal(note) <= gameDateOrdinal(date)) {
    const fresh = note.season === date.season && date.week - note.week <= 8;
    const ratio = note.succeeded / note.attempts;
    const understandsYouth = skills.youthEye >= 8;
    const score = (ratio - 0.5) * (0.4 + skills.youthEye / 15) + (fresh ? 0.08 : -0.15);
    const advice = !fresh ? "Get a current account before booking a visit."
      : understandsYouth && ratio >= 0.6 ? "Watch this action in a match before taking it to a club."
      : understandsYouth ? "Check whether the same difficulty shows up in a match." : "An independent match watch is still needed.";
    return { score, advice, nextLook: fresh && ratio >= 0.6 ? "investigate" : "monitor", performance: {
      id: `coach:${player.id}:s${note.season}w${note.week}`, category: "performance", source: "networkCheck", confidence: "limited",
      evidenceDate: { season: note.season, week: note.week },
      statement: describeCoachDrill(note),
    } };
  }
  return { score: 0, nextLook: "monitor", advice: "Arrange a first watch before drawing a conclusion.", performance: {
    id: `performance:${player.id}:unverified`, category: "performance", source: "competitionRecord", confidence: "limited",
    statement: "There is not yet enough recorded senior participation to judge consistency.",
  } };
}

/** Staff compare a bounded sample they can cover, using only dated football evidence. */
export function chooseStaffLead(rng: RNG, candidates: Player[], unsigned: Map<string, UnsignedYouth>,
  skills: ReturnType<typeof staffFieldSkills>, date: GameDate) {
  const remaining = candidates.slice();
  const sampleSize = Math.min(remaining.length, skills.sampleSize);
  let sampleRng = rng;
  let selected: { player: Player; evidence: StaffEvidence } | undefined;
  for (let i = 0; i < sampleSize; i++) {
    const player = sampleRng.pick(remaining);
    // Wider searches use the first contact as their starting point without
    // consuming the other employees' weekly economic draws.
    if (i === 0 && sampleSize > 1) sampleRng = createRNG(`staff-search:${date.season}:${date.week}:${player.id}`);
    const evidence = assessCandidate(player, unsigned.get(player.id), skills, date);
    if (!selected || evidence.score > selected.evidence.score) selected = { player, evidence };
    remaining[remaining.indexOf(player)] = remaining[remaining.length - 1];
    remaining.pop();
  }
  // Callers filter empty assignments before spending staff time.
  return selected!;
}
