import { expect, test } from "../fixtures";

test.describe("Scout Handbook on a narrow screen", () => {
  test.beforeEach(async ({ gamePage, page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await gamePage.goto();
    await gamePage.injectState();
    await gamePage.setScreen("handbook");
    await expect(page.getByRole("heading", { name: "Scout Handbook", exact: true })).toBeVisible();
  });

  test("Topics stays in view at enlarged text, contains focus, and closes locally", async ({ gamePage, page }) => {
    await page.addStyleTag({ content: "html { font-size: 32px; }" });
    const trigger = page.getByRole("button", { name: "Open handbook navigation" });
    const dialog = page.getByRole("dialog", { name: "Handbook topics" });
    const close = dialog.getByRole("button", { name: "Close handbook topics" });
    const chapterButtons = dialog.getByRole("navigation", { name: "Handbook chapters" }).getByRole("button");

    await trigger.press("Enter");
    await expect(close).toBeFocused();
    await expect(page.locator('[aria-controls="handbook-topics"]')).toHaveAttribute("aria-expanded", "true");
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(568);

    await page.keyboard.press("Shift+Tab");
    await expect(chapterButtons.last()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await gamePage.getCurrentScreen()).toBe("handbook");

    await trigger.press("Enter");
    await expect(close).toBeFocused();
    await close.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await trigger.press("Enter");
    await expect(close).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Handbook chapters" })).toBeVisible();
  });

  test("selecting a search result opens the article and clears pending searches", async ({ page }) => {
    const search = page.getByRole("searchbox", { name: "Search handbook" });
    await page.clock.install();
    await search.fill("Scheduling Your Week");
    await page.clock.runFor(310);
    const result = page.getByRole("button", { name: /^Scheduling Your Week/ }).first();
    await expect(result).toBeVisible();
    await search.fill("zzzzhandbooksentinel");
    await result.press("Enter");
    await page.clock.runFor(310);
    const articleTitle = page.getByRole("heading", { name: "Scheduling Your Week", exact: true, level: 1 });
    await expect(articleTitle).toBeVisible();
    await expect(articleTitle).toBeFocused();
    await expect(articleTitle).toBeInViewport({ ratio: 1 });
    await expect(search).toHaveValue("");
    await expect(page.getByText("No results for", { exact: false })).toHaveCount(0);

    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Scout Handbook", exact: true })).toBeFocused();
    await search.fill("zzzzhandbooksentinel");
    await page.clock.runFor(310);
    await expect(page.getByRole("status").filter({ hasText: "No results for" })).toContainText("Try a different keyword");

    await search.fill("conviction");
    await page.clock.runFor(310);
    const lateResult = page.getByRole("group", { name: "Handbook search results" }).getByRole("button").last();
    const nextTitle = await lateResult.locator("span").first().innerText();
    await lateResult.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await lateResult.press("Enter");
    const nextArticle = page.getByRole("heading", { name: nextTitle, exact: true, level: 1 });
    await expect(nextArticle).toBeFocused();
    await expect(nextArticle).toBeInViewport({ ratio: 1 });
  });
});
