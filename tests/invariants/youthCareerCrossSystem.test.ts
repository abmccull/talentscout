import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import type { Obligation } from "@/engine/consequences/types";
import type { GameState, ScoutReport } from "@/engine/core/types";
import { createWeekSchedule } from "@/engine/core/calendar";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import { createScoutingDecisionReceipt } from "@/engine/youth/decisionReviews";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";
import { clientFieldworkOffers } from "@/engine/finance/clientFieldwork";
import { saveGame, loadGame } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";

it("replays the same career through a confidential delivery or a competing commission and retains each decision across v5 reloads", async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Sam",
    scoutLastName: "Hayes",
    scoutAge: 31,
    specialization: "youth",
    difficulty: "normal",
    startingCountry: "england",
    selectedCountries: ["england"],
    worldSeed: "two-commission-choices",
    openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const game = useGameStore.getState().gameState!;
  const day = { season: 1, week: 3 };
  const player = Object.values(game.unsignedYouth)[0].player;
  const [promisedClub, rivalClub] = Object.values(game.clubs);
  const brief = Object.values(game.youthRecruitmentBriefs)[0];
  const observation = {
    ...observePlayerLight(createRNG("witness"), player, game.scout, "schoolMatch", []),
    ...day,
  };
  const report: ScoutReport = {
    id: "private-dossier",
    playerId: player.id,
    scoutId: game.scout.id,
    submittedSeason: 1,
    submittedWeek: 3,
    recommendedAction: "inviteForTrial",
    conviction: "recommend",
    qualityScore: 67,
    summary: "A trial could test the first touch under pressure.",
    strengths: [],
    weaknesses: [],
    attributeAssessments: [],
    estimatedValue: 2500,
    evidenceObservationIds: [observation.id],
  };
  report.decisionReceipt = createScoutingDecisionReceipt(report);
  const promise: Obligation = {
    id: "private-club-window",
    kind: "confidentiality",
    creditor: { kind: "club", id: promisedClub.id },
    debtor: { kind: "scout", id: game.scout.id },
    sourceDecisionId: "private-club-read",
    status: "active",
    terms: "Share the dossier only with our academy this week.",
    createdAt: day,
    dueAt: day,
    metadata: {
      playerId: player.id,
      caseId: "case-a",
      actorName: promisedClub.name,
      familyId: "quiet-handling",
    },
  };
  const base: GameState = {
    ...game,
    currentSeason: 1,
    currentWeek: 3,
    activeObservationSession: undefined,
    openingCase: undefined,
    scout: { ...game.scout, careerPath: "independent" },
    finances: { ...game.finances!, careerPath: "independent" },
    schedule: createWeekSchedule(3, 1),
    observations: { [observation.id]: observation },
    reports: { [report.id]: report },
    consequenceState: { ...game.consequenceState, obligations: { [promise.id]: promise } },
    youthRecruitmentBriefs: Object.fromEntries(
      [promisedClub, rivalClub].map((club) => {
        const matching = {
          ...brief,
          id: "brief-" + club.id,
          clubId: club.id,
          requiredPositions: [player.position],
          status: "open" as const,
          maxAge: 21,
          createdSeason: 1,
          createdWeek: 2,
          expiresSeason: 1,
          expiresWeek: 4,
        };
        return [matching.id, matching];
      }),
    ),
  };
  await saveGame(1, "Before choosing the recipient", base);
  for (const recipient of [promisedClub, rivalClub]) {
    const restored = (await loadGame(1))!;
    useGameStore.setState({
      gameState: restored,
      activeSession: null,
      weekSimulation: null,
      currentScreen: "career",
    });
    const offer = clientFieldworkOffers(restored).find((o) => o.clubId === recipient.id)!;
    useGameStore.getState().acceptClientFieldwork(offer.id, player.id);
    expect(Boolean(getCommissionDisclosureRisk(restored, player.id, recipient.id))).toBe(
      recipient.id !== promisedClub.id,
    );
    useGameStore.getState().deliverClientFieldwork(report.id);
    expect(useGameStore.getState().gameState!.finances!.balance).toBe(restored.finances!.balance + offer.fee);
    useGameStore.getState().startWeekSimulation();
    await useGameStore.getState().fastForwardWeek();
    const end = useGameStore.getState().gameState!;
    expect(end.currentWeek).toBe(4);
    const kept = recipient.id === promisedClub.id;
    expect(end.consequenceState.obligations[promise.id].status).toBe(kept ? "fulfilled" : "breached");
    const id = "case-work:" + promise.id;
    expect(Math.sign(end.consequenceState.memories[id].valence)).toBe(kept ? 1 : -1);
    expect(end.inbox.filter((m) => m.id === id)).toHaveLength(1);
    await saveGame(2, "After sending", end);
    useGameStore.setState({ gameState: (await loadGame(2))!, activeSession: null, weekSimulation: null });
    useGameStore.getState().deliverClientFieldwork(report.id);
    useGameStore.getState().startWeekSimulation();
    await useGameStore.getState().fastForwardWeek();
    const later = useGameStore.getState().gameState!;
    expect(later.inbox.filter((m) => m.id === id)).toHaveLength(1);
    expect(
      later.finances!.transactions.filter((tx) => tx.referenceId === "fieldwork:" + offer.id),
    ).toHaveLength(1);
    expect(later.finances!.clientFieldwork?.find((job) => job.id === offer.id)?.clubId).toBe(recipient.id);
  }
}, 180_000);
