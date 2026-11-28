import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DisciplinaryCard } from "@/components/game/player-profile/PlayerProfileHistoryCards";
import type { DisciplinaryRecord, GameState, Player } from "@/engine/core/types";
import { getLifecycleWorld, resolvePlayerMovements } from "@/engine/world/playerLifecycle";
import { useGameStore } from "@/stores/gameStore";

function cards(playerId: string, season: number): DisciplinaryRecord {
  return {
    playerId, season, yellowCards: 4, redCards: 1, suspensionWeeksRemaining: 2,
    cardHistory: [{ type: "red", playerId, fixtureId: "last-match", minute: 71, reason: "violentConduct" }],
  };
}

it("recovers current v5 cards exactly once and preserves the historical dossier independently of live bans", () => {
  const fixture = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8"));
  const state = fixture.state as GameState;
  const season = state.currentSeason;
  state.watchlist = ["tracked"];
  function addPlayer(id: string, record: DisciplinaryRecord) {
    state.players[id] = { id, clubId: "", name: id, disciplinaryRecord: record } as unknown as Player;
  }
  addPlayer("tracked", cards("tracked", season - 1));
  addPlayer("mirrored", cards("mirrored", season));
  addPlayer("orphan", cards("orphan", season));
  addPlayer("obsolete", cards("obsolete", season - 1));
  state.disciplinaryRecords.mirrored = { ...cards("mirrored", season), suspensionWeeksRemaining: 0 };
  useGameStore.getState().loadGame(state);
  const loaded = useGameStore.getState().gameState!;
  expect(loaded.disciplinaryRecords.mirrored.suspensionWeeksRemaining).toBe(0);
  expect(loaded.disciplinaryRecords.orphan).toEqual(cards("orphan", season));
  for (const id of ["mirrored", "orphan", "obsolete"]) expect(loaded.players[id].disciplinaryRecord).toBeUndefined();
  expect(loaded.players.tracked.disciplinaryRecord).toEqual(cards("tracked", season - 1));
  expect(loaded.disciplinaryRecords.tracked).toBeUndefined();
  useGameStore.getState().loadGame(loaded);
  expect(useGameStore.getState().gameState!.players).toEqual(loaded.players);
  expect(useGameStore.getState().gameState!.disciplinaryRecords).toEqual(loaded.disciplinaryRecords);
  expect(state.players.mirrored.disciplinaryRecord).toEqual(cards("mirrored", season));

  const retired = resolvePlayerMovements(getLifecycleWorld(loaded), [{ type: "retirement", playerId: "orphan" }], 8, season);
  expect(retired.state.retiredPlayers.orphan.disciplinaryRecord).toEqual(cards("orphan", season));

  const historical = renderToStaticMarkup(createElement(DisciplinaryCard, {
    record: loaded.players.tracked.disciplinaryRecord, gameState: loaded, historical: true,
  }));
  expect(historical).toContain("Last recorded disciplinary season");
  expect(historical).toContain("violent conduct");
  expect(historical).not.toContain("SUSPENDED");
  expect(historical).not.toContain("triggers");
});
