import { describe, expect, it, vi } from "vitest";
import type { AlumniRecord, Club, Fixture, GameState, Player, PlayerMatchRating } from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import { projectAlumniMovements } from "@/engine/youth/alumniMovements";
import { calculatePlacementSuccessRate, calculateLegacyScore, generateAlumniSeasonSummary, processAlumniWeek } from "@/engine/youth/alumni";
import { processWeeklyPostTickSystems } from "@/stores/actions/weeklyPostTickSystems";
import { advanceWeek, processWeeklyTick } from "@/engine/core/gameLoop";
import { getSteam } from "@/lib/steam/steamInterface";
import { useAchievementStore } from "@/stores/achievementStore";
import { selectSeniorSquads } from "@/engine/youth/nationalSelections";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0, migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined, clear: async () => undefined } },
}));

function alumnus(): AlumniRecord {
  return { id: "alumni", playerId: "player", placedClubId: "club", currentClubId: "club",
    placedWeek: 2, placedSeason: 1, milestones: [], careerUpdates: [], careerSnapshots: [],
    seasonStats: [], currentStatus: "academy", becameContact: false };
}
function player(): Player {
  return { id: "player", firstName: "Alex", lastName: "Reed", clubId: "club", age: 18,
    currentAbility: 130, potentialAbility: 180, injured: false,
    injuryWeeksRemaining: 0 } as Player;
}
const clubs = { club: { id: "club", name: "Riverside", playerIds: [], academyPlayerIds: ["player"] } as unknown as Club };
function ledger(count = 0, rating = 7.5) {
  const fixtures: Record<string, Fixture> = {};
  const matchRatings: Record<string, Record<string, PlayerMatchRating>> = {};
  for (let i = 0; i < count; i++) {
    const id = `match-${i}`;
    fixtures[id] = { id, season: 1, week: i + 3, played: true,
      homeClubId: "club", awayClubId: "opponent", leagueId: "league" };
    matchRatings[id] = { player: { playerId: "player", fixtureId: id, minutesPlayed: 90,
      started: true, rating, stats: { goals: i === 0 ? 1 : 0 }, source: "simulated", eventCount: 1 } };
  }
  return { fixtures, matchRatings };
}
function tick(record = alumnus(), matches = ledger(), subject = player(), week = 30) {
  return processAlumniWeek(createRNG("alumni-facts"), [record], { player: subject }, clubs,
    week, 1, [], matches);
}

describe("factual alumni milestones", () => {
  it("only awards earned credit and reconciles an old dated appearance without repeating its notice", () => {
    const initial = alumnus();
    initial.currentStatus = "firstTeam";
    initial.milestones = [
      { type: "firstTeamDebut", week: 3, season: 1, description: "Original senior appearance.", notified: true },
      { type: "internationalCallUp", week: 4, season: 1, description: "Old call-up claim.", notified: true },
    ];
    initial.seasonStats.push({ season: 1, clubId: "club", appearances: 3, postPlacementMinutes: 0,
      goals: 0, assists: 0, avgRating: 7, source: "canonicalCompetition" });
    expect(calculatePlacementSuccessRate([initial])).toBe(0);
    expect(tick(initial, ledger()).updatedAlumni[0].currentStatus).toBe("academy");
    expect(tick(initial, ledger()).contactPromotions).toEqual([]);
    const confirmed = tick(initial, ledger(1));
    expect(confirmed.updatedAlumni[0].milestones[0]).toMatchObject({ sourceId: "match-0", description: "Original senior appearance." });
    expect(confirmed.updatedAlumni[0].milestones).toHaveLength(3);
    expect(confirmed.newMilestones.map(m => m.type)).toEqual(["firstGoal"]);
    expect(confirmed.newMessages).toHaveLength(1);
    expect(calculateLegacyScore(confirmed.updatedAlumni)).toMatchObject({ firstTeamBreakthroughs: 1, internationalCapsFromFinds: 0 });
    expect(tick(JSON.parse(JSON.stringify(confirmed.updatedAlumni[0])), ledger(1)).newMessages).toEqual([]);
    const original = tick(alumnus(), ledger(20), player(), 22).updatedAlumni[0];
    original.milestones.forEach(entry => { delete entry.sourceId; });
    original.careerUpdates.forEach(entry => { delete entry.sourceId; });
    const later = tick(original, ledger(21), player(), 30);
    expect(later.newMessages).toEqual([]);
    expect(later.updatedAlumni[0].milestones.find(m => m.type === "wonderkidStatus")).toMatchObject({ week: 22, sourceId: "match-19" });
  });

  it("distinguishes committed loans, permanent moves and release, and ignores an unexplained change of club", () => {
    const initial = alumnus();
    const otherClub = { ...clubs, other: { ...clubs.club, id: "other", name: "Other" } };
    const unexplained = processAlumniWeek(createRNG("move"), [initial], { player: { ...player(), clubId: "other" } },
      otherClub, 4, 1, [], ledger());
    expect(unexplained.newMilestones).toEqual([]);
    for (const type of ["loanStart", "loanReturn", "loanRecall", "permanentTransfer", "loanBuyOption", "freeAgentSigning", "release"] as const) {
      const movement = { id: `movement-${type}`, type, playerId: initial.playerId, week: 4, season: 1,
        fromClubId: "club", ...(type === "release" ? {} : { toClubId: "other" }) };
      const moved = projectAlumniMovements([initial], [movement, movement], otherClub, 1, 4);
      const record = moved.records[0];
      expect(record.currentStatus).toBe(type === "loanStart" ? "loaned" : type === "release" ? "released" :
        type === "loanReturn" || type === "loanRecall" ? "academy" : "transferred");
      expect(record.milestones).toHaveLength(type === "permanentTransfer" || type === "loanBuyOption" ? 1 : 0);
      expect(record.careerUpdates).toHaveLength(1);
      expect(record.careerUpdates[0].sourceId).toBe(movement.id);
      expect(moved.messages).toHaveLength(1);
      expect(projectAlumniMovements(JSON.parse(JSON.stringify(moved.records)), [movement], otherClub, 1, 4).messages).toEqual([]);
      expect(projectAlumniMovements([initial], [{ ...movement, week: 2 }], otherClub, 1, 2).messages).toEqual([]);
    }
  });

  it("cannot manufacture achievements, first-team status or contacts from hidden CA/PA alone", () => {
    const baseline = tick(alumnus(), ledger(), { ...player(), currentAbility: 30, potentialAbility: 40 });
    const high = tick();
    expect(high).toEqual(baseline);
    expect(high.newMilestones).toEqual([]);
    expect(high.updatedAlumni[0].currentStatus).toBe("academy");
    expect(high.contactPromotions).toEqual([]);
  });

  it("credits dated post-placement participation and goals, including an academy player's senior appearance", () => {
    const result = tick(alumnus(), ledger(1), { ...player(), currentAbility: 30, potentialAbility: 40 });
    expect(result.newMilestones.map((m) => m.type)).toEqual(["firstTeamDebut", "firstGoal"]);
    expect(result.newMilestones.every((m) => m.week === 3 && m.season === 1)).toBe(true);
    expect(result.updatedAlumni[0].currentStatus).toBe("firstTeam");
    expect(result.newMessages).toHaveLength(2);
    expect(result.newMessages.every((m) => !m.body.includes("age"))).toBe(true);
  });

  it("rejects pre-placement, same-week, future, undated, unplayed, duplicate and mismatched evidence", () => {
    for (const invalidate of [
      (x: ReturnType<typeof ledger>) => { x.fixtures["match-0"].week = 1; },
      (x: ReturnType<typeof ledger>) => { x.fixtures["match-0"].week = 2; },
      (x: ReturnType<typeof ledger>) => { x.fixtures["match-0"].week = 31; },
      (x: ReturnType<typeof ledger>) => { delete x.fixtures["match-0"].season; },
      (x: ReturnType<typeof ledger>) => { x.fixtures["match-0"].played = false; },
      (x: ReturnType<typeof ledger>) => { x.matchRatings["match-0"].player.fixtureId = "different"; },
      (x: ReturnType<typeof ledger>) => { x.matchRatings["match-0"].player.playerId = "someone-else"; },
      (x: ReturnType<typeof ledger>) => { x.matchRatings["match-0"].player.minutesPlayed = 0; },
      (x: ReturnType<typeof ledger>) => { x.matchRatings["match-0"].player.minutesPlayed = Number.NaN; },
    ]) {
      const evidence = ledger(1); invalidate(evidence);
      expect(tick(alumnus(), evidence).newMilestones).toEqual([]);
    }
    const duplicate = ledger(19);
    duplicate.fixtures.alias = duplicate.fixtures["match-0"];
    duplicate.matchRatings.alias = duplicate.matchRatings["match-0"];
    expect(tick(alumnus(), duplicate).newMilestones.some((m) => m.type === "wonderkidStatus")).toBe(false);
  });

  it("preserves the season total while attributing only dated minutes after the placement", () => {
    const record = { ...alumnus(), placedWeek: 4 };
    const evidence = ledger(4);
    evidence.matchRatings["match-3"].player.minutesPlayed = 22;
    const summary = generateAlumniSeasonSummary(record, player(), 1, evidence.fixtures, evidence.matchRatings);
    expect(summary.seasonStats[0]).toMatchObject({ appearances: 4, minutesPlayed: 292, postPlacementMinutes: 112 });
    const replay = generateAlumniSeasonSummary(summary, player(), 1, evidence.fixtures, evidence.matchRatings);
    expect(replay.seasonStats).toEqual(summary.seasonStats);
    const legacy = ledger(1);
    delete legacy.fixtures["match-0"].season;
    const [legacyStats] = generateAlumniSeasonSummary(record, player(), 1, legacy.fixtures, legacy.matchRatings).seasonStats;
    expect(legacyStats.appearances).toBe(1);
    expect(legacyStats.postPlacementMinutes).toBeUndefined();
    expect(legacyStats.minutesPlayed).toBeUndefined();
  });

  it("keeps absent minutes unknown even if a legacy record says started", () => {
    const evidence = ledger(1);
    delete evidence.matchRatings["match-0"].player.minutesPlayed;
    expect(tick(alumnus(), evidence).newMilestones).toEqual([]);
  });

  it("recognizes sustained young-player performance, independent of hidden potential", () => {
    const low = { ...player(), currentAbility: 30, potentialAbility: 40 };
    expect(tick(alumnus(), ledger(19), low).newMilestones.some((m) => m.type === "wonderkidStatus")).toBe(false);
    expect(tick(alumnus(), ledger(20, 7.49), low).newMilestones.some((m) => m.type === "wonderkidStatus")).toBe(false);
    const result = tick(alumnus(), ledger(20), low);
    expect(result.newMilestones.map((m) => m.type)).toEqual(["firstTeamDebut", "firstGoal", "wonderkidStatus"]);
    expect(result.newMilestones[2].description).toContain("20 rated appearances");
    expect(result.newMilestones[2].description).not.toMatch(/potential|ceiling|wonderkid/i);
    expect(result.contactPromotions).toHaveLength(1);
    expect(tick(alumnus(), ledger(20), { ...low, age: 22 }).newMilestones.some((m) => m.type === "wonderkidStatus")).toBe(false);
  });

  it("does not generate selection or appointment claims outside a senior squad window", () => {
    for (let seed = 0; seed < 30; seed++) {
      const result = processAlumniWeek(createRNG(`alumni-${seed}`), [alumnus()], { player: player() }, clubs,
        30, 1, [], ledger(20));
      expect(result.newMilestones.some((m) => m.type === "internationalCallUp")).toBe(false);
      expect(result.updatedAlumni[0].careerUpdates.some((u) => u.type === "captaincy" || u.type === "teamOfWeek")).toBe(false);
    }
  });

  it("selects on senior minutes, form and competitive places, without consulting player potential", () => {
    const keeper: Player = { ...player(), nationality: "English", position: "GK", currentAbility: 158, potentialAbility: 160 };
    const season = ledger(9, 7.3);
    const eligible = (subject: Player, week = 16) => tick(alumnus(), season, subject, week).newMilestones.find((m) => m.type === "internationalCallUp");
    expect(eligible(keeper)?.nationalSelection).toMatchObject({ country: "england", position: "GK", minutes: 810, averageRating: 7.3 });
    expect(eligible({ ...keeper, potentialAbility: 200 })).toEqual(eligible(keeper));
    expect(eligible({ ...keeper, injured: true })).toBeUndefined();
    expect(eligible({ ...keeper, currentAbility: 140 })).toBeUndefined();
    expect(eligible(keeper, 15)).toBeUndefined();
    expect(tick(alumnus(), ledger(5), keeper, 16).newMilestones.some((m) => m.type === "internationalCallUp")).toBe(false);
    expect(tick(alumnus(), ledger(9, 6.7), keeper, 16).newMilestones.some((m) => m.type === "internationalCallUp")).toBe(false);
    const rivals = Array.from({ length: 3 }, (_, i) => ({ ...keeper, id: "rival-" + i, currentAbility: 175 }));
    for (const matches of Object.values(season.matchRatings)) {
      for (const rival of rivals) matches[rival.id] = { ...matches.player, playerId: rival.id };
    }
    const players = Object.fromEntries([keeper, ...rivals].map((p) => [p.id, p]));
    const squad = selectSeniorSquads(players, new Set(), new Set([keeper.id]), season.fixtures, season.matchRatings, 16, 1);
    expect([...squad.keys()].sort()).toEqual(rivals.map((rival) => rival.id));
    expect(selectSeniorSquads(players, new Set([rivals[0].id]), new Set([keeper.id]), season.fixtures, season.matchRatings, 16, 1)
      .get(keeper.id)?.squadPlaceInGroup).toBe(3);
  });

  it("retains the senior selection in the career and sends the earned Steam unlock exactly once", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Alumni", scoutLastName: "Selection", scoutAge: 25,
      specialization: "youth", difficulty: "normal", worldSeed: "international-selection",
      selectedCountries: ["england"], startingCountry: "england",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    });
    const state = useGameStore.getState().gameState!;
    const subject = { ...player(), nationality: "English", position: "CM" as const, currentAbility: 158 };
    const result = tick(alumnus(), ledger(9, 7.3), subject, 16);
    const saved: AlumniRecord = JSON.parse(JSON.stringify(result.updatedAlumni[0]));
    expect(saved.careerUpdates.filter((row) => row.type === "internationalCall")).toHaveLength(1);
    expect(saved.milestones.find((row) => row.type === "internationalCallUp")).toMatchObject({
      week: 16, season: 1, nationalSelection: { appearances: 9, minutes: 810, country: "england", squadPlaceInGroup: 1 },
    });
    expect(tick(saved, ledger(9, 7.3), subject, 16).newMilestones).toEqual([]);
    const unlock = vi.spyOn(getSteam(), "unlockAchievement");
    try {
      useAchievementStore.setState({ unlockedAchievements: new Set(), unlockRecords: {}, pendingToasts: [], progressCache: {} });
      const restored = { ...state, currentWeek: 16, currentSeason: 2, alumniRecords: [saved],
        performanceReviews: [{ season: 1, outcome: "fired" as const, reportsSubmitted: 0, averageQuality: 0,
          successfulRecommendations: 0, tablePoundsUsed: 0, tablePoundsSuccessful: 0, reputationChange: 0 }] };
      useAchievementStore.getState().checkAndUnlock(restored);
      useAchievementStore.getState().checkAndUnlock(restored);
      expect(useAchievementStore.getState().unlockRecords["alumni-international"]).toBeDefined();
      expect(useAchievementStore.getState().unlockRecords["survived-firing"]).toBeUndefined();
      expect(unlock.mock.calls.filter(([name]) => name === "ALUMNI_INTERNATIONAL")).toHaveLength(1);
      expect(unlock).not.toHaveBeenCalledWith("SURVIVED_FIRING");
    } finally {
      unlock.mockRestore();
    }
  }, 20_000);

  it("preserves historical awards/contacts and does not duplicate earned records after a reload/repeated tick", () => {
    const first = tick(alumnus(), ledger(20));
    const saved = JSON.parse(JSON.stringify(first.updatedAlumni[0])) as AlumniRecord;
    const replay = tick(saved, ledger(20));
    expect(replay.newMilestones).toEqual([]);
    expect(replay.newMessages).toEqual([]);
    expect(replay.contactPromotions).toEqual([]);
    expect(calculateLegacyScore(replay.updatedAlumni)).toEqual(calculateLegacyScore(first.updatedAlumni));
    saved.milestones.push({ type: "internationalCallUp", week: 1, season: 1,
      description: "Historical call-up", notified: true });
    const before = structuredClone(saved);
    expect(tick(saved).updatedAlumni[0]).toEqual(before);
  });

  it("never promotes a retired player or describes a release as a transfer to an invented club", () => {
    const retired = processAlumniWeek(createRNG("retired"), [alumnus()], { player: player() }, clubs,
      30, 1, ["player"], ledger(20));
    expect(retired.newMilestones).toEqual([]);
    expect(retired.contactPromotions).toEqual([]);
    expect(retired.updatedAlumni[0].currentStatus).toBe("retired");
    const released = tick(alumnus(), ledger(), { ...player(), clubId: "" });
    expect(released.newMilestones).toEqual([]);
    expect(released.updatedAlumni[0].currentStatus).toBe("released");
  });

  it("does not duplicate the tick's authoritative milestone inbox message in the post-tick phase", () => {
    const result = tick(alumnus(), ledger(1));
    const state = { seed: "alumni-post-tick", currentSeason: 1, currentWeek: 3,
      scout: { careerTier: 1, primarySpecialization: "youth", careerPath: "independent", fatigue: 0 },
      players: {}, unsignedYouth: {}, reports: {}, observations: {}, contacts: {}, fixtures: {},
      clubs: {}, discoveryRecords: [], alumniRecords: result.updatedAlumni, performanceHistory: [],
      inbox: result.newMessages } as unknown as GameState;
    const once = processWeeklyPostTickSystems({ beforeWeek: state, state, alumniMilestones: result.newMilestones });
    const twice = processWeeklyPostTickSystems({ beforeWeek: state, state: once, alumniMilestones: result.newMilestones });
    expect(once.inbox.filter((m) => m.body === result.newMilestones[0].description)).toHaveLength(1);
    expect(twice.inbox.filter((m) => m.body === result.newMilestones[0].description)).toHaveLength(1);
  });

  it("feeds the actual newly played fixture ledger through the canonical weekly producer", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Alumni", scoutLastName: "Invariant", scoutAge: 28,
      specialization: "youth", difficulty: "normal", worldSeed: "factual-alumni-week",
      selectedCountries: ["england"], startingCountry: "england",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    });
    const generated = useGameStore.getState().gameState!;
    const fixture = Object.values(generated.fixtures).find((f) => f.week === 2)!;
    expect(fixture).toBeDefined();
    const club = generated.clubs[fixture.homeClubId];
    const records = [...club.playerIds, ...(club.academyPlayerIds ?? [])].map((playerId) => ({
      ...alumnus(), id: `alumni-${playerId}`, playerId, placedClubId: club.id,
      currentClubId: club.id, placedWeek: 1, caseId: `case-${playerId}`,
      placementReportId: `pitch-${playerId}`, originatingReportId: `report-${playerId}`,
    }));
    const before: GameState = { ...generated, currentWeek: 2, alumniRecords: records,
      reports: { ...generated.reports }, placementReports: { ...generated.placementReports } };
    for (const record of records) {
      const id = record.originatingReportId;
      before.reports[id] = {
        id, caseId: record.caseId, scoutId: before.scout.id, playerId: record.playerId, submittedSeason: 1, submittedWeek: 1,
        conviction: "recommend", summary: "Competition for senior minutes.", attributeAssessments: [],
        strengths: [], weaknesses: [], estimatedValue: 1000, qualityScore: 60,
      };
      before.placementReports[record.placementReportId] = {
        id: record.placementReportId, reportId: id, caseId: record.caseId, scoutId: before.scout.id,
        unsignedYouthId: `unsigned-${record.playerId}`, targetClubId: club.id, clubResponse: "accepted",
        conviction: "recommend", week: 1, season: 1, qualityScore: 60,
      };
    }
    const result = processWeeklyTick(before, createRNG("actual-alumni-fixture"));
    const after = advanceWeek(before, result);
    const played = result.fixturesPlayed.find((f) => f.id === fixture.id)!;
    expect(played?.playerRatings).toBeDefined();
    const appeared = records.filter((r) => (played.playerRatings![r.playerId]?.minutesPlayed ?? 0) > 0);
    expect(appeared.length).toBeGreaterThan(0);
    for (const record of result.alumniRecords ?? []) {
      const actual = appeared.some((r) => r.playerId === record.playerId);
      expect(record.milestones.some((m) => m.type === "firstTeamDebut")).toBe(actual);
      expect(after.alumniRecords.find((alumnus) => alumnus.id === record.id)?.learningCredits?.debut === true).toBe(actual);
    }
    const subject = appeared[0].playerId;
    const transfer = { playerId: subject, fromClubId: club.id, toClubId: fixture.awayClubId, fee: 0, week: 2, season: 1 };
    const moved = advanceWeek(before, { ...result, transfers: [transfer], injuries: [] });
    const movement = moved.playerMovementHistory?.find(m => m.playerId === subject && m.type === "permanentTransfer");
    expect(movement).toBeDefined();
    expect(moved.alumniRecords.find(r => r.playerId === subject)?.careerUpdates).toContainEqual(expect.objectContaining({
      type: "transfer", sourceId: movement!.id,
    }));
    expect(moved.inbox.filter(message => message.id === `alumni-movement:alumni-${subject}:${movement!.id}`)).toHaveLength(1);
    const rejected = advanceWeek(before, { ...result, transfers: [{ ...transfer, toClubId: "absent-club" }] });
    expect(rejected.alumniRecords.find(r => r.playerId === subject)?.milestones.some(m => m.type === "transfer")).toBe(false);
    for (const milestone of result.alumniMilestones ?? []) {
      expect(result.newMessages.filter((m) => m.body === milestone.description)).toHaveLength(1);
    }
  }, 20_000);
});
