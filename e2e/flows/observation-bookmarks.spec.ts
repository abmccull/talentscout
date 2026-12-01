import { expect, test } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };
type PadWindow = Window & { watchTestPad: { pressed: number; polled?: () => void } };

test("a scout can browse shirts, save two moments and return to either picture in one watch", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => performance.setResourceTimingBufferSize(3000));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Mara");
  await page.locator("#scout-last-name").fill("Kent");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
  const begin = page.getByRole("button", { name: "Watch the match", exact: true });
  await expect(begin).toBeVisible();
  const version = await page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().activeSession?.recordedFilm?.[0].v);
  test.skip(version !== 3, "Independent timestamp bookmarks require the internal v3 recording switch.");
  const actorRequests = () => page.evaluate(() => performance.getEntriesByType("resource")
    .filter(entry => entry.name.endsWith("/models/touchline/footballer-v1.glb"))
    .map(entry => ({ startedAt: entry.startTime, finishedAt: entry.startTime + entry.duration })));
  await expect.poll(async () => (await actorRequests()).length).toBe(1);
  const start = await page.evaluate(() => performance.now());
  await begin.click();

  const pitch = page.getByTestId("observation-pitch");
  const view = pitch.locator("[data-camera-target]");
  const picture = pitch.getByRole("group", { name: "Live passage pitch", exact: true });
  const shirts = pitch.getByRole("group", { name: "Players in view" }).getByRole("button");
  const mark = pitch.getByRole("button", { name: "Mark this frame", exact: true });
  const saved = () => page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().activeSession!.eyeTestMarks!);
  await expect(pitch.getByTestId("touchline-film-canvas")).toHaveAttribute("data-render-state", "ready", { timeout: 20_000 });
  const ready = await page.evaluate(() => performance.now());
  const transfers = await actorRequests();
  expect(transfers).toHaveLength(1);
  expect(transfers[0].finishedAt).toBeLessThanOrEqual(start);
  await testInfo.attach("setup-preload", { body: JSON.stringify({ transfers, start, ready }), contentType: "application/json" });
  for (const viewport of [{ width: 390, height: 844 }, { width: 820, height: 1040 }, { width: 1920, height: 1080 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    const rect = await pitch.getByTestId("touchline-film-canvas").boundingBox();
    expect(rect).toBeTruthy();
    const button = await mark.boundingBox();
    await testInfo.attach("watch-area-" + viewport.width, { body: JSON.stringify({ viewport, rect, button }), contentType: "application/json" });
    await expect(mark).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath(`watch-${viewport.width}.png`) });
  }

  await page.evaluate(() => {
    const input: PadWindow["watchTestPad"] = { pressed: -1 };
    (window as unknown as PadWindow).watchTestPad = input;
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => {
      input.polled?.();
      input.polled = undefined;
      return [{ mapping: "standard", buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: input.pressed === i })) }];
    } });
  });
  const pressPad = (button: number) => page.evaluate(async index => {
    const input = (window as unknown as PadWindow).watchTestPad;
    for (const pressed of [index, -1]) {
      input.pressed = pressed;
      await new Promise<void>(resolve => { input.polled = resolve; });
    }
  }, button);
  await shirts.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(shirts.nth(1)).toBeFocused();
  await expect(mark).toBeDisabled();
  await expect(view).toHaveAttribute("data-camera-target", "play");
  await pressPad(14);
  await expect(shirts.first()).toBeFocused();
  await pressPad(15);
  await expect(shirts.nth(1)).toBeFocused();
  await expect(mark).toBeDisabled();
  await pressPad(0);
  const subject = await view.getAttribute("data-note-subject");
  expect(subject).toBeTruthy();
  await expect(view).toHaveAttribute("data-camera-target", subject!);
  await pressPad(3);
  await expect(view).toHaveAttribute("data-camera-target", "play");
  await expect(view).toHaveAttribute("data-note-subject", subject!);
  await pressPad(2);
  await expect.poll(async () => (await saved()).length).toBe(1);
  const [first] = await saved();
  expect(first.atSeconds).toBe(0);
  expect(first.interpretation).toBe("noConclusion");
  const bookmarks = pitch.getByRole("region", { name: "Your bookmarks" });
  await expect(bookmarks).not.toContainText(first.description);

  const before = await picture.screenshot();
  await pitch.getByRole("button", { name: "Next passage landmark" }).click();
  await expect.poll(async () => (await picture.screenshot()).equals(before)).toBe(false);
  await mark.click();
  await expect.poll(async () => (await saved()).length).toBe(2);
  const [original, second] = await saved();
  expect(original).toEqual(first);
  expect(second).toMatchObject({ playerId: subject, atSeconds: 2, cameraTargetId: null, interpretation: "noConclusion" });
  expect(second.id).not.toBe(first.id);
  await expect(bookmarks).not.toContainText(second.description);
  for (const seconds of [0, 2]) {
    await bookmarks.getByRole("button", { name: new RegExp(" at " + seconds + " seconds$") }).click();
    await expect(view).toHaveAttribute("data-film-seconds", String(seconds));
    await expect(view).toHaveAttribute("data-camera-target", "play");
    await expect(mark).toBeDisabled();
  }
  await page.screenshot({ path: testInfo.outputPath("two-saved-moments-1280.png") });
  await pitch.getByRole("button", { name: "Frame transcript" }).click();
  await expect(pitch.getByRole("region", { name: "Live frame transcript" })).toContainText(second.description);
  expect(await saved()).toEqual([original, second]);
  await pitch.getByRole("button", { name: "Next passage landmark" }).click();
  await shirts.nth(1).focus();
  await page.keyboard.press("m");
  await expect.poll(async () => (await saved()).length).toBe(3);
  expect((await saved())[2]).toMatchObject({ playerId: subject, atSeconds: 4, cameraTargetId: null });
  await expect(mark).toBeDisabled();
});

