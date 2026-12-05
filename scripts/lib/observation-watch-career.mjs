import { expect } from "@playwright/test";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });

/** Start the product's seedable career. No test bridge or save injection is required. */
export async function openWatch(page, origin, seed) {
  await page.goto(origin + "/play");
  await button(page, "Start Youth Scout Career").click();
  await page.locator("#scout-first-name").fill("Casey");
  await page.locator("#scout-last-name").fill("Vale");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await button(page, "Customize scout first").click();
  const seedField = page.getByLabel("World Seed", { exact: true });
  for (let step = 0; step < 5 && !await seedField.isVisible(); step++) await button(page, "Continue").click();
  await seedField.fill(seed);
  await button(page, "Continue").click();
  await button(page, "Begin Career").click();
  await button(page, "Watch the match").click();
  const pitch = page.getByTestId("observation-pitch");
  await expect(pitch.getByTestId("touchline-film-canvas")).toHaveAttribute("data-render-state", "ready", { timeout: 60000 });
  return pitch;
}

export async function nextPassage(page, pitch) {
  const current = pitch.locator("[data-clip-id]").first();
  const previous = await current.getAttribute("data-clip-id");
  const shirts = pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])");
  if (!await button(pitch, "Mark this frame").isEnabled()) await shirts.first().click();
  if (await button(pitch, "Mark this frame").isEnabled()) await button(pitch, "Mark this frame").click();
  await button(page.getByTestId("mobile-observation-controls"), "Next phase").click();
  const half = page.getByRole("button", { name: /^Confirm the first read/ });
  if (await half.isVisible()) await half.click();
  await expect(current).not.toHaveAttribute("data-clip-id", previous);
}

export const bookFutsal = (page, pitch) => bookNextGround(page, pitch, false);
export const bookFloodlitAcademy = (page, pitch) => bookNextGround(page, pitch, true);

async function bookNextGround(page, pitch, academy) {
  await pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").first().click();
  await button(pitch, "Interpret this frame").click();
  const form = page.getByRole("form", { name: "Record your observation" });
  await form.getByLabel("What might it show?").selectOption("noConclusion");
  await form.getByLabel("What would you test next?").fill("Repeat the watch against different opponents.");
  await button(form, "Save mark").click();
  await nextPassage(page, pitch);
  await nextPassage(page, pitch);
  await button(page.getByTestId("mobile-observation-controls"), "Reflect on the watch").click();
  await button(page, "Complete Reflection").click();
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await page.getByRole("heading", { name: "Write Scouting Report", exact: true }).waitFor();
  const shortReport = button(page, "File the name");
  if (await shortReport.isVisible()) await shortReport.click();
  else {
    for (const [label, group] of [["Evidence", "Saved evidence"], ["Suggests", "What it suggests"], ["Untested", "What remains untested"], ["Next action", "Next test"]]) {
      await page.getByRole("button", { name: new RegExp("^" + label + "\\b") }).click();
      await page.getByRole("group", { name: group, exact: true }).getByRole("radio").first().locator("..").click();
    }
    await page.getByRole("group", { name: "Recommended action", exact: true }).getByRole("radio", { name: /^Keep private/ }).locator("..").click();
    await page.getByRole("button", { name: /^Confidence\b/ }).click();
    await page.getByRole("group", { name: "Confidence", exact: true }).getByRole("radio", { name: /^Tentative/ }).locator("..").click();
    await button(page, "File initial assessment").click();
  }
  await page.getByRole("button", { name: /^Planner/ }).first().click();
  const monday = page.getByRole("button", { name: /^Remove .+ from Mon/i }).first();
  if (await monday.isVisible()) await monday.click();
  if (academy) {
    const tuesday = page.getByRole("button", { name: /^Remove .+ from Tue/i }).first();
    if (await tuesday.isVisible()) await tuesday.click();
  }
  await page.getByRole("button", { name: academy ? /Choose Day for Academy Visit/i : /Choose Day for School Match/i }).first().click();
  const venue = page.getByRole("combobox", { name: "Observation venue" });
  const choice = academy ? "academy:ground/england/irwell/campus/academy-terrace"
    : await venue.locator("option").evaluateAll(options => options.find(option => option.value.startsWith("futsal:"))?.value);
  if (!choice) throw Error("The requested pitch is unavailable in this career week");
  await venue.selectOption(choice);
  if (academy) await page.locator("[data-planner-day-button][data-day-index='0']:enabled").click();
  else await page.locator("[data-planner-day-button]:enabled").first().click();
  await button(page, "Plan my open days").click();
  await button(page, "Advance Week").click();
  const advance = button(page, "Advance");
  if (await advance.isVisible()) await advance.click();
  const confirm = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirm.isVisible()) await button(confirm, "Advance week").click();
  // The booking above reserves the first open day. Wait for the simulation to
  // mount its action, rather than interacting with its disabled transition bar.
  await button(page, "Launch Live Session").click({ timeout: 20000 });
  await page.getByRole("button", { name: /Begin Observation|Watch the live evidence|Watch the match/ }).first().click();
}

/** Observe the actual in-memory recording rendered by the career pitch (read only). */
export async function readDisplayedClip(pitch) {
  return pitch.locator("[data-clip-id]").first().evaluate(node => {
    const key = Object.keys(node).find(key => key.startsWith("__reactFiber$"));
    for (let fiber = node[key]; fiber; fiber = fiber.return) {
      const clip = fiber.memoizedProps?.possession?.clip;
      if (clip?.id === node.dataset.clipId) return clip;
    }
    throw Error("Unable to identify the displayed career recording");
  });
}
