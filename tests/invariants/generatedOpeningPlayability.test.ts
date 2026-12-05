import { afterEach, describe, expect, it, vi } from "vitest";
import type { InitialAssessmentInput } from "@/engine/core/types";
import {
  SCOUTING_QUESTIONS,
  buildInitialAssessment,
  getEvidenceClaimOptions,
  getEvidenceNextTestOptions,
  getEvidenceUnknownOptions,
} from "@/engine/scout/evidenceModel";
import { useGameStore } from "@/stores/gameStore";
import { useTutorialStore } from "@/stores/tutorialStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";
import { buildReportWriterStatus } from "@/components/game/reportWriterStatus";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: {
    mods: { toArray: async () => [] },
    leaderboard: { put: async () => undefined, clear: async () => undefined },
  },
}));

afterEach(() => {
  resetGameplayAutosaveWatermark();
  useGameStore.setState({ gameState: null, activeSession: null, lastReflectionResult: null });
});

describe("generated opening playability", () => {
  it("can resume a whole-play opening and file a private pass from a limited account", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Opening", scoutLastName: "Scout", scoutAge: 24,
      specialization: "youth", difficulty: "normal", worldSeed: "opening-identity-0",
      selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
      openingMode: "tutorial", guideFirstHour: true,
    });
    const setup = useGameStore.getState().activeSession!;
    useGameStore.getState().beginSession();
    const saved=structuredClone(useGameStore.getState().gameState!);
    const original=structuredClone(useGameStore.getState().activeSession!.fieldAccount!.witnessed);
    useGameStore.getState().loadGame(saved);
    expect(useGameStore.getState().activeSession!.fieldAccount!.witnessed).toEqual(original);
    const desk=useGameStore.getState;
    let fact=desk().activeSession!.fieldAccount!.witnessed.at(-1)!.facts.find(f=>f.subject?.playerId);
    for(let step=1; !fact && step<setup.phases.length; step++){
      desk().chooseFieldFocus(null);
      desk().advanceSessionPhase();
      fact=desk().activeSession!.fieldAccount!.witnessed.at(-1)!.facts.find(f=>f.subject?.playerId);
    }
    expect(fact?.vantage).toBe("wide");
    const subject=fact!.subject!.playerId!;
    expect(desk().fileFieldFact(fact!.factId)).toBe(true);
    expect(desk().addFieldReading(fact!.factId,{reaction:"needs_more_data",interpretation:"noConclusion",
      note:"I could see the outcome from here, but not the player's decision.",nextTest:"See the same job up close."})).toBe(true);
    expect(desk().finishFieldwork(subject)).toBe(true);
    expect(useGameStore.getState().activeSession === null).toBe(true);
    const completed = useGameStore.getState().gameState!;
    const observations = Object.values(completed.observations).filter((entry) => entry.playerId === subject);
    expect(observations).toHaveLength(1);
    expect(observations[0].attributeReadings).toEqual([]);
    expect(observations[0].abilityReading).toBeUndefined();
    expect(observations[0].revealedPersonalityTrait).toBeUndefined();
    expect(observations[0].updatedPersonalityProfile).toBeUndefined();
    const cards = Object.values(completed.reflectionJournal).flatMap((entry) => entry.evidenceCards ?? [])
      .filter((card) => card.playerId === subject);
    expect(cards.every((card) => card.attributesHinted.length === 0)).toBe(true);
    const card = cards[0];
    const unknown = getEvidenceUnknownOptions(card)[0];
    const assessment: InitialAssessmentInput = {
      evidenceCardId: card.id, claimOptionId: getEvidenceClaimOptions(card)[0].id,
      unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
      confidence: "tentative", recommendation: "pass",
    };
    const result = buildInitialAssessment(assessment, cards);
    expect(result.valid).toBe(true);
    expect(result.assessment?.claims[0].support).toBe("withheld");
    expect(buildReportWriterStatus({
      mode: "opening", hasObservations: observations.length > 0, hasFreshEvidence: observations.length > 0,
      hasSummary: Boolean(result.assessment?.generatedSummary), initialAssessmentReady: result.valid, openingDecisionCount: 0,
    }).canSubmit).toBe(true);
    useGameStore.getState().resolveOpeningDiscoveryChoice("protect");
    const beforeFiling = useGameStore.getState().gameState!;
    useGameStore.getState().submitReport("note", "", [], [], undefined, assessment);
    const afterFiling = useGameStore.getState().gameState!;
    const reports = Object.values(afterFiling.reports).filter((report) => report.playerId === subject);
    expect(reports).toHaveLength(1);
    expect(reports[0].recommendedAction).toBe("pass");
    expect(reports[0].attributeAssessments).toEqual([]);
    expect(reports[0].perceivedCAStars).toBeUndefined();
    expect(reports[0].perceivedPARange).toBeUndefined();
    expect(afterFiling.scout.reputation).toBe(beforeFiling.scout.reputation);
    expect(afterFiling.scout.skills).toEqual(beforeFiling.scout.skills);
    expect(afterFiling.scout.skillXp).toEqual(beforeFiling.scout.skillXp);
    expect(useGameStore.getState().pendingListingReportId).toBeNull();
    expect(afterFiling.openingCase?.stage).toBe("complete");
    expect(useTutorialStore.getState().currentGuidedTask).toBe("advancedWeek");
    useGameStore.getState().setScreen("calendar");
    expect(useGameStore.getState().currentScreen).toBe("calendar");
    useGameStore.getState().submitReport("note", "", [], [], undefined, assessment);
    expect(Object.values(useGameStore.getState().gameState!.reports).filter((report) => report.playerId === subject)).toHaveLength(1);
  }, 30_000);

  it.each(Array.from({ length: 20 }, (_, index) => `opening-identity-${index}`))(
    "%s preserves honest evidence and reaches an initial report through real actions",
    async (worldSeed) => {
      await useGameStore.getState().startNewGame({
        scoutFirstName: "Opening", scoutLastName: "Scout", scoutAge: 24,
        specialization: "youth", difficulty: "normal", worldSeed,
        selectedCountries: ["england"], startingCountry: "england", nationality: "English",
        skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
        originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
        openingMode: "tutorial", guideFirstHour: true,
      });
      const opening = useGameStore.getState().gameState!.openingCase!;
      const setup = useGameStore.getState().activeSession!;
      expect(opening.stage).toBe("observation");
      expect(setup.mode).toBe("fullObservation");
      const moments = setup.phases.flatMap((phase) => phase.moments);
      expect(new Set(moments.map((moment) => moment.id)).size).toBe(moments.length);
      const question = SCOUTING_QUESTIONS.find((entry) => entry.id === setup.scoutingQuestionId)!;
      expect(question).toBeDefined();

      const desk=useGameStore.getState;
      desk().beginSession();
      const trace:string[]=[];
      expect(setup.fieldAccount?.version).toBe(1);
      const other=desk().activeSession!.fieldAccount!.participants.find(p=>p.playerId && p.playerId!==opening.playerId)!;
      expect(other).toBeDefined();
      let selected:string|undefined;
      for(let step=0;step<setup.phases.length;step++){
        const session=desk().activeSession!;
        expect(session.currentPhaseIndex).toBe(step);
        const window=session.fieldAccount!.witnessed.at(-1)!;
        // Selection uses the admitted account and the supplied roster only. A target may stay quiet.
        const action=window.facts.find(f=>f.subject?.playerId && f.subject.playerId!==opening.playerId);
        if(action){
          selected=action.subject!.playerId!;
          expect(desk().fileFieldFact(action.factId)).toBe(true);
          trace.push(action.factId);
          expect(desk().addFieldReading(action.factId,{reaction:"interesting",interpretation:"noConclusion",
            note:"Keep this as a working lead.",nextTest:"Watch the response against a different press."})).toBe(true);
          break;
        }
        if(step+1<setup.phases.length){
          desk().chooseFieldFocus(other.alias);
          expect(desk().activeSession!.fieldAccount!.witnessed.at(-1)).toEqual(window);
          desk().advanceSessionPhase();
        }
      }
      expect(selected,worldSeed+" should present a legal opportunity to name a different candidate").toBeDefined();
      const playerId=selected!;
      expect(desk().finishFieldwork(playerId)).toBe(true);
      expect(useGameStore.getState().activeSession).toBeNull();
      const completed = useGameStore.getState().gameState!;
      const observations = Object.values(completed.observations).filter((entry) => entry.playerId === playerId);
      const cards = Object.values(completed.reflectionJournal).flatMap((entry) => entry.evidenceCards ?? [])
        .filter((card) => card.playerId === playerId);
      const diagnostics = `${worldSeed}: observations=${observations.length}, cards=${cards.length}, stage=${completed.openingCase?.stage}; ${JSON.stringify(trace)}`;
      // These are the real profile/report gates. A weak opening must either satisfy
      // them honestly or gain an explicit recovery path instead of forced signal.
      expect(observations.length, diagnostics).toBeGreaterThan(0);
      expect(cards.length, diagnostics).toBeGreaterThan(0);
      expect(completed.openingCase?.playerId).toBe(playerId);
      expect(completed.openingCase?.stage).toBe("decision");
      useGameStore.getState().resolveOpeningDiscoveryChoice("verify");
      expect(useGameStore.getState().currentScreen).toBe("reportWriter");

      const card = cards.find((entry) => entry.clarity !== "glimpse" && entry.clarity !== "missed") ?? cards[0];
      const unknown = getEvidenceUnknownOptions(card)[0];
      const assessment: InitialAssessmentInput = {
        evidenceCardId: card.id,
        claimOptionId: getEvidenceClaimOptions(card)[0].id,
        unknownOptionId: unknown.id,
        nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
        confidence: "tentative", recommendation: "monitor",
      };
      expect(buildInitialAssessment(assessment, cards).valid, diagnostics).toBe(true);
      useGameStore.getState().submitReport("note", "", [], [], undefined, assessment);
      const reports = Object.values(useGameStore.getState().gameState!.reports)
        .filter((report) => report.playerId === playerId);
      expect(reports, diagnostics).toHaveLength(1);
    },
    30_000,
  );
});
