import "fake-indexeddb/auto";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { getWeekFixtureIds } from "@/engine/core/gameDate";
import type { GameState } from "@/engine/core/types";
import { saveGame, loadGame } from "@/lib/db";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

const store = useGameStore.getState;
const game = () => store().gameState!;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function sheets(state: GameState, season: number, week: number) {
  return [...getWeekFixtureIds(state.fixtures, season, week)].sort().map(id => {
    const f = state.fixtures[id];
    const ratings = Object.values(state.matchRatings[id] ?? {}).sort((a,b) => a.playerId.localeCompare(b.playerId));
    return [id, f.homeGoals, f.awayGoals, f.scorers, f.officialEvents, f.weather, f.attendance,
      ratings.map(r => [r.playerId, r.started, r.enteredMinute, r.fixtureSide, r.fixturePosition,
        r.minutesPlayed, r.rating, r.stats])];
  });
}

it.skipIf(IS_YOUTH_EARLY_ACCESS).each(["england", "germany"])(
  "keeps the whole %s matchday intact when the owner watches, sends an associate or stays home",
  async country => {
    await store().startNewGame({ scoutFirstName: "Casey", scoutLastName: "West", scoutAge: 34,
      specialization: "firstTeam", difficulty: "normal", startingCountry: country, selectedCountries: [country],
      worldSeed: "fixture-authority-heldout-" + country, openingMode: "desk",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
    const opening = game();
    const { currentWeek: week, currentSeason: season } = opening;
    const fixtures = ordinaryCoverageEvents(opening).filter(e => e.type === "attendMatch" && e.country.toLowerCase() === country);
    const choices = fixtures.flatMap(event => {
      const details = ordinaryFixtureVisit(opening, event, 5, bookDelegateTeamSheet);
      const associate = details && ordinaryFixtureObservers(opening, details.visit).find(o => o.kind === "associate");
      return associate ? [{ event, associate }] : [];
    });
    expect(choices.length).toBeGreaterThan(1);
    const { event, associate } = choices[0];
    let baseline: string | undefined;
    let baselinePlayers: string[] | undefined;
    for (const route of ["unobserved", "associate", "owner", "owner-reverse"] as const) {
      store().loadGame(opening);
      if (route === "associate") {
        store().bookOrdinaryFixture(event.id, 5, associate.id);
        expect(game().finances?.ordinaryFixtureBookings?.some(b => b.eventId === event.id && b.observerId === associate.id)).toBe(true);
        store().startMatch(event.id);
        expect(store().activeMatch).toBeNull();
      }
      if (route === "owner" || route === "owner-reverse") {
        const watched = [event, choices[1].event];
        for (const visit of route === "owner" ? watched : watched.reverse()) {
          expect(store().scheduleMatch(visit.id)).toBe(true);
          store().startMatch(visit.id);
          const first = store().activeMatch!;
          const playerId = first.homeStarterIds![0];
          store().setFocus(playerId, "technical");
          store().advancePhase();
          if (visit.id === event.id && route === "owner") {
            await saveGame(3, "Before full time", game());
            const saved = await loadGame(3);
            store().loadGame(saved!);
            const restored = store().activeMatch!;
            expect(restored.fixtureId).toBe(visit.id);
            expect(restored.currentPhase).toBe(1);
            expect(restored.focusSelections.find(f => f.playerId === playerId)?.lens).toBe("technical");
            expect(restored.phases).toEqual(first.phases);
            expect(game().fixtures[visit.id].played).toBe(false);
            expect(game().matchRatings[visit.id]).toBeUndefined();
          }
          while (store().activeMatch!.currentPhase < first.phases.length - 1) store().advancePhase();
          store().endMatch();
          expect(game().fixtures[visit.id].pendingWeeklyAccounting).toBe(true);
          const end = game();
          store().endMatch();
          store().startMatch(visit.id);
          expect(store().activeMatch).toBeNull();
          expect(game()).toBe(end);
          expect(game().playedFixtures.filter(id => id === visit.id)).toHaveLength(1);
          expect(game().players[playerId].recentMatchRatings?.some(r => r.fixtureId === visit.id)).toBeFalsy();
        }
        if (route === "owner") {
          await saveGame(3, "After full time", game());
          store().loadGame((await loadGame(3))!);
          expect(store().activeMatch).toBeNull();
          expect(game().fixtures[event.id].pendingWeeklyAccounting).toBe(true);
        }
      }
      store().startWeekSimulation();
      await store().fastForwardWeek();
      const closed = game();
      expect(closed.currentWeek).toBe(week + 1);
      expect(closed.fixtures[event.id].pendingWeeklyAccounting).toBeUndefined();
      const round = sheets(closed, season, week);
      expect(round.length).toBeGreaterThan(2);
      const football = digest(round);
      const orderedPlayers = Object.values(closed.players).sort((a,b) => a.id.localeCompare(b.id));
      const history = Object.fromEntries(orderedPlayers.map(p => [p.id, [
        p.recentMatchRatings, p.form, p.formMomentum, p.formLockWeeks, p.injuryWeeksRemaining,
      ]]));
      const playerHistory = [digest(Object.entries(closed.disciplinaryRecords ?? {}).sort(([a],[b]) => a.localeCompare(b))),
        digest(history)];
      baseline ??= football;
      baselinePlayers ??= playerHistory;
      expect(football, route).toBe(baseline);
      expect(playerHistory, route).toEqual(baselinePlayers);
      for (const r of Object.values(closed.matchRatings[event.id])) {
        expect(closed.players[r.playerId].recentMatchRatings?.filter(h => h.fixtureId === event.id)).toHaveLength(1);
      }
      if (route === "associate") {
        expect(closed.finances?.staffWorkProducts.some(p => p.employeeId === associate.id && !!p.fixtureVisit)).toBe(true);
      }
      if (route === "owner") {
        const before = closed.scout.skillXp;
        store().startMatch(event.id);
        store().endMatch();
        expect(game().scout.skillXp).toEqual(before);
      }
    }
  }, 90000,
);
