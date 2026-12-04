import { describe, expect, it } from "vitest";
import type { Fixture, Player, PlayerMatchRating } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { generateMatchPhases } from "@/engine/match/phases";
import type { OfficialMatchSheet } from "@/engine/match/officialPassages";
import { RNG } from "@/engine/rng";

const fixture: Fixture = { id: "cup-final", leagueId: "cup", homeClubId: "home", awayClubId: "away", week: 2, played: false };
function shirt(id: string, position: Player["position"], clubId: string) {
  return { ...generatePlayer(new RNG(id), { ageRange: [20, 20], abilityRange: [100, 100], nationality: "English", clubId, position }), id };
}
const forward = shirt("forward", "ST", "home"), winger = shirt("winger", "LW", "home");
const keeper = shirt("keeper", "GK", "away"), substitute = shirt("sub", "RW", "home");
function rating(player: Player, entered: number, left: number, stats: PlayerMatchRating["stats"]): PlayerMatchRating {
  return { playerId: player.id, fixtureId: fixture.id, rating: 7, source: "simulated", started: entered === 0,
    enteredMinute: entered, minutesPlayed: left - entered, eventCount: 0, stats };
}
const sheet: OfficialMatchSheet = {
  ratings: {
    forward: rating(forward, 0, 60, { shots: 2 }), winger: rating(winger, 0, 90, { assists: 1 }),
    keeper: rating(keeper, 0, 82, { saves: 4 }), sub: rating(substitute, 60, 90, { shots: 2, goals: 1, dribbles: 1 }),
  },
  scorers: [{ playerId: "sub", minute: 90, assistId: "winger" }],
  substitutions: [{ playerOutId: "forward", playerInId: "sub", minute: 60 }],
  cards: [{ fixtureId: fixture.id, playerId: "keeper", minute: 82, type: "red", reason: "handball" }],
};

describe("watching official football", () => {
  it.each(["derby", "away", "midweek"])("presents the recorded actors, times and attempts, including late changes (%s)", seed => {
    const watch = (focus: string[]) => generateMatchPhases(new RNG(seed), {
      fixture, homePlayers: [forward, winger], awayPlayers: [keeper], homeBench: [substitute],
      weather: "rain", official: sheet, scoutedPlayerIds: focus,
    });
    const phases = watch(["sub"]);
    expect(phases[phases.length / 2].minute).toBe(46);
    const events = phases.flatMap(p => p.events);
    expect(events.filter(e => e.type === "goal")).toMatchObject([{ playerId: "sub", minute: 90, assistId: "winger" }]);
    expect(events.filter(e => e.type === "assist")).toMatchObject([{ playerId: "winger", minute: 90 }]);
    expect(events.filter(e => e.type === "substitution")).toMatchObject([{ playerId: "forward", substituteId: "sub", minute: 60 }]);
    expect(events.filter(e => e.type === "card").map(e => e.card)).toEqual(sheet.cards);
    expect(events.filter(e => e.type === "injury")).toHaveLength(0);
    for (const entry of Object.values(sheet.ratings)) {
      const own = events.filter(e => e.playerId === entry.playerId);
      expect(own.filter(e => e.type === "shot" || e.type === "goal")).toHaveLength(entry.stats.shots ?? 0);
      expect(own.every(e => e.minute > entry.enteredMinute! && e.minute <= entry.enteredMinute! + entry.minutesPlayed!)).toBe(true);
    }
    const football = (f: typeof phases) => f.flatMap(p => p.events.map(({ description: _commentary, ...event }) => event));
    expect(football(watch(["winger"]))).toEqual(football(phases));
  });
});
