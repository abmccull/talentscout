import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import goldenSave from "../fixtures/saves/v5-save-record.json";
import { migrateSaveState } from "@/lib/db";
import { processWeeklyPlacementResolution } from "@/stores/actions/weeklyPlacementResolution";
import type { AlumniSeasonStats, GameState, PlacementFamilyPriority, PlacementReport, Player, PlayerMovementEvent, ScoutReport, SeasonRatingRecord } from "@/engine/core/types";
import { advisePlacement, canPitchPlacementReport, chooseYouthAgencyTerms, createPlacementOffer, decidePlacementOffers, getProspectOffers, hasPlacementMandate } from "@/engine/youth/placementOffers";
import { reviewOfferedPathway } from "@/engine/youth/recommendationReviews";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { reconcileInboxActionRequirements } from "@/engine/world/inboxActionAuthority";
import { generatePlayer } from "@/engine/players/generation";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import { selectPlayerPortfolio } from "@/engine/youth/playerPortfolio";
import { selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";

function proposal(youthId: string, club: string, priority: PlacementFamilyPriority = "minutes"): PlacementReport {
  const small = club === "local";
  return { id: youthId + "-" + club, unsignedYouthId: youthId, targetClubId: club, scoutId: "scout",
    conviction: "recommend", clubResponse: "pending", season: 1, week: 36, qualityScore: 75,
    proposalMandate: { path: "independent" }, offer: {
      status: "open", priority, openedSeason: 1, openedWeek: 36, expiresSeason: 2, expiresWeek: 2,
      terms: { route: small ? "seniorBench" : "academy", position: "CM", competingPlayers: small ? 1 : 6,
        coachingRating: small ? 8 : 19, domestic: small, support: "Standard academy support", reviewAfterSeasons: 1,
        expectedMinutes: small ? 270 : 0, targetSeason: 2, wage: small ? 220 : 420 },
  } };
}

function stateWith(...reports: PlacementReport[]): GameState {
  return { currentWeek: 37, currentSeason: 1, scout: { id: "scout", careerPath: "independent" },
    unsignedYouth: Object.fromEntries(reports.map(r => [r.unsignedYouthId, { id: r.unsignedYouthId, player: { id: r.unsignedYouthId } }])),
    placementReports: Object.fromEntries(reports.map(r => [r.id, r])), youthRecruitmentBriefs: {} } as GameState;
}

function academyOfferFixture() {
    const base = migrateSaveState(goldenSave.state);
    const report = { ...proposal("one", "local"), scoutId: base.scout.id, week: base.currentWeek, season: base.currentSeason,
      deliveryId: "local-delivery", responseDueWeek: base.currentWeek, responseDueSeason: base.currentSeason };
    const club: GameState["clubs"][string] = { id: "local", name: "Local Athletic", shortName: "Local", leagueId: "league",
      reputation: 47, budget: 200_000, scoutingBudget: 20_000, weeklyWageBudget: 50_000, scoutingPhilosophy: "academyFirst",
      managerId: "local-manager", playerIds: [], academyPlayerIds: [], youthAcademyRating: 12 };
    const player = generatePlayer(createRNG("club-placement-offer"), { clubId: "", nationality: "English", position: "ST",
      ageRange: [17, 17], abilityRange: [80, 80], firstName: "Ari", lastName: "Rowan" });
    const youth = { id: "one", country: "England", player, visibility: 50, buzzLevel: 40, discoveredBy: [base.scout.id],
      regionId: "north", venueAppearances: [], generatedSeason: base.currentSeason, placed: false, retired: false };
    const state = { ...base, reportDeliveries: { "local-delivery": { id: "local-delivery", caseId: "source-case",
      clubId: "local", channel: "directPlacement" as const, status: "awaitingDecision" as const,
      deliveredWeek: base.currentWeek, deliveredSeason: base.currentSeason } }, clubs: { local: club }, unsignedYouth: { one: youth }, leagues: {
      league: { id: "league", name: "Second Division", shortName: "D2", country: "England", tier: 2, clubIds: ["local"], season: base.currentSeason },
    } };
    return { state, report, youth, club };
}

function resolveWeek(state: GameState) {
  return processWeeklyPlacementResolution({ state, sourceState: state, weekResult: {
    writePlacementReportsExecuted: 0,
  } as Parameters<typeof processWeeklyPlacementResolution>[0]["weekResult"] });
}

describe("weekly placement family decisions", () => {
  it("loads old placement records without inventing promises and rejects malformed support dates before play", () => {
    const { state, report, youth } = academyOfferFixture();
    const date = { season: state.currentSeason, week: state.currentWeek };
    const signed = { ...report, clubResponse: "accepted" as const, supportCondition: "familySupport" as const };
    const restore = (pitch: unknown) => migrateSaveState({ ...state, placementReports: { [report.id]: pitch } });
    expect(restore(signed).placementReports[report.id].supportCommitment).toBeUndefined();
    const commitment = { condition: "familySupport", playerId: youth.player.id, acceptedAt: date,
      dueAt: { season: date.season + 1, week: 2 }, status: "open" };
    expect(restore({ ...signed, supportCommitment: commitment }).placementReports[report.id].supportCommitment).toEqual(commitment);
    for (const malformed of [{ ...commitment, acceptedAt: null }, { ...commitment, dueAt: {} },
      { ...commitment, status: "fulfilled" }, { ...commitment, preAcceptanceObservationIds: {} }]) {
      expect(() => restore({ ...signed, supportCommitment: malformed })).toThrow(/invalid placement support commitment/);
    }
  });

  it("saves a club's original agency quote and lets the scout change payment terms without changing the family decision", () => {
    const { state, report, youth, club } = academyOfferFixture();
    report.supportCondition = "educationPlan";
    club.scoutingBudget = 60_000;
    const base = createPlacementOffer(state, report, youth, club, 38, 250).agencyTerms!.quotes[0];
    state.reports = { valuation: { id: "valuation", playerId: youth.id, scoutId: state.scout.id, submittedSeason: state.currentSeason,
      submittedWeek: state.currentWeek, estimatedValue: 850_000, estimatedValueRange: [400_000, 1_300_000],
      strengths: [], weaknesses: [], attributeAssessments: [], conviction: "recommend", summary: "Promising first touch.", qualityScore: 75 } };
    const open = createPlacementOffer(state, report, youth, club, 38, 250);
    expect(open.agencyTerms!.quotes[0].valuationBasis).toMatchObject({ kind: "reportFloor", sourceId: "valuation", value: 400_000, guaranteeIncrease: 1_000 });
    expect(open.agencyTerms!.quotes[0].clauses[0].amount - base.clauses[0].amount).toBe(1_000);
    expect(open.agencyTerms?.selected).toBe("guaranteed");
    expect(open.agencyTerms?.quotes.map(quote => quote.choice).sort()).toEqual(["guaranteed", "upside"]);
    const career = { ...state, placementReports: { [report.id]: { ...report, offer: open } } };
    const advised = advisePlacement(career, youth.id, { kind: "recommend", offerId: report.id });
    const alternate = chooseYouthAgencyTerms(advised, report.id, "upside");
    expect(alternate.placementReports[report.id].offer?.agencyTerms).toEqual({ quotes: open.agencyTerms?.quotes, selected: "upside" });
    expect(alternate.finances).toBe(advised.finances);
    expect(decidePlacementOffers(alternate, Object.values(alternate.placementReports), 38))
      .toEqual(decidePlacementOffers(advised, Object.values(advised.placementReports), 38));
    const loaded = migrateSaveState(JSON.parse(JSON.stringify(alternate)));
    expect(loaded.placementReports[report.id].offer?.agencyTerms).toEqual(alternate.placementReports[report.id].offer?.agencyTerms);
    loaded.reports = {};
    const signed = resolveWeek(loaded);
    const signedAgreement = signed.finances?.agencyPlacementAgreements?.[0];
    const quote = open.agencyTerms?.quotes.find(item => item.choice === "upside")!;
    const guaranteed = quote.clauses.find(item => item.kind === "registration")!.amount;
    expect(signedAgreement).toMatchObject({ quoteId: quote.id, choice: "upside", clubId: "local", playerId: youth.player.id });
    expect(signedAgreement?.valuationBasis).toEqual(open.agencyTerms!.quotes[0].valuationBasis);
    expect(signed.playerMovementHistory).toContainEqual(expect.objectContaining({ id: signedAgreement?.movementId, type: "youthSigning" }));
    expect(signed.finances!.placementFeeRevenue - loaded.finances!.placementFeeRevenue).toBe(guaranteed);
    expect(loaded.clubs.local.budget - signed.clubs.local.budget).toBe(guaranteed);
    expect(signed.finances!.clientRelationships.find(client => client.clubId === "local")?.totalRevenue).toBe(guaranteed);
    expect(signed.finances?.transactions.some(item => item.referenceId?.startsWith("youth-placement:"))).toBe(false);
    const replay = resolveWeek(signed);
    expect(replay.finances?.balance).toBe(signed.finances?.balance);
    const credit = signed.placementReports[report.id].signingCredit;
    expect(credit).toMatchObject({ movementId:signedAgreement!.movementId,sourceId:report.id,clubId:club.id,
      playerId:youth.player.id,scoutId:loaded.scout.id,delta:signed.scout.reputation-loaded.scout.reputation });
    expect(signed.placementReports[report.id].supportCommitment).toMatchObject({
      condition: "educationPlan", playerId: youth.player.id, status: "open",
      acceptedAt: { season: signed.currentSeason, week: signed.currentWeek },
    });
    expect(replay.placementReports[report.id].supportCommitment).toEqual(signed.placementReports[report.id].supportCommitment);
    expect(credit!.delta).toBeGreaterThan(0);
    expect(signed.scout.reputationJournal!.entries.filter(e => e.id === "registration:"+signedAgreement!.movementId)).toHaveLength(1);
    expect(replay.scout.reputation).toBe(signed.scout.reputation);
    expect(replay.placementReports[report.id].signingCredit).toEqual(credit);
    expect(chooseYouthAgencyTerms(signed, report.id, "guaranteed")).toBe(signed);
    expect(chooseYouthAgencyTerms(alternate, report.id, "upside")).toBe(alternate);
    const expired = { ...alternate, currentSeason: open.expiresSeason + 1 };
    expect(chooseYouthAgencyTerms(expired, report.id, "guaranteed")).toBe(expired);
    expect(chooseYouthAgencyTerms(state, report.id, "upside")).toBe(state);
    const staff = { ...state, scout: { ...state.scout, careerPath: "club" as const } };
    expect(createPlacementOffer(staff, report, youth, club, 38, 250).agencyTerms).toBeUndefined();
    const broke = { ...club, budget: 0 };
    expect(createPlacementOffer({ ...state, clubs: { local: broke } }, report, youth, broke, 38, 250).agencyTerms).toBeNull();
    const oldOpen = stateWith(proposal("one", "local"));
    expect(chooseYouthAgencyTerms(oldOpen, "one-local", "upside")).toBe(oldOpen);
  });

  it("honours the default guarantee as a receivable when club funds fall, while unpaid and declined offers produce no revenue", () => {
    const { state, report, youth, club } = academyOfferFixture();
    const offer = createPlacementOffer(state, report, youth, club, 38, 250);
    const career = { ...state, clubs: { local: { ...club, scoutingBudget: 0 } }, placementReports: { [report.id]: { ...report, offer } } };
    const advised = advisePlacement(career, youth.id, { kind: "recommend", offerId: report.id });
    const signed = resolveWeek(advised);
    const guaranteed = offer.agencyTerms!.quotes.find(q => q.choice === "guaranteed")!.clauses.find(c => c.kind === "registration")!.amount;
    expect(signed.finances?.agencyPlacementAgreements?.[0]).toMatchObject({ choice: "guaranteed",
      clauses: expect.arrayContaining([expect.objectContaining({ kind: "registration", earnedAmount: guaranteed, status: "earned" })]) });
    expect(signed.finances?.balance).toBe(state.finances!.balance);
    expect(signed.finances?.clientRelationships.find(r => r.clubId === club.id)?.totalRevenue).toBe(0);

    const unfundedClub = { ...club, budget: 0 };
    const unpaidOffer = createPlacementOffer({ ...state, clubs: { local: unfundedClub } }, report, youth, unfundedClub, 38, 250);
    const unpaid = resolveWeek(advisePlacement({ ...state, placementReports: { [report.id]: { ...report, offer: unpaidOffer } } },
      youth.id, { kind: "recommend", offerId: report.id }));
    expect(unpaid.placementReports[report.id].offer?.status).toBe("signed");
    expect(unpaid.finances?.agencyPlacementAgreements ?? []).toEqual([]);
    expect(unpaid.finances?.balance).toBe(state.finances!.balance);

    const declined = resolveWeek(advisePlacement(career, youth.id, { kind: "decline" }));
    expect(declined.playerMovementHistory).toEqual(state.playerMovementHistory);
    expect(declined.finances).toEqual(state.finances);
  });

  it("places two independently scouted prospects with separate families, fees and portfolio histories across weekly meetings and reload", () => {
    const { state, club: local, youth: first } = academyOfferFixture();
    const second = { ...first, id: "two", player: generatePlayer(createRNG("keeper-placement"), {
      clubId: "", nationality: "English", position: "GK", ageRange: [16, 16], abilityRange: [78, 78], firstName: "Cole", lastName: "Reed",
    }) };
    const city = { ...local, id: "city", name: "City Town", reputation: 35, managerId: "city-manager" };
    const career: GameState = { ...state, clubs: { local, city }, leagues: { league: { ...state.leagues.league, clubIds: [local.id, city.id] } },
      observations: {}, reports: {}, reportDeliveries: {}, placementReports: {}, unsignedYouth: { [first.id]: first, [second.id]: second },
      schedule: { ...state.schedule, activities: Array(7).fill(null) } };
    const prospects = [{ youth: first, club: local }, { youth: second, club: city }];
    prospects.forEach(({ youth, club }, day) => {
      const observation = observePlayerLight(createRNG(youth.id + "-observed"), youth.player, career.scout, "academyVisit", []);
      career.observations[observation.id] = { ...observation, week: career.currentWeek, season: career.currentSeason };
      const report: ScoutReport = { id: youth.id + "-judgment", playerId: youth.player.id, scoutId: career.scout.id,
        submittedSeason: career.currentSeason, submittedWeek: career.currentWeek, evidenceObservationIds: [observation.id],
        intendedClubId: club.id, recommendedAction: "offerAcademyPlace", conviction: "strongRecommend", qualityScore: 84,
        estimatedValue: 40_000, attributeAssessments: [], strengths: [], weaknesses: [], summary: "Recommend a development place." };
      career.reports[report.id] = report;
      career.schedule.activities[day] = { instanceId: "pitch-" + youth.id, type: "writePlacementReport", slots: 1,
        description: "Pitch " + youth.player.lastName, targetId: youth.player.id, destinationClubId: club.id, placementSourceReportId: report.id };
    });
    const delivered = processWeeklyPlacementResolution({ state: career, sourceState: career, weekResult: {
      writePlacementReportsExecuted: 2,
    } as Parameters<typeof processWeeklyPlacementResolution>[0]["weekResult"] });
    expect(Object.values(delivered.reportDeliveries).map(delivery => delivery.reportId).sort()).toEqual(["one-judgment", "two-judgment"]);
    expect(delivered.finances!.balance).toBe(career.finances!.balance);
    const next = (s: GameState) => resolveWeek({ ...s, currentWeek: s.currentWeek + 1 });
    const offered = next(delivered);
    const [firstOffer] = getProspectOffers(offered, first.id);
    const [secondOffer] = getProspectOffers(offered, second.id);
    expect(firstOffer.offer.agencyTerms?.selected).toBe("guaranteed");
    expect(secondOffer.offer.agencyTerms?.selected).toBe("guaranteed");
    const chosen = chooseYouthAgencyTerms(offered, firstOffer.id, "upside");
    const firstMeeting = next(advisePlacement(advisePlacement(chosen, first.id, { kind: "recommend", offerId: firstOffer.id }), second.id, { kind: "wait" }));
    expect(firstMeeting.placementReports[firstOffer.id].offer?.status).toBe("signed");
    expect(firstMeeting.placementReports[secondOffer.id].offer).toMatchObject({ status: "open", agencyTerms: { selected: "guaranteed" } });
    expect(selectPlayerPortfolio(firstMeeting).map(row => row.playerId)).toEqual([first.player.id]);
    const loaded = migrateSaveState(JSON.parse(JSON.stringify(firstMeeting)));
    const completed = next(advisePlacement(loaded, second.id, { kind: "recommend", offerId: secondOffer.id }));
    const agreements = completed.finances!.agencyPlacementAgreements!;
    expect(agreements.map(a => [a.playerId, a.clubId, a.choice])).toEqual([[first.player.id, local.id, "upside"], [second.player.id, city.id, "guaranteed"]]);
    expect(agreements.map(a => a.signed.week)).toEqual([career.currentWeek + 2, career.currentWeek + 3]);
    expect(completed.playerMovementHistory.filter(m => m.type === "youthSigning").map(m => m.id)).toEqual(agreements.map(a => a.movementId));
    const bank = completed.finances!.transactions.filter(t => t.referenceId?.startsWith("agency-payment:"));
    expect(bank).toHaveLength(2);
    expect(new Set(bank.map(t => t.referenceId)).size).toBe(2);
    const cash = selectPlayerPortfolioEarnings(completed).players;
    for (const { youth, club } of prospects) {
      expect(selectPlayerPortfolio(completed)).toContainEqual(expect.objectContaining({ playerId: youth.player.id, currentClubId: club.id }));
      const receipt = bank.find(t => t.counterpartyId === club.id)!;
      expect(receipt.amount).toBeGreaterThan(0);
      expect(club.budget - completed.clubs[club.id].budget).toBe(receipt.amount);
      expect(cash.find(row => row.playerId === youth.player.id)?.totalEarned).toBe(receipt.amount);
    }
    const replay = resolveWeek(migrateSaveState(JSON.parse(JSON.stringify(completed))));
    expect(replay.finances!.balance).toBe(completed.finances!.balance);
    expect(replay.finances!.transactions).toEqual(completed.finances!.transactions);
    expect(selectPlayerPortfolio(replay)).toEqual(selectPlayerPortfolio(completed));
  });
  it("keeps two prospects independent and ranks comparable routes regardless of proposal order", () => {
    const a = proposal("one", "local");
    const b = proposal("one", "prestige");
    const c = proposal("two", "local", "coaching");
    const d = proposal("two", "prestige", "coaching");
    const state = { ...stateWith(a, b, c, d), currentWeek: 38 };
    const advised = advisePlacement(state, "one", { kind: "recommend", offerId: b.id });
    const proposals = Object.values(advised.placementReports);
    const first = decidePlacementOffers(advised, proposals, 38);
    const reversed = decidePlacementOffers(advised, proposals.toReversed(), 38);
    expect(first.get(a.id)?.status).toBe("sign");
    expect(first.get(d.id)?.status).toBe("sign");
    expect(first.size).toBe(2);
    for (const [id, decision] of first) expect(reversed.get(id)).toEqual(decision);
    expect(advisePlacement(state, "two", { kind: "recommend", offerId: b.id })).toBe(state);
    expect(c.offer?.advice).toBeUndefined();
  });

  it("allows a fresh offer at the family meeting without restarting the first offer's clock", () => {
    const first = proposal("one", "prestige");
    const later = proposal("one", "local");
    later.offer!.openedWeek = 38;
    const meeting = { ...stateWith(first, later), currentWeek: 38 };
    const outcome = decidePlacementOffers(meeting, [later, first], 38);
    expect(outcome.get(later.id)?.status).toBe("sign");
  });

  it("gives the family a decision window, can decline the sole offer, and expires waiting advice over rollover", () => {
    const foreign = proposal("one", "prestige", "home");
    const state = stateWith(foreign);
    expect(decidePlacementOffers(state, [foreign], 38).size).toBe(0);
    const meeting = { ...state, currentWeek: 38 };
    expect(decidePlacementOffers(meeting, [foreign], 38).get(foreign.id)?.status).toBe("declined");
    const wait = advisePlacement(state, "one", { kind: "wait" });
    expect(decidePlacementOffers({ ...wait, currentSeason: 2, currentWeek: 2 }, Object.values(wait.placementReports), 38).size).toBe(0);
    expect(decidePlacementOffers({ ...wait, currentSeason: 2, currentWeek: 3 }, Object.values(wait.placementReports), 38)
      .get(foreign.id)?.status).toBe("expired");
    expect(decidePlacementOffers(state, [], 38).size).toBe(0);
  });

  it("withdraws when the scout changes employers or a vacancy mandate expires and protects report audiences", () => {
    const report = proposal("one", "local");
    const freelance = stateWith(report);
    const employed = { ...freelance, scout: { ...freelance.scout, careerPath: "club" as const, currentClubId: "local" } };
    expect(getProspectOffers(employed, "one")).toHaveLength(0);
    expect(decidePlacementOffers(employed, [report], 38).get(report.id)?.status).toBe("withdrawn");
    const clubOffer = { ...report, proposalMandate: { path: "club" as const, clubId: "local", briefId: "vacancy" } };
    const filled: GameState = { ...employed, youthRecruitmentBriefs: { vacancy: {
      id: "vacancy", type: "academyPlacement", clubId: "local", status: "fulfilled", expiresSeason: 2, expiresWeek: 5,
      createdSeason: 1, createdWeek: 1, requiredPositions: ["CM"], developmentPriority: "earlyReadiness",
      maxAge: 19, riskTolerance: "medium", weeklyWageBudget: 500, competitionPressure: 5,
    } } };
    expect(hasPlacementMandate(filled, clubOffer)).toBe(false);
    const vacancy = { ...filled.youthRecruitmentBriefs.vacancy, reason: "vacancy", status: "open" as const };
    const staffed: GameState = { ...employed, youthRecruitmentBriefs: { vacancy }, clubs: { local: {
      id: "local", playerIds: ["existing"], academyPlayerIds: [],
    } as unknown as GameState["clubs"][string] }, players: { existing: { id: "existing", position: "CM", clubId: "local", age: 17 } as Player } };
    expect(hasPlacementMandate(staffed, clubOffer)).toBe(false);
    expect(hasPlacementMandate({ ...staffed, players: {} }, clubOffer)).toBe(true);
    const directed = { id: "authored", playerId: "one", intendedClubId: "local" } as ScoutReport;
    expect(canPitchPlacementReport(freelance, directed, "prestige")).toBe(false);
    expect(canPitchPlacementReport(freelance, directed, "local")).toBe(true);
    const exclusive = { ...freelance, finances: { reportListings: [{ reportId: "authored", isExclusive: true, buyerClubId: "prestige", status: "sold" }] } } as GameState;
    expect(canPitchPlacementReport(exclusive, directed, "local")).toBe(false);
  });

  it("binds legacy v5 employment before a job change and never repays an ambiguous or foreign scout's pending pitch", () => {
    const baseline = migrateSaveState(goldenSave.state);
    const pitch: PlacementReport = { ...proposal("one", "local"), scoutId: baseline.scout.id, proposalMandate: undefined,
      deliveryId: "legacy-delivery", responseDueWeek: baseline.currentWeek, responseDueSeason: baseline.currentSeason,
      week: baseline.currentWeek, season: baseline.currentSeason, offer: undefined };
    const employed: GameState = { ...baseline, scout: { ...baseline.scout, careerPath: "club", careerPathChosen: true, currentClubId: "local" },
      clubs: { ...baseline.clubs, local: { id: "local", playerIds: [], academyPlayerIds: [], youthAcademyRating: 14 } as unknown as GameState["clubs"][string] },
      unsignedYouth: { ...baseline.unsignedYouth, one: { id: "one", placed: false, retired: false,
        player: { id: "prospect", position: "CM" } } as GameState["unsignedYouth"][string] },
      placementReports: { [pitch.id]: pitch }, reportDeliveries: { "legacy-delivery": {
        id: "legacy-delivery", caseId: "old-case", clubId: "local", channel: "directPlacement",
        status: "awaitingDecision", deliveredWeek: baseline.currentWeek, deliveredSeason: baseline.currentSeason,
      } } };
    const loaded: GameState = migrateSaveState(employed);
    expect(loaded.placementReports[pitch.id].proposalMandate).toMatchObject({ path: "club", clubId: "local" });
    expect(hasPlacementMandate(loaded, loaded.placementReports[pitch.id])).toBe(true);
    const switched = { ...loaded, scout: { ...loaded.scout, careerPath: "independent" as const, currentClubId: undefined } };
    expect(hasPlacementMandate(switched, loaded.placementReports[pitch.id])).toBe(false);
    const settled = processWeeklyPlacementResolution({ sourceState: switched, state: switched, weekResult: {
      writePlacementReportsExecuted: 0,
    } as Parameters<typeof processWeeklyPlacementResolution>[0]["weekResult"] });
    expect(settled.placementReports[pitch.id].clubResponse).toBe("closed");
    expect(settled.finances?.transactions).toEqual(switched.finances?.transactions);
    expect(settled.alumniRecords).toEqual(switched.alumniRecords);
    const ambiguous = migrateSaveState({ ...switched, placementReports: { [pitch.id]: pitch } });
    expect(ambiguous.placementReports[pitch.id].proposalMandate).toEqual({ path: "unverified" });
    const firstCareer = migrateSaveState({ ...baseline, placementReports: { [pitch.id]: pitch } });
    expect(firstCareer.placementReports[pitch.id].proposalMandate).toEqual({ path: "independent" });
    expect(hasPlacementMandate(firstCareer, { ...pitch, scoutId: "somebody-else" })).toBe(false);
  });

  it("retains the current eligible revision for each recipient and never sells the same revision to one club twice", () => {
    const pitch = proposal("one", "local");
    const base = stateWith(pitch);
    const club = (id: string) => ({ id, leagueId: "league", youthAcademyRating: 12, playerIds: [], academyPlayerIds: [] });
    const report = (id: string, intendedClubId: string, submittedWeek: number) => ({
      id, playerId: "one", scoutId: "scout", intendedClubId, submittedSeason: 1, submittedWeek, caseId: "case-" + intendedClubId,
    });
    const localReport = report("local-file", "local", 1);
    const foreignReport = report("other-file", "other", 2);
    const game = { ...base, placementReports: {}, unsignedYouth: { one: { id: "one", country: "England", player: { id: "one", age: 17 } } },
      clubs: { local: club("local"), other: club("other") }, leagues: { league: { country: "England" } },
      reports: { local: localReport, other: foreignReport } } as unknown as GameState;
    expect(getPlacementPitchOptions(game, "one")?.reportByClubId).toMatchObject({
      local: { id: localReport.id }, other: { id: foreignReport.id },
    });
    game.placementReports[pitch.id] = { ...pitch, reportId: localReport.id, clubResponse: "rejected" };
    expect(getPlacementPitchOptions(game, "one")?.clubs.map(c => c.id)).toEqual(["other"]);
    game.reports.other.recommendedAction = "pass";
    expect(getPlacementPitchOptions(game, "one")).toBeUndefined();
  });

  it("offers a clear smaller-club pathway among 12 eligible clubs and replenishes the board after pitching ten", () => {
    const clubs = Array.from({ length: 12 }, (_, i) => ({
      id: "club-" + i, leagueId: "league", youthAcademyRating: 20 - i, playerIds: i === 11 ? [] : ["competitor"],
    }));
    const report = { id: "public-version", playerId: "one", scoutId: "scout", submittedSeason: 1, submittedWeek: 1 };
    const state = { ...stateWith(), clubs: Object.fromEntries(clubs.map(c => [c.id, c])),
      leagues: { league: { country: "England" } }, reports: { [report.id]: report },
      unsignedYouth: { one: { id: "one", country: "England", player: { id: "one", age: 17, position: "CM" } } },
      players: { competitor: { id: "competitor", position: "CM" } } } as unknown as GameState;
    const initial = getPlacementPitchOptions(state, "one")!.clubs.map(c => c.id);
    expect(initial).toHaveLength(10);
    expect(initial).toContain("club-0");
    expect(initial).toContain("club-11");
    for (const c of clubs.slice(0, 10)) {
      const pitch = { ...proposal("one", c.id), reportId: report.id };
      state.placementReports[pitch.id] = pitch;
    }
    expect(getPlacementPitchOptions(state, "one")!.clubs.map(c => c.id)).toEqual(["club-10", "club-11"]);
  });

  it("clears an inbox request as soon as an offer is advised, expires, or no longer belongs to this scout", () => {
    const report = proposal("one", "local");
    const base = stateWith(report);
    const state: GameState = { ...base, fixtures: {}, inbox: [{ id: "offer-inbox", type: "event", title: "A new offer",
      body: "Compare offers.", week: 36, season: 1, relatedId: report.id, relatedEntityType: "placementOffer", read: false, actionRequired: true }] };
    expect(reconcileInboxActionRequirements(state)[0].actionRequired).toBe(true);
    expect(reconcileInboxActionRequirements(advisePlacement(state, "one", { kind: "wait" }))[0].actionRequired).toBe(false);
    expect(reconcileInboxActionRequirements({ ...state, currentSeason: 2, currentWeek: 3 })[0].actionRequired).toBe(false);
    expect(reconcileInboxActionRequirements({ ...state, scout: { ...state.scout, careerPath: "club", currentClubId: "elsewhere" } })[0].actionRequired).toBe(false);
  });

  it("reviews projected minutes against dated senior participation at the actual destination", () => {
    const offer = proposal("one", "local");
    const signed = { ...offer, offer: { ...offer.offer!, status: "signed" as const } };
    const player = { position: "CM" } as Player;
    const movement = { playerId: "one", type: "youthSigning", season: 2, week: 1, toClubId: "local" } as PlayerMovementEvent;
    const wholeSeason = [{ season: 2, minutesPlayed: 500 }] as SeasonRatingRecord[];
    const receipt = { season: 2, minutesPlayed: 500, postPlacementMinutes: 150, source: "canonicalCompetition", clubId: "local" } as AlumniSeasonStats;
    const assess = (extra: PlayerMovementEvent[], stats: AlumniSeasonStats[]) =>
      reviewOfferedPathway(signed, player, wholeSeason, [movement, ...extra], "academy", stats);
    expect(assess([], [receipt])).toMatchObject({ status: "negative", summary: expect.stringContaining("150 senior minutes") });
    expect(assess([], [{ ...receipt, postPlacementMinutes: 300 }])?.status).toBe("positive");
    expect(assess([], [])?.status).toBe("insufficientEvidence");
    expect(assess([{ ...movement, type: "permanentTransfer" }], [receipt])?.status).toBe("insufficientEvidence");
  });
});
