import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { createWeekSchedule } from "@/engine/core/calendar";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import type { GameState, StructuredReportInput } from "@/engine/core/types";
import type { Obligation } from "@/engine/consequences/types";
import { loadGame, saveGame } from "@/lib/db";

it("accounts for the actual authored recipient through reload and the exclusivity deadline", async () => {
  const store = useGameStore.getState;
  await store().startNewGame({
    scoutFirstName: "Morgan",
    scoutLastName: "Vale",
    scoutAge: 31,
    specialization: "youth",
    difficulty: "normal",
    worldSeed: "authored-recipients",
    startingCountry: "england",
    selectedCountries: ["england"],
    openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const world = store().gameState!;
  // A registered youngster also tests whether their employer is treated as a recipient without a brief.
  const player = Object.values(world.players).find((p) => p.age <= 19 && p.clubId && world.clubs[p.clubId])!;
  const other = world.clubs[player.clubId];
  const client = Object.values(world.clubs).find((c) => c.id !== other.id)!;
  const day = { season: 1, week: 4 };
  const obs = {
    ...observePlayerLight(createRNG("watch"), player, world.scout, "trainingGround", []),
    ...day,
  };
  const brief = Object.values(world.youthRecruitmentBriefs)[0];
  const promise: Obligation = {
    id: "restricted",
    kind: "confidentiality",
    creditor: { kind: "club", id: client.id },
    debtor: { kind: "scout", id: world.scout.id },
    sourceDecisionId: "handling",
    status: "active",
    terms: "Keep the dossier within our academy until the deadline.",
    createdAt: day,
    dueAt: day,
    metadata: {
      caseId: "trial",
      playerId: player.id,
      familyId: "exclusive-agency-access",
      actorName: client.name,
    },
  };
  const setup: GameState = {
    ...world,
    currentWeek: 4,
    openingCase: undefined,
    activeObservationSession: null,
    scout: { ...world.scout, careerPath: "independent", careerPathChosen: true },
    finances: { ...world.finances!, careerPath: "independent" },
    schedule: createWeekSchedule(4, 1),
    observations: { [obs.id]: obs },
    consequenceState: { ...world.consequenceState, obligations: { [promise.id]: promise } },
    youthRecruitmentBriefs: Object.fromEntries(
      [client, other].map((c) => [
        "brief-" + c.id,
        {
          ...brief,
          id: "brief-" + c.id,
          clubId: c.id,
          expiresSeason: 1,
          expiresWeek: 8,
          status: "open",
          maxAge: 21,
          requiredPositions: [player.position],
        },
      ]),
    ),
  };
  const verdict = {
    verdict: "One training look.",
    confidence: "low" as const,
    hypothesisIds: [],
    acknowledgedUncertainty: "Match pressure untested.",
  };
  await saveGame(1, "Restricted dossier", setup);
  for (const scenario of ["other", "client", "privatePass", "undirected"] as const) {
    store().loadGame((await loadGame(1))!);
    store().startReport(player.id);
    const recipient = scenario === "client" ? client : other;
    const input: StructuredReportInput = {
      briefId: "brief-" + recipient.id,
      intendedClubId: recipient.id,
      intendedAudience: "academyDirector",
      recruitmentNeed: "Evaluate a training-ground prospect.",
      projectedRole: "boxToBox",
      recommendedAction: scenario === "privatePass" ? "pass" : "inviteForTrial",
      riskFactors: ["Limited sample under match pressure"],
      estimatedWeeklyWage: 200,
      decisionDeadlineWeek: 8,
      decisionDeadlineSeason: 1,
      categoryVerdicts: { potential: verdict, roleFit: verdict, characterRisk: verdict },
      alternativePlayerIds: [],
    };
    store().submitReport(
      scenario === "undirected" || scenario === "privatePass" ? "note" : "recommend",
      "The first touch held up. Competitive pressure remains untested.",
      [],
      [],
      scenario === "undirected" ? undefined : input,
    );
    const filed = store().gameState!;
    const report = Object.values(filed.reports).find((r) => r.playerId === player.id)!;
    const genuinelyDelivered = scenario === "other" || scenario === "client";
    expect(report, scenario).toBeDefined();
    expect(report.creditedClientClubId, scenario).toBe(genuinelyDelivered ? recipient.id : undefined);
    expect(
      filed.finances!.clientRelationships.find((c) => c.clubId === recipient.id)?.totalReportsDelivered ?? 0,
      scenario,
    ).toBe(genuinelyDelivered ? 1 : 0);
    await saveGame(2, "After filing", filed);
    store().loadGame((await loadGame(2))!);
    store().startWeekSimulation();
    await store().fastForwardWeek();
    const closed = store().gameState!;
    expect(closed.currentWeek).toBe(5);
    expect(closed.consequenceState.obligations[promise.id].status, scenario).toBe(
      scenario === "other" ? "breached" : "fulfilled",
    );
    expect(closed.inbox.filter((m) => m.id === "case-work:" + promise.id)).toHaveLength(1);
  }
}, 180_000);
