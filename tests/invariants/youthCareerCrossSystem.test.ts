import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import type { Obligation } from "@/engine/consequences/types";
import type { GameState, ScoutReport } from "@/engine/core/types";
import { createWeekSchedule } from "@/engine/core/calendar";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import { createScoutingDecisionReceipt } from "@/engine/youth/decisionReviews";
import {
  buildSessionEvidenceCards,
  getEvidenceClaimOptions,
  getEvidenceUnknownOptions,
  getEvidenceNextTestOptions,
} from "@/engine/scout/evidenceModel";
import { resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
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

it("forks a real contested watch into an early introduction with delegated verification or more firsthand evidence", async () => {
  const store = useGameStore.getState;
  await store().startNewGame({
    scoutFirstName: "Maya",
    scoutLastName: "Brook",
    scoutAge: 36,
    specialization: "youth",
    difficulty: "normal",
    startingCountry: "england",
    selectedCountries: ["england"],
    worldSeed: "touchline-employer",
    openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const base = store().gameState!;
  const youth = Object.values(base.unsignedYouth)[0];
  const player = youth.player;
  const rival = Object.values(base.rivalScouts)[0];
  const brief = Object.values(base.youthRecruitmentBriefs)[0];
  useGameStore.setState({
    activeSession: null,
    weekSimulation: null,
    currentScreen: "career",
    gameState: {
      ...base,
      openingCase: undefined,
      activeObservationSession: null,
      scout: {
        ...base.scout,
        careerTier: 3,
        independentTier: 3,
        careerPath: "independent",
        careerPathChosen: true,
        skills: { ...base.scout.skills, technicalEye: 17, playerJudgment: 18, psychologicalRead: 17 },
      },
      finances: { ...base.finances!, balance: 12000, careerPath: "independent", independentTier: 3 },
      rivalScouts: {
        ...base.rivalScouts,
        [rival.id]: { ...rival, specialization: "youth", scoutingProgress: { [player.id]: 4 } },
      },
      youthRecruitmentBriefs: {
        [brief.id]: {
          ...brief,
          requiredPositions: [player.position],
          maxAge: 21,
          status: "open",
          createdSeason: 1,
          createdWeek: 1,
          expiresSeason: 1,
          expiresWeek: 4,
        },
      },
    },
  });
  store().upgradeAgencyOffice("coworking");
  store().hireAgencyEmployee("scout");
  const employee = store().gameState!.finances!.employees[0];
  expect(employee?.name).toBeTruthy();
  store().startObservationSession(
    "schoolMatch",
    [
      {
        playerId: player.id,
        name: player.firstName + " " + player.lastName,
        position: player.position,
      },
    ],
    player.id,
    { returnScreen: "career" },
  );
  store().setSessionScoutingQuestion("execution");
  store().beginSession();
  function flagPassage() {
    const s = store().activeSession!;
    const phase = s.phases[s.currentPhaseIndex];
    if (phase.isHalfTime) store().setSessionHalftimeApproach("challenge");
    const frames = [2, 3, 1, 4, 0].map(frameIndex => ({frameIndex, fact: resolveEyeTestFact(s, phase.index, frameIndex, player.id)!}));
    const {frameIndex, fact} = frames.find(frame => frame.fact.classifications.some(read => read !== "noConclusion")) ?? frames[0];
    expect(store().markEyeTestObservation({
      playerId: player.id, phaseIndex: phase.index, frameIndex, factId: fact.id,
      interpretation: fact.classifications.find((classification) => classification !== "noConclusion") ?? "noConclusion",
      confidence: "tentative", reaction: "needs_more_data", nextTest: "Look again under pressure.",
    })).toBe(true);
  }
  for (let i = 0; i < 3 && store().activeSession?.state === "active"; i++) {
    flagPassage();
    if (findTouchlineEncounter(store().gameState!, store().activeSession!)) break;
    store().advanceSessionPhase();
  }
  const contested = store().activeSession!;
  expect(findTouchlineEncounter(store().gameState!, contested)?.rivalId).toBe(rival.id);
  expect(Object.keys(store().gameState!.reports)).toHaveLength(0);
  await saveGame(3, "Scout and rival at the touchline", store().gameState!);
  const evidenceCounts: number[] = [];
  for (const choice of ["introduction", "stay"] as const) {
    store().loadGame((await loadGame(3))!);
    expect(store().activeSession!.id).toBe(contested.id);
    store().chooseTouchlineAction(choice);
    store().chooseTouchlineAction(choice);
    const introduction = choice === "introduction";
    const chosen = store().gameState!;
    const receipt = "touchline:" + contested.id + ":" + player.id;
    expect(chosen.inbox.filter((m) => m.id === receipt)).toHaveLength(1);
    expect(Boolean(chosen.accessAgreements?.[receipt])).toBe(introduction);
    expect(chosen.rivalScouts[rival.id].scoutingProgress![player.id]).toBe(introduction ? 3 : 5);
    if (!introduction) store().advanceSessionPhase();
    for (
      let guard = 0;
      guard < contested.phases.length && store().activeSession?.state === "active";
      guard++
    ) {
      flagPassage();
      store().advanceSessionPhase();
    }
    const reflection = store().activeSession!;
    expect(reflection.state).toBe("reflection");
    for (const card of buildSessionEvidenceCards(reflection))
      store().classifySessionEvidence(card.id, card.classification);
    store().endObservationSession();
    const observed = store().gameState!;
    const cards = Object.values(observed.reflectionJournal)
      .flatMap((j) => j.evidenceCards ?? [])
      .filter((c) => c.playerId === player.id && c.sessionId === contested.id);
    evidenceCounts.push(new Set(cards.map((c) => c.phaseIndex)).size);
    expect(Object.values(observed.observations).some((o) => o.playerId === player.id)).toBe(true);
    const offer = clientFieldworkOffers(observed).find((o) => o.briefId === brief.id)!;
    store().acceptClientFieldwork(offer.id, player.id);
    expect(store().gameState!.finances!.clientFieldwork?.at(-1)?.playerId).toBe(player.id);
    if (introduction) {
      store().delegateClientFieldwork(employee.id);
    } else {
      const cue = cards.find((c) => c.clarity !== "glimpse" && c.clarity !== "missed")!;
      const unknown = getEvidenceUnknownOptions(cue)[0];
      store().startReport(player.id);
      store().submitReport("note", "", [], [], undefined, {
        evidenceCardId: cue.id,
        claimOptionId: getEvidenceClaimOptions(cue)[0].id,
        confidence: "tentative",
        recommendation: "monitor",
        unknownOptionId: unknown.id,
        nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
      });
      const filed = Object.values(store().gameState!.reports).find((r) => r.playerId === player.id)!;
      expect(filed?.qualityScore).toBeGreaterThanOrEqual(50);
      store().deliverClientFieldwork(filed.id);
      expect(store().gameState!.finances!.clientFieldwork!.at(-1)!.status).toBe("delivered");
    }
    await saveGame(5, "After the touchline and client decisions", store().gameState!);
    store().loadGame((await loadGame(5))!);
    const saved = store().gameState!;
    expect(Boolean(saved.accessAgreements?.[receipt])).toBe(introduction);
    expect(saved.finances!.employees[0].currentAssignment?.fieldworkId).toBe(
      introduction ? offer.id : undefined,
    );
    expect(
      saved.finances!.transactions.filter((t) => t.referenceId === "fieldwork:" + offer.id),
    ).toHaveLength(introduction ? 0 : 1);
    expect(
      Object.values(saved.reflectionJournal)
        .flatMap((j) => j.evidenceCards ?? [])
        .filter((c) => c.sessionId === contested.id)
        .map((c) => c.id),
    ).toEqual(cards.map((c) => c.id));
    for (let week = 1; week <= 2; week++) {
      store().startWeekSimulation();
      await store().fastForwardWeek();
    }
    const outcome = store().gameState!;
    await saveGame(4, "After the second look", outcome);
    store().loadGame((await loadGame(4))!);
    const resumed = store().gameState!;
    const job = resumed.finances!.clientFieldwork!.at(-1)!;
    expect(job.staffNote?.employeeName).toBe(introduction ? employee.name : undefined);
    if (introduction) {
      expect(job.staffNote!.readings.length).toBeGreaterThan(0);
      store().verifyClientFieldwork();
      expect(store().gameState!.finances!.clientFieldwork!.at(-1)!.verifyingFrom).toEqual({
        season: 1,
        week: 3,
      });
    }
    expect(
      resumed.finances!.transactions.filter((t) => t.referenceId === "fieldwork:" + offer.id),
    ).toHaveLength(introduction ? 0 : 1);
    expect(
      resumed.finances!.employees.find((e) => e.id === employee.id)?.currentAssignment?.fieldworkId,
    ).toBeUndefined();
    expect(resumed.inbox.filter((m) => m.id === receipt)).toHaveLength(1);
    expect(resumed.unsignedYouth[youth.id].lastTouchlineDecision?.choice).toBe(choice);
    if (introduction) {
      const note = structuredClone(job.staffNote);
      store().delegateClientFieldwork(employee.id);
      expect(store().gameState!.finances!.clientFieldwork!.at(-1)!.staffNote).toEqual(note);
    }
  }
  expect(evidenceCounts[0]).toBeGreaterThan(0);
  expect(evidenceCounts[1]).toBeGreaterThan(evidenceCounts[0]);
}, 180_000);
