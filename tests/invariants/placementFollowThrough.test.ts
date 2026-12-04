import { expect, it } from "vitest";
import type { AlumniRecord, GameState, LoanDeal, LoanRecommendation, PlayerMatchRating } from "@/engine/core/types";
import type { SimulatedFixture } from "@/engine/core/weekly/types";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import { rememberAcademyRecommendation, rememberSeniorRecommendation, academyPitchRecommendation } from "@/engine/finance/placementRecommendationMemory";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";
import { enquirePlacementMinutes, minutesConversationKey, settlePlacementMinutesReplies } from "@/engine/finance/placementFollowThrough";
import { isPlacementFollowThroughBook } from "@/engine/finance/placementFollowThroughValidation";
import { settleAgencyPlacementWeek } from "@/engine/finance/agencyPlacementMilestones";
import type { AgencyPlacementAgreement, AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";
import { placementScoutingRecord } from "@/engine/finance/placementScoutingRecord";
import { registeredAgencyLoans } from "@/engine/finance/agencyLoanPlacements";
import { selectPlayerPortfolio } from "@/engine/youth/playerPortfolio";
import { selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";

const club = "abstract-a", id = club + "-10", other = "abstract-b";
const date = (week: number) => ({ season: 3, week });
const key = minutesConversationKey(id, club);
function minutesFixture(week: number, minutes: number): SimulatedFixture {
  const fixtureId = "fixture-" + week;
  return { id: fixtureId, played: true, season: 3, week, homeClubId: club, awayClubId: other, leagueId: "league-abstract",
    homeGoals: 1, awayGoals: 0, attendance: 1200, weather: "clear", playerRatings: { [id]: { fixtureId, playerId: id, fixtureSide: "home",
      started: minutes === 90, minutesPlayed: minutes, stats: {}, rating: 7, source: "simulated", eventCount: 0 } } };
}
function enquiryState(minutes = 10) {
  const f = minutesFixture(5, minutes);
  const alumnus: AlumniRecord = { id: "alumnus", playerId: id, placedClubId: club, currentClubId: club, placedWeek: 2, placedSeason: 3,
    currentStatus: "firstTeam", milestones: [], careerSnapshots: [], careerUpdates: [], seasonStats: [], becameContact: false };
  const s = minimalGameState({ ...buildAbstractCompetitionHarness(), currentSeason: 3, currentWeek: 5,
    scout: { id: "scout", careerPath: "independent" } as GameState["scout"], schedule: { completed: false } as GameState["schedule"],
    inbox: [], playerMovementHistory: [], unsignedYouth: {}, alumniRecords: [alumnus], fixtures: { [f.id]: f }, matchRatings: { [f.id]: f.playerRatings! },
    finances: { careerPath: "independent", balance: 500, transactions: [] } as unknown as GameState["finances"],
    managerProfiles: { [club]: { clubId: club, managerId: "coach", managerName: "Pat Beck", preference: "balanced", reportInfluence: 0.6, preferredFormation: "4-3-3" } } });
  s.clubs[club].managerId = "coach";
  return s;
}
const quote = { id: "quote", playerId: id, sourceId: "intro", clubId: club, quoted: date(2) } as AgencyPlacementQuote;
function footballReading() {
  const state = enquiryState();
  const reason = "The smaller club will give him chances to receive facing goal.";
  const pref = { season: 3, week: 1, vacancyId: "vacancy", clubId: club, position: "CM" as const, reviewerId: state.scout.id,
    candidateIds: [id, "other"] as [string, string], preferredId: id, reason, sourceRefs: [{ playerId: id, ...date(1),
      sourceId: "match-record-9", observer: "Ana Costa", detail: "Opened his body and played through the press." }] };
  state.trialComparisons = { vacancy: pref };
  state.seniorIntroductions = { intro: { id: "intro", playerId: id, clubId: club, scoutId: state.scout.id, quoted: quote, status: "open",
    sent: date(2), source: { kind: "report", id: "report" }, vacancyTrial: { callId: "vacancy" } } as SeniorIntroduction };
  return { state, pref };
}

it("freezes the chosen comparison, its real observer and cited football before the report changes", () => {
  const { state, pref } = footballReading();
  const sent = rememberSeniorRecommendation(state, "intro");
  expect(rememberSeniorRecommendation(sent, "intro")).toBe(sent);
  const restored: GameState = JSON.parse(JSON.stringify(sent));
  restored.trialComparisons!.vacancy.reason = "A later opinion.";
  restored.trialComparisons!.vacancy.preferredId = "other";
  expect(placementScoutingRecord(restored, quote)?.recommendation).toMatchObject({ judgment: { date: date(1), reason: pref.reason },
    witness: { name: "Ana Costa", sourceId: "match-record-9" } });
  expect(isPlacementFollowThroughBook(restored.placementFollowThrough)).toBe(true);
  expect(placementScoutingRecord(restored, { ...quote, clubId: other })).toBeUndefined();
});

it("keeps the academy comparison with the nominated report, destination and trial window", () => {
  const { state } = footballReading();
  state.currentWeek = 3;
  const trialist = { playerId: id, youthId: "youth", name: "Test keeper" };
  state.finances!.goalkeeperMandate = { id: "vacancy", clubId: club, season: 3, country: "england", openingWeek: 1, deadlineWeek: 7,
    status: "answered", vacancy: "expected", closingWeek: 9, keeper: { ...trialist, playerId: "club-choice" }, winger: trialist,
    initialKeeperIds: [], academyKeeperIds: [], visits: [], assessmentFee: 50, reservedExpenses: 0, history: [],
    advice: { verdict: "recommend", week: 3, sourceIds: [], alternative: { prospect: trialist, reportId: "prop", observationIds: [] } } };
  state.reports = { prop: { id: "prop", playerId: id, scoutId: state.scout.id, submittedSeason: 3, submittedWeek: 2,
    attributeAssessments: [], strengths: [], weaknesses: [], conviction: "recommend", summary: "Caught under pressure.", estimatedValue: 300, qualityScore: 60 } };
  const saved = rememberAcademyRecommendation(state);
  saved.placementReports = { pitch: { id: "pitch", targetClubId: club, unsignedYouthId: "youth", week: 4, season: 3,
    scoutId: saved.scout.id, reportId: "prop", conviction: "recommend", qualityScore: 60 } };
  expect(academyPitchRecommendation(saved, "pitch", id)?.judgment?.fromComparison).toBe(true);
  expect(academyPitchRecommendation({ ...saved, placementReports: { pitch: { ...saved.placementReports.pitch, week: 12 } } }, "pitch", id)?.judgment?.fromComparison).toBeUndefined();
  expect(academyPitchRecommendation({ ...saved, placementReports: { pitch: { ...saved.placementReports.pitch, targetClubId: other } } }, "pitch", id)?.judgment?.fromComparison).toBeUndefined();
});

it("lets the placement club answer a verified low-minutes call and sends one later fixture result", () => {
  const state = enquiryState(10);
  const bank = state.finances!.balance;
  const saved = enquirePlacementMinutes(state,id,club);
  expect(saved.placementFollowThrough?.minutesCalls?.[key]).toMatchObject({ speaker: "Pat Beck", fixtures: [{ minutes: 10 }] });
  expect(saved.finances!.balance).toBe(bank);
  expect(enquirePlacementMinutes(saved,id,club)).toBe(saved);
  expect(enquirePlacementMinutes(saved,id,other)).toBe(saved);
  const reloaded: GameState = JSON.parse(JSON.stringify(saved));
  const next = minutesFixture(6, 72);
  reloaded.currentWeek = 6; reloaded.fixtures[next.id] = next; reloaded.matchRatings[next.id] = next.playerRatings!;
  const reviewed = settlePlacementMinutesReplies(reloaded);
  expect(reviewed.placementFollowThrough?.minutesCalls?.[key].update).toMatchObject({ sourceId: next.id, detail: expect.stringContaining("72 senior minutes") });
  expect(reviewed.inbox).toHaveLength(1);
  expect(isPlacementFollowThroughBook(reviewed.placementFollowThrough)).toBe(true);
  expect(settlePlacementMinutesReplies(reviewed)).toBe(reviewed);
  expect(enquirePlacementMinutes(enquiryState(90),id,club).placementFollowThrough).toBeUndefined();
  const incomplete = enquiryState(10); incomplete.matchRatings = {};
  expect(enquirePlacementMinutes(incomplete,id,club)).toBe(incomplete);
});

it("carries the final fixture across a season boundary with signed team-sheet evidence", () => {
  const state = enquirePlacementMinutes(enquiryState(12),id,club);
  const archived = { ...state, currentWeek: 1, currentSeason: 4, fixtures: {}, matchRatings: {} };
  const end = { ...state, currentWeek: 7 };
  const reply = settlePlacementMinutesReplies(archived, end, [minutesFixture(7,24)]);
  expect(reply.placementFollowThrough?.minutesCalls?.[key].update?.date).toEqual(date(7));
  expect(reply.placementFollowThrough?.minutesCalls?.[key].update?.detail).toContain("24 senior minutes");
});

it("waits for a new sheet when the owner makes the call before a second match in the same week", () => {
  const state = enquirePlacementMinutes(enquiryState(18),id,club);
  expect(settlePlacementMinutesReplies(state)).toBe(state);
  const f = minutesFixture(5,70);
  const later: SimulatedFixture = { ...f, id: "evening-match", playerRatings: {
    [id]: { ...f.playerRatings![id], fixtureId: "evening-match" },
  } };
  const next = { ...state, fixtures: { ...state.fixtures, [later.id]: later }, matchRatings: { ...state.matchRatings, [later.id]: later.playerRatings! } };
  const updated = settlePlacementMinutesReplies(next);
  expect(updated.placementFollowThrough?.minutesCalls?.[key].update).toMatchObject({ sourceId: later.id, date: date(5) });
});

it("retains a dated first appearance for a guarantee-only signing without awarding new cash", () => {
  const state = enquiryState(14);
  const agreement = { ...quote, id: "contract", movementId: "registered", signed: date(2), clauses: [], trackFirstAppearance: true } as unknown as AgencyPlacementAgreement;
  state.finances!.agencyPlacementAgreements = [agreement];
  const next = { ...state, currentWeek: 6 };
  const fixture = minutesFixture(5,14);
  const events = { fixturesPlayed: [fixture], endOfSeasonTriggered: false };
  const after = settleAgencyPlacementWeek(state,next,events);
  const record = after.placementFollowThrough?.firstAppearances?.contract;
  expect(record).toMatchObject({ fixtureId: fixture.id, minutes: 14, date: date(5) });
  expect(after.finances!.balance).toBe(state.finances!.balance);
  expect(settleAgencyPlacementWeek(state, after, events).placementFollowThrough?.firstAppearances?.contract).toEqual(record);
  const wrongSide: SimulatedFixture = { ...fixture, playerRatings: { [id]: { ...fixture.playerRatings![id], fixtureSide: "away" } as PlayerMatchRating } };
  const noOldSheet = { ...state, fixtures: {}, matchRatings: {} };
  expect(settleAgencyPlacementWeek(noOldSheet,next,{ ...events, fixturesPlayed: [wrongSide] }).placementFollowThrough).toBeUndefined();
});

it("carries an actual agency loan through the host's minutes and the return to its parent club with zero agency receipts", () => {
  const s = enquiryState(12);
  s.alumniRecords = [];
  const loan: LoanDeal = { id: "deal", playerId: id, parentClubId: other, loanClubId: club, startSeason: 3, startWeek: 2,
    endSeason: 3, endWeek: 18, status: "active", agreedPlayingTime: "regular", scoutId: s.scout.id,
    loanFee: 1280, wageContribution: 50, recallClause: true };
  const rec: LoanRecommendation = { id: "nomination", scoutId: s.scout.id, targetClubId: club, playerId: id, season: 3, week: 1,
    status: "accepted", rationale: "playing-time", suggestedDuration: 16, suggestedWageContribution: 50, reputationApplied: false,
    loanDealId: loan.id, agencyTrial: { callId: "vacancy", date: date(2), expires: date(8), position: "CM", reportId: "report",
      ownerClubId: other, enquiryId: "call", incumbentIds: [], status: "passed" } };
  s.loanRecommendations = [rec];
  s.activeLoans = [loan];
  s.players[id].contractClubId = other; s.players[id].onLoan = true; s.players[id].loanParentClubId = other;
  expect(selectPlayerPortfolio(s)).toEqual([]);
  s.playerMovementHistory = [{ id: "posted", type: "loanStart", ...date(2), fromClubId: other, toClubId: club, contractClubId: other,
    playerId: id, loanDealId: loan.id, fee: 1280 }];
  expect(registeredAgencyLoans({ ...s, activeLoans: [{ ...loan, scoutId: "different" }] })).toEqual([]);
  expect(registeredAgencyLoans({ ...s, loanRecommendations: [{ ...rec, status: "pending" }] })).toEqual([]);
  const stillHere = settlePlacementMinutesReplies(s);
  expect(stillHere.placementFollowThrough?.firstAppearances?.posted).toMatchObject({ minutes: 12 });
  expect(selectPlayerPortfolio(stillHere)[0]).toMatchObject({ playerId: id, status: "loaned", placementClubIds: [club] });
  expect(enquirePlacementMinutes(stillHere,id,club).placementFollowThrough?.minutesCalls?.[key]).toBeDefined();
  const end: GameState = JSON.parse(JSON.stringify(stillHere));
  end.activeLoans = []; end.loanHistory = []; end.loanRecommendations = []; end.playerMovementHistory = [];
  end.players[id].clubId = other; end.players[id].onLoan = false;
  expect(registeredAgencyLoans(end)).toContainEqual(expect.objectContaining({ role: "regular", clubId: club, parentClubId: other, clubLoanFee: 1280 }));
  expect(selectPlayerPortfolio(end)[0]?.currentClubId).toBe(other);
  expect(enquirePlacementMinutes(end,id,club)).toBe(end);
  expect(end.finances!.balance).toBe(s.finances!.balance);
  expect(selectPlayerPortfolioEarnings(end).players.map(p => p.totalEarned)).toEqual([]);
  expect(isPlacementFollowThroughBook(end.placementFollowThrough)).toBe(true);
});
