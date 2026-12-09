import { expect, test } from "../fixtures";
import { findWitnessedSubject } from "../helpers/eyeTestWatch";
import type { useGameStore } from "../../src/stores/gameStore";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore; testPadButton: number };
test("controller and keyboard file independent notebook entries without a renderer", async ({ page, gamePage }, info) => {
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(3000);
    (window as unknown as TestWindow).testPadButton = -1;
    Object.defineProperty(navigator,"getGamepads",{configurable:true,value:()=>[{
      connected:true,axes:[],buttons:Array.from({length:16},(_,i)=>({pressed:i===(window as unknown as TestWindow).testPadButton})),
    }]});
  });
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await gamePage.startObservationSession("schoolMatch");
  const begin = page.getByTestId("fieldwork-begin");
  await begin.focus();
  const pad = async (index:number) => page.evaluate(async index=>{
    for (const pressed of [index,-1]) {
      (window as unknown as TestWindow).testPadButton=pressed;
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    }
  },index);
  await pad(0);
  const reader = await findWitnessedSubject(page);
  const mark = reader.getByTestId("fieldwork-mark");
  const marks = ()=>page.evaluate(()=>(window as unknown as TestWindow).__GAME_STORE__.getState().activeSession!.eyeTestMarks!);
  const resources = ()=>page.evaluate(()=>performance.getEntriesByType("resource").map(r=>r.name).filter(name=>/models\/touchline|\.glb(?:$|\?)/.test(name)));
  for (const [width,height] of [[390,844],[820,1040],[1280,800],[1920,1080]]) {
    await page.setViewportSize({width,height});
    expect(await reader.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width+1);
    await expect(mark).toBeEnabled();
    await info.attach("visit-"+width,{body:await reader.screenshot(),contentType:"image/png"});
  }
  await mark.focus(); await pad(0);
  await expect(mark).toBeDisabled();
  const reading = reader.locator("summary").filter({ hasText: /^Add your reading$/ });
  await expect(reading).toBeFocused();
  await pad(0);
  await expect(reader.getByLabel("What did you notice?")).toBeVisible();
  const [first] = await marks();
  expect(first).toMatchObject({interpretation:"noConclusion",witnessedMinute:expect.any(Number)});
  const focus = reader.getByTestId("fieldwork-focus");
  await focus.focus();
  const before = await focus.inputValue();
  await pad(before==="" ? 15 : 14);
  expect(await focus.inputValue()).not.toBe(before);
  await focus.selectOption("");
  await reader.getByTestId("fieldwork-next").click();
  await findWitnessedSubject(page,/./);
  await mark.focus(); await page.keyboard.press("Enter");
  await expect(mark).toBeDisabled();
  await expect(reading).toBeFocused();
  const [original,second] = await marks();
  expect(original).toEqual(first); expect(second.id).not.toBe(first.id);
  expect(second.phaseIndex).toBeGreaterThan(first.phaseIndex);
  await expect(reader.getByRole("complementary")).toContainText("2 observations marked");
  await reader.getByRole("button", { name: "Undo mark", exact: true }).focus();
  await pad(0);
  await expect(mark).toBeFocused();
  await expect(mark).toBeEnabled();
  await mark.click();
  await expect(mark).toBeDisabled();
  await expect(reading).not.toBeFocused();
  expect(await resources()).toEqual([]);
  gamePage.expectNoConsoleErrors();
});
