import { findWitnessedSubject, saveFilmMark } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

async function readAutosave(page: Page) {
  const row = await readNativeSave(page, 0, ["activeObservationSession", "openingCase"]);
  return { session: row?.state.activeObservationSession, openingCase: row?.state.openingCase };
}

async function checkpointAndReload(page: Page) {
  const session = await page.evaluate(() => JSON.parse(JSON.stringify(
    (window as any).__GAME_STORE__.getState().activeSession,
  )));
  // Assert the authoritative save before unload. A best-effort pagehide flush
  // must not make missing gameplay autosaves appear to work.
  await expect.poll(async () => (await readAutosave(page)).session, { timeout: 15_000 }).toMatchObject(session);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState();
    return JSON.parse(JSON.stringify({ screen: state.currentScreen, session: state.activeSession }));
  })).toMatchObject({ screen: "observation", session });
}

test("opening watch resumes saved decisions through real browser reloads", async ({ page, gamePage }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Resume");
  await page.locator("#scout-last-name").fill("Scout");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();

  await checkpointAndReload(page);
  await expect(page.getByRole("button", { name: "Watch the match", exact: true })).toHaveCount(0);
  const reader=await findWitnessedSubject(page);
  const name=(await reader.locator("article h2").innerText()).split(" · ")[0];
  const account=await reader.locator("article > p").nth(1).innerText();
  await saveFilmMark(page,{playerName:name,note:"Watch the recovery run", nextTest:"Check movement against fresh legs."});
  await checkpointAndReload(page);
  await expect(reader.getByRole("complementary")).toContainText("Watch the recovery run");
  await expect(reader.locator("article")).toContainText(account);
  await expect(reader.getByTestId("fieldwork-mark")).toBeDisabled();
  await page.setViewportSize({width:390,height:844});
  expect(await reader.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(390);
  await testInfo.attach("resumed-mobile-account",{body:await reader.screenshot(),contentType:"image/png"});
  const next=reader.getByTestId("fieldwork-next");
  if(await next.isVisible()){
    await next.click();
    await checkpointAndReload(page);
    await expect(reader.locator("article")).not.toContainText(account);
  }
  await reader.getByTestId("fieldwork-finish").click();
  await gamePage.waitForScreen("openingDiscovery");
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await gamePage.waitForScreen("reportWriter");
  await expect.poll(async () => (await readAutosave(page)).openingCase).toMatchObject({ stage: "report", selectedChoiceId: "protect" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await gamePage.waitForScreen("reportWriter");
  await expect(page.getByRole("group", { name: "Saved evidence" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState().gameState;
    return state.consequenceState.decisions[state.openingCase.decisionId]?.selectedOptionId;
  })).toBe("protect");
  gamePage.expectNoConsoleErrors();
});


test("an ordinary scout restores next-spell attention and the current firsthand account independently", async ({page,gamePage})=>{
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await gamePage.startObservationSession("schoolMatch");
  await page.getByTestId("fieldwork-begin").click();
  const reader=page.getByTestId("fieldwork-reader");
  const before=await reader.locator("article > p").nth(1).innerText();
  const focus=reader.getByTestId("fieldwork-focus");
  const target=await focus.locator("option").last().getAttribute("value");
  await focus.selectOption(target!);
  await checkpointAndReload(page);
  await expect(focus).toHaveValue(target!);
  await expect(reader.locator("article")).toContainText(before);
  await reader.getByTestId("fieldwork-next").click();
  const after=await reader.locator("article > p").nth(1).innerText();
  await checkpointAndReload(page);
  await expect(reader.locator("article")).toContainText(after);
  gamePage.expectNoConsoleErrors();
});
