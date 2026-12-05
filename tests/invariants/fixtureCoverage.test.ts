import { describe, expect, it } from "vitest";
import type { AgencyEmployee, GameState, MatchPlayerStats, Observation, PlayerAttribute, Position } from "@/engine/core/types";
import { getFixtureCoverageOptions, getStandingFixtureCover, settleFixtureCoverage, type CoverageFixture } from "@/engine/finance/fixtureCoverage";
import { availableStaffReferrals } from "@/engine/finance/staffReferralWatch";
import { getEmployeeTrackRecord, staffDiscoveryDate } from "@/engine/finance/employeeTrackRecord";

const fixture: CoverageFixture = { id: "east-school-winger", playerId: "winger", country: "england",
  week: 1, season: 1, day: 5, groundName: "Pump House Field", groundId: "ground-1", roster: ["winger"], sourceKind: "discovery" };
const local: AgencyEmployee = {
  id: "elena", name: "Elena Mueller", role: "mentee", skills: { skill1: 8, skill2: 6, skill3: 8, xp1: 0, xp2: 0, xp3: 0 },
  experience: 160, quality: 7, regionSpecialization: "england", weeklyLog: [], fatigue: 0, salary: 325,
  morale: 75, hiredWeek: 1, hiredSeason: 1, regionFocusWeeks: 2,
  currentAssignment: { type: "scoutRegion", targetRegion: "england", assignedSeason: 1, assignedWeek: 1, coverFixtureClashes: true },
};
function opening(): GameState {
  return { seed: "fixture-cover", currentWeek: 1, currentSeason: 1, countries: ["england"],
    finances: { careerPath: "independent", employees: [structuredClone(local)], balance: 1000, transactions: [], staffWorkProducts: [] },
    scout: { id: "owner", careerPath: "independent", homeCountry: "england" },
    clubs: { club: { id: "club", name: "East Town", leagueId: "league" } },
    leagues: { league: { id: "league", country: "England" } }, observations: {}, players: {},
    unsignedYouth: { youth: { id: "youth", country: "england", player: { id: "winger", position: "LW",
      firstName: "Max", lastName: "West", attributes: { firstTouch: 9 }, form: 0 } } },
  } as unknown as GameState;
}

describe("named fixture cover", () => {
  it("writes repeatable role and match questions and lets another scout revisit the original judgment", () => {
    const state = opening();
    const player = state.unsignedYouth.youth.player;
    const cases: [Position, MatchPlayerStats, PlayerAttribute][] = [
      ["LW", { crosses: 3 }, "crossing"], ["ST", { shots: 2 }, "finishing"],
      ["GK", { saves: 1 }, "agility"], ["CB", { tackles: 2 }, "tackling"], ["CM", { keyPasses: 2 }, "vision"],
    ];
    for (const [fixturePosition, stats, expected] of cases) {
      player.attributes[expected] = 10;
      const context = { fixturePosition, stats, recheck: false };
      const first = settleFixtureCoverage(state, fixture, local.id, context)!.finances.staffWorkProducts[0];
      expect(first.fixtureVisit?.attribute).toBe(expected);
      expect(settleFixtureCoverage(structuredClone(state), fixture, local.id, context)!.finances.staffWorkProducts[0]).toEqual(first);
      expect(JSON.parse(JSON.stringify(first)).limitation).toBe(first.limitation);
    }
    const initial = settleFixtureCoverage(state, fixture, local.id, { recheck: false, stats: { crosses: 2 } })!.finances;
    const next = structuredClone({ ...state, finances: initial, currentWeek: 2 });
    const subsequent = { ...fixture, id: "second-ground", week: 2 };
    const associate = getFixtureCoverageOptions(next, subsequent).find(observer => observer.kind === "associate")!;
    const repeated = settleFixtureCoverage(next, subsequent, associate.id, { recheck: true, stats: { dribbles: 2 } })!;
    expect(repeated.finances.staffWorkProducts.at(-1)?.fixtureVisit?.attribute).toBe("crossing");
    expect(repeated.finances.staffWorkProducts[0]).toEqual(initial.staffWorkProducts[0]);
    expect(settleFixtureCoverage(state, fixture, local.id)?.finances.staffWorkProducts[0].fixtureVisit?.attribute).toBe("firstTouch");
  });

  it("freezes first-agency credit before filing and recognizes an existing watchlist entry under either ID", () => {
    for (const id of ["winger","youth"]) {
      const state = {...opening(), watchlist:[id]};
      const [option] = getFixtureCoverageOptions(state,fixture);
      const filed = settleFixtureCoverage(state,{...fixture,tournamentId:"edition"},option.id)!;
      const report = filed.finances.staffWorkProducts[0];
      expect(report.fixtureVisit?.firstAgencySighting).toBe(false);
      expect(staffDiscoveryDate({...state,watchlist:[],finances:filed.finances},report)).toBeUndefined();
    }
    const fresh = opening();
    const [option] = getFixtureCoverageOptions(fresh,fixture);
    expect(settleFixtureCoverage(fresh,{...fixture,tournamentId:"edition"},option.id)?.finances.staffWorkProducts[0].fixtureVisit?.firstAgencySighting).toBe(true);
  });
  it("holds the local offer and sample stable until its visit, irrespective of future player ability", () => {
    const state = opening();
    const [offer] = getFixtureCoverageOptions(state, fixture);
    expect(offer).toMatchObject({ kind: "associate", relationship: "Youth coaching contact at East Town." });
    expect(offer.fee).toBeGreaterThan(0);
    expect(offer.sampleReport).toContain("winger");
    const future = structuredClone(state);
    future.currentWeek = 2;
    future.unsignedYouth.youth.player.potentialAbility = 200;
    const [same] = getFixtureCoverageOptions(future, { ...fixture, week: 2 });
    expect(same).toMatchObject({ id: offer.id, name: offer.name, fee: offer.fee, sampleReport: offer.sampleReport });
    expect(settleFixtureCoverage(state, { ...fixture, week: 2 }, offer.id)).toBeUndefined();
    expect(settleFixtureCoverage(state, { ...fixture, roster: [] }, offer.id)).toBeUndefined();
    expect(getFixtureCoverageOptions(state, { ...fixture, day: 9 })).toEqual([]);
  });

  it("settles one attended visit, preserves its dated report and makes retained unsigned leads personally watchable", () => {
    const state = opening(), [offer] = getFixtureCoverageOptions(state, fixture);
    const settlement = settleFixtureCoverage(state, fixture, offer.id)!;
    const { finances, report } = settlement;
    expect(report).toMatchObject({ authorName: offer.name, authorId: offer.id, playerId: "winger", day: 5, fee: offer.fee });
    expect(finances.balance).toBe(1000 - offer.fee);
    expect(finances.transactions).toHaveLength(1);
    const next = { ...state, finances };
    const product = finances.staffWorkProducts[0];
    expect(staffDiscoveryDate(next, product)).toEqual({ week: 1, season: 1 });
    expect(staffDiscoveryDate({ ...next, watchlist: ["winger"] }, product)).toBeUndefined();
    expect(availableStaffReferrals(next).size).toBe(0);
    expect(availableStaffReferrals({ ...next, finances: { ...finances, staffWorkProducts: [{ ...product, status: "keptPrivate" }] } }).has("winger")).toBe(true);
    expect(settleFixtureCoverage(structuredClone(next), fixture, offer.id)).toBeUndefined();
    expect(getFixtureCoverageOptions(next, { ...fixture, id: "other-booking", day: 6 }).some(row => row.id === offer.id)).toBe(false);
    expect(getEmployeeTrackRecord(finances, offer.id)).toMatchObject({ leads: 1, otherCosts: offer.fee, net: -offer.fee });
    expect(state.observations).toEqual({});
  });

  it("honours standing instructions, staff training, posting, active commissions and a second booking", () => {
    const state = opening();
    expect(getStandingFixtureCover(state, fixture)?.id).toBe(local.id);
    const employee = state.finances!.employees[0];
    delete employee.currentAssignment!.coverFixtureClashes;
    expect(getStandingFixtureCover(state, fixture)).toBeUndefined();
    expect(getFixtureCoverageOptions(state, fixture).find(row => row.id === local.id)?.fee).toBe(0);
    employee.currentAssignment!.fieldworkId = "client";
    expect(settleFixtureCoverage(state, fixture, local.id)).toBeUndefined();
    delete employee.currentAssignment!.fieldworkId;
    employee.onLeave = true;
    employee.activeTraining = { skillIndex: 2, skillName: "Accuracy", weeksRemaining: 1, cost: 1200 };
    expect(getFixtureCoverageOptions(state, fixture).some(option => option.id === employee.id)).toBe(false);
    expect(getFixtureCoverageOptions(state, { ...fixture, week: 2 }).some(option => option.id === employee.id)).toBe(true);
    employee.onLeave = false;
    delete employee.activeTraining;
    employee.lastTrainingCompletion = { season: 1, week: 1 };
    expect(settleFixtureCoverage(state, fixture, local.id)).toBeUndefined();
    delete employee.lastTrainingCompletion;
    employee.currentAssignment!.targetRegion = "brazil";
    expect(settleFixtureCoverage(state, fixture, local.id)).toBeUndefined();
    employee.currentAssignment!.targetRegion = "england";
    state.finances!.goalkeeperMandate = { visits: [{ id: "other", cover: local.id, season: 1, week: 1, status: "booked" }] } as
      NonNullable<typeof state.finances>["goalkeeperMandate"];
    expect(settleFixtureCoverage(state, fixture, local.id)).toBeUndefined();
  });

  it("uses the applicant's named club reference to obtain dated coach notes only in the associated district", () => {
    const state = opening();
    state.clubs = { "club-norwich-greens": { ...state.clubs.club, id: "club-norwich-greens", name: "Fenmarket Athletic" } };
    state.unsignedYouth.youth.localCoachNote = { season: 1, week: 1, action: "receive", succeeded: 3, attempts: 4 };
    const home = { ...fixture, groundId: "ground/england/fen/common" };
    const away = { ...fixture, groundId: "ground/england/bow/park" };
    const [observer] = getFixtureCoverageOptions(state, home);
    expect(observer).toMatchObject({ localReference: true });
    expect(observer.relationship).toContain("Fenmarket Athletic");
    const file = settleFixtureCoverage(state, home, observer.id)!.finances.staffWorkProducts[0];
    expect(file.signals.find(note => note.source === "networkCheck")).toMatchObject({ evidenceDate: { season: 1, week: 1 } });
    expect(settleFixtureCoverage(state, away, observer.id)!.finances.staffWorkProducts[0].signals).toHaveLength(1);
    state.unsignedYouth.youth.localCoachNote.week = 2;
    expect(settleFixtureCoverage(state, home, observer.id)!.finances.staffWorkProducts[0].signals).toHaveLength(1);
  });

  it("records a genuine conflicting reading and refuses a missed visit or unaffordable associate", () => {
    const state = opening();
    const visit = { ...fixture, sourceKind: undefined };
    const first = settleFixtureCoverage(state, visit, local.id)!;
    const { low, high } = first.finances.staffWorkProducts[0].fixtureVisit!;
    const previousValue = high < 20 ? 20 : 1;
    expect(previousValue < low || previousValue > high).toBe(true);
    state.observations.personal = { id: "personal", scoutId: state.scout.id, playerId: visit.playerId, week: 1, season: 1,
      attributeReadings: [{ attribute: "firstTouch", rangeLow: previousValue, rangeHigh: previousValue }] } as Observation;
    const compared = settleFixtureCoverage(state, visit, local.id)!;
    expect(compared.report.disagreement).toContain("Your S1 W1 watch");
    expect(staffDiscoveryDate(state, compared.finances.staffWorkProducts[0])).toBeUndefined();
    expect(compared.finances.balance).toBe(state.finances!.balance);
    state.finances!.balance = 1;
    expect(getFixtureCoverageOptions(state, visit).some(option => option.kind === "associate")).toBe(false);
    state.unsignedYouth.youth.player.injured = true;
    expect(settleFixtureCoverage(state, visit, local.id)).toBeUndefined();
  });
});
