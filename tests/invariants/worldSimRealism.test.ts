import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateJobOffers } from "@/engine/career/progression";
import { processWeeklyTick, resolveOfficialFixture, simulateHistoricalWorldMatchWeeks } from "@/engine/core/gameLoop";
import { getSeasonWeekDate } from "@/engine/core/seasonDate";
import type { Club, Fixture, GameState, Player, Weather } from "@/engine/core/types";
import { addToInjuryHistory, processFormMomentum, processInjuries, processPlayerDevelopment } from "@/engine/core/weekly/playerSimulation";
import { applyWeeklyFixtureRatings, applyWeeklyFormAndAvailability } from "@/engine/core/weekly/stateApplication";
import type { SimulatedFixture } from "@/engine/core/weekly/types";
import { createFreeAgentFromPlayer, processContractExpiries } from "@/engine/freeAgents/expiry";
import type { NonScoringShot } from "@/engine/match/causalFixture";
import { generateSimulatedMatchRatings } from "@/engine/match/ratings";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { deriveClubRecruitmentEcosystem } from "@/engine/world/clubRecruitmentEcosystem";
import { createDevelopmentEnvironmentIndex } from "@/engine/world/developmentEnvironment";
import { fixtureWeather, generateSeasonFixtures } from "@/engine/world/fixtures";
import { getWorldConditionModifiers } from "@/engine/world/worldConditions";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const seed = "world-sim-realism";
let initial: GameState;
let league: GameState["leagues"][string];

function byId<T extends { id: string }>(records: T[]): Record<string, T> {
  return Object.fromEntries(records.map((record) => [record.id, record]));
}

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Casey", scoutLastName: "Ward", scoutAge: 32, worldSeed: seed,
    specialization: "youth", difficulty: "normal",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
  });
  const full = useGameStore.getState().gameState!;
  league = Object.values(full.leagues).find((candidate) =>
    candidate.coverageTier === "full" && candidate.tier === 2 && candidate.clubIds.length === 24)!;
  expect(league).toBeDefined();
  const clubs = byId(league.clubIds.map((id) => full.clubs[id]));
  const players = byId(Object.values(clubs).flatMap((club) => club.playerIds.map((id) => full.players[id])));
  initial = {
    ...full, leagues: { [league.id]: league }, clubs, players, fixtures: {}, matchRatings: {},
    unsignedYouth: {}, activeLoans: [], disciplinaryRecords: {}, playerMovementHistory: [],
  };
}, 30_000);

function player(position: Player["position"], ability: number, clubId: string, id: string): Player {
  return generatePlayer(new RNG(id), {
    ageRange: [20, 20], abilityRange: [ability, ability], nationality: "English", position, clubId,
  });
}

describe("core football and career realism", () => {
  it("plays all 46 rounds of a generated 24-club division for three seasons", () => {
    let state = initial;
    let assists = 0;
    let goals = 0;
    let keeperGoals = 0;
    let affectedPlayerSeasons = 0;
    let playerSeasons = 0;
    let fixturesPlayed = 0;
    for (let season = 1; season <= 3; season++) {
      const schedule = generateSeasonFixtures(new RNG(seed + "-season-" + season), league, season);
      const before = { ...state, currentSeason: season, fixtures: byId(schedule), matchRatings: {} };
      const after = simulateHistoricalWorldMatchWeeks(before, 47);
      expect(Object.keys(after.matchRatings)).toHaveLength(24 * 23);
      const cohort = Object.values(after.players);
      const injured = cohort.filter((p) => p.injuryHistory?.injuries.some((injury) => injury.occurredSeason === season));
      affectedPlayerSeasons += injured.length;
      playerSeasons += cohort.length;
      for (const fixture of Object.values(after.fixtures)) {
        expect(fixture.played).toBe(true);
        expect(fixture.weather).toBe(before.fixtures[fixture.id].weather);
        const ratings = Object.values(after.matchRatings[fixture.id]);
        const scoreboard = fixture.homeGoals! + fixture.awayGoals!;
        expect(ratings.reduce((sum, r) => sum + (r.stats.goals ?? 0), 0)).toBe(scoreboard);
        for (const r of ratings) {
          if (r.stats.goals) expect(r.stats.shots ?? 0).toBeGreaterThanOrEqual(r.stats.goals);
          assists += r.stats.assists ?? 0;
          if (after.players[r.playerId].position === "GK") keeperGoals += r.stats.goals ?? 0;
        }
        goals += scoreboard;
        fixturesPlayed++;
      }
      for (const record of Object.values(after.disciplinaryRecords)) {
        for (const card of record.cardHistory) {
          const rating = after.matchRatings[card.fixtureId]?.[card.playerId];
          if (card.type !== "red" || !rating) continue;
          if (rating.started) expect(rating.minutesPlayed).toBe(card.minute);
          else expect(rating.minutesPlayed).toBeLessThan(card.minute);
          const fixture = after.fixtures[card.fixtureId] as SimulatedFixture;
          expect(fixture.scorers?.filter((goal) => (goal.playerId === card.playerId || goal.assistId === card.playerId) && goal.minute >= card.minute)).toEqual([]);
        }
      }
      state = { ...before, ...after };
    }
    console.info({ fixturesPlayed, goals, assists, keeperGoals, affectedPlayerSeasons, playerSeasons });
    expect(fixturesPlayed).toBe(1656);
    expect(goals / fixturesPlayed).toBeGreaterThan(2.15);
    expect(goals / fixturesPlayed).toBeLessThan(2.75);
    expect(assists / goals).toBeGreaterThanOrEqual(0.55);
    expect(assists / goals).toBeLessThanOrEqual(0.80);
    expect(keeperGoals / goals).toBeLessThan(0.002);
    // Each senior is eligible once per season even if they sustain multiple injuries.
    expect(affectedPlayerSeasons / playerSeasons).toBeGreaterThanOrEqual(0.20);
    expect(affectedPlayerSeasons / playerSeasons).toBeLessThanOrEqual(0.35);
  }, 30_000);

  it("applies dismissal minutes and reconciles goals and shots through the normal weekly entry point", () => {
    const fixtures = byId(generateSeasonFixtures(new RNG("weekly-timeline"), league, 1));
    let earlyReds = 0;
    for (let week = 1; week <= 10; week++) {
      const tick = processWeeklyTick({ ...initial, currentWeek: week, fixtures }, new RNG("timeline-" + week));
      for (const match of tick.fixturesPlayed) {
        const ratings = Object.values(match.playerRatings ?? {});
        expect(ratings.reduce((sum, p) => sum + (p.stats.goals ?? 0), 0)).toBe(match.homeGoals + match.awayGoals);
        for (const rating of ratings) {
          expect(rating.stats.shots).toBeGreaterThanOrEqual(rating.stats.goals ?? 0);
        }
      }
      for (const card of tick.cardEvents ?? []) {
        if (card.type !== "red" || card.minute === 90) continue;
        const match = tick.fixturesPlayed.find((p) => p.id === card.fixtureId)!;
        const rating = match.playerRatings![card.playerId];
        if (rating.started) expect(rating.minutesPlayed).toBe(card.minute);
        else expect(rating.minutesPlayed).toBeLessThan(card.minute);
        earlyReds++;
      }
    }
    expect(earlyReds).toBeGreaterThan(0);
  }, 30_000);

  it("serves a one-week ban across domestic and continental fixtures before restoring eligibility", () => {
    const leagueFixture = generateSeasonFixtures(new RNG("ban-week-schedule"), league, 1)[0];
    const home = initial.clubs[leagueFixture.homeClubId], away = initial.clubs[leagueFixture.awayClubId];
    const cup = { ...leagueFixture, id: "midweek-shield", leagueId: "shield", continentalHostCountry: "england" };
    const division = { ...leagueFixture, id: "weekend-division" };
    const schedule = { ...initial, currentWeek: 1, fixtures: byId([cup, division]),
      continentalCompetitions: [{ id: "shield", name: "Shield", season: 1, registrationWeek: 1,
        squads: { [home.id]: home.playerIds, [away.id]: away.playerIds }, fixtureIds: [cup.id] }] };
    const starter = Object.values(resolveOfficialFixture(schedule, division).playerRatings)
      .find(row => row.fixtureSide === "home" && row.started)!.playerId;
    const suspended = { ...schedule, disciplinaryRecords: {
      [starter]: { playerId: starter, season: 1, yellowCards: 5, redCards: 0, suspensionWeeksRemaining: 1, cardHistory: [] },
    } };
    expect(resolveOfficialFixture(suspended, cup).playerRatings[starter]).toBeUndefined();
    const played = processWeeklyTick(suspended, new RNG("week-accounting"));
    for (const fixture of [cup, division]) {
      expect(played.fixturesPlayed.find(f => f.id === fixture.id)?.playerRatings).toBeDefined();
      expect(played.fixturesPlayed.find(f => f.id === fixture.id)?.playerRatings?.[starter]).toBeUndefined();
    }
    expect(played.updatedDisciplinaryRecords![starter].suspensionWeeksRemaining).toBe(0);
    const history = simulateHistoricalWorldMatchWeeks(suspended, 2);
    expect(history.matchRatings[cup.id][starter]).toBeUndefined();
    expect(history.matchRatings[division.id][starter]).toBeUndefined();
    expect(history.disciplinaryRecords[starter].suspensionWeeksRemaining).toBe(0);
    const following = { ...suspended, currentWeek: 2, disciplinaryRecords: played.updatedDisciplinaryRecords! };
    expect(resolveOfficialFixture(following, { ...division, week: 2 }).playerRatings[starter]).toBeDefined();
  });

  it("launches an eligible attended match from the planner and skips stale completed entries", () => {
    const fixtures = generateSeasonFixtures(new RNG("attended-planner"), league, 1);
    const [current, completed] = fixtures.filter(f => f.week === 1);
    completed.played = true;
    useGameStore.setState({
      gameState: { ...initial, currentWeek: 1, fixtures: byId(fixtures), playedFixtures: [],
        scout: { ...initial.scout, primarySpecialization: "firstTeam" },
        schedule: { ...initial.schedule, activities: Array(7).fill(null) } },
      activeMatch: null, weekSimulation: null,
    });
    const game = useGameStore.getState;
    const future = fixtures.find(f => f.week === 2)!;
    game().startMatch(future.id);
    expect(game().activeMatch).toBeNull();
    expect(game().gameState!.fixtures[future.id].played).toBe(false);
    expect(game().scheduleMatch(completed.id)).toBe(false);
    expect(game().scheduleMatch(current.id)).toBe(true);
    const scheduled = game().gameState!;
    // A previously saved plan can still point at a completed or removed fixture.
    const activities = [...scheduled.schedule.activities];
    activities[5] = { type: "attendMatch", slots: 1, targetId: completed.id, description: "Earlier fixture" };
    activities[6] = { type: "attendMatch", slots: 1, targetId: "removed", description: "Withdrawn fixture" };
    useGameStore.setState({ gameState: { ...scheduled, schedule: { ...scheduled.schedule, activities } } });
    expect(game().getPendingMatches()).toEqual([current.id]);
    game().requestWeekAdvance();
    expect(game().activeMatch?.fixtureId).toBe(current.id);
    expect(game().currentScreen).toBe("match");
    game().endMatch();
    expect(game().getPendingMatches()).toEqual([]);
    expect(game().lastMatchResult?.continueScreen).toBe("calendar");
  });

  it("keeps watched shots, saves, goals, assists and minutes consistent with the official fixture", () => {
    const schedule = generateSeasonFixtures(new RNG("watched-timeline"), league, 1).slice(0, 12);
    useGameStore.setState({
      gameState: { ...initial, scout: { ...initial.scout, primarySpecialization: "firstTeam" }, fixtures: byId(schedule) },
    });
    let goals = 0;
    let replacements = 0;
    for (const fixture of schedule) {
      const stateBefore = useGameStore.getState().gameState!;
      const openShots: NonScoringShot[] = [];
      const background = resolveOfficialFixture(stateBefore, fixture);
      expect(resolveOfficialFixture(stateBefore, fixture, { recordOpenShot: shot => openShots.push(shot) })).toEqual(background);
      useGameStore.getState().startMatch(fixture.id);
      const match = useGameStore.getState().activeMatch!;
      expect(match.officialResult).toEqual(background);
      const events = match.phases.flatMap((p) => p.events);
      expect(events.filter(e => e.type === "shot" || e.type === "save").map(e => [e.type, e.minute, e.playerId]))
        .toEqual(openShots.flatMap(({ minute, playerId, savedById }) => [
          ["shot", minute, playerId], ...(savedById ? [["save", minute, savedById]] : []),
        ]));
      useGameStore.getState().endMatch();
      const state = useGameStore.getState().gameState!;
      const result = state.fixtures[fixture.id];
      const ratings = state.matchRatings[fixture.id];
      expect(result.resolutionRules).toBe(background.resolutionRules);
      expect(Object.keys(ratings).sort()).toEqual(Object.keys(background.playerRatings).sort());
      for (const clubId of [fixture.homeClubId, fixture.awayClubId]) {
        const teamGoals = events.filter((e) => e.type === "goal" && state.players[e.playerId].clubId === clubId);
        expect(teamGoals.length).toBe(clubId === fixture.homeClubId ? result.homeGoals : result.awayGoals);
        goals += teamGoals.length;
      }
      for (const rating of Object.values(ratings)) {
        expect(rating).toEqual({ ...background.playerRatings[rating.playerId], source: "attended", witnessedStats: {} });
        const own = events.filter((e) => e.playerId === rating.playerId);
        const entered = events.find((e) => e.substituteId === rating.playerId)?.minute ?? 0;
        const departure = own.find((e) => e.type === "substitution" || e.card?.type === "red")?.minute ?? 90;
        expect(rating.started).toBe(entered === 0);
        expect(rating.minutesPlayed).toBe(departure - entered);
        expect(rating.stats.goals ?? 0).toBe(own.filter((e) => e.type === "goal").length);
        expect(rating.stats.shots ?? 0).toBe(own.filter((e) => e.type === "goal" || e.type === "shot").length);
        expect(rating.stats.saves ?? 0).toBe(own.filter((e) => e.type === "save").length);
        expect(rating.stats.assists ?? 0).toBe(own.filter((e) => e.type === "assist").length);
        expect(own.every((e) => e.minute >= entered && e.minute <= departure)).toBe(true);
        if (entered) replacements++;
      }
      for (const assist of events.filter((e) => e.type === "assist")) {
        expect(events.some((e) => e.type === "goal" && e.minute === assist.minute && e.playerId !== assist.playerId
          && state.players[e.playerId].clubId === state.players[assist.playerId].clubId)).toBe(true);
      }
      useGameStore.getState().startMatch(fixture.id);
      expect(useGameStore.getState().activeMatch).toBeNull();
    }
    expect(goals).toBeGreaterThan(0);
    expect(replacements).toBeGreaterThan(0);
  });

  it("attributes each assist to the scorer’s outfield teammate, including multiple assists in a fixture", () => {
    const finisher = player("ST", 140, "home", "finisher");
    const creator = player("CAM", 140, "home", "creator");
    const keeper = player("GK", 140, "home", "keeper");
    const opponent = player("CM", 140, "away", "opponent");
    const goals = Array.from({ length: 12 }, (_, i) => ({ playerId: finisher.id, minute: i + 1 }));
    const ratings = generateSimulatedMatchRatings(new RNG("assist-ownership"), [finisher, creator, keeper], [opponent], 12, 0, goals, "fixture");
    expect(ratings[finisher.id].stats.goals).toBe(12);
    expect(ratings[creator.id].stats.assists).toBeGreaterThan(1);
    expect(ratings[creator.id].stats.assists).toBeLessThanOrEqual(12);
    for (const excluded of [finisher, keeper, opponent]) {
      expect(ratings[excluded.id].stats.assists ?? 0).toBe(0);
    }
  });

  it("reduces the favorite’s scoring advantage and total tempo in snow with paired seeds", () => {
    const ids = league.clubIds.slice(0, 2);
    const favorite = player("ST", 190, ids[0], "weather-favorite");
    const underdog = player("ST", 35, ids[1], "weather-underdog");
    const clubs = byId([favorite, underdog].map((p) => ({
      ...initial.clubs[p.clubId], playerIds: [p.id], academyPlayerIds: [], tacticalStyle: undefined,
    })));
    const base = { ...initial, clubs, players: byId([favorite, underdog]) };
    function score(weather: Weather) {
      const fixture: Fixture = {
        id: "paired-weather", week: 1, season: 1, homeClubId: ids[0], awayClubId: ids[1],
        leagueId: league.id, played: false, weather,
      };
      let margin = 0;
      let total = 0;
      for (let n = 0; n < 512; n++) {
        const state = { ...base, fixtures: byId([fixture]), runManifest: { ...base.runManifest, rootSeed: "weather-pair-" + n } };
        const result = simulateHistoricalWorldMatchWeeks(state, 2).fixtures[fixture.id];
        margin += result.homeGoals! - result.awayGoals!;
        total += result.homeGoals! + result.awayGoals!;
      }
      return { margin, total };
    }
    const clear = score("clear");
    const snowy = score("snow");
    expect(snowy.margin).toBeLessThan(clear.margin);
    expect(snowy.total).toBeLessThan(clear.total);
    const rng = new RNG("seasonal-snow");
    const snowyMonths = new Set<number>();
    const southernSnow = new Set<number>();
    for (let s = 1; s <= 12; s++) {
      for (let w = 1; w <= 46; w++) {
        const month = Number(getSeasonWeekDate(w, s).slice(5, 7));
        if (fixtureWeather(rng, w, s, "England") === "snow") snowyMonths.add(month);
        if (fixtureWeather(rng, w, s, "newzealand") === "snow") southernSnow.add(month);
        expect(fixtureWeather(rng, w, s, "southafrica")).not.toBe("snow");
      }
    }
    expect(snowyMonths.size).toBeGreaterThan(0);
    expect([...snowyMonths].every((month) => [12, 1, 2].includes(month))).toBe(true);
    expect(southernSnow.size).toBeGreaterThan(0);
    expect([...southernSnow].every((month) => [6, 7, 8].includes(month))).toBe(true);
  });

  it("preserves locked form when match ratings are written", () => {
    const p = { ...Object.values(initial.players)[0], form: 2, formTrend: "rising" as const, formMomentum: 3, formLockWeeks: 2 };
    const ratings = generateSimulatedMatchRatings(new RNG("form-test"), [p], [], 0, 0, [], "form-fixture");
    ratings[p.id].rating = 4;
    const fixture: SimulatedFixture = {
      id: "form-fixture", week: 1, season: 1, homeClubId: p.clubId, awayClubId: "away", leagueId: league.id,
      played: true, homeGoals: 0, awayGoals: 0, weather: "clear", attendance: 1000, playerRatings: ratings,
    };
    const state = { ...initial, players: byId([p]) };
    const updates = processFormMomentum(state, [fixture]);
    const updated = applyWeeklyFormAndAvailability(state.players, { formMomentumUpdates: updates, injuries: [] },
      (value, low, high) => Math.min(high, Math.max(low, value)), addToInjuryHistory);
    const result = applyWeeklyFixtureRatings(state, updated.updatedPlayers, [fixture]).updatedPlayers[p.id];
    expect(result.formLockWeeks).toBe(1);
    expect(result.form).toBe(p.form);
    expect(result.recentMatchRatings?.at(-1)?.rating).toBe(4);
  });

  it("keeps role-defining attributes below the ceiling for mid-career ability bands", () => {
    const samples = [
      ["ST", "shooting"], ["CB", "defensiveAwareness"], ["LW", "dribbling"], ["CM", "passing"],
    ] as const;
    for (const [position, attribute] of samples) {
      let capped = 0;
      for (let n = 0; n < 400; n++) {
        const p = player(position, 120 + n % 41, "test-club", position + "-primary-" + n);
        if (p.attributes[attribute] === 20) capped++;
      }
      expect(capped / 400, position + " " + attribute).toBeLessThan(0.08);
    }
  });

  it("discounts teen senior-squad ability without taking away its sampled potential", () => {
    for (const age of [17, 18, 19, 20]) {
      const config = { position: "ST" as const, nationality: "English", clubId: "test-club",
        ageRange: [age, age] as [number, number], abilityRange: [150, 150] as [number, number] };
      const unrestricted = generatePlayer(new RNG("age-curve-" + age), config);
      const senior = generatePlayer(new RNG("age-curve-" + age), { ...config, seniorSquad: true });
      expect(senior.potentialAbility).toBe(unrestricted.potentialAbility);
      if (age < 20) {
        expect(unrestricted.currentAbility - senior.currentAbility).toBeGreaterThanOrEqual(18);
        expect(unrestricted.currentAbility - senior.currentAbility).toBeLessThanOrEqual(28);
      } else {
        expect(senior.currentAbility).toBe(unrestricted.currentAbility);
      }
    }
  });

  it("never develops injured seniors or unsigned youth and caps news at three relevant breakthroughs", () => {
    const entrants = Object.values(initial.players).slice(0, 30).map((p) => ({
      ...p, age: 19, form: 3, currentAbility: 75, potentialAbility: 175, formMomentum: 5,
    }));
    const [flagged, recovering, youthPlayer, ...healthy] = entrants;
    flagged.injured = true;
    flagged.injuryWeeksRemaining = 0;
    recovering.injured = false;
    recovering.injuryWeeksRemaining = 2;
    youthPlayer.injured = true;
    const known = healthy.slice(2, 12).map((p) => p.id);
    const youth = { id: "injured-youth", player: youthPlayer, placed: false, retired: false } as GameState["unsignedYouth"][string];
    const state = {
      ...initial, scout: { ...initial.scout, currentClubId: undefined }, watchlist: known,
      players: byId([flagged, recovering, ...healthy]), unsignedYouth: { [youth.id]: youth },
      observations: {}, reports: {}, alumniRecords: [],
    };
    const rng = new RNG("forced-opportunity");
    vi.spyOn(rng, "chance").mockReturnValue(true);
    const result = processPlayerDevelopment(state, rng, createDevelopmentEnvironmentIndex(state));
    const changed = [...result.development, ...result.breakthroughs].map((r) => r.playerId);
    expect(changed).not.toContain(flagged.id);
    expect(changed).not.toContain(recovering.id);
    expect(result.unsignedYouthDevelopment).toEqual([]);
    expect(result.breakthroughs.length).toBeGreaterThan(3);
    expect(result.breakthroughMessages).toHaveLength(3);
    expect(result.breakthroughMessages.every((m) => known.includes(m.relatedId!))).toBe(true);
  });

  it("scales injury risk by minutes and the most recent injury’s actual setback risk", () => {
    const p = Object.values(initial.players)[0];
    const rng = new RNG("exposure");
    const gate = vi.spyOn(rng, "chance").mockReturnValue(false);
    function risk(subject: Player, minutes: number) {
      const ratings = generateSimulatedMatchRatings(new RNG("injury-minutes"), [subject], [], 0, 0, [], "exposure");
      ratings[subject.id].minutesPlayed = minutes;
      const fixture: SimulatedFixture = {
        id: "exposure", week: 1, season: 1, homeClubId: subject.clubId, awayClubId: "away", leagueId: league.id,
        played: true, homeGoals: 0, awayGoals: 0, weather: "clear", attendance: 1000, playerRatings: ratings,
      };
      gate.mockClear();
      processInjuries({ ...initial, players: byId([subject]) }, rng, [fixture]);
      return gate.mock.calls[0][0];
    }
    expect(risk(p, 90)).toBeGreaterThan(2 * risk(p, 0));
    const guaranteed = new RNG("injury-history");
    vi.spyOn(guaranteed, "chance").mockReturnValue(true);
    const injury = processInjuries({ ...initial, players: byId([p]) }, guaranteed)[0].injury;
    expect(injury.reinjuryRisk).toBeGreaterThan(0);
    function recovering(reinjuryRisk: number): Player {
      return { ...p, injuryHistory: {
        ...addToInjuryHistory(p, { ...injury, reinjuryRisk }), reinjuryWindowWeeksLeft: 2,
      } };
    }
    expect(risk(recovering(0.8), 90)).toBeGreaterThan(risk(recovering(0.1), 90));
  });

  it("offers elite jobs at scout reputation 85 and covers every 61–79 club", () => {
    function offers(scoutTier: 2 | 3 | 4, reputation: number, clubReputation: number) {
      const club: Club = { ...initial.clubs[league.clubIds[0]], reputation: clubReputation };
      const scout = { ...initial.scout, careerTier: scoutTier, reputation, careerPath: "club" as const };
      return generateJobOffers(new RNG("offer-" + clubReputation), scout, byId([club]), 2, 46);
    }
    for (const reputation of [85, 98]) {
      expect(offers(4, reputation, 95).map((o) => o.tier)).toEqual([5]);
    }
    expect(offers(4, 84, 95)).toEqual([]);
    for (let clubRep = 61; clubRep <= 79; clubRep++) {
      expect([...offers(2, 85, clubRep), ...offers(3, 85, clubRep)].length, "club reputation " + clubRep).toBeGreaterThan(0);
    }
  });

  it("uses the 200-point CA scale at every free-agent tier and reports notable or followed releases", () => {
    const club = initial.clubs[league.clubIds[0]];
    const p = initial.players[club.playerIds[0]];
    const expected = [[89, 20], [90, 16], [119, 16], [120, 8], [149, 8], [150, 4]] as const;
    for (const [ca, duration] of expected) {
      expect(createFreeAgentFromPlayer({ ...p, currentAbility: ca }, club, 1, "england").maxWeeksInPool).toBe(duration);
    }
    const releaseCandidates = club.playerIds.map((id) => initial.players[id]).filter((item) => item.position !== "GK").slice(0, 3);
    const [quiet, followed, notable] = releaseCandidates.map((item, i) => ({
      ...item, contractExpiry: 1, currentAbility: [134, 75, 135][i], firstName: "Release", lastName: "case" + i,
    }));
    const squad = club.playerIds.map((id) => ({ ...initial.players[id], contractExpiry: 99 }));
    const state = {
      ...initial, currentSeason: 1, players: { ...byId(squad), ...byId([quiet, followed, notable]) },
      clubs: byId([club]), watchlist: [followed.id],
    };
    const rng = new RNG("expiries");
    vi.spyOn(rng, "chance").mockReturnValue(false);
    const result = processContractExpiries(state, rng);
    expect(result.releasedPlayers.map((entry) => entry.playerId).sort()).toEqual([quiet.id, followed.id, notable.id].sort());
    const titles = result.messages.map((m) => m.title);
    expect(titles).toEqual(expect.arrayContaining(["Release case1 Released", "Release case2 Released"]));
    expect(titles).not.toContain("Release case0 Released");
  });

  it("distinguishes low and high stakeholder pressure and rewards family travel tolerance", () => {
    const clubId = league.clubIds[0];
    const neutral = getWorldConditionModifiers({});
    function evaluate(overrides: Partial<typeof neutral>) {
      const state: GameState = {
        ...initial, worldConditionArcState: undefined, worldConditionState: {
          version: 1, activeSeason: 1, history: [], active: [{
            id: "saved-market-modifiers", definitionId: "test-resolved-market", scope: "global", season: 1,
            modifiers: { ...neutral, ...overrides },
          }],
        },
      };
      return deriveClubRecruitmentEcosystem(state, clubId)!;
    }
    const baseline = evaluate({});
    const low = evaluate({ marketplaceValueMultiplier: 1.1, travelCostMultiplier: 1.2, rivalPressureMultiplier: 1.1 });
    const high = evaluate({ marketplaceValueMultiplier: 1.3, travelCostMultiplier: 1.5, rivalPressureMultiplier: 1.3 });
    expect(low.evidenceMix.network).toBe(baseline.evidenceMix.network);
    expect(high.evidenceMix.network).toBeGreaterThan(low.evidenceMix.network);
    for (const lane of ["protected local access", "first-mover secrecy"]) {
      expect(low.fragileLanes).not.toContain(lane);
      expect(high.fragileLanes).toContain(lane);
    }
    expect(evaluate({ travelFatigueMultiplier: 0.75 }).crossBorderComfort).toBeGreaterThan(baseline.crossBorderComfort);
    expect(evaluate({ travelFatigueMultiplier: 1.25 }).crossBorderComfort).toBeLessThan(baseline.crossBorderComfort);
  });
});
