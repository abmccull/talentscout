import { describe, expect, it } from "vitest";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import {
  getSeasonEventChoiceOptions,
  getSupportedSeasonEventEffects,
} from "@/engine/core/seasonEventEffects";
import {
  getSeasonalAttributeRevealBonus,
  getSeasonalInternationalCallUpFraction,
  getSeasonalScoutingCostMultiplier,
  getSeasonalTransferPriceMultiplier,
  getSeasonalYouthIntakeMultiplier,
} from "@/engine/core/seasonEventModifiers";
import { getEligibleMatchRoster } from "@/engine/match/eligibleRoster";
import { getTournamentVisitCosts } from "@/engine/finance/tournamentVisitCosts";
import type { Club, GameState, Player, TournamentEvent } from "@/engine/core/types";

describe("Live seasonal calendar modifiers (all 5 previously dormant modifiers)", () => {
  it("exposes live supported effects and choices across transfer, cup, congestion, and international windows", () => {
    const events = generateSeasonEvents(1, 38);
    const byType = new Map(events.map((event) => [event.type, event]));

    const preSeason = byType.get("preSeasonTournament")!;
    expect(getSupportedSeasonEventEffects(preSeason.effects ?? []).map((e) => e.type))
      .toEqual(expect.arrayContaining(["scoutingCostModifier", "attributeRevealBonus"]));
    expect(getSeasonEventChoiceOptions(preSeason).length).toBeGreaterThanOrEqual(2);

    const winter = byType.get("winterTransferWindow")!;
    expect(getSupportedSeasonEventEffects(winter.effects ?? []).map((e) => e.type))
      .toContain("transferPriceModifier");
    expect(getSeasonEventChoiceOptions(winter).length).toBeGreaterThanOrEqual(2);

    const cup = byType.get("domesticCupRounds")!;
    expect(getSupportedSeasonEventEffects(cup.effects ?? []).map((e) => e.type))
      .toEqual(expect.arrayContaining(["youthIntake", "scoutingCostModifier"]));
    expect(getSeasonEventChoiceOptions(cup).length).toBeGreaterThanOrEqual(2);

    const intl = byType.get("internationalBreak")!;
    expect(getSupportedSeasonEventEffects(intl.effects ?? []).map((e) => e.type))
      .toEqual(expect.arrayContaining(["playerAvailability", "attributeRevealBonus", "fatigueModifier"]));
  });

  it("applies scoutingCostModifier to tournament visit costs", () => {
    const baseState = {
      currentWeek: 2,
      currentSeason: 1,
      scout: { homeCountry: "england", careerPath: "independent", careerTier: 1, reputation: 25 },
      finances: { balance: 10_000, transactions: [], satelliteOffices: [], employees: [] },
      contacts: {},
      clubs: {},
      leagues: {},
      players: {},
      observations: {},
      reports: {},
      regionalKnowledge: {},
      seasonEvents: [],
    } as unknown as GameState;
    const tournament = {
      id: "t-1",
      name: "County Cup",
      country: "england",
      season: 1,
      startWeek: 2,
      endWeek: 2,
      prestige: "regional",
      category: "grassroots",
      travelCost: 0,
      organizationCost: 1000,
      discovered: true,
      attended: false,
    } as unknown as TournamentEvent;
    const normalCost = getTournamentVisitCosts(baseState, tournament)[0].amount;
    const discountedState: GameState = {
      ...baseState,
      seasonEvents: [{
        id: "pre",
        name: "Pre-Season Tournament",
        type: "preSeasonTournament",
        startWeek: 2,
        endWeek: 2,
        description: "Discounted scouting",
        effects: [{ type: "scoutingCostModifier", value: -0.4 }],
      }],
    };
    const discountedCost = getTournamentVisitCosts(discountedState, tournament)[0].amount;
    expect(normalCost).toBe(-1000);
    expect(discountedCost).toBe(-600);
    expect(getSeasonalScoutingCostMultiplier(discountedState)).toBeCloseTo(0.6, 4);
  });

  it("rotates senior internationals out during international breaks without leaving a club below 11 or 0 GKs", () => {
    const playerIds = Array.from({ length: 18 }, (_, i) => `p-${i}`);
    const players: Record<string, Player> = Object.fromEntries(playerIds.map((id, i) => [
      id,
      {
        id,
        clubId: "c1",
        position: i < 2 ? "GK" : "CM",
        age: i < 6 ? 25 : 18,
        currentAbility: i < 6 ? 145 - i : 90,
        injured: false,
      } as Player,
    ]));
    const club = { id: "c1", playerIds, academyPlayerIds: [], loanedInPlayerIds: [] } as unknown as Club;

    const fullRoster = getEligibleMatchRoster(club, players, {}, 0);
    const intlBreakRoster = getEligibleMatchRoster(club, players, {}, 0.15);

    expect(fullRoster).toHaveLength(18);
    expect(intlBreakRoster.length).toBeLessThan(18);
    expect(intlBreakRoster.length).toBeGreaterThanOrEqual(11);
    expect(intlBreakRoster.some((p) => p.position === "GK")).toBe(true);
    // Highest-ability outfield international (p-2, CA=143) should be away on duty
    expect(intlBreakRoster.some((p) => p.id === "p-2")).toBe(false);
    // Keepers should preserve at least 1 fit GK
    expect(intlBreakRoster.filter((p) => p.position === "GK").length).toBeGreaterThanOrEqual(1);
  });

  it("clamps transferPrice, youthIntake, attributeReveal, and international call-up multipliers safely", () => {
    const state = {
      currentWeek: 5,
      seasonEvents: [{
        id: "extreme",
        name: "Extreme",
        type: "summerTransferWindow" as const,
        startWeek: 5,
        endWeek: 5,
        description: "Extreme",
        effects: [
          { type: "transferPriceModifier" as const, value: 0.9 },
          { type: "youthIntake" as const, value: 0.9 },
          { type: "attributeRevealBonus" as const, value: 0.9 },
          { type: "playerAvailability" as const, value: -0.9 },
        ],
      }],
    };
    expect(getSeasonalTransferPriceMultiplier(state)).toBe(1.45);
    expect(getSeasonalYouthIntakeMultiplier(state)).toBe(1.6);
    expect(getSeasonalAttributeRevealBonus(state)).toBe(0.6);
    expect(getSeasonalInternationalCallUpFraction(state)).toBe(0.25);
  });
});
