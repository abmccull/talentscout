import { expect, test } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";
import type { ActivityType } from "../../src/engine/core/types";
import { ACTIVITY_SLOT_COSTS } from "../../src/engine/core/calendar";
import { listObservationGrounds, type GroundSetting } from "../../src/engine/world/observationGrounds";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };
const settings: Record<GroundSetting, ActivityType> = {
  training: "trainingVisit", academy: "academyVisit", tournament: "grassrootsTournament",
  street: "streetFootball", park: "schoolMatch", grassroots: "schoolMatch", futsal: "schoolMatch",
};

const venues: ReadonlyArray<readonly [setting: GroundSetting, country: string, site: string, layout?: string]> = [
  ["training", "england", "bow/campus", "training-grid"], ["training", "england", "irwell/campus", "training-lane"],
  ["academy", "england", "bow/campus", "academy-bowl"], ["academy", "germany", "isar/campus", "academy-bowl"],
  ["tournament", "england", "bow/common", "festival-overflow"], ["tournament", "england", "peckham/campus", "festival-corridor"],
  ["grassroots", "england", "bow/common", "grassroots-rope"], ["grassroots", "england", "fen/common", "grassroots-yard"],
  ["park", "england", "peckham/common"], ["park", "england", "irwell/common"],
  ["futsal", "england", "bow/hall"], ["futsal", "brazil", "jardim/hall"],
  ["street", "england", "bow/court"], ["street", "england", "peckham/court"],
  ["street", "brazil", "mooca/court"], ["street", "brazil", "jardim/court"],
];

for (const [setting, country, site, layout] of venues) {
  test(`booked ${country} ${setting} ground ${site} reaches the witnessed account`, async ({ page, gamePage }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gamePage.goto();
    await gamePage.injectState({ currentWeek: 8, currentSeason: 1, countries: [country] });
    const groundId = `ground/${country}/${site}`;
    const selected = listObservationGrounds({ setting, country, groundId, seed: "local-watch", season: 1, week: 8 })
      .find(pitch => pitch.groundId === groundId && (!layout || pitch.layout === layout));
    if (!selected) throw Error("Comparison ground missing: " + groundId);
    const booking = await page.evaluate(({ selected, type }) => {
      const store = (window as unknown as GameWindow).__GAME_STORE__;
      const initial = store.getState().gameState!;
      store.getState().loadGame({ ...initial, scout: { ...initial.scout, homeCountry: selected.country } });
      const api = store.getState();
      const pool = Object.values(initial.unsignedYouth).slice(0, 4).map(({ player }) => ({
        playerId: player.id, name: player.firstName + " " + player.lastName, position: player.position,
      }));
      api.scheduleActivity({ type, slots: 1, description: "Watch local football", observationGround: selected }, 0);
      const activity = store.getState().gameState!.schedule.activities[0]!;
      if (!activity?.observationGround || !activity.instanceId) throw Error("No venue saved with the booking");
      api.startObservationSession(type, pool, pool[0].playerId, { activityInstanceId: activity.instanceId });
      const session = store.getState().activeSession!;
      return { pitch: activity.observationGround.pitchId, source: session.fieldAccount?.source, captures: session.recordedFilm?.length ?? 0,
        selectedPitch: selected.pitchId, ground: session.observationGround };
    }, { selected, type: settings[setting] });
    expect(booking.pitch).toBe(booking.selectedPitch);
    expect(booking.ground).toMatchObject({ groundId, pitchId: selected.pitchId, setting });
    expect(booking.source?.country).toBe(country);
    expect(booking.captures).toBe(0);
    await page.getByTestId("fieldwork-begin").click();
    const reader = page.getByTestId("fieldwork-reader");
    await expect(reader).toContainText(selected.groundName);
    await expect(reader).toContainText(selected.pitchName);
    await expect(reader.locator("article")).toBeVisible();
    await expect(reader.locator("canvas")).toHaveCount(0);
    await testInfo.attach("booked-pitch", { body:JSON.stringify(booking.ground), contentType:"application/json" });
    gamePage.expectNoConsoleErrors();
  });
}

test("a freelance scout books indoor futsal through the ordinary Planner and watches the booked court", async ({ page, gamePage }) => {
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 8, scout: { careerPath: "independent", primarySpecialization: "youth" } });
  await gamePage.navigateTo("calendar");
  await page.getByRole("button", { name: "Choose Day for School Match", exact: true }).click();
  const venue = page.getByRole("combobox", { name: "Observation venue" });
  const option = venue.getByRole("option").filter({ hasText: /Indoor futsal/i }).first();
  const selected = await option.getAttribute("value");
  if (!selected) throw Error("Planner did not offer a local futsal venue");
  await venue.selectOption(selected);
  await page.locator('[data-planner-day-button][data-day-index="0"]').click();
  const paid = await page.evaluate(() => {
    const state = (window as unknown as GameWindow).__GAME_STORE__.getState().gameState!;
    return { ground: state.schedule.activities[0]?.observationGround, week: state.currentWeek,
      slots: state.schedule.activities.filter(Boolean).length };
  });
  expect(paid).toMatchObject({ slots: ACTIVITY_SLOT_COSTS.schoolMatch, week: 8,
    ground: { setting: "futsal", indoor: true, playersPerSide: 5 } });
  const announcement = page.locator('[data-tutorial-id="calendar-grid"]').getByRole("status");
  await expect(announcement).toContainText(/School Match scheduled for Mon/i);
  await expect(announcement).toContainText(paid.ground!.groundName);
  await expect(announcement).toContainText(paid.ground!.pitchName);
  await page.getByRole("button", { name: "Plan my open days", exact: true }).click();
  await page.getByRole("button", { name: /^Advance Week$/ }).click();
  const openDays = page.getByRole("button", { name: "Advance", exact: true });
  if (await openDays.isVisible()) await openDays.click();
  const confirm = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirm.isVisible()) await confirm.getByRole("button", { name: "Advance week", exact: true }).click();
  await gamePage.waitForScreen("weekSimulation");
  await page.getByRole("button", { name: "Launch Live Session" }).click();
  await page.getByTestId("fieldwork-begin").click();
  const reader = page.getByTestId("fieldwork-reader");
  await expect(reader).toContainText(paid.ground!.groundName);
  await expect(reader).toContainText(paid.ground!.pitchName);
  const projected = await page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().activeSession?.observationGround);
  expect(projected).toEqual(paid.ground);
  gamePage.expectNoConsoleErrors();
});
