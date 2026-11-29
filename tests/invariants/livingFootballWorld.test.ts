import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RNG } from "@/engine/rng";
import type { EconomicEventType, GameState, ScoutReport } from "@/engine/core/types";
import { applyRelegationResult, processRelegationPromotion } from "@/engine/world/relegation";
import { processWeeklyEconomy } from "@/stores/actions/weeklyEconomy";
import { listReport } from "@/engine/finance/reportMarketplace";
import { hiddenLeagueVisitActivity, LOCAL_LEAGUE_ADMISSION, prepareHiddenLeagueVisit } from "@/engine/world/hiddenLeagueVisits";
import { HIDDEN_LEAGUE_DEFINITIONS } from "@/engine/world/hiddenLeagues";
import { getCountryData } from "@/data";
import { generateRetainerOffers } from "@/engine/finance/retainers";
import { generateConsultingOffers } from "@/engine/finance/consulting";
import { proposeTransferTerms } from "@/engine/transfers/transferAgreement";
import { generateReportContent } from "@/engine/reports/reporting";
import { portraitNotebookMark } from "@/engine/players/portraits/identity";
import { getYouthVenuePool, processParentCoachMeeting } from "@/engine/youth/venues";
import { createWeekSchedule } from "@/engine/core/calendar";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

let world: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Mara", scoutLastName: "Vale", scoutAge: 35,
    worldSeed: "production-world-review-2911", specialization: "youth", difficulty: "normal",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
  });
  world = useGameStore.getState().gameState!;
}, 30_000);

describe("living football world", () => {
  it("moves the actual bid with the market event while preserving the buyer", () => {
    const player = Object.values(world.players)[0];
    const report = { id: "fieldreport", playerId: player.id, conviction: "note", qualityScore: 60 } as ScoutReport;
    const listed = listReport(world.finances!, report.id, 10_000, false, undefined, 1, 1)!;
    const bid = (type: EconomicEventType, multiplier: number) => {
      const start = { ...world, currentWeek: 2, reports: { [report.id]: report }, finances: {
        ...listed, activeEconomicEvents: [{ id: type, type, multiplier, description: type, startWeek: 1, startSeason: 1, durationWeeks: 12 }],
      } };
      return processWeeklyEconomy(start, start).finances!.reportListings[0].bids[0];
    };
    const crash = bid("marketCrash", 0.6);
    const boom = bid("tvDealBonanza", 1.5);
    expect(crash.clubId).toBe(boom.clubId);
    expect(boom.amount / crash.amount).toBeCloseTo(2.5, 1);
  });

  it("rewards a single-division winner once using played fixtures", () => {
    const league = Object.values(world.leagues).find(l => l.coverageTier === "abstract" &&
      !Object.values(world.leagues).some(other => other.id !== l.id && other.country === l.country))!;

    const winner = league.clubIds[0];
    const fixtures = league.clubIds.flatMap((homeClubId, index) => league.clubIds.slice(index + 1).map(awayClubId => ({
      id: homeClubId + awayClubId, leagueId: league.id, played: true, week: 1, season: world.currentSeason,
      homeClubId, awayClubId, homeGoals: Number(homeClubId === winner), awayGoals: Number(awayClubId === winner),
    })));
    const state = { ...world, leagues: { [league.id]: league }, fixtures: Object.fromEntries(fixtures.map(f => [f.id, f])) };
    const result = processRelegationPromotion(state, new RNG("finish"));
    const first = applyRelegationResult(state, result);
    expect(first.clubs[winner].reputation).toBeGreaterThan(state.clubs[winner].reputation);
    expect(applyRelegationResult({ ...state, ...first }, result).clubs[winner]).toEqual(first.clubs[winner]);
  });

  it("books a discovered home circuit, keeps its cohort on cancellation, and bills one attended visit", async () => {
    const league = HIDDEN_LEAGUE_DEFINITIONS.find(item => item.countryId === "england")!;
    const country = await getCountryData(league.countryId);
    const local = { ...world, schedule: createWeekSchedule(world.currentWeek, world.currentSeason),
      regionalKnowledge: { ...world.regionalKnowledge, england: {
        ...world.regionalKnowledge.england, discoveredLeagues: [league.id],
      } },
    };
    const activity = hiddenLeagueVisitActivity(local, league);
    expect(prepareHiddenLeagueVisit({ ...local, regionalKnowledge: {} }, activity, country)).toBeNull();
    useGameStore.setState({ gameState: local });
    useGameStore.getState().scheduleActivity(activity, 0);
    const booked = useGameStore.getState().gameState!;
    expect(booked.schedule.activities.filter(a => a?.targetId === activity.targetId)).toHaveLength(3);
    const youthIds = (state: GameState) => Object.values(state.unsignedYouth).filter(y => y.sourceLeagueId === league.id).map(y => y.id);
    const ids = youthIds(booked);
    expect(ids).toHaveLength(8);
    expect(ids).toEqual(youthIds(prepareHiddenLeagueVisit(local, activity, country)!));
    expect(ids.every(id => {
      const ca = booked.unsignedYouth[id].player.currentAbility;
      return ca >= league.playerQualityRange[0] && ca <= league.playerQualityRange[1];
    })).toBe(true);
    const tournament = booked.youthTournaments![activity.targetId!];
    const pool = getYouthVenuePool(new RNG("draw"), "grassrootsTournament", booked.unsignedYouth, booked.scout,
      undefined, undefined, 0, booked.currentWeek, tournament);
    expect(pool.length).toBeGreaterThan(0);
    expect(pool.every(y => ids.includes(y.id))).toBe(true);
    const nextSeason = getYouthVenuePool(new RNG("draw"), "grassrootsTournament", booked.unsignedYouth, booked.scout,
      undefined, undefined, 0, booked.currentWeek, { ...tournament, season: tournament.season + 1 });
    expect(nextSeason).toHaveLength(0);
    useGameStore.getState().unscheduleActivity(0);
    const cancelled = useGameStore.getState().gameState!;
    expect(cancelled.finances!.balance).toBe(local.finances!.balance);
    useGameStore.getState().scheduleActivity(activity, 1);
    expect(youthIds(useGameStore.getState().gameState!)).toEqual(ids);
    useGameStore.getState().startWeekSimulation();
    await useGameStore.getState().fastForwardWeek();
    const advanced = useGameStore.getState().gameState!;
    expect(advanced.currentWeek).toBe(local.currentWeek + 1);
    expect(advanced.finances!.transactions.filter(tx => tx.description === "Local circuit admission: " + league.name)
      .map(tx => tx.amount)).toEqual([-LOCAL_LEAGUE_ADMISSION]);
    expect(Object.values(advanced.observations).some(o => ids.includes(o.playerId))).toBe(true);
  }, 60_000);

  it("scales new commercial and transfer terms once and leaves promised amounts alone", () => {
    const scout = { ...world.scout, careerPath: "independent" as const, independentTier: 4 as const, reputation: 82 };
    const finances = (type: EconomicEventType, multiplier: number) => ({ ...world.finances!,
      activeEconomicEvents: [{ id: type, type, multiplier, description: type, startWeek: 1, startSeason: 1, durationWeeks: 10 }],
    });
    const low = finances("marketCrash", 0.6);
    const high = finances("tvDealBonanza", 1.5);
    const retainer = (f: typeof low) => generateRetainerOffers(new RNG("contract"), scout, f, world.clubs)[0];
    expect(retainer(high).monthlyFee / retainer(low).monthlyFee).toBeCloseTo(2.5, 2);
    const seed = Array.from({length: 400}, (_, i) => "consult" + i).find(s => new RNG(s).chance(0.05))!;
    const consulting = (f: typeof low) => generateConsultingOffers(new RNG(seed), scout, f, world.clubs, 4, 1)[0];
    expect(consulting(low).clubId).toBe(consulting(high).clubId);
    expect(consulting(high).fee / consulting(low).fee).toBeCloseTo(2.5, 2);
    const player = { ...Object.values(world.players)[0], marketValue: 80_000_000 };
    const buyingClub = Object.values(world.clubs).find(c => c.id !== player.clubId)!;
    const terms = (f: typeof low) => proposeTransferTerms({ player, buyingClub, state: { ...world, finances: f } });
    expect(terms(high).fee / terms(low).fee).toBeCloseTo(2.5, 1);
    expect(terms(high).wage).toBe(terms(low).wage);
  });

  it("remembers repeated meeting and report lines without changing their supporting evidence", () => {
    const youth = Object.values(world.unsignedYouth)[0];
    const meeting = (recent: string[]) => processParentCoachMeeting(new RNG("repeat"), world.scout, youth, undefined, undefined, recent);
    const first = meeting([]);
    const next = meeting([...first.hiddenIntel, ...first.characterNotes]);
    expect(next.contactIntel.map(x => x.attribute)).toEqual(first.contactIntel.map(x => x.attribute));
    expect(next.hiddenIntel).not.toEqual(first.hiddenIntel);
    expect(next.characterNotes).not.toEqual(first.characterNotes);
    const player = { ...youth.player, position: "CM" as const };
    const observations = [{ id: "obs", playerId: player.id, scoutId: world.scout.id, week: 1, season: 1,
      context: "schoolMatch" as const, flaggedMoments: [], notes: [],
      attributeReadings: [{ attribute: "passing" as const, confidence: 0.9, perceivedValue: 18, observationCount: 1 }],
    }];
    const original = generateReportContent(player, observations, world.scout);
    expect(original.suggestedStrengths).toHaveLength(1);
    const prior = { strengths: original.suggestedStrengths, weaknesses: [] } as unknown as ScoutReport;
    const revised = generateReportContent(player, observations, world.scout, { prior });
    expect(revised.suggestedStrengths).not.toEqual(original.suggestedStrengths);
    expect(revised.attributeAssessments).toEqual(original.attributeAssessments);
    expect(portraitNotebookMark("person:alex-one")).not.toEqual(portraitNotebookMark("person:alex-two"));
    expect(portraitNotebookMark("person:alex-one")).toEqual(portraitNotebookMark("person:alex-one"));
  });

  it("gives clubs distinct manager identities", () => {
    const names = Object.values(world.managerProfiles ?? {}).map(manager => manager.managerName);
    expect(new Set(names).size).toBeGreaterThan(names.length * 0.9);
  });
});
