import { expect, test } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";
import { findWitnessedSubject } from "../helpers/eyeTestWatch";
import type { GameState } from "../../src/engine/core/types";

test("a named firsthand account can book one working day and survives reload", async ({ page,gamePage }) => {
  await gamePage.goto();
  await gamePage.injectState({currentSeason:1,currentWeek:8,scout:{careerPath:"independent",primarySpecialization:"youth"}});
  await page.evaluate(()=>{
    const api=(window as any).__GAME_STORE__.getState();
    const youth=(Object.values(api.gameState.unsignedYouth) as any[]).find(y=>!y.retired && !y.placed);
    const p=youth.player;
    api.startObservationSession("schoolMatch",[{playerId:p.id,name:p.firstName+" "+p.lastName,position:p.position}],p.id);
  });
  await page.getByTestId("fieldwork-begin").click();
  const reader=await findWitnessedSubject(page);
  await reader.getByTestId("verdict-strength").click();
  await reader.locator('[data-testid^="skill-chip-"]').first().click();
  await reader.getByTestId("fieldwork-mark").click();
  const receipt=await page.evaluate(()=>{
    const s=(window as any).__GAME_STORE__.getState().activeSession;
    return {id:s.id,subject:s.eyeTestMarks[0].playerId,description:s.eyeTestMarks[0].description};
  });
  await reader.getByText(/Plan (the )?next working day/i).click();
  const choice=reader.getByRole("region",{name:"Next working day"});
  const fixture = choice.getByRole("combobox", { name: "Return fixture", exact: true });
  await fixture.selectOption("fullPitch");
  await expect(fixture).toHaveAccessibleDescription(/Eleven-a-side practice/);
  await fixture.selectOption("smallSided");
  await expect(fixture).toHaveAccessibleDescription(/less space/);
  const day=Number(await choice.getByLabel("Available day").inputValue());
  await choice.getByRole("button",{name:/^Watch .+ again · 1 day$/}).click();
  async function saved(){
    const row=await readNativeSave(page,0,["schedule","reflectionJournal","fieldworkPlans","activeObservationSession"]);
    const state=row?.state as Partial<GameState>|undefined;
    const activity=state?.schedule?.activities[day];
    const journal=state?.reflectionJournal?.[receipt.id];
    return {target:activity?.targetId,slots:activity?.slots,source:activity?.fieldVisitReturn?.sourceSessionId ?? activity?.fieldworkPlanId,
      format:activity?.fieldVisitReturn?.match ?? activity?.eyeTestFollowUp?.match,
      appointments:state?.schedule?.activities.filter(a=>a?.fieldworkPlanId===receipt.id).length,
      text:journal?.eyeTestMarks?.[0]?.description,accounts:journal?.fieldAccounts?.length ?? 0,active:Boolean(state?.activeObservationSession)};
  }
  const expected={target:receipt.subject,slots:1,source:receipt.id,format:"smallSided",appointments:1,text:receipt.description,active:false};
  await expect.poll(saved,{timeout:20_000}).toMatchObject(expected);
  expect((await saved()).accounts).toBeGreaterThan(0);
  await page.reload();
  expect(await saved()).toMatchObject(expected);
});
