import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import goldenSave from "../fixtures/saves/v5-save-record.json";
import { migrateSaveState } from "@/lib/db";
import { processWeeklyPlacementResolution } from "@/stores/actions/weeklyPlacementResolution";
import type { AlumniSeasonStats, GameState, PlacementFamilyPriority, PlacementReport, Player, PlayerMovementEvent, ScoutReport, SeasonRatingRecord } from "@/engine/core/types";
import { advisePlacement, canPitchPlacementReport, decidePlacementOffers, getProspectOffers, hasPlacementMandate } from "@/engine/youth/placementOffers";
import { reviewOfferedPathway } from "@/engine/youth/recommendationReviews";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { reconcileInboxActionRequirements } from "@/engine/world/inboxActionAuthority";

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

describe("weekly placement family decisions", () => {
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
