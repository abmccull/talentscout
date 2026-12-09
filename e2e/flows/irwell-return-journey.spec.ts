import { expect, test as base, _electron, type Page, type TestInfo } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { GameState } from "../../src/engine/core/types";
import { findWitnessedSubject, saveFilmMark, finishFilmWatch, fileFilmReflection } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";
import { dismissCareerMomentOverlays } from "../fixtures";

const cases = [
  { id: "receivingSpace", seed: "irwell-fixture-605", match: "smallSided", comparison: "uncertain", outcome: "withheld",
    first: "He looked back before receiving. How much time did the marker give him?",
    prediction: "Under a closer press I want to see where the second touch goes.", later: "A second defender got close. I want another angle before crediting the touch." },
  { id: "defensiveLane", seed: "local-scout-9", match: "fullPitch", comparison: "changed", outcome: "revised", quiet: true,
    first: "The defender had to choose between a runner and the outside lane.",
    prediction: "Watch the defender's first step against a different decoy.", later: "I would weigh the position of the outlet differently after this watch." },
  { id: "looseTouch", seed: "local-scout-64", match: "fullPitch", comparison: "held", outcome: "retained",
    first: "The ball got away. I want to see a recovery with different space.",
    prediction: "In more room I expect a chance to recover the loose ball.", later: "The first steps of both players still matter to my read." },
] as const;
async function retain(testInfo: TestInfo, name: string, content: string | Buffer, contentType: string) {
  const file = testInfo.outputPath(name);
  await writeFile(file, content);
  await testInfo.attach(name, { path: file, contentType });
}

const executable = process.env.IRWELL_PACKAGED_APP;
const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    if (!executable) return use(page);
    const profile = await mkdtemp(path.join(tmpdir(), "irwell-packaged-journey-"));
    const env: Record<string, string> = { ELECTRON_DEV: "0", TALENTSCOUT_DISABLE_STEAM: "1", NODE_OPTIONS: "" };
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE" && !Object.hasOwn(env,key)) env[key] = value;
    }
    const app = await _electron.launch({ executablePath: executable, args: ["--user-data-dir=" + profile], env });
    try {
      const window = await app.firstWindow();
      const native = await app.evaluate(({ app }) => ({ userData: app.getPath("userData"), packaged: app.isPackaged }));
      expect(path.resolve(native.userData)).toBe(path.resolve(profile));
      expect(native.packaged).toBe(true);
      await window.waitForURL("app://host/play");
      await retain(testInfo, "packaged-journey.json", JSON.stringify({ ...native, executable }), "application/json");
      await use(window);
    } finally { await app.close(); }
  },
});

async function fileAssessment(page: Page, revisit: boolean) {
  const button = (name: RegExp) => page.getByRole("button", { name }).and(page.locator("button"));
  const pick = (group: string, name?: RegExp) => page.getByRole("group", { name: group, exact: true })
    .getByRole("radio", name ? { name } : {}).first().locator("..").click();
  await button(/^Evidence\b/).click();
  await pick("Saved evidence");
  await button(/^Suggests\b/).click();
  if (revisit) {
    const second = page.getByLabel("Cite another marked moment");
    const value = await second.locator("option").filter({ hasText: /^Separate visit/ }).first().getAttribute("value");
    expect(value).toBeTruthy();
    await second.selectOption(value!);
  }
  await pick("What it suggests");
  await button(/^Untested\b/).click();
  await pick("What remains untested");
  await button(/^Next action\b/).click();
  await pick("Next test");
  await pick("Recommended action", revisit ? /^Keep private/ : /^Pass for now/);
  await button(/^Confidence\b/).click();
  await pick("Confidence", /^Tentative/);
  await button(revisit ? /^File private revision$/ : /^File initial assessment$/).click();
}

async function openDossier(page: Page, name: string) {
  await dismissCareerMomentOverlays(page);
  await page.getByRole("button", { name: "View profile for " + name, exact: true }).first().click();
  await page.getByRole("tab", { name: /^Evidence/ }).click();
}

for (const item of cases) test("career retests " + item.id + " at a second fixture and preserves both reports on reload", async ({ page }, testInfo) => {
  const originalNote = item.first, returnNote = item.later;
  const question = "Watch the same player against a different opponent.";
  test.setTimeout(240_000);
  await page.goto(executable ? "app://host/play" : "/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Casey");
  await page.locator("#scout-last-name").fill("Vale");
  await page.getByRole("radio", { name: /^Start without the guide/ }).locator("..").click();
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Customize scout first", exact: true }).click();
  const seed = page.getByLabel("World Seed", { exact: true });
  for (let i = 0; i < 5 && !await seed.isVisible(); i++) await page.getByRole("button", { name: "Continue", exact: true }).click();
  await seed.fill(item.seed);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const reader=await findWitnessedSubject(page);
  const name=(await reader.locator("article h2").innerText()).split(" · ")[0];
  await saveFilmMark(page,{playerName:name,note:originalNote,nextTest:question});
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await fileAssessment(page, false);
  await openDossier(page, name);

  const entry = page.getByTestId("witnessed-frame").filter({ hasText: originalNote });
  await expect(entry).toContainText(question);
  await expect(entry).toContainText("tentative confidence");
  await expect(entry).toContainText("Another use of that day");
  await expect(entry.getByRole("group", { name: "Next appointment" }).getByRole("button")).toHaveCount(4);
  await retain(testInfo, "competing-planner-opportunity.png", await entry.screenshot(), "image/png");
  const day = page.locator('[data-planner-day-button][data-day-index="0"]');
  if (item.id === "receivingSpace") {
    const reopen = async () => {
      await page.locator('[data-tutorial-id="nav-reportHistory"]').click();
      await openDossier(page, name);
    };
    const bookedMonday = async () => {
      const save = await readNativeSave(page, 0, ["schedule"]);
      return (save?.state.schedule as GameState["schedule"] | undefined)?.activities[0];
    };
    await entry.getByRole("button", { name: "Finish here" }).click();
    await reopen();
    expect(await bookedMonday()).toBeNull();
    const choices = [];
    for (const [label, type] of [[/Scout another player/, "watchVideo"], [/Spend the day studying/, "study"]] as const) {
      await entry.getByRole("button", { name: label }).click();
      await expect(day).toHaveAccessibleName(/^Place .+ on Mon/);
      await day.click();
      await expect.poll(async () => (await bookedMonday())?.type, { timeout: 30_000 }).toBe(type);
      const booking = (await bookedMonday())!;
      expect(booking.slots).toBe(1);
      if (type === "watchVideo") expect(booking.excludeFromFootage).toBeTruthy();
      choices.push({ type, slots: booking.slots, label: booking.description, excludesOriginal: Boolean(booking.excludeFromFootage) });
      await page.getByRole("button", { name: /^Remove .+ from Mon/ }).click();
      await expect.poll(bookedMonday, { timeout: 30_000 }).toBeNull();
      await reopen();
    }
    await retain(testInfo, "alternative-bookings.json", JSON.stringify({ finishUsedDays: 0, choices }, null, 2), "application/json");
  }
  await entry.getByText("Choose the next visit", { exact: true }).click();
  await entry.getByRole("combobox", { name: "On the next watch" }).selectOption("open");
  await entry.getByRole("combobox", { name: "Return match" }).selectOption(item.match);
  await entry.getByRole("button", { name: "Plan this test" }).click();
  await expect(day).toHaveAccessibleName(/^Place .+ on Mon/);
  await day.click();
  await page.getByRole("button", { name: "Plan my open days", exact: true }).click();
  await page.getByRole("button", { name: "Advance Week", exact: true }).click();
  const advance = page.getByRole("button", { name: "Advance", exact: true });
  if (await advance.isVisible()) await advance.click();
  const confirmation = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirmation.isVisible()) await confirmation.getByRole("button", { name: "Advance week", exact: true }).click();
  await page.getByRole("button", { name: "Launch Live Session" }).click();
  const brief=page.getByTestId("fieldwork-reader");
  await expect(brief).toContainText(originalNote);
  await expect(brief).toContainText(question);
  await retain(testInfo,"return-brief.png",await brief.screenshot(),"image/png");
  const begin = brief.getByTestId("fieldwork-begin");
  const finish = brief.getByTestId("fieldwork-finish");
  await expect(begin.or(finish)).toBeVisible();
  if (await begin.isVisible()) await begin.click();
  if ("quiet" in item) {
    await expect(findWitnessedSubject(page, name)).rejects.toThrow("The visit ended without a witnessed action for " + name);
    await brief.getByText("Plan the next working day", { exact: true }).click();
    await expect(brief.getByText(/Still open\. You saw no clear action/)).toBeVisible();
    await brief.getByRole("button", { name: "Watch " + name + " again · 1 day", exact: true }).click();
    await fileFilmReflection(page);
    await expect.poll(async () => {
      const save = await readNativeSave(page, 0, ["reflectionJournal", "fieldworkPlans", "reports"]);
      if (!save) return;
      const journal = save.state.reflectionJournal as GameState["reflectionJournal"];
      const returned = Object.values(journal).find(entry => entry.eyeTestFollowUp?.originalNote === originalNote);
      const plan = (save.state.fieldworkPlans as GameState["fieldworkPlans"])?.[0];
      const reports = Object.values(save.state.reports as GameState["reports"]);
      return { outcome: returned?.eyeTestFollowUp?.outcome, marks: returned?.eyeTestMarks?.length,
        sameQuestion: plan?.activity.eyeTestFollowUp?.markId === returned?.eyeTestFollowUp?.markId,
        reportCount: reports.filter(report => report.playerId === returned?.eyeTestFollowUp?.playerId).length };
    }, { timeout: 30_000 }).toEqual({ outcome: "untested", marks: 0, sameQuestion: true, reportCount: 1 });
    return;
  }
  await saveFilmMark(page,{playerName:name,note:returnNote,nextTest:question,interpretation:"noConclusion"});
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await page.getByRole("button", { name: "Skip remaining days and complete the week" }).click();
  await page.getByRole("button", { name: "Close week summary", exact: true }).click({ timeout: 60_000 });
  await dismissCareerMomentOverlays(page);
  await page.locator('[data-tutorial-id="nav-reportHistory"]').click();
  await openDossier(page, name);
  await expect(page.getByTestId("witnessed-frame").filter({ hasText: returnNote })).toBeVisible();
  await page.getByRole("button", { name: "Build report from evidence", exact: true }).click();
  await page.getByRole("button", { name: "Revise private assessment", exact: true }).click();
  await fileAssessment(page, true);

  const receipt = async () => {
    const stored = await readNativeSave(page, 0, ["reflectionJournal", "reports"]);
    if (!stored) return;
    const journal = Object.values(stored.state.reflectionJournal as GameState["reflectionJournal"]);
    const returned = journal.find(row => row.eyeTestFollowUp?.originalNote === originalNote);
    const review = returned?.eyeTestFollowUp;
    if (!review) return;
    const original = journal.find(row => row.eyeTestMarks?.some(mark => mark.id === review.markId));
    const first=original?.eyeTestMarks?.find(m=>m.id===review.markId);
    const second=returned?.eyeTestMarks?.find(m=>m.playerId===first?.playerId);
    const reports=Object.values(stored.state.reports as GameState["reports"]).filter(r=>r.playerId===review.playerId)
      .sort((a,b)=>(a.revision ?? 1)-(b.revision ?? 1));
    return { review,firstSource:original?.watchSourceId,secondSource:returned?.watchSourceId,
      marks:[first,second].map(m=>m && ({id:m.id,subject:m.playerId,source:m.clipId,minute:m.witnessedMinute})),
      legacyClips:[original?.eyeTestClips,returned?.eyeTestClips].some(clips=>clips?.length),
      reports: reports.map(report => ({ id: report.id, caseId: report.caseId, revision: report.revision,
        recommendation: report.recommendedAction, briefId: report.briefId,
        markIds: report.evidenceAssessment?.witnessedMarks?.map(mark => mark.id),
        films: report.evidenceAssessment?.filedFilm?.map(film => film.id),
        privateTextSent: [originalNote, returnNote, item.prediction].some(text => JSON.stringify(report).includes(text)) })) };
  };
  await expect.poll(async () => (await receipt())?.reports.length, { timeout: 30_000 }).toBe(2);
  const saved = (await receipt())!;
  expect(saved.review).toMatchObject({ question });
  expect(saved.firstSource).not.toBe(saved.secondSource);
  for(const mark of saved.marks) expect(mark).toMatchObject({subject:saved.review.playerId,source:expect.stringMatching(/^field:/),minute:expect.any(Number)});
  expect(saved.marks[0]!.source).not.toBe(saved.marks[1]!.source);
  expect(saved.legacyClips).toBe(false);
  expect(saved.reports.map(report => report.revision)).toEqual([1, 2]);
  expect(saved.reports[0]).toMatchObject({ recommendation: "pass", privateTextSent: false });
  expect(saved.reports[1]).toMatchObject({ caseId: saved.reports[0].caseId, privateTextSent: false });
  expect(saved.reports[1].briefId).toBeUndefined();
  expect(saved.reports[1].markIds).toEqual(expect.arrayContaining([saved.review.markId, saved.marks[1]!.id]));
  expect(saved.reports[1].films ?? []).toEqual([]);
  await retain(testInfo, "irwell-two-visit-filed.json", JSON.stringify(saved, null, 2), "application/json");
  await page.reload();
  await page.getByRole("button", { name: "Continue Career", exact: true }).click({ timeout: 90_000 });
  await dismissCareerMomentOverlays(page);
  await page.locator('[data-tutorial-id="nav-reportHistory"]').click();
  await openDossier(page, name);
  await expect(page.getByTestId("witnessed-frame").filter({ hasText: originalNote })).toBeVisible();
  await expect(page.getByTestId("witnessed-frame").filter({ hasText: returnNote })).toBeVisible();
  expect(await receipt()).toEqual(saved);
  await retain(testInfo, "reopened-dossier.png", await page.screenshot(), "image/png");
  await retain(testInfo, "irwell-two-visit-receipt.json", JSON.stringify(saved, null, 2), "application/json");
});
