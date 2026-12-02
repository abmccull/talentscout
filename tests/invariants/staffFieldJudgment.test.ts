import { describe, expect, it } from "vitest";
import type { AgencyEmployee, FinancialRecord, Player, RetainerContract, Scout, UnsignedYouth } from "@/engine/core/types";
import { processEmployeeWeek } from "@/engine/finance/agency";
import { enrollInTraining, processSkillXp } from "@/engine/finance/employeeSkills";
import { processEmployeeWork } from "@/engine/finance/employeeWork";
import { chooseStaffLead, staffFieldSkills } from "@/engine/finance/staffScouting";
import { createRNG, type RNG } from "@/engine/rng";
import { generateLocalCoachNote } from "@/engine/youth/localCoachNote";

function employee(scale: number, region?: string): AgencyEmployee {
  return { id: "staff", name: "Marie Mill", role: scale < 6 ? "mentee" : "scout",
    quality: scale, salary: 400, morale: 70, fatigue: 0, hiredWeek: 1, hiredSeason: 1,
    regionSpecialization: region, regionFocusWeeks: 0, experience: scale < 6 ? 0 : 1200,
    skills: { skill1: scale, skill2: scale, skill3: scale, xp1: 8, xp2: 8, xp3: 8 },
    weeklyLog: [], currentAssignment: { type: "scoutRegion", targetRegion: "england", assignedWeek: 1, assignedSeason: 1 } };
}

function rawPlayer(id: string, ability: number): Player {
  return { id, position: "CM", age: 16, clubId: "", seasonRatings: [],
    get currentAbility() { throw new Error("Private ability read"); },
    get potentialAbility() { throw new Error("Private potential read"); },
    attributes: { firstTouch: ability, composure: ability } } as unknown as Player;
}

const date = { season: 1, week: 2 };
const choose = (players: Player[], registry: Map<string, UnsignedYouth>, emp: AgencyEmployee, seed = "trial") =>
  chooseStaffLead(createRNG(seed), players, registry, staffFieldSkills(emp, "England"), date);

describe("staff field judgment", () => {
  it("clears a legacy field assignment outside the posting before awarding field experience or generating leads", () => {
    const emp = employee(12, "England");
    const initial = { employees: [emp], office: { tier: "small" }, transactions: [], retainerContracts: [], consultingContracts: [],
      satelliteOffices: [{ id: "brazil", region: "Brazil", qualityBonus: 0.1, employeeIds: [emp.id] }] } as unknown as FinancialRecord;
    const finances = processEmployeeWeek(createRNG("regional-repair"), initial, 50, 2, 1);
    expect(finances.employees[0].currentAssignment).toBeUndefined();
    expect(finances.employees[0].regionalExperience?.england ?? 0).toBe(0);
    expect(finances.employees[0].experience).toBe(emp.experience);
    expect(finances.employees[0].weeklyLog.at(-1)?.action).toContain("office posting");
    const prospect = rawPlayer("unsigned", 7);
    const youths = { unsigned: { id: prospect.id, country: "England", player: prospect } as UnsignedYouth };
    const noDraw = { chance() { throw new Error("Cannot scout from this posting"); } } as unknown as RNG;
    expect(processEmployeeWork(noDraw, initial, {}, {}, { primarySpecialization: "youth" } as Scout, {}, 2, 1, {}, youths)
      .generatedWorkProducts).toEqual([]);
  });

  it("keeps the owner's regional prospect search independent when a client also needs player reports", () => {
    const fieldScout = employee(14, "England");
    const adult = { id: "senior", firstName: "Alex", lastName: "Turner", position: "CM", age: 27, clubId: "eng-club", nationality: "English" } as Player;
    const prospect = rawPlayer("unsigned prospect", 7);
    const absent = rawPlayer("injured prospect", 14);
    absent.injured = true;
    const youths = Object.fromEntries([absent, prospect].map(player => [player.id, {
      id: player.id, country: "England", player, placed: false, retired: false,
    } as UnsignedYouth]));
    const client = { id: "brief", clubId: "buying-club", status: "active", reportsDeliveredThisMonth: 0, requiredReportsPerMonth: 2,
      brief: { targetPositions: ["CM"], ageRange: [22, 28] } } as RetainerContract;
    const base = { employees: [fieldScout], office: { qualityBonus: 0 }, satelliteOffices: [], staffWorkProducts: [],
      retainerContracts: [client], consultingContracts: [] } as unknown as FinancialRecord;
    const cover = (finances: FinancialRecord) => processEmployeeWork({ chance: () => true, pick: <T>(array: T[]) => array[0] } as unknown as RNG,
      finances, { [adult.id]: adult }, {}, { primarySpecialization: "youth" } as Scout, {}, 2, 1, {}, youths).generatedWorkProducts[0];
    expect(cover(base)).toMatchObject({ playerId: adult.id, clientClubId: client.clubId });
    const assigned = { ...base, employees: [{ ...fieldScout, currentAssignment: {
      ...fieldScout.currentAssignment!, searchIntent: "independent" as const,
    } }] };
    const lead = cover(assigned);
    expect(lead.playerId).toBe(prospect.id);
    expect(lead.clientClubId).toBeUndefined();
    expect(lead.unsignedYouthId).toBe(prospect.id);
  });

  it("experienced local coverage surfaces stronger performers more often from the same fallible, dated accounts", () => {
    const novice = employee(3, "Brazil");
    const veteran = employee(16, "England");
    let novicePicks = 0;
    let veteranPicks = 0;
    for (let seed = 0; seed < 100; seed++) {
      const players: Player[] = [];
      const registry = new Map<string, UnsignedYouth>();
      for (let i = 0; i < 10; i++) {
        const player = rawPlayer(`player-${seed}-${i}`, i < 5 ? 3 : 16);
        const localCoachNote = generateLocalCoachNote(player, 1, 1);
        expect(generateLocalCoachNote(player, 1, 1)).toEqual(localCoachNote);
        Object.defineProperty(player, "attributes", { get() { throw new Error("Staff read the player's attributes"); } });
        players.push(player);
        registry.set(player.id, { localCoachNote } as UnsignedYouth);
      }
      const a = choose(players, registry, novice, String(seed));
      const b = choose(players, registry, veteran, String(seed));
      expect(b.evidence.performance.source).toBe("networkCheck");
      expect(b.evidence.performance.statement).toContain("one drill");
      expect(b.evidence.performance.confidence).toBe("limited");
      expect(b.evidence.nextLook).not.toBe("priorityFollowUp");
      if (players.indexOf(a.player) >= 5) novicePicks++;
      if (players.indexOf(b.player) >= 5) veteranPicks++;
    }
    expect(veteranPicks).toBeGreaterThan(novicePicks + 15);
    expect(veteranPicks).toBeLessThan(100);
  });

  it("distinguishes repeated current performances, future records and a prospect without football evidence", () => {
    const player = rawPlayer("midfield", 10);
    const scout = employee(17, "England");
    const future = { localCoachNote: { season: 1, week: 3, action: "receive", succeeded: 5, attempts: 5 } } as UnsignedYouth;
    expect(choose([player], new Map([[player.id, future]]), scout).evidence.nextLook).toBe("monitor");
    player.recentMatchRatings = Array.from({ length: 6 }, (_, i) => ({ fixtureId: String(i), season: 1, week: 2, rating: 8.2 }));
    player.recentMatchRatings.push({ fixtureId: "future", season: 1, week: 3, rating: 1 });
    const evidence = choose([player], new Map(), scout).evidence;
    expect(evidence.performance.statement).toContain("6 recent appearances at 8.20");
    expect(evidence.nextLook).toBe("priorityFollowUp");
  });

  it("retains regional practice by country and excludes every booked training week from ordinary scouting", () => {
    let emp = employee(4, "Brazil");
    const rng = createRNG("mentee-field-training");
    for (let w = 0; w < 9; w++) emp = processSkillXp(rng, emp);
    expect(emp.regionalExperience).toMatchObject({ england: 9 });
    expect(staffFieldSkills(emp, "England").familiarity).toBeGreaterThan(0);
    emp = processSkillXp(rng, { ...emp, currentAssignment: { ...emp.currentAssignment!, targetRegion: "Spain" } });
    expect(emp.regionalExperience).toMatchObject({ england: 9, spain: 1 });
    const initial = { employees: [emp], balance: 10000, office: { tier: "small" }, transactions: [], satelliteOffices: [],
      retainerContracts: [], analystReviews: [], staffWorkProducts: [] } as unknown as FinancialRecord;
    let finances = enrollInTraining(initial, emp.id, 2)!;
    const duration = finances.employees[0].activeTraining!.weeksRemaining;
    const earnedXp = emp.skills!.xp2;
    for (let week = 1; week <= duration; week++) {
      finances = processEmployeeWeek(rng, finances, 50, week, 1);
      const worked = processEmployeeWork(rng, finances, {}, {}, {} as Scout, {}, week, 1);
      expect(worked.generatedWorkProducts).toEqual([]);
      expect(worked.logEntries[0].action).toContain("training");
      finances = worked.finances;
    }
    expect(finances.employees[0].skills!.skill2).toBe(emp.skills!.skill2 + 1);
    expect(finances.employees[0].skills!.xp2).toBe(earnedXp);
    expect(finances.employees[0].regionalExperience).toEqual(emp.regionalExperience);
    expect(processEmployeeWork(rng, finances, {}, {}, {} as Scout, {}, duration + 1, 1).logEntries[0].action)
      .toContain("no available players");
  });
});
