import { beforeAll, describe, expect, it, vi } from "vitest";
import type { GameState, ScoutReport } from "@/engine/core/types";
import { canPitchPlacementReport } from "@/engine/reports/reportAudience";
import { ensureScoutingCaseForReport } from "@/engine/reports/scoutingCases";
import { selectLiveInboxActionMessages, selectOfferedInboxCareerDecisions } from "@/engine/world/inboxActionAuthority";
import { buildCaseWorkActivity, getCommissionDisclosureRisk, settleProfessionalCaseWork } from "@/engine/youth/caseWork";
import { applyProfessionalCaseOpportunityActivity, getActiveProfessionalCaseOpportunities } from "@/engine/youth/professionalCaseOpportunities";
import { createVeteranPrologueCase } from "@/engine/youth/veteranPrologue";
import type { VeteranPrologueTemplateId } from "@/engine/youth/veteranPrologueTypes";
import { processNewWeekConsequences } from "@/stores/actions/weeklyWorldProgression";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined } },
}));

let initial: GameState;

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Case", scoutLastName: "Scout", scoutAge: 29, specialization: "youth",
    difficulty: "normal", worldSeed: "veteran-case-follow-through", selectedCountries: ["england"],
    startingCountry: "england", nationality: "English",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  initial = useGameStore.getState().gameState!;
}, 90_000);

function prepare(templateId: VeteranPrologueTemplateId, recommendedAction?: ScoutReport["recommendedAction"]) {
  const prologue = createVeteranPrologueCase({
    seed: `follow-through-${templateId}`, templateId, scout: initial.scout,
    unsignedYouth: initial.unsignedYouth, contacts: initial.contacts,
    youthRecruitmentBriefs: initial.youthRecruitmentBriefs,
    preferredCountry: "england", week: 1, season: 1,
  });
  if (!prologue) throw new Error(`Expected a ${templateId} opening`);
  const club = Object.values(initial.clubs)[0];
  const opening = {
    ...prologue.openingCase, calledClubId: club.id, stage: "complete" as const,
    selectedChoiceId: "protect" as const, discoveryRecordCreated: true,
  };
  const authored = ensureScoutingCaseForReport(initial.scoutingCases, {
    id: "opening-report", playerId: opening.playerId, scoutId: initial.scout.id,
    submittedWeek: 1, submittedSeason: 1, recommendedAction,
  } as ScoutReport);
  const state: GameState = {
    ...initial, openingCase: opening, currentWeek: 2,
    veteranPrologue: { ...prologue, openingCase: opening },
    scoutingCases: authored.scoutingCases, reports: { [authored.report.id]: authored.report },
  };
  return { state, club, caseId: authored.scoutingCase.id, opening, decisionId: `decision:veteran-follow-through:${opening.id}` };
}

function choose(state: GameState, decisionId: string, optionId: string) {
  useGameStore.setState({ gameState: state });
  useGameStore.getState().resolveConsequenceDecision(decisionId, optionId);
  return useGameStore.getState().gameState!;
}

describe("veteran opening story follow-through", () => {
  it("links the original authored case to one Inbox choice and keeps the dossier private", () => {
    const { state, caseId, decisionId, opening, club } = prepare("family-discretion");
    const offered = processNewWeekConsequences(state);
    expect(selectOfferedInboxCareerDecisions(offered)).toContainEqual(expect.objectContaining({ id: decisionId, source: { kind: "professionalCase", id: caseId } }));
    expect(selectLiveInboxActionMessages(offered).find((message) => message.relatedId === decisionId)?.body).toContain("Honor the private window");
    expect(offered.scoutingCases[caseId].professionalContext?.judgmentDecisionIds).toContain(decisionId);
    expect(processNewWeekConsequences(offered).inbox.filter((message) => message.relatedId === decisionId)).toHaveLength(1);

    const privateFile = choose(offered, decisionId, "keep-private");
    const promise = getCommissionDisclosureRisk(privateFile, opening.playerId, club.id);
    expect(promise).toMatchObject({ kind: "confidentiality", dueAt: { season: 1, week: 5 } });
    expect(selectLiveInboxActionMessages(privateFile).some((message) => message.relatedId === decisionId)).toBe(false);

    const welfare = choose(offered, decisionId, "welfare-first");
    const welfarePromise = Object.values(welfare.consequenceState.obligations).find((entry) => entry.kind === "welfareUpdate")!;
    const meeting = buildCaseWorkActivity(welfarePromise)!;
    expect(meeting).toMatchObject({ type: "parentCoachMeeting", targetId: opening.playerId });
    const fulfilled = settleProfessionalCaseWork(welfare, [meeting], { season: 1, week: 3 });
    expect(fulfilled.consequenceState.obligations[welfarePromise.id].status).toBe("fulfilled");
    expect(getCommissionDisclosureRisk(fulfilled, opening.playerId, club.id)).toBeDefined();
  });

  it("opens only a rewatch booking if the scout chooses to test the academy release", () => {
    const { state, decisionId, opening, caseId } = prepare("released-academy-player");
    const offered = processNewWeekConsequences(state);
    const selected = choose(offered, decisionId, "second-watch");
    const callbackId = selected.consequenceState.decisions[decisionId].consequenceIds[0];
    expect(selected.consequenceState.consequences[callbackId]).toMatchObject({ status: "pending", dueAt: { season: 1, week: 3 } });
    const nextWeek = processNewWeekConsequences({ ...selected, currentWeek: 3 });
    expect(nextWeek.consequenceState.consequences[callbackId]).toMatchObject({ status: "applied" });
    const [window] = getActiveProfessionalCaseOpportunities(nextWeek).filter((entry) => entry.caseId === caseId);
    expect(window).toMatchObject({ playerId: opening.playerId, activityTypes: ["followUpSession"] });
    expect(nextWeek.inbox.find((message) => message.id.startsWith("professional-case-callback:") && message.relatedId === opening.playerId)?.body).toContain("second-watch window is open");
    expect(processNewWeekConsequences(nextWeek).inbox.filter((message) => message.id.startsWith("professional-case-callback:") && message.relatedId === opening.playerId)).toHaveLength(1);
    const attended = applyProfessionalCaseOpportunityActivity(nextWeek, "followUpSession", opening.playerId);
    expect(attended.consequenceState.opportunityLocks[window.lock.id].status).toBe("consumed");

    const rebuild = choose(offered, decisionId, "rebuild-pathway");
    const assignment = Object.values(rebuild.consequenceState.obligations).find((entry) => entry.kind === "pathwayRebuild")!;
    expect(buildCaseWorkActivity(assignment)).toMatchObject({ type: "writeReport", targetId: opening.playerId });
    const otherNextWeek = processNewWeekConsequences({ ...rebuild, currentWeek: 3 });
    expect(getActiveProfessionalCaseOpportunities(otherNextWeek).some((entry) => entry.caseId === caseId)).toBe(false);
  });

  it("honors the selected disclosure boundary for the rival case without inventing a delivery", () => {
    const { state, decisionId, club, opening } = prepare("rival-already-watching");
    const offered = processNewWeekConsequences(state);
    const restricted = choose(offered, decisionId, "one-club");
    const otherClub = Object.values(restricted.clubs).find((candidate) => candidate.id !== club.id)!;
    expect(getCommissionDisclosureRisk(restricted, opening.playerId, club.id)).toBeUndefined();
    expect(getCommissionDisclosureRisk(restricted, opening.playerId, otherClub.id)?.creditor.id).toBe(club.id);
    expect(canPitchPlacementReport(restricted, restricted.reports["opening-report"], club.id)).toBe(true);
    expect(canPitchPlacementReport(restricted, restricted.reports["opening-report"], otherClub.id)).toBe(false);
    expect(restricted.reportDeliveries).toEqual(state.reportDeliveries);
    const privateFile = choose(offered, decisionId, "protect-source");
    expect(getCommissionDisclosureRisk(privateFile, opening.playerId, club.id)?.creditor.id).toBe(opening.sourceContactId ?? "tommy-reyes");
  });

  it("does not invent a commitment from an expired offer or reopen a filed pass", () => {
    const { state, decisionId } = prepare("family-discretion");
    const offered = processNewWeekConsequences(state);
    const expired = processNewWeekConsequences({ ...offered, currentWeek: 3 });
    expect(expired.consequenceState.decisions[decisionId].status).toBe("expired");
    expect(selectLiveInboxActionMessages(expired).some((message) => message.relatedId === decisionId)).toBe(false);
    expect(Object.values(expired.consequenceState.obligations).some((entry) => entry.sourceDecisionId === decisionId)).toBe(false);

    const passed = prepare("family-discretion", "pass");
    expect(processNewWeekConsequences(passed.state).consequenceState.decisions[passed.decisionId]).toBeUndefined();
  });
});
