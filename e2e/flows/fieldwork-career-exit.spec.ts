import { expect, test } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";
import type { GameState } from "../../src/engine/core/types";

test("one key keeps a live moment without stopping play and the touchline books a real day", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Mara");
  await page.locator("#scout-last-name").fill("Vale");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const pitch = page.getByTestId("observation-pitch");
  const actor = pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").first();
  await actor.click();
  await pitch.getByRole("button", { name: "Follow play", exact: true }).click();
  await pitch.getByRole("combobox", { name: "Camera angle" }).selectOption("tactical");
  await pitch.getByRole("button", { name: "Next passage landmark" }).click();
  await pitch.getByRole("button", { name: "Previous passage landmark" }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await pitch.getByRole("button", { name: "Play passage", exact: true }).click();

  const surface = pitch.locator("[data-note-subject]").first();
  const time = async () => Number(await surface.getAttribute("data-film-seconds"));
  await expect.poll(time).toBeGreaterThan(.3);
  await page.keyboard.press("m");
  await expect(pitch.getByRole("status")).toContainText("Mark saved");
  await expect(pitch.getByRole("button", { name: "Pause passage" })).toBeVisible();
  const afterMark = await time();
  await expect.poll(time).toBeGreaterThan(afterMark + .25);
  await expect(surface).toHaveAttribute("data-camera-target", "play");
  const choice = page.getByRole("region", { name: "Next working day" });
  await expect(choice).toBeVisible({ timeout: 15_000 });
  const day = Number(await choice.getByLabel("Available day").inputValue());
  const subject = await surface.getAttribute("data-note-subject");
  await testInfo.attach("watch-exit", { body: await choice.screenshot(), contentType: "image/png" });
  await choice.getByRole("button", { name: /^Watch .+ again · 1 day$/ }).click();
  async function receipt() {
    const raw = await readNativeSave(page, 0, ["schedule", "reflectionJournal", "fieldworkPlans", "activeObservationSession"]);
    const state = raw?.state as Partial<GameState> | undefined;
    const activity = state?.schedule?.activities[day];
    const sourceId = activity?.fieldVisitReturn?.sourceSessionId;
    if (!sourceId || !state || state.activeObservationSession) return;
    const entry = state.reflectionJournal?.[sourceId];
    return { player: activity.targetId, slots: activity.slots, booked: state.schedule?.activities.filter(item => item?.fieldworkPlanId === sourceId).length,
      pending: state.fieldworkPlans?.length ?? 0, completed: entry?.attendedPassages, clips: entry?.eyeTestClips?.length, marks: entry?.eyeTestMarks?.length,
      signedRead: activity.eyeTestFollowUp !== undefined };
  }
  const expected = { player: subject, slots: 1, booked: 1, pending: 0, completed: [0], clips: 1, marks: 1, signedRead: false };
  await expect.poll(receipt, { timeout: 20_000 }).toEqual(expected);
  await page.reload();
  expect(await receipt()).toEqual(expected);
});
