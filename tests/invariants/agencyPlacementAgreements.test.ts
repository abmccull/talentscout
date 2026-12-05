import { describe, expect, it } from "vitest";
import type { Club, GameState, Player, PlayerMovementEvent } from "@/engine/core/types";
import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";
import { agencyPlacementLiability, agencyTeamContributionMinutes, closeAgencyResale,
  collectAgencyPlacementPayments, expireAgencyPlacementClause, quoteAgencyPlacement,
  recordAgencyClauseEvidence, registerAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";
import { calculateSpecMonthlyBonus } from "@/engine/finance/specializationIncome";
import { getEmployeeTrackRecord, recordStaffYouthRegistration } from "@/engine/finance/employeeTrackRecord";

const host = "north";
const playerId = "p";
const signed = { season: 1, week: 5 };
const registration: PlayerMovementEvent = { id: "sign:p", playerId, type: "youthSigning", toClubId: host, ...signed };
const request = { clubId: host, playerId, pathway: "firstTeam" as const, sourceId: "instruction" };
function makeState(club: Partial<Club> = {}, player: Partial<Player> = {}): GameState {
  return {
    currentSeason: 1, currentWeek: 4, scout: { careerPath: "independent" },
    clubs: { [host]: { id: host, name: "North", reputation: 60, budget: 1_000_000, scoutingBudget: 300_000,
      leagueId: "two", scoutingPhilosophy: "globalRecruiter", youthAcademyRating: 10, ...club } },
    leagues: { two: { id: "two", country: "england", tier: 2, clubIds: [host,"south","east","west"] } },
    players: { [playerId]: { id: playerId, clubId: host, firstName: "Jo", lastName: "Hill", position: "CM", ...player } },
    finances: { balance: 250, careerPath: "independent", transactions: [], placementFeeRecords: [], clientRelationships: [],
      placementFeeRevenue: 0, sellOnRevenue: 0, bonusRevenue: 0, starterBonus: { firstPlacementBonusUsed: true } },
    playerMovementHistory: [registration], inbox: [],
  } as unknown as GameState;
}
function offer(state: GameState, choice: AgencyPlacementQuote["choice"] = "upside", pathway = request.pathway as AgencyPlacementQuote["pathway"]) {
  return quoteAgencyPlacement(state, { ...request, pathway }).find(item => item.choice === choice)!;
}
const sign = (state: GameState, quote = offer(state)) =>
  registerAgencyPlacement(state, quote, { movementId: registration.id });
const deal = (state: GameState) => state.finances!.agencyPlacementAgreements![0];
const clause = (state: GameState, kind: string) => deal(state).clauses.find(c => c.kind === kind)!;
const at = (week: number, season = 1) => ({ season, week });

describe("signed independent agency placement agreements", () => {
  it("uses one recent public source, respects funding, and freezes the offer through registration", () => {
    const state = makeState();
    state.scout.id = "owner";
    const sale: PlayerMovementEvent = { id: "previous-sale", type: "permanentTransfer", fromClubId: "old", toClubId: host,
      playerId, fee: 800_000, ...at(2) };
    const report = { id: "estimate", playerId, scoutId: "owner", submittedSeason: 1, submittedWeek: 2,
      estimatedValue: 3_000_000, estimatedValueRange: [2_000_000, 4_000_000] } as GameState["reports"][string];
    state.reports = { estimate: report, future: { ...report, id: "future", submittedWeek: 6 },
      foreign: { ...report, id: "foreign", submittedWeek: 4, scoutId: "other" } };
    state.playerMovementHistory.push(sale, { ...sale, id: "loan", type: "loanStart", fee: 6_000_000, ...at(3) });
    const issued = offer(state, "guaranteed");
    expect(issued.valuationBasis).toEqual({ sourceId: sale.id, kind: "transferFee", value: 800_000,
      season: 1, week: 2, guaranteeIncrease: 2_000 });
    expect(issued.clauses[0].amount).toBe(8_000);
    state.reports.estimate = { ...report, submittedWeek: 3 };
    expect(offer(state).valuationBasis).toMatchObject({ sourceId: report.id, value: 2_000_000, guaranteeIncrease: 3_000 });
    state.clubs[host].scoutingBudget = 38_000;
    expect(offer(state, "guaranteed").valuationBasis?.guaranteeIncrease).toBe(0);
    expect(offer(state, "guaranteed").clauses[0].amount).toBe(5_700);
    expect(deal(sign(state, issued)).valuationBasis).toEqual(issued.valuationBasis);
    expect(offer({ ...state, currentSeason: 3 }).valuationBasis).toBeUndefined();
  });
  it("keeps the winning pitch's own dated watch and family explanation after its source file is archived", () => {
    const state = makeState({ scoutingPhilosophy: "academyFirst" });
    state.scout.id = "owner";
    const quote = offer(state, "upside", "academy");
    const kept = { id: "kept", scoutId: "owner", playerId, ...at(2), context: "schoolMatch",
      eyeTestMarkIds: ["keeper-touch"], sourceSessionId: "school-final" };
    Object.assign(state, {
      placementReports: { [quote.sourceId]: { scoutId: "owner", targetClubId: host, reportId: "file",
        offer: { status: "signed", reason: "The family chose a route to the first team.", agencyTerms: { quotes: [quote] } } } },
      reports: { file: { scoutId: "owner", playerId, submittedSeason: 1, submittedWeek: 3,
        evidenceObservationIds: ["someone-else", "after-filing", "another-scout", "kept"] } },
      observations: { kept, "someone-else": { ...kept, playerId: "other", ...at(1) },
        "after-filing": { ...kept, ...at(4) }, "another-scout": { ...kept, scoutId: "associate", ...at(1) } },
      reflectionJournal: { session: { ...at(2), sessionId: "school-final", observationIds: ["kept"],
        eyeTestMarks: [{ id: "keeper-touch", playerId, clipId: "catch", description: "Gathered the cross" }],
        eyeTestClips: [{ id: "catch", v: 3, ground: { groundName: "Pump House Field" } }] } },
    });
    const registered = sign(state, quote);
    const archived = { ...registered, reports: {}, observations: {}, reflectionJournal: {} };
    expect(deal(archived).scoutingRecord).toEqual({ familyDecision: "The family chose a route to the first team.",
      watch: { ...at(2), observationId: "kept", groundName: "Pump House Field", markedAction: "Gathered the cross" } });
    const unrelated = sign({ ...state, placementReports: {} }, quote);
    expect(deal(unrelated).scoutingRecord).toBeUndefined();
  });
  it("keeps the original employee's credit through dismissal, delayed settlement and a later add-on", () => {
    const state = makeState();
    state.finances!.staffWorkProducts = [{
      id: "first-regional-watch", employeeId: "former", playerId, originatedOn: at(3),
      createdSeason: 1, createdWeek: 3, status: "keptPrivate",
    }, {
      id: "later-watch", employeeId: "active", playerId, createdSeason: 1, createdWeek: 4,
    }] as NonNullable<GameState["finances"]>["staffWorkProducts"];
    const quote = offer(state);
    state.clubs[host].budget = 0;
    const waiting = sign(state, quote);
    expect(getEmployeeTrackRecord(waiting.finances!, "former")).toMatchObject({ placements: 1, revenue: 0 });
    const restored = JSON.parse(JSON.stringify(waiting)) as GameState;
    restored.clubs[host].budget = 100_000;
    restored.finances!.staffWorkProducts = [];
    const first = collectAgencyPlacementPayments(restored, at(6));
    const qualified = recordAgencyClauseEvidence(first, deal(first).id, "appearances",
      { date: at(8), sourceId: "senior-appearances", increment: 10 });
    const final = collectAgencyPlacementPayments(collectAgencyPlacementPayments(qualified, at(8)), at(8));
    expect(getEmployeeTrackRecord(final.finances!, "former")).toMatchObject({ placements: 1, revenue: 7_500 });
    expect(getEmployeeTrackRecord(final.finances!, "active").revenue).toBe(0);
    expect(final.finances!.balance - state.finances!.balance).toBe(7_500);
  });

  it("credits a fee-free registration and its actual capped reputation gain exactly once", () => {
    const state = makeState();
    state.finances!.staffWorkProducts = [{ id: "lead", employeeId: "origin", playerId,
      originatedOn: at(2), createdSeason: 1, createdWeek: 2 }] as NonNullable<GameState["finances"]>["staffWorkProducts"];
    const signed = recordStaffYouthRegistration(state.finances!, registration, at(4), "Jo Hill", 0.25);
    expect(recordStaffYouthRegistration(signed, registration, at(4), "Jo Hill", 0.25)).toBe(signed);
    expect(getEmployeeTrackRecord(signed, "origin")).toMatchObject({ placements: 1, reputationGained: 0.25, revenue: 0 });
    expect(recordStaffYouthRegistration(state.finances!, registration, at(1), "Jo Hill", 1)).toBe(state.finances);
    expect(signed.balance).toBe(state.finances!.balance);
  });
  it("quotes an ordinary £6,000 now versus £4,500 plus £3,000 at ten appearances without moving money", () => {
    const state = makeState();
    expect(offer(state, "guaranteed").clauses.map(c => c.amount)).toEqual([6_000]);
    expect(offer(state).clauses.map(c => [c.kind, c.amount, c.threshold])).toEqual([
      ["registration", 4_500, 1], ["appearances", 3_000, 10],
    ]);
    expect(offer(makeState({}, { potentialAbility: 200, currentAbility: 190, age: 34 }))).toEqual(offer(state));
    expect(offer({ ...state, currentWeek: 5 }).id).not.toBe(offer(state).id);
    expect(offer(makeState({ scoutingBudget: 3_000 })).id).not.toBe(offer(state).id);
    expect(state.finances!.balance).toBe(250);
    expect(quoteAgencyPlacement(makeState({ scoutingBudget: 0 }), request)).toEqual([]);
    expect(quoteAgencyPlacement(makeState({ budget: 20_000, financialObligations: [{ id: "due", playerId, type: "appearanceBonus",
      amount: 19_500, triggeredSeason: 1, triggeredWeek: 2, createdSeason: 1, createdWeek: 1, status: "active" }] }), request)).toEqual([]);
  });

  it("quotes two development incentives at most, sensible role-specific measures, and only reachable team outcomes", () => {
    const academy = offer(makeState({ scoutingPhilosophy: "academyFirst" }), "upside", "academy");
    expect(academy.clauses.map(c => c.kind)).toEqual(["registration", "debut", "firstResale"]);
    expect(offer(makeState({}, { position: "GK" })).clauses[1].kind).toBe("starts");
    expect(offer(makeState({}, { position: "ST" })).clauses[1].kind).toBe("goals");
    expect(offer(makeState({ reputation: 80 })).clauses[1].threshold).toBe(20);
    const state = makeState({ scoutingPhilosophy: "winNow" }, { position: "CB" });
    expect(offer(state).clauses[1].kind).toBe("appearances");
    state.leagues.top = { ...state.leagues.two, id: "top", tier: 1 };
    expect(offer(state).clauses[1]).toMatchObject({ kind: "promotion", contributionMinutes: 135 });
    expect(agencyTeamContributionMinutes(24)).toBe(900);
    expect(agencyTeamContributionMinutes(1)).toBe(0);
  });

  it("matches one club cash debit with one agency credit, including after reload and competing package retries", () => {
    const state = makeState(), winner = offer(state), other = offer(state, "guaranteed");
    const result = sign(state, winner);
    expect(state.finances!.balance).toBe(250);
    expect(result.finances!.balance).toBe(4_750);
    expect(result.clubs[host].budget).toBe(995_500);
    expect(result.clubs[host].scoutingBudget).toBe(295_500);
    expect(clause(result, "registration")).toMatchObject({ status: "paid", earnedAmount: 4_500, paidAmount: 4_500, paidDate: signed });
    const saved = JSON.parse(JSON.stringify(result)) as GameState;
    expect(sign(saved, other)).toBe(saved);
    expect(collectAgencyPlacementPayments(saved, at(6))).toBe(saved);
    expect(result.inbox).toHaveLength(1);
    expect(result.inbox[0]).toMatchObject({ relatedEntityType: "agencyAgreement", relatedId: playerId });
    expect(calculateSpecMonthlyBonus({ ...state.scout, primarySpecialization: "youth", careerTier: 3 },
      { ...result.finances!, academyPartnerships: 2 }, undefined, 12, 1, 46)).toBe(0);
    expect(calculateSpecMonthlyBonus({ ...state.scout, primarySpecialization: "youth", careerTier: 3 },
      { ...result.finances!, academyPartnerships: 2 }, undefined, 5, 1, 46)).toBe(500);
  });

  it("holds a previously quoted obligation when funds run low and collects exactly once after replenishment", () => {
    const source = makeState(), quote = offer(source, "guaranteed");
    const state = makeState({ budget: 2_000 });
    const due = sign(state, quote);
    expect(clause(due, "registration")).toMatchObject({ status: "earned", earnedAmount: 6_000 });
    expect(selectPlayerPortfolioEarnings(due).players[0].totalEarned).toBe(0);
    expect(agencyPlacementLiability(due, host).owed).toBe(6_000);
    expect(collectAgencyPlacementPayments(due, at(6))).toBe(due);
    const funded = { ...due, clubs: { [host]: { ...due.clubs[host], budget: 7_000 } } };
    const paid = collectAgencyPlacementPayments(funded, at(7));
    expect(paid.clubs[host].budget).toBe(1_000);
    expect(paid.finances!.balance).toBe(6_250);
    expect(clause(paid, "registration").paidDate).toEqual(at(7));
    expect(paid.inbox).toHaveLength(2);
    expect(selectPlayerPortfolioEarnings(paid).players[0].totalEarned).toBe(6_000);
  });

  it("refuses missing, loan-only, wrong-player, wrong-club and previously paid legacy registrations", () => {
    const original = makeState(), quote = offer(original);
    for (const move of [undefined, { ...registration, type: "loanStart" as const },
      { ...registration, playerId: "other" }, { ...registration, toClubId: "other" }]) {
      const state = { ...original, playerMovementHistory: move ? [move] : [] };
      expect(sign(state, quote)).toBe(state);
    }
    original.finances!.placementFeeRecords.push({ id: "old", playerId, clubId: host, transferFee: 0,
      earnedFee: 1_500, sellOnPercentage: 0, hasSellOnClause: false, ...signed });
    expect(sign(original, quote)).toBe(original);
  });

  it("retains distinct fixture evidence and stops after the first achievement or expiry", () => {
    let s = sign(makeState());
    const id = deal(s).id;
    const evidence = { sourceId: "fixture:6", date: at(6), increment: 1 };
    s = recordAgencyClauseEvidence(s, id, "appearances", evidence);
    expect(recordAgencyClauseEvidence(s, id, "appearances", evidence)).toBe(s);
    expect(recordAgencyClauseEvidence(s, id, "appearances", { sourceId: "early", date: at(4) })).toBe(s);
    expect(recordAgencyClauseEvidence(s, id, "appearances", { sourceId: "late", date: at(4, 3) })).toBe(s);
    const expired = expireAgencyPlacementClause(s, id, "appearances", "Left the club");
    expect(recordAgencyClauseEvidence(expired, id, "appearances", { sourceId: "unlikely", date: at(7), increment: 9 })).toBe(expired);
    const earned = recordAgencyClauseEvidence(s, id, "appearances", { sourceId: "fixture:15", label: "North v South", date: at(15), increment: 9 });
    expect(clause(earned,"appearances")).toMatchObject({ status: "earned", progress: 10, earnedAmount: 3_000,
      lastEvidence: { label: "North v South" } });
    expect(clause(collectAgencyPlacementPayments(earned, at(15)), "appearances").paidAmount).toBe(3_000);
  });

  it("pays £40k from an £8m elite net sale, tracks only the same sale's later cash, and caps all receipts together", () => {
    let state = sign(makeState({ reputation: 87, scoutingPhilosophy: "marketSmart" }));
    const id = deal(state).id;
    expect(clause(state, "firstResale")).toMatchObject({ rate: 0.005, cap: 60_000 });
    expect(agencyPlacementLiability(state,host).reserve).toBe(0);
    const sale: PlayerMovementEvent = { id: "sale", type: "permanentTransfer", fromClubId: host, toClubId: "east", fee: 8_500_000,
      financialSettlements: [{ type: "sellOnClause", creditorClubId: "oldAcademy", obligationId: "previousClubShare", amount: 500_000 }],
      playerId, ...at(9) };
    state = { ...state, playerMovementHistory: [...state.playerMovementHistory,sale], clubs: { [host]: { ...state.clubs[host], budget: 8_100_000, scoutingBudget: 0 } } };
    const evidence = { sourceId: "actual:sale", saleMovementId: sale.id, transferFee: 8_000_000, date: at(9) };
    expect(recordAgencyClauseEvidence(state, id, "firstResale", { ...evidence, transferFee: 8_500_000 })).toBe(state);
    const first = recordAgencyClauseEvidence(state, id, "firstResale", evidence);
    const collected = collectAgencyPlacementPayments(first, at(9));
    expect(clause(collected, "firstResale").paidAmount).toBe(40_000);
    expect(collected.clubs[host].budget).toBe(8_060_000);
    expect(collected.clubs[host].scoutingBudget).toBe(0);
    expect(recordAgencyClauseEvidence(collected,id,"firstResale",evidence)).toBe(collected);
    expect(recordAgencyClauseEvidence(collected,id,"firstResale",{ ...evidence, sourceId: "second", saleMovementId: "another" })).toBe(collected);
    const later = recordAgencyClauseEvidence(collected,id,"firstResale",{
      sourceId:"actual:installment",saleMovementId:sale.id,transferFee:5_000_000,date:at(8,5) });
    const paid = collectAgencyPlacementPayments(later,at(8,5));
    expect(clause(paid,"firstResale")).toMatchObject({ earnedAmount:60_000, paidAmount:60_000, saleClosed:true });
    expect(paid.finances!.sellOnRevenue).toBe(60_000);
    expect(clause(paid,"firstResale").payments?.map(receipt => receipt.amount)).toEqual([40_000,20_000]);
    expect(clause(paid,"firstResale").saleReceipts?.map(receipt => receipt.amount)).toEqual([8_000_000,5_000_000]);
    expect(selectPlayerPortfolioEarnings(paid).unallocatedSellOnReceipts).toBe(0);
    expect(selectPlayerPortfolioEarnings(paid).players[0].sellOnReceipts).toBe(60_000);
  });

  it("closes a zero-price first disposition without inventing a receivable", () => {
    let state = sign(makeState({ reputation: 35, scoutingPhilosophy: "marketSmart" }));
    const id = deal(state).id;
    expect(clause(state,"firstResale").cap).toBe(15_000);
    const sale = { id:"free", type:"permanentTransfer" as const, fromClubId:host,toClubId:"south",fee:0,playerId,...at(12) };
    state = {...state,playerMovementHistory:[...state.playerMovementHistory,sale]};
    state = recordAgencyClauseEvidence(state,id,"firstResale",{sourceId:"zero",saleMovementId:sale.id,transferFee:0,date:at(12)});
    state = closeAgencyResale(state,id,"firstResale");
    expect(clause(state,"firstResale")).toMatchObject({ saleClosed:true, status:"expired" });
    expect(agencyPlacementLiability(state,host)).toMatchObject({ owed:0, contingent:0 });
    expect(state.finances!.sellOnRevenue).toBe(0);
  });
});
