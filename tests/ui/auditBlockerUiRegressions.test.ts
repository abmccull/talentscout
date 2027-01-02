import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, describe, expect, it } from "vitest";

import { ScoutAwards } from "@/components/game/SeasonAwardsScreen";
import { VALUE_SCOUT_AWARD_NAME } from "@/engine/core/seasonAwards";
import { getScenarioById } from "@/engine/scenarios";
import { ScenarioProgressPanel, scenarioDeadlineLabel } from "@/components/game/ScenarioProgressPanel";
import { ScenarioSelect } from "@/components/game/ScenarioSelect";
import { GameTerm } from "@/components/ui/GameTerm";
import { InsightPayoff } from "@/components/game/InsightPayoff";
import { isInteractiveControl } from "@/lib/useKeyboardNav";
import { migrateSaveState } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/fixtures/saves/v5-save-record.json"), "utf8"),
) as { state: Record<string, unknown> };

function makeElement(tagName: string, role?: string): Element {
  return {
    tagName,
    getAttribute: (name: string) => (name === "role" ? (role ?? null) : null),
  } as unknown as Element;
}

afterEach(() => {
  useGameStore.setState({
    gameState: null,
    saveConflict: null,
    isResolvingSaveConflict: false,
  });
});

describe("audit P0 UI, keyboard, and accessibility regressions", () => {
  it("renders current labels for saved award records and scenario keys", () => {
    const awards = renderToStaticMarkup(React.createElement(ScoutAwards, {
      awards: [{
        id: "moneyball-master", name: "Moneyball Master", tier: "silver",
        description: "Old description", criteria: "Old criteria",
      }],
    }));
    const scenario = renderToStaticMarkup(React.createElement(ScenarioProgressPanel, {
      scenarioId: "moneyball", progress: null,
    }));

    const current = getScenarioById("moneyball");
    assert.isDefined(current);
    expect(awards).toContain(VALUE_SCOUT_AWARD_NAME);
    expect(awards).not.toMatch(/moneyball/i);
    expect(scenario).toContain(current.name);
    expect(scenario).not.toMatch(/moneyball/i);
  });

  it("uses the first season for a window deadline and counts full seasons inclusively", () => {
    const scenario = getScenarioById("the_rescue_job");
    assert.isDefined(scenario);
    const setup = { ...scenario.setup, startingSeason: 4, constraints: undefined };
    const career = { ...scenario, setup, estimatedSeasons: 3 };
    const window = { ...career, setup: { ...setup, constraints: { windowDeadlineWeek: 17 } } };
    expect(scenarioDeadlineLabel(career)).toMatch(/season 6\b/i);
    expect(scenarioDeadlineLabel(window)).toMatch(/week 17\b.*season 4\b/i);
  });

  it("shows the same scenario deadlines before and after starting and labels objective states", () => {
    const selection = renderToStaticMarkup(React.createElement(ScenarioSelect));
    const rescue = renderToStaticMarkup(React.createElement(ScenarioProgressPanel, {
      scenarioId: "the_rescue_job",
      progress: {
        scenarioId: "the_rescue_job",
        valid: true,
        allRequiredComplete: false,
        failed: false,
        objectives: [
          { id: "reports", description: "File reports", required: true, completed: true },
          { id: "window", description: "Meet the window", required: true, completed: false },
          { id: "bonus", description: "Back your best target", required: false, completed: false },
        ],
      },
    }));
    const academy = renderToStaticMarkup(React.createElement(ScenarioProgressPanel, {
      scenarioId: "youth_academy_challenge", progress: null,
    }));

    for (const [id, panel] of [["the_rescue_job", rescue], ["youth_academy_challenge", academy]]) {
      const scenario = getScenarioById(id);
      assert.isDefined(scenario);
      const deadline = scenarioDeadlineLabel(scenario);
      expect(deadline.trim()).not.toBe("");
      expect(selection).toContain(deadline);
      expect(panel).toContain(deadline);
    }
    expect(rescue).toContain("Required · Complete");
    expect(rescue).toContain("Required · Open");
    expect(rescue).toContain("Bonus · Open");
    expect(rescue).toContain('aria-valuenow="1"');
    expect(rescue).toContain('aria-valuemax="2"');
  });

  it("guards Spacebar shortcut against focused interactive controls", () => {
    expect(isInteractiveControl(makeElement("BUTTON"))).toBe(true);
    expect(isInteractiveControl(makeElement("A"))).toBe(true);
    expect(isInteractiveControl(makeElement("SUMMARY"))).toBe(true);
    expect(isInteractiveControl(makeElement("DIV", "button"))).toBe(true);
    expect(isInteractiveControl(makeElement("DIV", "tab"))).toBe(true);
    expect(isInteractiveControl(makeElement("SPAN", "switch"))).toBe(true);
    expect(isInteractiveControl(makeElement("BODY"))).toBe(false);
    expect(isInteractiveControl(makeElement("MAIN"))).toBe(false);
    expect(isInteractiveControl(null)).toBe(false);
  });

  it("makes known terms keyboard accessible and leaves unknown terms as plain text", () => {
    const unknownMarkup = renderToStaticMarkup(
      React.createElement(GameTerm, { conceptKey: "nonexistent-concept" }, "Fallback Term"),
    );
    expect(unknownMarkup).toContain("Fallback Term");
    expect(unknownMarkup).not.toContain('role="button"');

    const validMarkup = renderToStaticMarkup(
      React.createElement(GameTerm, { conceptKey: "reputation" }, "Reputation"),
    );
    expect(validMarkup).toContain("Reputation");
    expect(validMarkup).toContain('role="button"');
    expect(validMarkup).toMatch(/tabindex="0"/i);
  });

  it("resolves discovered prospect player name instead of showing a raw player ID in InsightPayoff", () => {
    const state = migrateSaveState(fixture.state);
    const playerId = "youth_discovered_99";
    state.players[playerId] = {
      id: playerId,
      firstName: "Callum",
      lastName: "Bramwell",
    } as (typeof state.players)[string];

    useGameStore.setState({ gameState: state });

    const html = renderToStaticMarkup(
      React.createElement(InsightPayoff, {
        actionName: "Diamond in the Rough",
        gameState: state,
        result: {
          actionId: "diamondInTheRough",
          success: true,
          narrative: "Hidden gem surfaced",
          discoveredPlayerId: playerId,
        },
        onDismiss: () => undefined,
      }),
    );

    expect(html).toContain("Callum Bramwell");
    expect(html).not.toContain(playerId);

    const fallbackHtml = renderToStaticMarkup(
      React.createElement(InsightPayoff, {
        actionName: "Diamond in the Rough",
        result: {
          actionId: "diamondInTheRough",
          success: true,
          narrative: "Hidden gem surfaced",
          discoveredPlayerId: playerId,
        },
        onDismiss: () => undefined,
      }),
    );

    expect(fallbackHtml).toContain("Unknown Player");
    expect(fallbackHtml).not.toContain(playerId);
  });

  it("mounts WeekAdvanceConfirmDialog on the Youth Desk Dashboard path", () => {
    const dashboardSource = readFileSync(
      resolve(process.cwd(), "src/components/game/Dashboard.tsx"),
      "utf8",
    );
    const youthBranchStart = dashboardSource.indexOf("<YouthDeskDashboard");
    expect(youthBranchStart).toBeGreaterThan(-1);
    const youthBranchEnd = dashboardSource.indexOf("</>", youthBranchStart);
    expect(youthBranchEnd).toBeGreaterThan(youthBranchStart);
    const youthBranch = dashboardSource.slice(youthBranchStart, youthBranchEnd);
    expect(youthBranch).toContain("<YouthDeskDashboard");
    expect(youthBranch).toContain("<WeekAdvanceConfirmDialog");
  });

  it("removes duplicate Settings button and wires Save Conflict dialog in MainMenu", () => {
    const mainMenuSource = readFileSync(
      resolve(process.cwd(), "src/components/game/MainMenu.tsx"),
      "utf8",
    );
    expect(mainMenuSource).not.toContain("Settings as SettingsIcon");
    const settingsButtonMatches = mainMenuSource.match(/onClick=\{\(\) => setScreen\("settings"\)\}/g) ?? [];
    expect(settingsButtonMatches).toHaveLength(1);
    expect(mainMenuSource).toContain("Save Conflict Detected");
    expect(mainMenuSource).toContain("resolveSaveConflict");
    expect(mainMenuSource).toContain("dismissSaveConflict");
  });

  it("fixes high-contrast dark text override, reduced-motion loops, and MentorOverlay primary button contrast", () => {
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toContain('html.ui-contrast-high [class*="text-zinc-"]:not([class*="text-zinc-950"]):not([class*="text-zinc-900"]):not([class*="text-zinc-800"])');
    expect(css).toContain("animation-iteration-count: 1 !important;");

    const mentorSource = readFileSync(
      resolve(process.cwd(), "src/components/game/tutorial/MentorOverlay.tsx"),
      "utf8",
    );
    expect(mentorSource).not.toContain("text-[color:var(--primary-foreground)] text-white");
  });
});
