import { describe, expect, it } from "vitest";
import type { AlumniRecord, GameState, PlacementReport, WeekSchedule } from "@/engine/core/types";
import { clientFieldworkOffers, acceptClientFieldwork } from "@/engine/finance/clientFieldwork";
import { advisePlacement } from "@/engine/youth/placementOffers";
import { advancePlacementAftercare, clubPathwayHistory, filePlacementAftercare, openPlacementAftercare, placementReferralOffers } from "@/engine/youth/placementAftercare";
import { ACTIVITY_SLOT_COSTS, ACTIVITY_FATIGUE_COSTS, resolveWeekActivityXp } from "@/engine/core/calendar";
import { countScheduledStudySessions } from "@/engine/career/courses";
import { processWeeklyPlacementResolution } from "@/stores/actions/weeklyPlacementResolution";

const weekSchedule = (week: number): WeekSchedule => ({ season: 1, week, activities: Array(7).fill(null), completed: false });

function placedCareer(): GameState {
  const pitch: PlacementReport = { id: "pitch", reportId: "source", caseId: "case", scoutId: "self", targetClubId: "athletic",
    unsignedYouthId: "u", conviction: "recommend", qualityScore: 72, clubResponse: "accepted", week: 1, season: 1,
    proposalMandate: { path: "independent" }, offer: { status: "signed", openedWeek: 1, openedSeason: 1, expiresWeek: 5, expiresSeason: 1,
      priority: "minutes", terms: { route: "seniorBench", position: "CM", competingPlayers: 0, coachingRating: 11, domestic: true,
        support: "Standard academy support", reviewAfterSeasons: 1, expectedMinutes: 270, targetSeason: 1, wage: 125 } } };
  const record: AlumniRecord = { id: "alumnus", placedClubId: "athletic", currentClubId: "athletic", placementReportId: "pitch",
    originatingReportId: "source", caseId: "case", placedWeek: 2, placedSeason: 1, playerId: "p", milestones: [],
    careerSnapshots: [], careerUpdates: [], currentStatus: "academy", becameContact: false, seasonStats: [],
    aftercare: { managerAtSigning: "coach-old", regionAtSigning: "east", countryAtSigning: "England" } };
  return {
    seed: "placed", currentWeek: 9, currentSeason: 1, scout: { id: "self", careerPath: "independent", primarySpecialization: "youth", nationality: "English", countryReputations: {} },
    players: { p: { id: "p", firstName: "Luca", lastName: "Mills", age: 17, position: "CM", clubId: "athletic" } },
    clubs: { athletic: { id:"athletic", name: "Athletic", managerId: "coach-new", leagueId: "prem", playerIds: ["p"], academyPlayerIds: ["p"] } },
    reports: { source: { id: "source", scoutId: "self", caseId: "case", playerId: "p" } },
    unsignedYouth: { young: { id: "young", country: "England", regionId: "east", placed: false, retired: false, discoveredBy: [],
      player: { id: "q", firstName: "Rob", lastName: "Jack", age: 15, position: "CM" } } },
    finances: { blacklistedClubs: [], employees: [], transactions: [], clientFieldwork: [], balance: 100, satelliteOffices: [] },
    fixtures: {}, leagues: { prem: { country: "England" } }, recommendationReviews: {}, inbox: [],
    placementReports: { pitch }, alumniRecords: [record], schedule: weekSchedule(9), observations: {},
  } as unknown as GameState;
}
function week(state: GameState) {
  return processWeeklyPlacementResolution({ sourceState: state, state, weekResult: {
    writePlacementReportsExecuted: 0,
  } as Parameters<typeof processWeeklyPlacementResolution>[0]["weekResult"] });
}
function at(state: GameState, w: number) { return { ...state, currentWeek: w, schedule: weekSchedule(w) }; }

describe("work following a signed placement", () => {
  it("offers one optional family check on a real manager change and books a genuine workday to find out", () => {
    const state = placedCareer();
    const first = week(state);
    const visit = openPlacementAftercare(first)!;
    expect(visit).toMatchObject({ reason: "managerChanged", lastWeek: { season: 1, week: 12 } });
    expect(first.inbox).toMatchObject([{ relatedEntityType: "placementAftercare", relatedId: "p",
      actionRequired: false, body: visit.detail }]);
    expect(week(first)).toBe(first);
    const finalWeek = at(first, 12);
    finalWeek.schedule.activities[2] = { type: "placementCheck", slots: 1, targetId: visit.playerId, description: "Club pathway check", instanceId: `aftercare:${visit.id}` };
    expect(ACTIVITY_SLOT_COSTS.placementCheck).toBe(1);
    expect(ACTIVITY_FATIGUE_COSTS.placementCheck).toBeGreaterThan(0);
    expect(countScheduledStudySessions(finalWeek.schedule)).toBe(0);
    expect(resolveWeekActivityXp(finalWeek.schedule, finalWeek.scout)).toEqual({ skillXpGained: {}, attributeXpGained: {} });
    const checked = week(finalWeek);
    expect(openPlacementAftercare(checked)).toBeUndefined();
    expect(checked.alumniRecords[0].aftercare?.check).toMatchObject({ author: "You", outcome: "checked", closed: { week: 12 }, findings: expect.stringContaining("unconfirmed") });
    expect(week(checked)).toBe(checked);
    expect(checked.finances).toBe(state.finances);
    expect(state.alumniRecords[0].aftercare?.check).toBeUndefined();

    const next = at(checked, 13);
    const offer = clientFieldworkOffers(next).find(o => o.id === "placement-referral:alumnus")!;
    expect(offer).toMatchObject({ parentId: "alumnus", excludedPlayerId: "p", fee: 225, positions: ["CM"] });
    // A family introduction is a lead, never sufficient evidence for a paid client job.
    expect(acceptClientFieldwork(next, offer.id, "q")).toBe(next);
    expect(clubPathwayHistory(next, "athletic")[0].summary).toContain("other CMs");
    next.finances!.blacklistedClubs = ["athletic"];
    expect(clientFieldworkOffers(next)).toEqual([]);
    expect(placementReferralOffers(at(checked, 22))).toEqual([]);
  });

  it("files or expires quietly and never represents an unrelated, private or unverified placement", () => {
    const state = week(placedCareer());
    const event = openPlacementAftercare(state)!;
    expect(filePlacementAftercare(state, event.id).alumniRecords[0].aftercare?.check?.outcome).toBe("filed");
    const expired = week(at(state, 13));
    expect(expired.alumniRecords[0].aftercare?.check?.outcome).toBe("filed");
    expect(placementReferralOffers(expired)).toEqual([]);
    const changedPath = { ...state, scout: { ...state.scout, careerPath: "club" as const, currentClubId: "other" } };
    expect(openPlacementAftercare(changedPath)).toBeUndefined();
    expect(week(changedPath).alumniRecords[0].aftercare?.check?.outcome).toBe("filed");
    const loan = placedCareer();
    loan.players.p.loanParentClubId = "another-parent";
    expect(openPlacementAftercare(week(loan))).toBeUndefined();
    const raw = placedCareer();
    delete raw.alumniRecords[0].aftercare;
    expect(week(raw)).toBe(raw);
    raw.reports.source.scoutId = "someone-else";
    expect(clubPathwayHistory(raw, "athletic")).toEqual([]);
  });

  it("sources congestion from real distinct teammates and remembers a poor route before a later offer", () => {
    const state = placedCareer();
    state.clubs.athletic.managerId = "coach-old";
    state.players.a = { ...state.players.p, id: "a" };
    state.players.b = { ...state.players.p, id: "b" };
    state.clubs.athletic.playerIds.push("a", "b");
    state.clubs.athletic.academyPlayerIds!.push("a");
    expect(openPlacementAftercare(week(state))?.detail).toContain("now 2");
    state.clubs.athletic.playerIds = ["p"];
    state.clubs.athletic.academyPlayerIds = [];
    state.recommendationReviews.one = { id: "one", origin: "placement", caseId: "case", playerId: "p", reportId: "source", clubId: "athletic",
      dueWeek: 9, dueSeason: 1, checkpoint: "oneSeason", completedWeek: 9, completedSeason: 1, status: "complete",
      playerFacingDimensions: [{ key: "offeredPathway", label: "Route", status: "negative", evidenceLevel: "full", summary: "45 minutes against a projection of 270." }],
    };
    expect(openPlacementAftercare(week(state))?.reason).toBe("minutes");
    expect(clubPathwayHistory(state, "athletic")[0].summary).toContain("45 minutes");
    expect(placementReferralOffers(at(state, 10))).toEqual([]);
    state.recommendationReviews.one.playerFacingDimensions![0].status = "positive";
    state.clubs.second = { ...state.clubs.athletic, id: "second", managerId: "coach-old" };
    state.clubs.athletic.managerId = "successor";
    state.managerProfiles = { second: { managerId: "coach-old", clubId: "second", managerName: "Former coach", preference: "balanced",
      preferredFormation: "4-4-2", reportInfluence: 0.5, appointed: { season: 1, week: 26 } } };
    expect(placementReferralOffers(at(state, 27))[0]).toMatchObject({ clubId: "second", reason: expect.stringContaining("new club") });
  });

  it("a family whose waiting offer expired can introduce a local younger prospect once without signing or revealing talent", () => {
    const state = placedCareer();
    state.alumniRecords = [];
    state.unsignedYouth.u = { ...state.unsignedYouth.young, id: "u", player: state.players.p };
    const pitch = state.placementReports.pitch;
    pitch.clubResponse = "pending";
    pitch.offer!.status = "open";
    state.currentWeek = 2;
    state.schedule = weekSchedule(2);
    const advised = advisePlacement(state, "u", { kind: "wait" });
    const later = at(advised, 19);
    later.placementReports.pitch = { ...later.placementReports.pitch, clubResponse: "closed", offer: { ...later.placementReports.pitch.offer!, status: "expired" } };
    const result = week(later);
    expect(result.unsignedYouth.young.discoveredBy).toEqual(["self"]);
    expect(result.inbox).toHaveLength(1);
    expect(result.inbox[0]).toMatchObject({ relatedId: "q", actionRequired: false });
    expect(result.alumniRecords).toHaveLength(0);
    expect(result.observations).toBe(later.observations);
    expect(result.finances).toBe(later.finances);
    expect(advancePlacementAftercare(at(result, 33)).inbox).toHaveLength(1);
  });
});
