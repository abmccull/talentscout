import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CareerPathChoicePanel } from "@/components/game/career/CareerPathChoicePanel";
import type { AlumniRecord, GameState, PlacementReport, PlayerMovementEvent, ScoutReport } from "@/engine/core/types";
import { attemptCareerTierAdvancement, canChooseCareerPath, getProfessionalPlacementReferences } from "@/engine/career/pathChoice";
import { initializeFinances } from "@/engine/finance/expenses";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";

const scout = createScout({
  scoutFirstName: "Casey", scoutLastName: "Wood", scoutAge: 31, specialization: "youth",
  difficulty: "normal", worldSeed: "career-references", startingCountry: "england", selectedCountries: ["england"],
  skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
}, new RNG("career-references"));
const finances = initializeFinances(scout, "independent", "normal");
type ReferenceState = Pick<GameState, "scout" | "currentSeason" | "currentWeek" | "reports" | "placementReports" | "alumniRecords" | "playerMovementHistory">;

function signing(playerId: string, clubId: string) {
  const caseId = `case-${playerId}`;
  const report: ScoutReport = {
    id: `report-${playerId}`, caseId, playerId, scoutId: scout.id, submittedSeason: 1, submittedWeek: 42,
    attributeAssessments: [], strengths: [], weaknesses: [], conviction: "recommend", qualityScore: 75,
    estimatedValue: 0, summary: "Ready for this academy's pathway.", intendedClubId: clubId,
  };
  const pitch: PlacementReport = {
    id: `pitch-${playerId}`, unsignedYouthId: `youth-${playerId}`, caseId, reportId: report.id, scoutId: scout.id,
    targetClubId: clubId, conviction: "recommend", week: 43, season: 1, qualityScore: 75, clubResponse: "accepted",
  };
  const alumnus: AlumniRecord = {
    id: `alumnus-${playerId}`, playerId, caseId, placementReportId: pitch.id, originatingReportId: report.id,
    placedWeek: 2, placedSeason: 2, placedClubId: clubId, currentClubId: clubId, currentStatus: "academy",
    careerUpdates: [], careerSnapshots: [], seasonStats: [], milestones: [], becameContact: false,
  };
  const movement: PlayerMovementEvent = {
    id: `registration-${playerId}`, playerId, type: "youthSigning", toClubId: clubId,
    season: 2, week: 2, fee: 0,
  };
  return { report, pitch, alumnus, movement };
}

function referenceState(...signings: ReturnType<typeof signing>[]): ReferenceState {
  return {
    scout, currentSeason: 2, currentWeek: 8,
    reports: Object.fromEntries(signings.map(s => [s.report.id, s.report])),
    placementReports: Object.fromEntries(signings.map(s => [s.pitch.id, s.pitch])),
    alumniRecords: signings.map(s => s.alumnus),
    playerMovementHistory: signings.map(s => s.movement),
  };
}

function eligibleReferences() {
  return referenceState(signing("keeper", "city"), signing("wing", "city"), signing("forward", "vale"));
}

describe("career references from professional placements", () => {
  it("counts registrations for distinct players and original employers, including signings carrying no fee", () => {
    const state = eligibleReferences();
    state.alumniRecords[0].currentClubId = "transferred-away";
    state.alumniRecords.push({ ...state.alumniRecords[0], id: "duplicate-alumnus" });
    state.playerMovementHistory.push({ ...state.playerMovementHistory[0], id: "duplicate-registration" });
    expect(getProfessionalPlacementReferences(state)).toMatchObject({ players: 3, clubs: 2, eligible: true });
    const oneDestination = referenceState(signing("keeper", "city"), signing("wing", "city"), signing("forward", "city"));
    expect(getProfessionalPlacementReferences(oneDestination)).toMatchObject({ players: 3, clubs: 1, eligible: false });
    const twoPlayers = referenceState(signing("keeper", "city"), signing("wing", "vale"));
    expect(getProfessionalPlacementReferences(twoPlayers)).toMatchObject({ players: 2, clubs: 2, eligible: false });
  });

  it.each<[string, (state: ReferenceState) => void]>([
    ["an offer without a registration", s => { s.playerMovementHistory = []; }],
    ["a rejected pitch", s => { s.placementReports["pitch-wing"].clubResponse = "rejected"; }],
    ["another scout's pitch", s => { s.placementReports["pitch-wing"].scoutId = "other"; }],
    ["another scout's filed report", s => { s.reports["report-wing"].scoutId = "other"; }],
    ["a report on a different player", s => { s.reports["report-wing"].playerId = "other"; }],
    ["an unrelated linked report", s => { s.alumniRecords[0].originatingReportId = "different-report"; }],
    ["a different case", s => { s.placementReports["pitch-wing"].caseId = "other-case"; }],
    ["another player's registration", s => { s.playerMovementHistory[0].playerId = "other"; }],
    ["a different signing club", s => { s.playerMovementHistory[0].toClubId = "other"; }],
    ["a later same-club registration", s => { s.playerMovementHistory[0].week += 1; }],
    ["an adult transfer", s => { s.playerMovementHistory[0].type = "permanentTransfer"; }],
    ["a report filed after the signing", s => { Object.assign(s.reports["report-wing"], { submittedSeason: 2, submittedWeek: 3 }); }],
    ["a pitch sent after the signing", s => { Object.assign(s.placementReports["pitch-wing"], { season: 2, week: 3 }); }],
    ["a future registration", s => { s.currentWeek = 1; }],
  ])("rejects %s", (_label, invalidate) => {
    const state = referenceState(signing("wing", "vale"));
    invalidate(state);
    expect(getProfessionalPlacementReferences(state)).toMatchObject({ players: 0, clubs: 0, eligible: false });
  });

  it("credits a salaried scout's own signings independently of fees, current employment or the player's current club", () => {
    const state = eligibleReferences();
    state.scout = { ...state.scout, careerPath: "club", careerPathChosen: true, currentClubId: "subsequent-employer" };
    for (const record of state.alumniRecords) record.currentClubId = "later-destination";
    expect(getProfessionalPlacementReferences(state)).toEqual({ players: 3, clubs: 2, eligible: true });
  });

  it("accepts references in place of introductory reputation and preserves both paths' ordinary work and cash gates", () => {
    const state = eligibleReferences();
    const working = { ...scout, reportsSubmitted: 5, reputation: 12 };
    const funded = { ...finances, balance: 1000 };
    const advance = (candidate = working, accounts = funded) =>
      attemptCareerTierAdvancement(candidate, accounts, "independentMilestone", state);
    const earned = advance();
    expect(earned.decision.eligible).toBe(true);
    expect(earned.scout.careerTier).toBe(2);
    expect(canChooseCareerPath(earned.scout, { ...funded, balance: 500 }, state)).toBe(true);
    expect(canChooseCareerPath(working, funded, state)).toBe(false);
    expect(canChooseCareerPath({ ...earned.scout, reportsSubmitted: 4 }, funded, state)).toBe(false);
    expect(canChooseCareerPath(earned.scout, { ...funded, balance: 499 }, state)).toBe(false);
    expect(canChooseCareerPath({ ...earned.scout, careerPathChosen: true }, funded, state)).toBe(false);
    expect(canChooseCareerPath({ ...earned.scout, id: "another-scout" }, funded, state)).toBe(false);
    expect(advance({ ...working, reportsSubmitted: 4 }).decision.blockers).toContain("reports");
    expect(advance(working, { ...funded, balance: 999 }).decision.blockers).toContain("balance");
    expect(advance({ ...working, careerPath: "club" }).decision.blockers).toContain("careerPath");

    const oldCareer = referenceState();
    expect(canChooseCareerPath(earned.scout, funded, oldCareer)).toBe(false);
    expect(attemptCareerTierAdvancement(working, funded, "independentMilestone", oldCareer).decision.blockers).toContain("reputation");
    const recognized = { ...working, reputation: 20 };
    const ordinary = attemptCareerTierAdvancement(recognized, funded, "independentMilestone");
    expect(ordinary.decision.eligible).toBe(true);
    expect(canChooseCareerPath(ordinary.scout, funded)).toBe(true);
  });

  it("requires reputation, retainers and qualifications again on the established professional ladder", () => {
    const state = eligibleReferences();
    const established = { ...scout, careerTier: 2 as const, independentTier: 2 as const, reportsSubmitted: 50,
      reputation: 39, careerPathChosen: true };
    const funded = { ...finances, independentTier: 2 as const, balance: 20_000 };
    const result = attemptCareerTierAdvancement(established, funded, "independentMilestone", state);
    expect(result.scout.careerTier).toBe(2);
    expect(result.decision.blockers).toEqual(expect.arrayContaining(["reputation", "retainers"]));
    const next = attemptCareerTierAdvancement({ ...established, reputation: 90, careerTier: 3, independentTier: 3 },
      { ...funded, independentTier: 3, completedCourses: [] }, "independentMilestone", state);
    expect(next.decision.blockers).toContain("qualification");
  });
});

it("shows both earned paths and their live qualifying references in Career", () => {
  const state = eligibleReferences();
  const renderAt = (candidate: typeof scout) => {
    const eligible = canChooseCareerPath(candidate, finances, state);
    return renderToStaticMarkup(createElement(CareerPathChoicePanel, {
      gameState: { ...state, scout: candidate, finances }, eligible, onClub() {}, onIndependent() {},
    }));
  };
  const newcomer = { ...scout, reportsSubmitted: 5, reputation: 12 };
  const early = renderAt(newcomer);
  expect(early).toContain("Registered prospects 3/3");
  expect(early).toContain("Receiving clubs 2/2");
  expect(early).not.toContain("<button");
  const earned = renderAt({ ...newcomer, careerTier: 2 });
  expect(earned).toContain("Club Scout");
  expect(earned).toContain("Independent Scout");
  expect(renderAt({ ...newcomer, careerPathChosen: true })).toBe("");
});
