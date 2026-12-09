import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CareerPathChoicePanel } from "@/components/game/career/CareerPathChoicePanel";
import type { AlumniRecord, GameState, JobOffer, PlacementReport, PlayerMovementEvent, ScoutReport } from "@/engine/core/types";
import { attemptCareerTierAdvancement, canChooseCareerPath, getProfessionalPlacementReferences } from "@/engine/career/pathChoice";
import { acceptJobOffer } from "@/engine/career/progression";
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
    expect(canChooseCareerPath({ ...earned.scout, reportsSubmitted: 3 }, funded, state)).toBe(false);
    expect(canChooseCareerPath(earned.scout, { ...funded, balance: 499 }, state)).toBe(false);
    expect(canChooseCareerPath({ ...earned.scout, careerPathChosen: true }, funded, state)).toBe(false);
    expect(canChooseCareerPath({ ...earned.scout, id: "another-scout" }, funded, state)).toBe(false);
    expect(advance({ ...working, reportsSubmitted: 3 }).decision.blockers).toContain("reports");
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

  it("credits two completed Youth registrations once toward the report gate while preserving standing and cash", () => {
    const state = referenceState(signing("keeper", "city"), signing("wing", "city"));
    const working = { ...scout, reportsSubmitted: 4, reputation: 20 };
    const funded = { ...finances, balance: 1_000 };
    const advance = (candidate = working, accounts = funded, portfolio = state) =>
      attemptCareerTierAdvancement(candidate, accounts, "independentMilestone", portfolio);
    const earned = advance();
    expect(earned.decision.eligible).toBe(true);
    expect(earned.scout.careerTier).toBe(2);
    expect(canChooseCareerPath(earned.scout, { ...funded, balance: 500 }, state)).toBe(true);
    expect(canChooseCareerPath(earned.scout, { ...funded, balance: 499 }, state)).toBe(false);
    expect(advance(working, { ...funded, balance: 999 }).decision.blockers).toEqual(["balance"]);
    expect(advance({ ...working, reportsSubmitted: 3 }).decision.blockers).toEqual(["reports"]);
    expect(advance({ ...working, primarySpecialization: "firstTeam" }).decision.blockers).toEqual(["reports"]);
    expect(advance({ ...working, reputation: 18 }).decision.blockers).toEqual(["reputation"]);
    const duplicated = referenceState(signing("keeper", "city"));
    duplicated.alumniRecords.push({ ...duplicated.alumniRecords[0], id: "duplicated-keeper" });
    duplicated.playerMovementHistory.push({ ...duplicated.playerMovementHistory[0], id: "duplicated-registration" });
    expect(advance(working, funded, duplicated).decision.blockers).toEqual(["reports"]);
    expect(canChooseCareerPath(earned.scout, funded, duplicated)).toBe(false);
    expect(advance(working, funded, { ...state, playerMovementHistory: [] }).decision.blockers).toEqual(["reports"]);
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
  const legacyOffer: JobOffer = {
    id: "rive-offer", clubId: "rive", tier: 2, role: "Youth Scout", salary: 836,
    contractLength: 2, expiresWeek: 46,
  };
  const renderAt = (candidate: typeof scout, accounts = finances, portfolio = state) => {
    const eligible = canChooseCareerPath(candidate, accounts, portfolio);
    return renderToStaticMarkup(createElement(CareerPathChoicePanel, {
      gameState: {
        ...portfolio,
        scout: candidate,
        finances: accounts,
        seed: "career-references",
        fixtures: {},
        leagues: {
          cameroon: { id: "cameroon", country: "cameroon", name: "Cameroon league", shortName: "CM", tier: 1, clubIds: ["rive"], season: 1 },
        },
        clubs: {
          rive: { id: "rive", name: "Rive Sporting", shortName: "RIV", leagueId: "cameroon", reputation: 42, budget: 500_000,
            scoutingPhilosophy: "academyFirst", managerId: "manager", playerIds: [], youthAcademyRating: 12 },
        },
        jobOffers: [legacyOffer],
      },
      eligible,
      onClub: () => false,
      onIndependent: () => false,
    }));
  };
  const newcomer = { ...scout, reportsSubmitted: 5, reputation: 12 };
  const early = renderAt({ ...newcomer, reportsSubmitted: 4 }, { ...finances, balance: 800 });
  expect(early).toContain("Registered prospects 3/3");
  expect(early).toContain("Receiving clubs 2/2");
  expect(early).toContain("Professional reports on different players 4/4");
  expect(early).toContain("Cash on hand £800 · £1,000 needed to reach tier 2");
  expect(early).not.toContain("<button");
  const noRegistrations = renderAt({ ...newcomer, reportsSubmitted: 4 }, finances, referenceState());
  expect(noRegistrations).toContain("Professional reports on different players 4/5");
  expect(noRegistrations).toContain("When 2 of your recommended prospects complete registration, you can qualify with reports on 4 different players.");
  const shortOfCash = renderAt({ ...newcomer, careerTier: 2 }, { ...finances, balance: 499 });
  expect(shortOfCash).toContain("Cash on hand £499 · £500 needed to choose a path");
  expect(shortOfCash).not.toContain("<button");
  const earnedScout = { ...newcomer, careerTier: 2 as const, reportsSubmitted: 4 };
  const earned = renderAt(earnedScout);
  expect(earned).toContain("Club Scout");
  expect(earned).toContain("Rive Sporting");
  expect(earned).toContain("Cameroon");
  expect(earned).toContain("£836 per week");
  expect(earned).toContain("£2,000 club travel allowance");
  expect(earned).toContain("Accept club role");
  expect(earned).toContain("Independent Scout");
  const accepted = acceptJobOffer(earnedScout, legacyOffer, state.currentSeason).employmentContract!;
  expect(accepted).toMatchObject({
    weeklySalary: 836,
    startSeason: 2,
    endSeason: 4,
    performanceBonusRate: 0.05,
    educationBudget: 0,
    severanceWeeks: 4,
    travelBudget: 2_000,
  });
  expect(earned).toContain(`${accepted.objectives.reportsPerSeason} new cases with filed reports`);
  expect(earned).toContain(`${accepted.objectives.minimumAverageQuality}+ quality`);
  const signings = accepted.objectives.successfulRecommendations;
  expect(earned).toContain(`${signings} signing${signings === 1 ? "" : "s"}`);
  expect(earned).toContain("5% contract performance rate");
  expect(earned).toContain("No education budget");
  expect(earned).toContain("4 weeks severance");
  expect(renderAt({ ...newcomer, careerPathChosen: true })).toBe("");
});
