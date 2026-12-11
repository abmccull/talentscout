import { expect, type Page } from "@playwright/test";

type MarkOptions = { playerName?: string; interpretation?: string; note?: string; nextTest?: string };

/** Empty passages render as "Passage Update"; real subjects are named shirts or players. */
function isCallableSubjectLabel(label: string): boolean {
  const trimmed = label.trim();
  return Boolean(trimmed) && !/^Passage Update\b/i.test(trimmed);
}

/** Select only public lineup entries and wait for action the scout actually witnesses. */
export async function findWitnessedSubject(page: Page, wanted?: string | RegExp) {
  const reader = page.getByTestId("fieldwork-reader");
  await reader.waitFor({ state: "visible", timeout: 15_000 });
  const begin = page.getByTestId("fieldwork-begin");
  if (await begin.isVisible().catch(() => false)) {
    await begin.click();
  }
  const matches = (label: string) => {
    if (!isCallableSubjectLabel(label)) return false;
    if (wanted instanceof RegExp) return wanted.test(label);
    if (wanted) return label.split(" · ")[0]?.trim() === wanted;
    return true;
  };
  for (let attempt = 0; attempt < 48; attempt++) {
    const subjectHeading = reader.getByTestId("fieldwork-subject-heading");
    let rawSubject = "";
    if (await subjectHeading.count() > 0) {
      rawSubject =
        (await subjectHeading.getAttribute("data-subject-label", { timeout: 2_000 }).catch(() => null))
        || (await subjectHeading.innerText({ timeout: 2_000 }).catch(() => "")).trim();
    }
    // Strength and re-test are both valid witnessed calls; noConclusion journeys
    // only expose the re-test control.
    const strengthVisible = await reader.getByTestId("verdict-strength").isVisible().catch(() => false);
    const retestVisible = await reader.getByTestId("verdict-retest").isVisible().catch(() => false);
    if (rawSubject && matches(rawSubject) && (strengthVisible || retestVisible)) return reader;

    // Expand advanced focus selector if looking for a specific player/shirt
    const details = reader.locator("details").filter({ has: page.getByTestId("fieldwork-focus") });
    const focus = reader.getByTestId("fieldwork-focus");
    if (await details.count() > 0 && !(await focus.isVisible().catch(() => false))) {
      await details.locator("summary").click().catch(() => {});
    }
    if (await focus.isVisible().catch(() => false)) {
      const options = await focus.locator("option").evaluateAll((nodes) =>
        nodes.map((node) => ({
          text: node.textContent ?? "",
          value: (node as HTMLOptionElement).value,
        })),
      );
      const named = options.filter((option) => option.value && matches(option.text));
      if (named.length > 0) {
        const current = await focus.inputValue().catch(() => "");
        const currentIdx = named.findIndex((option) => option.value === current);
        // Prefer an explicit match; otherwise rotate shirts until a call appears.
        const shirt = wanted
          ? named.find((option) => matches(option.text)) ?? named[0]
          : named[(Math.max(currentIdx, 0) + 1) % named.length];
        if (shirt && shirt.value !== current) {
          await focus.selectOption(shirt.value);
          continue;
        }
      }
    }

    const stay = reader.getByRole("button", { name: "Stay and watch", exact: true });
    if (await stay.isVisible().catch(() => false)) {
      await stay.click();
      continue;
    }
    const next = reader.getByTestId("fieldwork-next");
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
  throw new Error("The visit ended without a witnessed action for " + (wanted ?? "a named player"));
}

export async function saveFilmMark(page: Page, options: MarkOptions = {}) {
  const reader = await findWitnessedSubject(page, options.playerName);
  const verdictBtn =
    options.interpretation === "noConclusion"
      ? reader.getByTestId("verdict-retest")
      : reader.getByTestId("verdict-strength");
  await verdictBtn.click();
  if (options.interpretation !== "noConclusion") {
    const firstSkill = reader.locator('[data-testid^="skill-chip-"]').first();
    if (await firstSkill.isVisible().catch(() => false)) {
      await firstSkill.click();
    }
  }
  if (options.note || options.nextTest) {
    const detailsSummary = reader.locator("summary").filter({ hasText: /Detailed Note/i });
    if (await detailsSummary.isVisible().catch(() => false)) {
      await detailsSummary.click();
      if (options.note) {
        const noteBox = reader.getByLabel(/Private scout note/i);
        if (await noteBox.isVisible().catch(() => false)) await noteBox.fill(options.note);
      }
      if (options.nextTest) {
        const nextInput = reader.getByLabel(/What to test next watch/i);
        if (await nextInput.isVisible().catch(() => false)) await nextInput.fill(options.nextTest);
      }
    }
  }
  await reader.getByTestId("fieldwork-mark").click();
}

export async function finishFilmWatch(page: Page, _oldApproach?: string) {
  const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
  if (await debriefConfirm.waitFor({ state: "visible", timeout: 500 }).then(() => true).catch(() => false)) {
    await debriefConfirm.click();
    return;
  }
  const finish = page.getByTestId("fieldwork-finish");
  if (await finish.waitFor({ state: "visible", timeout: 2_000 }).then(() => true).catch(() => false)) {
    await finish.click();
  }
  if (await debriefConfirm.waitFor({ state: "visible", timeout: 2_000 }).then(() => true).catch(() => false)) {
    await debriefConfirm.click();
  }
}

/** Existing journey checkpoint immediately after the witnessed notebook has been filed. */
export async function fileFilmReflection(page: Page) {
  const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
  if (await debriefConfirm.waitFor({ state: "visible", timeout: 1_000 }).then(() => true).catch(() => false)) {
    await debriefConfirm.click();
  }
  await expect(page.getByTestId("fieldwork-reader")).toHaveCount(0);
}
