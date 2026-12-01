import { expect, test as base, _electron, type Page, type TestInfo } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { GameState } from "../../src/engine/core/types";
import { finishFilmWatch, fileFilmReflection } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";
import { dismissCareerMomentOverlays } from "../fixtures";

const originalNote = "He looked back before receiving. How much time did the marker give him?";
const question = "Watch the same player against a different press.";
const returnNote = "A second defender got close. I want another angle before crediting the touch.";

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

async function markReception(page: Page, name: string, secondVisit: boolean) {
  const pitch = page.getByTestId("observation-pitch");
  await pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").filter({ hasText: name }).click();
  await pitch.getByRole("slider", { name: "Passage frame" }).press("Home");
  const landmark = pitch.getByRole("button", { name: "Next passage landmark" });
  await landmark.click();
  await landmark.click();
  await pitch.getByRole("button", { name: "Interpret this frame" }).click();
  const form = page.getByRole("form", { name: "Record your observation" });
  await form.getByLabel("What might it show?").selectOption(secondVisit ? "noConclusion" : "pressureResponse");
  await form.getByLabel("Initial impression").selectOption(secondVisit ? "needs_more_data" : "interesting");
  await form.getByLabel("Confidence").selectOption(secondVisit ? "tentative" : "working");
  await form.getByLabel("Notebook annotation").fill(secondVisit ? returnNote : originalNote);
  await form.getByLabel("What would you test next?").fill(secondVisit ? "Watch another first touch." : question);
  await form.getByRole("button", { name: "Save mark" }).click();
  await expect(pitch.getByRole("status")).toContainText("Mark saved");
}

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

test("the Irwell scout can pass, spend a day on a second opponent, and preserve both reports on reload", async ({ page }, testInfo) => {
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
  await seed.fill("irwell-fixture-605");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const pitch = page.getByTestId("observation-pitch");
  await expect(pitch.getByRole("heading", { name: "Wharf Bank" })).toBeVisible();
  const openingReceiver = async () => {
    const saved = await readNativeSave(page, 0, ["activeObservationSession"]);
    const session = saved?.state.activeObservationSession as GameState["activeObservationSession"];
    const clip = session?.recordedFilm?.[0];
    return clip?.actors.find(actor => actor.id === clip.pressureReception?.receiverId && !actor.contextual)?.name;
  };
  await expect.poll(openingReceiver, { timeout: 25_000 }).toBeTruthy();
  const name = (await openingReceiver())!;
  const enabled = await pitch.locator("[data-clip-id]").first().getAttribute("data-clip-id");
  if (executable || process.env.IRWELL_REQUIRE_V3 === "1") expect(enabled).toContain("/film/3/");
  test.skip(!enabled?.includes("/film/3/"), "The return journey qualifies independently recorded v3 receptions.");
  await markReception(page, name, false);
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await fileAssessment(page, false);
  await openDossier(page, name);

  const entry = page.getByTestId("witnessed-frame").filter({ hasText: originalNote });
  await expect(entry).toContainText(question);
  await expect(entry).toContainText("working confidence");
  await expect(entry).toContainText("Another use of that day");
  await retain(testInfo, "competing-planner-opportunity.png", await entry.screenshot(), "image/png");
  await entry.getByText("Choose match or viewing angle", { exact: true }).click();
  await entry.getByRole("combobox", { name: "On the next watch" }).selectOption("open");
  await entry.getByRole("combobox", { name: "Return match" }).selectOption("smallSided");
  await entry.getByRole("button", { name: "Plan this test" }).click();
  const day = page.locator('[data-planner-day-button][data-day-index="0"]');
  await expect(day).toHaveAccessibleName(/^Place .+ on Mon/);
  await day.click();
  await page.getByRole("button", { name: "Plan my open days", exact: true }).click();
  await page.getByRole("button", { name: "Advance Week", exact: true }).click();
  const advance = page.getByRole("button", { name: "Advance", exact: true });
  if (await advance.isVisible()) await advance.click();
  const confirmation = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirmation.isVisible()) await confirmation.getByRole("button", { name: "Advance week", exact: true }).click();
  await page.getByRole("button", { name: "Launch Live Session" }).click();
  const brief = page.getByRole("region", { name: "Your planned test" });
  await expect(brief).toContainText(originalNote);
  await expect(brief).toContainText(question);
  await expect(brief).toContainText("one planner day");
  await retain(testInfo, "return-brief.png", await brief.screenshot(), "image/png");
  await page.getByRole("button", { name: "Begin Observation" }).click();
  await expect(pitch.getByRole("heading", { name: "Wharf Bank" })).toBeVisible();
  await markReception(page, name, true);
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
    const firstFilm = original?.eyeTestClips?.find(clip => clip.actors.some(actor => actor.id === review.playerId));
    const nextFilm = returned?.eyeTestClips?.find(clip => clip.actors.some(actor => actor.id === review.playerId));
    const reports = Object.values(stored.state.reports as GameState["reports"]).filter(report => report.playerId === review.playerId)
      .sort((a, b) => (a.revision ?? 1) - (b.revision ?? 1));
    const opening = firstFilm && firstFilm.v !== 1 ? firstFilm : undefined;
    const returning = nextFilm && nextFilm.v !== 1 ? nextFilm : undefined;
    return { review, firstSource: original?.watchSourceId, secondSource: returned?.watchSourceId,
      originalFilm: firstFilm?.id, returnFilm: nextFilm?.id, versions: [firstFilm?.v, nextFilm?.v],
      grounds: [opening?.ground.pitchId, returning?.ground.pitchId],
      subjects: [opening?.pressureReception?.receiverId, returning?.pressureReception?.receiverId],
      opponents: [opening?.pressureReception?.markerId, returning?.pressureReception?.markerId],
      reports: reports.map(report => ({ id: report.id, caseId: report.caseId, revision: report.revision,
        recommendation: report.recommendedAction, briefId: report.briefId,
        markIds: report.evidenceAssessment?.witnessedMarks?.map(mark => mark.id),
        films: report.evidenceAssessment?.filedFilm?.map(film => film.id),
        privateTextSent: JSON.stringify(report).includes(originalNote) || JSON.stringify(report).includes(returnNote) })) };
  };
  await expect.poll(async () => (await receipt())?.reports.length, { timeout: 30_000 }).toBe(2);
  const saved = (await receipt())!;
  expect(saved.versions).toEqual([3, 3]);
  expect(saved.review).toMatchObject({ outcome: "withheld", originalConfidence: "working", question });
  expect(saved.firstSource).not.toBe(saved.secondSource);
  expect(saved.subjects).toEqual([saved.review.playerId, saved.review.playerId]);
  expect(saved.opponents.every(Boolean)).toBe(true);
  expect(saved.opponents[0]).not.toBe(saved.opponents[1]);
  expect(saved.grounds[1]).toBe(saved.grounds[0]);
  expect(saved.reports.map(report => report.revision)).toEqual([1, 2]);
  expect(saved.reports[0]).toMatchObject({ recommendation: "pass", privateTextSent: false });
  expect(saved.reports[1]).toMatchObject({ caseId: saved.reports[0].caseId, privateTextSent: false });
  expect(saved.reports[1].briefId).toBeUndefined();
  expect(saved.reports[1].markIds).toEqual(expect.arrayContaining([saved.review.markId, ...saved.review.markIds]));
  expect(saved.reports[1].films).toEqual(expect.arrayContaining([saved.originalFilm, saved.returnFilm]));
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
