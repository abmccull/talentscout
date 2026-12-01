import { expect, test } from "../fixtures";
import { writeFile } from "node:fs/promises";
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
  test(`booked ${country} ${setting} ground ${site} reaches the film`, async ({ page, gamePage }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gamePage.goto();
    await gamePage.injectState({ currentWeek: 8, currentSeason: 1, countries: [country] });
    const groundId = `ground/${country}/${site}`;
    const selected = listObservationGrounds({ setting, country, groundId, seed: "local-watch", season: 1, week: 8 })
      .find(pitch => pitch.groundId === groundId && (!layout || pitch.layout === layout));
    if (!selected) throw Error("Comparison ground missing: " + groundId);
    // Hide only the two nameplate inscriptions in this blinded canvas capture.
    await page.evaluate(names => {
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
        if (this.canvas.width === 512 && this.canvas.height === 96 && names.includes(text)) return;
        fill.call(this, text, x, y, maxWidth);
      };
    }, [selected.groundName, selected.pitchName]);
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
      return { pitch: activity.observationGround.pitchId, snapshot: session.recordedFilm?.[0]?.ground,
        selectedPitch: selected.pitchId, ground: session.observationGround };
    }, { selected, type: settings[setting] });
    expect(booking.pitch).toBe(booking.selectedPitch);
    expect(booking.snapshot).toEqual(booking.ground);
    expect(booking.snapshot).toMatchObject({ groundId: selected.groundId, pitchId: selected.pitchId, setting });
    await page.getByRole("button", { name: "Begin Observation" }).click();
    const film = page.getByTestId("observation-pitch");
    const canvas = film.getByTestId("touchline-film-canvas");
    await expect(canvas).toHaveAttribute("data-render-state", "ready", { timeout: 20000 });
    const playhead = film.getByRole("slider", { name: "Passage frame" });
    await playhead.focus();
    await playhead.press("Home");
    await film.getByRole("button", { name: "Next passage landmark" }).click();
    await canvas.screenshot({ path: testInfo.outputPath("venue.png") });
    const receipt = testInfo.outputPath("ground.json");
    await writeFile(receipt, JSON.stringify(booking.snapshot));
    await testInfo.attach("booked-pitch", { path: receipt, contentType: "application/json" });
    await expect(film).toContainText(selected.groundName);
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
  await page.getByRole("button", { name: "Begin Observation" }).click();
  const pitch = page.getByTestId("observation-pitch");
  await expect(pitch).toContainText(paid.ground!.groundName);
  await expect(pitch.getByTestId("touchline-film-canvas")).toHaveAttribute("data-render-state", "ready");
  const projected = await page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().activeSession?.recordedFilm?.[0].ground);
  expect(projected).toEqual(paid.ground);
  gamePage.expectNoConsoleErrors();
});

test("switching angle and losing the graphics context preserves the original selection, time and mark", async ({ page, gamePage }, testInfo) => {
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 8 });
  await gamePage.startObservationSession("schoolMatch");
  await page.getByRole("button", { name: "Begin Observation" }).click();
  const pitch = page.getByTestId("observation-pitch");
  const canvas = pitch.getByTestId("touchline-film-canvas");
  await expect(canvas).toHaveAttribute("data-render-state", "ready");
  const shirt = pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").first();
  await shirt.click();
  await pitch.getByRole("slider", { name: "Passage frame" }).press("End");
  await pitch.getByRole("slider", { name: "Passage frame" }).press("Home");
  await pitch.getByRole("button", { name: "Next passage landmark" }).click();
  const camera = pitch.locator("[data-camera-target]");
  const noteSubject = await camera.getAttribute("data-note-subject");
  expect(noteSubject).toBeTruthy();
  await expect(camera).toHaveAttribute("data-camera-target", noteSubject!);
  await pitch.getByRole("button", { name: "Follow play", exact: true }).click();
  await expect(camera).toHaveAttribute("data-camera-target", "play");
  await expect(camera).toHaveAttribute("data-note-subject", noteSubject!);
  await expect(camera).toHaveAttribute("data-film-seconds", "2");
  await shirt.click();
  await shirt.press("f");
  await expect(camera).toHaveAttribute("data-camera-target", "play");
  // Standard-mapping north face button (Y on Deck). Physical controller input is a separate qualification.
  await page.evaluate(() => Object.defineProperty(navigator, "getGamepads", {
    configurable: true, value: () => [{ mapping: "standard", buttons: [{}, {}, {}, { pressed: false }] }],
  }));
  await shirt.click();
  await page.evaluate(() => Object.defineProperty(navigator, "getGamepads", {
    configurable: true, value: () => [{ mapping: "standard", buttons: [{}, {}, {}, { pressed: true }] }],
  }));
  await expect(camera).toHaveAttribute("data-camera-target", "play");
  await pitch.getByText("Inspect frames", { exact: true }).click();
  await pitch.getByRole("button", { name: "Next frame", exact: true }).click();
  await expect.poll(async () => Number(await camera.getAttribute("data-film-seconds"))).toBeCloseTo(2 + 1 / 60, 8);
  await pitch.getByRole("button", { name: "Previous frame", exact: true }).click();
  await expect(camera).toHaveAttribute("data-film-seconds", "2");
  const markButton = pitch.getByRole("button", { name: "Mark this frame", exact: true });
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await pitch.evaluate(region => { region.scrollTop = 0; });
    const markRect = await markButton.boundingBox();
    const watchRect = await pitch.boundingBox();
    expect(markRect).toBeTruthy(); expect(watchRect).toBeTruthy();
    expect(markRect!.y + markRect!.height).toBeLessThanOrEqual(watchRect!.y + watchRect!.height);
    await testInfo.attach("mark-button-" + size.width, {
      body: JSON.stringify({ viewport: size, mark: markRect, watch: watchRect }), contentType: "application/json",
    });
  }
  const snapshot = () => page.evaluate(() => {
    const { activeSession: session, gameState } = (window as unknown as GameWindow).__GAME_STORE__.getState();
    return { clips: session?.recordedFilm, marks: session?.eyeTestMarks, xp: gameState?.scout.skillXp };
  });
  // A delayed renderer still displays 2s. Advancing wall time must not reveal later evidence.
  await pitch.evaluate(async region => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    region.querySelector<HTMLButtonElement>('button[aria-label="Play passage"]')!.click();
    await Promise.resolve(); // Flush the discrete click without giving the browser another paint.
    const until = performance.now() + 400;
    while (performance.now() < until) { /* Reproduce a main-thread stall before the next frame. */ }
    region.querySelector<HTMLButtonElement>('[data-tutorial-id="observation-flag-moment"]')!.click();
  });
  const saved = await snapshot();
  expect(saved.marks?.at(-1)?.atSeconds).toBe(2);
  const angle = pitch.getByRole("combobox", { name: "Camera angle" });
  await angle.selectOption({ label: "Behind the goal" });
  await expect(pitch.getByRole("slider", { name: "Passage frame" })).toHaveValue("1");
  await expect(shirt).toHaveAttribute("aria-pressed", "true");
  expect(await snapshot()).toEqual(saved);
  const lost = await canvas.evaluate(node => {
    const gl = (node as HTMLCanvasElement).getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_lose_context");
    if (ext) Object.assign(node, { testRestoreContext: () => ext.restoreContext() });
    ext?.loseContext();
    return Boolean(ext);
  });
  expect(lost).toBe(true);
  await expect(pitch.getByTestId("touchline-tactical-board")).toBeVisible();
  await expect(shirt).toHaveAttribute("aria-pressed", "true");
  await expect(pitch.getByRole("slider", { name: "Passage frame" })).toHaveValue("1");
  await pitch.getByRole("button", { name: "Frame transcript" }).click();
  await expect(pitch.getByRole("region", { name: "Live frame transcript" })).toContainText("2s");
  await page.screenshot({ path: testInfo.outputPath("context-loss.png") });
  expect(await snapshot()).toEqual(saved);
  await canvas.evaluate(node => (node as HTMLCanvasElement & { testRestoreContext(): void }).testRestoreContext());
  await expect(canvas).toHaveAttribute("data-render-state", "ready", { timeout: 15_000 });
  await expect(pitch.getByTestId("touchline-tactical-board")).toHaveCount(0);
  await expect(angle).toHaveValue("goalEnd");
  await expect(shirt).toHaveAttribute("aria-pressed", "true");
  await expect(pitch.getByRole("slider", { name: "Passage frame" })).toHaveValue("1");
  expect(await snapshot()).toEqual(saved);
});

test("the opening watch plays captured football motion and returns to the identical pose when scrubbed", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Casey");
  await page.locator("#scout-last-name").fill("Vale");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Customize scout first", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("World Seed", { exact: true }).fill("touchline-motion-check");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const pitch = page.getByTestId("observation-pitch");
  const canvas = pitch.getByTestId("touchline-film-canvas");
  await expect(canvas).toHaveAttribute("data-render-state", "ready", { timeout: 20_000 });
  // The opening camera can frame the pass before the touchline comes into shot.
  // Spectators never enter the list of players the scout can mark.
  await expect(pitch.getByRole("group", { name: "Players in view" }).getByRole("button", { name: /parent|coach|spectator/i })).toHaveCount(0);
  await pitch.getByRole("slider", { name: "Passage frame" }).press("End");
  await pitch.getByRole("button", { name: "Replay passage", exact: true }).click();
  // A scout can follow the receiver while the pass is travelling.
  const nextShirt = pitch.getByRole("group", { name: "Players in view" }).locator('button[aria-pressed="false"]').first();
  await nextShirt.click();
  await expect(pitch.getByRole("button", { name: "Pause passage", exact: true })).toBeVisible();
  await expect(canvas).toHaveAttribute("data-motion-clips", /\b(pass|dribble|shoot|defend|catch|dive)\b/, { timeout: 8000 });
  const slider = pitch.getByRole("slider", { name: "Passage frame" });
  await slider.press("End");
  await pitch.getByRole("button", { name: "Previous passage landmark", exact: true }).click();
  const seconds = await slider.inputValue();
  const pose = await canvas.screenshot();
  await pitch.getByRole("button", { name: "Previous passage landmark", exact: true }).click();
  const otherPose = await canvas.screenshot();
  expect(otherPose.equals(pose)).toBe(false);
  await pitch.getByRole("button", { name: "Next passage landmark", exact: true }).click();
  await expect(slider).toHaveValue(seconds);
  expect((await canvas.screenshot()).equals(pose)).toBe(true);

  // The wide lens includes the rail throughout this take. Verify the actual
  // visible parent filming on the same timeline as the players.
  await pitch.getByRole("combobox", { name: "Camera angle" }).selectOption("wide");
  await slider.press("Home");
  await pitch.getByRole("button", { name: "Play passage", exact: true }).click();
  await Promise.all([
    expect(canvas).toHaveAttribute("data-sideline-count", /^[1-4]$/, { timeout: 8000 }),
    expect(canvas).toHaveAttribute("data-sideline-actions", /\bfilm\b/, { timeout: 8000 }),
  ]);
});
