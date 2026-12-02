import { expect, type Page } from "@playwright/test";

/** Start a deliberate frame review from the beginning, even if the film has finished. */
export async function reviewFromFirstLandmark(page: Page) {
  const pitch = page.getByTestId("observation-pitch");
  const tools = pitch.getByRole("button", { name: "Watch tools", expanded: false });
  if (await tools.isVisible()) await tools.click();
  const slider = pitch.getByRole("slider", { name: "Passage frame" });
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
}

/** Record a reading from the frame account visible to a player, using the film controls. */
export async function saveFilmMark(page: Page, options: {
  playerName?: string;
  interpretation?: string;
  note?: string;
  nextTest?: string;
} = {}) {
  const pitch = page.getByTestId("observation-pitch");
  const roster = pitch.getByRole("group", { name: "Players in view" });
  const named = roster.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])");
  const player = options.playerName
    ? named.filter({ hasText: options.playerName }).first()
    : named.first();
  await player.click();
  await reviewFromFirstLandmark(page);
  const next = pitch.getByRole("button", { name: "Next passage landmark" });
  const mark = pitch.getByRole("button", { name: "Interpret this frame" });
  const form = page.getByRole("form", { name: "Record your observation" });
  let read: string;
  for (;;) {
    if (await next.isEnabled()) await next.click();
    await mark.click();
    const account = await form.locator("p").first().innerText();
    read = options.interpretation ?? (
      /carries the ball|ball has reached|the ball reaches/i.test(account) ? "technicalExecution"
        : /move[sd] (toward the|off the ball)|runs toward the|tracks the inside runner/i.test(account) ? "offBallMovement"
        : /within closing distance/i.test(account) ? "pressureResponse"
        : /turns their head away from the approaching ball/i.test(account) ? "preReceiveDecision" : "noConclusion"
    );
    if (options.interpretation || read !== "noConclusion" || await next.isDisabled()) break;
    await form.getByRole("button", { name: "Cancel" }).click();
  }
  await form.getByLabel("What might it show?").selectOption(read);
  await form.getByLabel("Initial impression").selectOption(read === "noConclusion" ? "needs_more_data" : "promising");
  await form.getByLabel("Notebook annotation").fill(options.note ?? "Compare this movement with the next watch.");
  await form.getByLabel("What would you test next?").fill(options.nextTest ?? "Repeat against a different press.");
  const frameIndex = Number(await pitch.getByRole("slider", { name: "Passage frame" }).inputValue());
  await form.getByRole("button", { name: "Save mark" }).click();
  await expect(pitch.getByRole("status")).toContainText("Mark saved");
  return frameIndex;
}

/** Move through every remaining passage and make the half-time decision in the UI. */
export async function finishFilmWatch(page: Page, approach: "confirm" | "challenge" = "confirm") {
  const footer = page.getByTestId("mobile-observation-controls");
  const next = footer.getByRole("button", { name: "Next phase", exact: true });
  const reflect = footer.getByRole("button", { name: "Reflect on the watch", exact: true });
  const halftime = page.getByRole("button", { name: approach === "confirm" ? /^Confirm the first read/ : /^Try to prove yourself wrong/ });
  for (let passage = 0; passage < 40; passage++) {
    const stay = page.getByRole("region", { name: "Touchline decision" }).getByRole("button", { name: "Stay and watch" });
    if (await stay.isVisible()) await stay.click();
    if (await reflect.isVisible()) {
      await reflect.click();
      return;
    }
    if (await halftime.isVisible()) await halftime.click();
    await next.click();
  }
  throw new Error("The film did not reach reflection after 40 passages");
}

export async function fileFilmReflection(page: Page) {
  await page.getByRole("button", { name: "Complete Reflection", exact: true }).click();
}
