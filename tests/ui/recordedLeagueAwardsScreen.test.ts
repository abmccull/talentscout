import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SeasonAwardsScreen } from "@/components/game/SeasonAwardsScreen";
import type { GameState, LeagueAward } from "@/engine/core/types";
import { generateSeasonAwardsData } from "@/engine/core/seasonAwards";
import { migrateSaveState } from "@/lib/localSaveCodec";
import oldSave from "../fixtures/saves/v5-save-record.json";

const screen = vi.hoisted(() => ({ gameState: null as GameState | null }));
vi.mock("@/stores/gameStore", () => ({ useGameStore: () => screen }));

it("renders recorded honours and preserves the uncertainty of untagged saved reviews", () => {
  const state = migrateSaveState(oldSave.state);
  const review = generateSeasonAwardsData(state, state.currentSeason);
  function render(leagueAwards: LeagueAward[]) {
    screen.gameState = { ...state, seasonAwardsData: { ...review, leagueAwards } };
    return renderToStaticMarkup(createElement(SeasonAwardsScreen));
  }
  const scorer = { id: "golden-boot", name: "Season Scoring Leader", stat: "Ari Lane — 9 goals", description: "Most recorded goals this season." };
  const award = { id: "best-young-player", name: "Best Young Player", stat: "Ari Lane (21) — 8.0 average rating, 6 appearances",
    description: "Highest recorded average." };
  const current = render([{ ...scorer, evidenceSource: "recordedSeasonFacts" }, { ...award, evidenceSource: "recordedSeasonFacts" }]);
  expect(current).toContain(scorer.stat);
  expect(current).toContain(award.stat);
  expect(current).not.toContain("scoring estimate");
  const legacy = render([scorer, { ...award, stat: "hidden CA 193" },
    { id: "biggest-transfer", name: "Biggest Transfer", stat: "Ari Lane — 1M", description: "old estimate" }]);
  expect(legacy).toContain("estimated 9 goals");
  expect(legacy).toContain("Market value recognition");
  expect(legacy).not.toContain("hidden CA");
  expect(render([])).not.toContain("Around the league");
});
