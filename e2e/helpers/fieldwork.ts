import { type Page } from "@playwright/test";

/** Use the public lineup and observed account, without reading the unrevealed fixture from the test bridge. */
export async function markNamedFieldAccount(page: Page, nextTest?: string) {
  const reader = page.getByTestId("fieldwork-reader");
  for (let step = 0; step < 32; step++) {
    const subjectHeading = reader.getByTestId("fieldwork-subject-heading");
    const rawSubject =
      (await subjectHeading.getAttribute("data-subject-label").catch(() => null))
      || (await subjectHeading.innerText().catch(() => "")).trim();
    const isUnnamed = /^(Home|Away)\s+#?\d+$/i.test(rawSubject.split("·")[0]?.trim() ?? "");
    const strengthBtn = reader.getByTestId("verdict-strength");

    if (rawSubject && !isUnnamed && await strengthBtn.isVisible().catch(() => false)) {
      const account = (
        await reader.getByTestId("fieldwork-clip-action").innerText().catch(() => "")
      ).trim();
      await strengthBtn.click();
      const firstSkill = reader.locator('[data-testid^="skill-chip-"]').first();
      if (await firstSkill.isVisible().catch(() => false)) {
        await firstSkill.click();
      }
      if (nextTest) {
        const detailsSummary = reader.locator("summary").filter({ hasText: /Detailed Note/i });
        if (await detailsSummary.isVisible().catch(() => false)) {
          await detailsSummary.click();
          const testInput = reader.getByLabel(/What to test next watch/i);
          if (await testInput.isVisible().catch(() => false)) {
            await testInput.fill(nextTest);
          }
        }
      }
      const mark = reader.getByTestId("fieldwork-mark");
      await mark.click();
      return { name: rawSubject.split("·")[0]!.trim(), account };
    }

    const stay = reader.getByRole("button", { name: "Stay and watch", exact: true });
    if (await stay.isVisible().catch(() => false)) await stay.click();
    const next = reader.getByTestId("fieldwork-next");
    if (!await next.isVisible().catch(() => false)) break;
    await next.click();
  }
  throw new Error("No named firsthand account was available in the opening assignment");
}
