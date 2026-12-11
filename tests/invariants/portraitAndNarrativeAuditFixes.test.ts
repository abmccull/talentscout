import { describe, expect, it } from "vitest";
import { getCastPortraitPath, getMentorPortraitId } from "@/components/game/CastPortrait";
import { deriveYouthSeasonCaseReview } from "@/engine/youth/youthSeasonReview";
import { executeScoutingEquipmentTool } from "@/engine/finance/equipmentTools";
import { getNarrativeCallbackSignals, narrativeEventCopyKey } from "@/engine/events/narrativeTruth";
import { createEventDirectorState, recordEventDirectorOutcome } from "@/engine/events/eventDirector";
import { generateNarrativeEventOfType } from "@/engine/events/narrativeEvents";
import { createConsequenceEngineState } from "@/engine/consequences";
import { createRunManifest } from "@/engine/run";
import { createRNG } from "@/engine/rng";
import type { GameState, Player } from "@/engine/core/types";

describe("portrait, narrative dedupe, and polish audit fixes", () => {
  it("pins gender-accurate portraits for Margaret Chen and Tommy Reyes and classifies Margaret as female", () => {
    const tommyPath = getCastPortraitPath(getMentorPortraitId("Tommy Reyes"), "director", "Tommy Reyes");
    const margaretPath = getCastPortraitPath(getMentorPortraitId("Margaret Chen"), "director", "Margaret Chen");
    const otherMargaret = getCastPortraitPath("contact-margaret-1", "contact", "Margaret Sterling");

    expect(tommyPath).toBe("/images/portraits/cast/cast-05.webp");
    expect(margaretPath).toBe("/images/portraits/cast/cast-06.webp");
    expect(tommyPath).not.toBe(margaretPath);
    // Female cast portrait indices are [1, 3, 6, 8, 10, 12, 14]
    expect(["01", "03", "06", "08", "10", "12", "14"].some((id) => otherMargaret.endsWith(`cast-${id}.webp`))).toBe(true);
  });

  it("uses present tense for an in-progress season with no named cases and past tense for completed seasons", () => {
    const baseState = {
      currentSeason: 1,
      currentWeek: 1,
      scout: { id: "s1", careerPath: "independent", careerTier: 1 },
      scoutingCases: {},
      reports: {},
      reportDeliveries: {},
      placementReports: {},
      unsignedYouth: {},
      players: {},
      retiredPlayers: {},
      alumniRecords: [],
      rivalActivities: [],
      rivalScouts: {},
      clubs: {},
      finances: {
        balance: 2_000,
        reportSalesRevenue: 0,
        placementFeeRevenue: 0,
        retainerRevenue: 0,
        consultingRevenue: 0,
        sellOnRevenue: 0,
        bonusRevenue: 0,
        transactions: [],
      },
    } as unknown as GameState;

    const currentReview = deriveYouthSeasonCaseReview(baseState, 1);
    expect(currentReview.headline).toBe("Season 1 has no named cases yet.");

    const completedReview = deriveYouthSeasonCaseReview({ ...baseState, currentSeason: 2 }, 1);
    expect(completedReview.headline).toBe("Season 1 did not leave a named case.");
  });

  it("makes remote_film_crosscheck position-aware across GK, DF, MF, and FW", () => {
    const makePlayer = (id: string, position: Player["position"]): Player => ({
      id,
      firstName: "Test",
      lastName: position,
      age: 18,
      position,
      secondaryPositions: [],
      nationality: "England",
      clubId: "c1",
      attributes: {
        positioning: 14,
        agility: 15,
        composure: 13,
        tackling: 16,
        defensiveAwareness: 15,
        passing: 17,
        firstTouch: 16,
        decisionMaking: 15,
        finishing: 18,
        offTheBall: 16,
        pace: 17,
      },
    } as unknown as Player);

    const makeState = (player: Player): GameState => ({
      currentSeason: 1,
      currentWeek: 6,
      scout: { id: "scout-1", fatigue: 10 },
      finances: { balance: 3_000, transactions: [], equipment: { ownedItems: ["video_t2"], loadout: {} }, completedCourses: [] },
      players: { [player.id]: player },
      unsignedYouth: {},
      observations: {
        [`prior-${player.id}`]: {
          id: `prior-${player.id}`,
          playerId: player.id,
          scoutId: "scout-1",
          week: 4,
          season: 1,
          context: "liveMatch",
          attributeReadings: [],
          notes: ["Live watch"],
          flaggedMoments: [],
        },
      },
      consequenceState: createConsequenceEngineState(),
    } as unknown as GameState);

    const gk = executeScoutingEquipmentTool(makeState(makePlayer("p-gk", "GK")), "remote_film_crosscheck", "p-gk");
    const cb = executeScoutingEquipmentTool(makeState(makePlayer("p-cb", "CB")), "remote_film_crosscheck", "p-cb");
    const cm = executeScoutingEquipmentTool(makeState(makePlayer("p-cm", "CM")), "remote_film_crosscheck", "p-cm");
    const st = executeScoutingEquipmentTool(makeState(makePlayer("p-st", "ST")), "remote_film_crosscheck", "p-st");

    const attrsOf = (res: ReturnType<typeof executeScoutingEquipmentTool>) => {
      expect(res.ok).toBe(true);
      const filmObs = Object.values(res.state.observations).find((obs) => obs.context === "videoAnalysis");
      return filmObs!.attributeReadings.map((r) => r.attribute);
    };

    expect(attrsOf(gk)).toEqual(["positioning", "agility", "composure"]);
    expect(attrsOf(cb)).toEqual(["tackling", "defensiveAwareness", "positioning"]);
    expect(attrsOf(cm)).toEqual(["passing", "firstTouch", "decisionMaking"]);
    expect(attrsOf(st)).toEqual(["finishing", "offTheBall", "pace"]);
  });

  it("deduplicates rival callbacks across weeks, fixes targetAcquired grammar, and blocks pruned narrative copy repeats", () => {
    const state = {
      seed: "dedupe-seed",
      currentSeason: 3,
      currentWeek: 12,
      fixtures: {},
      scout: { id: "scout-1", careerPath: "independent", careerTier: 2, primarySpecialization: "youth", reputation: 50 },
      players: { p1: { id: "p1", firstName: "Ben", lastName: "Cole" } },
      unsignedYouth: {},
      retiredPlayers: {},
      rivalScouts: { r1: { id: "r1", name: "Marco Rossi" } },
      rivalActivities: [
        { rivalId: "r1", type: "targetAcquired", playerId: "p1", season: 3, week: 10 },
        { rivalId: "r1", type: "targetAcquired", playerId: "p1", season: 3, week: 11 },
        { rivalId: "r1", type: "targetAcquired", playerId: "p1", season: 3, week: 12 },
      ],
      narrativeEvents: [],
      recommendationReviews: {},
      performanceReviews: [],
      clubDecisions: {},
      eventDirector: createEventDirectorState(),
      runManifest: createRunManifest({
        rootSeed: "dedupe-seed",
        specialization: "youth",
        difficulty: "normal",
        selectedCountries: ["england"],
        startingCountry: "england",
      }),
    } as unknown as GameState;

    const signals = getNarrativeCallbackSignals(state);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.summary).toContain("Marco Rossi has added Ben Cole to their shortlist.");

    // Once recorded in eventDirector.firedNarrativeCopyKeys (even after narrativeEvents is pruned empty),
    // the exact copy cannot resurface in Season 3.
    const directorAfter = recordEventDirectorOutcome(
      state.eventDirector,
      {
        id: "old-ev",
        type: "rivalPoach",
        week: 10,
        season: 2,
        title: signals[0]!.title,
        description: signals[0]!.summary,
        relatedIds: [],
        acknowledged: true,
      },
      false,
      2,
    );
    expect(directorAfter.firedNarrativeCopyKeys).toContain(
      narrativeEventCopyKey({ title: signals[0]!.title, description: signals[0]!.summary }),
    );
    expect(getNarrativeCallbackSignals({ ...state, eventDirector: directorAfter })).toHaveLength(0);

    // Same for authored templates like transferRuleChange
    const first = generateNarrativeEventOfType(createRNG("rule-1"), state, "transferRuleChange");
    if (first) {
      const directorWithRule = recordEventDirectorOutcome(state.eventDirector, first, false, 2);
      const second = generateNarrativeEventOfType(
        createRNG("rule-2"),
        { ...state, eventDirector: directorWithRule },
        "transferRuleChange",
      );
      expect(second).toBeNull();
    }
  });
});
