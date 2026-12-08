import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "../fixtures";
import AxeBuilder from "@axe-core/playwright";
import { getVisualEvidenceDirectory } from "../helpers/releaseEvidencePath";
import { compactArchivedSeasonSnapshots } from "../../src/engine/world/archivedSeasonSnapshots";
import { compactArchivedClubProfiles } from "../../src/engine/world/worldHistoryClubProfiles";
import type { WorldHistoryState, WorldSeasonHistory } from "../../src/engine/world/worldHistory";

const evidenceDir = getVisualEvidenceDirectory("world-history-comparison");

test.describe("World archive comparisons", () => {
  test("compares player-safe multi-season player, club, and manager evidence", async ({ gamePage }) => {
    await mkdir(evidenceDir, { recursive: true });
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 4,
      currentSeason: 3,
      countries: ["england"],
      scout: { careerTier: 3, primarySpecialization: "youth" },
    });

    const { names, history } = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const clubs = Object.values(state.clubs) as any[];
      const players = Object.values(state.players) as any[];
      const firstClub = clubs[0];
      const secondClub = clubs.find((club) => club.id !== firstClub.id);
      const firstPlayer = players[0];
      const secondPlayer = players.find((player) => player.id !== firstPlayer.id);
      if (!firstClub || !secondClub || !firstPlayer || !secondPlayer) {
        throw new Error("Comparison fixture requires two clubs and two players");
      }
      const league = state.leagues[firstClub.leagueId];
      const seasonRecord = (season: number): WorldSeasonHistory => ({
        season,
        recordedAfterTotalWeeks: season * 38,
        leagues: [{
          leagueId: league.id,
          country: league.country,
          tier: league.tier,
          clubCount: 2,
          playedFixtures: 38,
        }],
        clubs: [
          {
            clubId: firstClub.id,
            leagueId: league.id,
            standing: {
              position: season === 1 ? 3 : 1,
              tableSize: 20,
              played: 38,
              won: 20 + season,
              drawn: 8,
              lost: 10 - season,
              goalsFor: 60 + season,
              goalsAgainst: 38,
              goalDifference: 22 + season,
              points: 68 + season,
            },
            leagueMovement: "stayed",
            nextLeagueId: league.id,
            reputation: firstClub.reputation,
            budget: firstClub.budget,
            scoutingPhilosophy: firstClub.scoutingPhilosophy,
            manager: {
              managerId: "manager-avery",
              managerName: "Avery Morgan",
              scoutingPreference: "balanced",
              reportInfluence: 0.95,
              preferredFormation: "4-3-3",
            },
          },
          {
            clubId: secondClub.id,
            leagueId: league.id,
            standing: {
              position: 9 + season,
              tableSize: 20,
              played: 38,
              won: 11,
              drawn: 9,
              lost: 18,
              goalsFor: 42,
              goalsAgainst: 55,
              goalDifference: -13,
              points: 42,
            },
            leagueMovement: season === 2 ? "relegated" : "stayed",
            nextLeagueId: season === 2 ? "historic-lower" : league.id,
            reputation: secondClub.reputation,
            budget: secondClub.budget,
            scoutingPhilosophy: secondClub.scoutingPhilosophy,
            manager: {
              managerId: "manager-casey",
              managerName: "Casey Singh",
              scoutingPreference: "dataFirst",
              reportInfluence: 0.7,
              preferredFormation: "4-2-3-1",
            },
          },
        ],
        players: [
          {
            playerId: firstPlayer.id,
            firstName: firstPlayer.firstName,
            lastName: firstPlayer.lastName,
            nationality: firstPlayer.nationality,
            age: 18 + season,
            position: firstPlayer.position,
            currentAbility: firstPlayer.currentAbility - (2 - season) * 5,
            marketValue: 975_000,
            registeredClubId: firstClub.id,
            contractClubId: firstClub.id,
            status: "contracted",
            movementEventIds: season === 2 ? ["move-first"] : [],
            performance: {
              appearances: 18 + season * 4,
              starts: 15 + season * 3,
              minutesPlayed: 1_400 + season * 250,
              appearancesWithoutMinutes: 0,
              averageRating: 6.8 + season * 0.2,
              goals: season * 3,
              assists: season * 4,
              cleanSheets: 0,
            },
          },
          {
            playerId: secondPlayer.id,
            firstName: secondPlayer.firstName,
            lastName: secondPlayer.lastName,
            nationality: secondPlayer.nationality,
            age: 26 + season,
            position: secondPlayer.position,
            currentAbility: secondPlayer.currentAbility,
            marketValue: 3_200_000,
            registeredClubId: secondClub.id,
            contractClubId: secondClub.id,
            status: "contracted",
            movementEventIds: [],
            performance: {
              appearances: 15 + season,
              starts: 10 + season,
              minutesPlayed: 900 + season * 100,
              appearancesWithoutMinutes: 0,
              averageRating: 6.6 + season * 0.1,
              goals: season,
              assists: season,
              cleanSheets: 0,
            },
          },
        ],
        playerMovementSummaries: season === 2 ? [{
          id: "move-first",
          playerId: firstPlayer.id,
          type: "permanentTransfer",
          week: 8,
          fromClubId: secondClub.id,
          toClubId: firstClub.id,
        }] : [],
      });
      return {
        names: {
          firstPlayer: `${firstPlayer.firstName} ${firstPlayer.lastName}`,
          secondPlayer: `${secondPlayer.firstName} ${secondPlayer.lastName}`,
          firstClub: firstClub.name,
          secondClub: secondClub.name,
        },
        history: {
          version: 1,
          latestRecordedSeason: 2,
          seasons: [seasonRecord(1), seasonRecord(2)],
        } satisfies WorldHistoryState,
      };
    });
    const packed = compactArchivedSeasonSnapshots(compactArchivedClubProfiles(history));
    expect(packed.seasons[1].clubs.every(Array.isArray)).toBe(true);
    expect(packed.seasons[1].players.every(Array.isArray)).toBe(true);
    // A previously written season can coexist with the new packed representation.
    await gamePage.page.evaluate((worldHistory) => {
      const store = (window as any).__GAME_STORE__;
      store.getState().loadGame({ ...store.getState().gameState, worldHistory });
    }, { ...packed, seasons: [history.seasons[0], packed.seasons[1]] });

    await gamePage.navigateTo("internationalView");
    const archiveTrigger = gamePage.page.getByRole("button", { name: /World Archive/ });
    await archiveTrigger.click();
    const archive = gamePage.page.getByRole("dialog", { name: "World Archive", exact: true });
    await archive.getByRole("button", { name: "Compare careers" }).click();

    await expect(archive.getByRole("heading", { name: "Compare careers across seasons" })).toBeVisible();
    await expect(archive.getByRole("table")).toContainText(names.firstPlayer);
    await expect(archive.getByRole("table")).toContainText(names.secondPlayer);
    const appearances = archive.getByRole("row", { name: /Explicit appearances/ });
    await expect(appearances).toContainText("48");
    await expect(appearances).toContainText("33");
    await expect(archive).not.toContainText(/current ability|potential ability|report influence|internal reputation/i);
    await archive.locator("details").filter({ hasText: "Age 19" }).locator("summary").click();
    await expect(archive.getByText("Age 19 · Contracted · Unvalued")).toBeVisible();
    await expect(archive).not.toContainText("£975K");
    const packedYouthSeason = archive.locator("details").filter({ hasText: "Age 20" });
    await packedYouthSeason.locator("summary").click();
    await expect(packedYouthSeason.getByText("Age 20 · Contracted · Unvalued")).toBeVisible();
    await expect(packedYouthSeason.getByText("1 resolved movement", { exact: true })).toBeVisible();
    await archive.locator("details").filter({ hasText: "Age 28" }).locator("summary").click();
    await expect(archive.getByText("Age 28 · Contracted · £3.2M")).toBeVisible();

    await archive.getByRole("button", { name: "Clubs" }).click();
    await expect(archive.getByRole("table")).toContainText(names.firstClub);
    await expect(archive.getByRole("table")).toContainText(names.secondClub);

    await archive.getByRole("button", { name: "Managers" }).click();
    await expect(archive.getByRole("table")).toContainText("Avery Morgan");
    await expect(archive.getByRole("table")).toContainText("Casey Singh");
    const firstTimelineSummary = archive.locator("details > summary").first();
    const lastTimelineSummary = archive.locator("details > summary").last();
    const closeArchive = archive.getByRole("button", { name: "Close world archive" });
    await archive.getByLabel("Second subject").focus();
    await gamePage.page.keyboard.press("Tab");
    await expect(archive.getByRole("region", { name: "Side-by-side career evidence" })).toBeFocused();
    await gamePage.page.keyboard.press("Tab");
    await expect(firstTimelineSummary).toBeFocused();
    await closeArchive.focus();
    await gamePage.page.keyboard.press("Shift+Tab");
    await expect(lastTimelineSummary).toBeFocused();
    await gamePage.page.keyboard.press("Tab");
    await expect(closeArchive).toBeFocused();
    await firstTimelineSummary.press("Enter");
    const openFirstStory = archive.getByRole("button", { name: "Open Season 1 story" }).first();
    await expect(openFirstStory).toBeVisible();

    const axe = await new AxeBuilder({ page: gamePage.page })
      .include("#world-history-drawer")
      .analyze();
    expect(axe.violations.filter((violation) =>
      violation.impact === "serious" || violation.impact === "critical"
    )).toEqual([]);
    await archive.getByTestId("world-history-scroll").evaluate((element) => { element.scrollTop = 0; });
    await gamePage.page.screenshot({
      path: path.join(evidenceDir, "desktop-world-history-comparison.png"),
      fullPage: true,
    });

    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await gamePage.page.waitForTimeout(200);
    await archive.getByTestId("world-history-scroll").evaluate((element) => { element.scrollTop = 0; });
    const overflow = await gamePage.page.evaluate(() =>
      document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(archive.getByLabel("First subject")).toBeVisible();
    const archivedSeasons = archive.getByRole("row", { name: /Archived seasons/ });
    await expect(archivedSeasons).toBeInViewport({ ratio: 1 });
    const mobileAxe = await new AxeBuilder({ page: gamePage.page })
      .include("#world-history-drawer")
      .analyze();
    expect(mobileAxe.violations.filter((violation) =>
      violation.impact === "serious" || violation.impact === "critical"
    )).toEqual([]);
    await gamePage.page.screenshot({
      path: path.join(evidenceDir, "mobile-world-history-comparison.png"),
      fullPage: true,
    });

    // Double the root font to stress reflow separately from a narrow viewport.
    await gamePage.page.evaluate(() => { document.documentElement.style.fontSize = "32px"; });
    await gamePage.page.setViewportSize({ width: 320, height: 780 });
    const tableRegion = archive.getByRole("region", { name: "Side-by-side career evidence" });
    const comparisonBounds = await tableRegion.evaluate((region) => ({
      contained: document.documentElement.scrollWidth <= window.innerWidth + 1,
      scrollable: region.scrollWidth > region.clientWidth,
      rowTextSize: parseFloat(getComputedStyle(region.querySelector("tbody th")!).fontSize),
    }));
    expect(comparisonBounds).toEqual({ contained: true, scrollable: true, rowTextSize: 26 });
    await expect(archive.getByRole("button", { name: "Close world archive" })).toBeInViewport({ ratio: 1 });
    await gamePage.page.screenshot({
      path: path.join(evidenceDir, "narrow-double-text-world-history-comparison.png"),
    });

    await firstTimelineSummary.focus();
    await gamePage.page.keyboard.press("Tab");
    await expect(openFirstStory).toBeFocused();
    await gamePage.page.keyboard.press("Enter");
    const seasonStory = archive.getByRole("button", { name: "Season story", exact: true });
    await expect(seasonStory).toHaveAttribute("aria-pressed", "true");
    await expect(seasonStory).toBeFocused();
    await gamePage.page.getByRole("link", { name: "Skip to game content", exact: true }).focus();
    await expect(seasonStory).toBeFocused();
    await gamePage.page.keyboard.press("Escape");
    await expect(archive).toBeHidden();
    await expect(archiveTrigger).toBeFocused();

    // Reopen from the narrow, short layout. A clipped map can otherwise hide
    // overlapping actions without ever growing the document scroll width.
    await gamePage.page.setViewportSize({ width: 320, height: 568 });
    const outlook = gamePage.page.getByRole("button", { name: "World outlook", exact: true });
    const destination = gamePage.page.getByRole("button", { name: /^Choose a scouting destination/ });
    for (const trigger of [outlook, archiveTrigger, destination]) {
      await expect.poll(() => trigger.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    }
    await archiveTrigger.click();
    await expect(archive).toBeVisible();
    const bodySize = await archive.getByTestId("world-history-scroll").evaluate((element) => ({
      height: element.clientHeight,
      overflow: element.scrollWidth - element.clientWidth,
    }));
    expect(bodySize.height).toBeGreaterThan(44);
    expect(bodySize.overflow).toBeLessThanOrEqual(1);
    await archive.getByRole("button", { name: "Season story", exact: true }).click();
    const seasonPicker = archive.getByLabel("Jump to archived season");
    await seasonPicker.scrollIntoViewIfNeeded();
    await expect(seasonPicker).toBeInViewport({ ratio: 0.95 });
    await closeArchive.click();
    await expect(archiveTrigger).toBeFocused();

    await outlook.click();
    const outlookDialog = gamePage.page.getByRole("dialog", { name: "World outlook" });
    const closeOutlook = outlookDialog.getByRole("button", { name: "Close world outlook" });
    await expect(closeOutlook).toBeFocused();
    await expect(outlookDialog.getByText("Recruitment pressure", { exact: true })).toBeInViewport();
    expect(await outlookDialog.getByTestId("world-outlook-scroll").evaluate((element) => element.clientHeight))
      .toBeGreaterThan(44);
    await closeOutlook.press("Escape");
    await expect(outlook).toBeFocused();
    gamePage.expectNoConsoleErrors();
  });
});
