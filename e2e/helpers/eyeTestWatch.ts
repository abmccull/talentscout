import { expect, type Page } from "@playwright/test";

type MarkOptions = { playerName?: string; interpretation?: string; note?: string; nextTest?: string };

/** Select only public lineup entries and wait for action the scout actually witnesses. */
export async function findWitnessedSubject(page: Page, wanted?: string | RegExp) {
  const reader = page.getByTestId("fieldwork-reader");
  const matches = (label: string) => wanted instanceof RegExp ? wanted.test(label)
    : wanted ? label.split(" · ")[0] === wanted : label.includes(" · ");
  for (let attempt = 0; attempt < 32; attempt++) {
    const title = (await reader.locator("article h2").innerText()).trim();
    if (matches(title) && await reader.getByTestId("fieldwork-mark").isVisible()) return reader;
    const focus = reader.getByTestId("fieldwork-focus");
    if (await focus.isVisible()) {
      const options = await focus.locator("option").evaluateAll(nodes => nodes.map(node => ({
        text: node.textContent ?? "", value: (node as HTMLOptionElement).value,
      })));
      const shirt = options.find(option => option.value && matches(option.text));
      if (shirt) await focus.selectOption(shirt.value);
    }
    const stay = reader.getByRole("button", {name:"Stay and watch", exact:true});
    if (await stay.isVisible()) await stay.click();
    const next = reader.getByTestId("fieldwork-next");
    if (!await next.isVisible()) break;
    await next.click();
  }
  throw new Error("The visit ended without a witnessed action for " + (wanted ?? "a named player"));
}

export async function saveFilmMark(page: Page, options: MarkOptions = {}) {
  const reader = await findWitnessedSubject(page, options.playerName);
  const mark = reader.getByTestId("fieldwork-mark");
  if (await mark.isEnabled()) await mark.click();
  await expect(mark).toBeDisabled();
  const note = reader.getByLabel("What did you notice?");
  if (!await note.isVisible()) await reader.getByText("Add your reading", {exact:true}).click();
  const interpretation = options.interpretation ?? "decisionMaking";
  await reader.getByLabel("What does the passage tell you about?").selectOption(interpretation);
  await reader.getByLabel("Your assessment").selectOption(interpretation === "noConclusion" ? "needs_more_data" : "promising");
  await note.fill(options.note ?? "Compare this movement with the next visit.");
  await reader.getByLabel("What would you test next?").fill(options.nextTest ?? "Repeat against a different press.");
  await reader.getByRole("button", {name:"Save reading",exact:true}).click();
  await expect(reader.getByRole("status")).toContainText("saved");
}
export async function finishFilmWatch(page: Page, _oldApproach?: string) {
  await page.getByTestId("fieldwork-finish").click();
}
/** Existing journey checkpoint immediately after the witnessed notebook has been filed. */
export async function fileFilmReflection(page: Page) {
  await expect(page.getByTestId("fieldwork-reader")).toHaveCount(0);
}
