import { describe, expect, it } from "vitest";
import type { Observation, Player, Scout, UnsignedYouth } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { generateReportContent } from "@/engine/reports/reporting";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import { getPerceivedAbility } from "@/engine/scout/perceivedAbility";
import { generateAbilityReading } from "@/engine/scout/starRating";
import { readUpsideHunch } from "@/engine/scout/upsideHunch";
import { rollGutFeeling } from "@/engine/youth/gutFeeling";

function assessor(skill: number): Scout {
  return {
    id: "reviewer", fatigue: 0, primarySpecialization: "youth", specializationLevel: skill,
    attributes: { intuition: skill, memory: skill, networking: skill, endurance: skill, adaptability: skill, persuasion: skill },
    skills: { playerJudgment: 14, potentialAssessment: skill, technicalEye: 14, physicalAssessment: 14,
      tacticalUnderstanding: 14, dataLiteracy: 14, psychologicalRead: 14 },
  } as Scout;
}

function prospect(seed: string): Player {
  return generatePlayer(createRNG(seed), {
    ageRange: [16, 16], abilityRange: [60, 60], potentialAbility: 195, position: "CM",
    nationality: "English", firstName: "Jon", lastName: "Vale", clubId: "",
  });
}

const venues = ["schoolMatch", "trainingGround", "youthTournament", "academyVisit", "liveMatch"] as const;
function watch(player: Player, scout: Scout, visits: number): Observation[] {
  const history: Observation[] = [];
  for (const [index, context] of venues.slice(0, visits).entries()) {
    history.push({ ...observePlayerLight(createRNG(`visit:${index}`), player, scout, context, history),
      week: index + 1, season: 1, sourceSessionId: `session-${index}` });
  }
  return history;
}

describe("evidence-masked potential", () => {
  it("gives no signal without evidence and preserves overlap on the first look", () => {
    const high = prospect("blind-pair");
    const low = { ...high, potentialAbility: 65 };
    const scout = assessor(5);
    const empty = (player: Player) => generateAbilityReading(createRNG("no-visit"), player, scout, [], "schoolMatch");
    expect(empty(high)).toEqual(empty(low));
    expect(empty(low)).toMatchObject({ perceivedPALow: 0.5, perceivedPAHigh: 5, paConfidence: 0 });
    const early = watch(high, scout, 1)[0].abilityReading!;
    expect(early).toEqual(watch(low, scout, 1)[0].abilityReading);
    expect(early.perceivedPAHigh - early.perceivedPALow).toBeGreaterThanOrEqual(1.5);
  });

  it("distinguishes equally able 16-year-olds in three to five independent observations", () => {
    for (const skill of [14, 20]) {
      for (let seed = 0; seed < 32; seed++) {
        const high = prospect(`paired-forecast-${seed}`);
        const low = { ...high, potentialAbility: 65 };
        const scout = assessor(skill);
        const highWatches = watch(high, scout, 5);
        const lowWatches = watch(low, scout, 5);
        const thirdHigh = highWatches[2].abilityReading!;
        const thirdLow = lowWatches[2].abilityReading!;
        const finalHigh = highWatches[4].abilityReading!;
        const finalLow = lowWatches[4].abilityReading!;
        expect(thirdHigh.perceivedPALow).toBeGreaterThan(thirdLow.perceivedPALow);
        expect(finalHigh.perceivedPALow).toBeGreaterThanOrEqual(3.5);
        expect(finalLow.perceivedPAHigh).toBeLessThanOrEqual(2.5);
        expect(finalHigh.perceivedPALow).toBeGreaterThan(finalLow.perceivedPAHigh);
        expect(finalHigh.perceivedPAHigh - finalHigh.perceivedPALow).toBeLessThan(
          highWatches[0].abilityReading!.perceivedPAHigh - highWatches[0].abilityReading!.perceivedPALow);
        expect(finalHigh.perceivedCA).toBe(finalLow.perceivedCA);
        expect(getPerceivedAbility([...highWatches].reverse(), high.id)).toMatchObject({
          paLow: finalHigh.perceivedPALow, paHigh: finalHigh.perceivedPAHigh, paConfidence: finalHigh.paConfidence,
        });
        expect(generateReportContent(low, lowWatches, scout).perceivedPARange).toEqual([
          finalLow.perceivedPALow, finalLow.perceivedPAHigh,
        ]);
      }
    }
  });

  it("reloading or duplicating a session cannot improve an estimate", () => {
    const player = prospect("reload");
    const scout = assessor(20);
    const [first, second] = watch(player, scout, 2);
    const score = (history: Observation[]) => generateAbilityReading(createRNG("stable"), player, scout,
      history, second.context, undefined, second.attributeReadings, second);
    expect(score([first])).toEqual(score([first, { ...first, id: "alias" }, second]));
  });

  it("gives a fresh unknown PA 198 youth a credible hunch without requiring market buzz", () => {
    const player = { ...prospect("unseen-prodigy"), potentialAbility: 198 };
    const youth = { player, buzzLevel: 0, visibility: 0 } as UnsignedYouth;
    const scout = assessor(20);
    scout.specializationLevel = 1;
    scout.attributes.intuition = 8;
    const sample = () => Array.from({ length: 200 }, (_, seed) =>
      rollGutFeeling(createRNG(`fresh-hunch-${seed}`), scout, youth, "schoolMatch")).filter((hunch) => hunch !== null);
    const hunches = sample();
    expect(sample()).toEqual(hunches);
    expect(hunches.length).toBeGreaterThan(8);
    expect(hunches.every((hunch) => hunch.perceivedTier === "generational" || hunch.perceivedTier === "worldClass")).toBe(true);
    expect(hunches.map((hunch) => hunch.narrative).join(" ")).not.toMatch(/\b198\b|potentialAbility/);
    const flashy = { potentialAbility: 90, developmentProfile: "earlyBloomer" as const };
    const guesses = Array.from({ length: 200 }, (_, seed) => readUpsideHunch(createRNG(`flash-${seed}`), flashy, 0.2, 80));
    expect(guesses).toContain("worldClass");
    expect(guesses).toContain("journeyman");
  });
});
