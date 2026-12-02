import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import type { Activity, ClientFieldwork, FinancialRecord, GameState, Observation, WeekSchedule } from "../../src/engine/core/types";
import { isCommissionVisitSource } from "../../src/engine/finance/clientCoverage";
import type { useGameStore } from "../../src/stores/gameStore";
import { dismissCareerMomentOverlays, expect, GamePage, test } from "../fixtures";
import { bookSchool, startAtDesk } from "../helpers/agencyCareer";
import { readNativeSave } from "../helpers/native-save";
import { reviewFromFirstLandmark } from "../helpers/eyeTestWatch";

const seed = "agency-generalist-week";
const days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
type StoreWindow = Window & { __GAME_STORE__: typeof useGameStore };
test.beforeEach(({ page }) => { page.setDefaultTimeout(15_000); });

async function capture(info: TestInfo, filename: string, data: string | Buffer) {
  const bytes = typeof data === "string" ? Buffer.from(data) : data;
  await info.attach(filename, { body: bytes, contentType: filename.endsWith(".png") ? "image/png" : "application/json" });
  const folder = process.env.AGENCY_EVIDENCE_DIR;
  if (folder) {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, filename), bytes);
  }
}

async function financialSave(page: Page) {
  const save = await readNativeSave(page, 0, ["finances"]);
  return save?.state.finances as FinancialRecord | undefined;
}

async function savedSchedule(page: Page) {
  const row = await readNativeSave(page, 0, ["schedule"]);
  return row?.state.schedule as WeekSchedule | undefined;
}

const panel = (page: Page) => page.getByRole("region", { name: "Client fieldwork", exact: true });

async function signVisibleClientMoment(movie: Page, name: string, info: TestInfo) {
  const pitch = movie.getByTestId("observation-pitch");
  const form = pitch.getByRole("form", { name: "Record your observation" });
  const inspected: string[] = [];
  for (let passage = 0; passage < 4; passage++) {
    await pitch.getByRole("button", { name: "Track " + name + ",", exact: false }).click();
    await reviewFromFirstLandmark(movie);
    const next = pitch.getByRole("button", { name: "Next passage landmark" });
    while (await next.isEnabled()) {
      await next.click();
      await pitch.getByRole("button", { name: "Interpret this frame" }).click();
      await form.getByText("Recorded account", { exact: true }).click();
      const account = await form.locator("details p").first().innerText();
      inspected.push(account);
      const reading = /the ball reaches|carries the ball with short touches|takes the first touch|plays the ball|drives the ball|strikes the ball|meets the ball|controls the ball/i.test(account) ? "technicalExecution"
        : /within closing distance|turns with the ball between the two closing shirts/i.test(account) ? "pressureResponse"
        : /turns their head (away|from)/i.test(account) ? "preReceiveDecision"
        : /moves off the ball|tracks the inside runner|accelerates diagonally|sprints back|steps diagonally out|holds position in the outside passing lane|runs back on the ball side|curves toward|checks the forward run|steps across toward|presses toward|steps forward toward|backs up between/i.test(account) ? "offBallMovement" : undefined;
      if (reading) {
        await form.getByLabel("What might it show?").selectOption(reading);
        await form.getByLabel("Initial impression").selectOption("needs_more_data");
        await form.getByLabel("Notebook annotation").fill(account);
        await form.getByRole("button", { name: "Save mark" }).click();
        await expect(pitch.getByRole("status")).toContainText("Mark saved for " + name);
        await capture(info, "personally-inspected-football.json", JSON.stringify({ name, passage: passage + 1, inspected, signed: { account, reading } }, null, 2));
        return;
      }
      await form.getByRole("button", { name: "Cancel", exact: true }).click();
    }
    const footer = movie.getByTestId("mobile-observation-controls");
    const nextPhase = footer.getByRole("button", { name: "Next phase", exact: true });
    if (!await nextPhase.isVisible()) break;
    await nextPhase.click();
    const halftime = movie.getByRole("button", { name: /^Try to prove yourself wrong/ });
    if (await halftime.isVisible()) await halftime.click();
  }
  throw new Error("No identifiable action for this client in the inspected passages: " + inspected.join(" / "));
}

async function openActiveCommission(game: GamePage) {
  await game.navigateTo("dashboard");
  await game.page.getByRole("button", { name: "Review commissioned work", exact: true }).click();
  await expect(panel(game.page)).toBeVisible();
}

/** Earn the evidence and discover which real single-player client questions fit this book. */
async function earnCareerCommission(game: GamePage, needsVisit = false) {
  const page = game.page;
  await startAtDesk(game, seed, true);
  for (let week = 0; week < 7; week++) {
    await bookSchool(game);
    await game.advanceCanonicalWeek();
    await game.navigateTo("dashboard");
    await page.getByRole("button", { name: "Open prospect book", exact: true }).click();
    await expect(page.getByRole("table", { name: "Scouted prospects" }).getByRole("checkbox").first()).toBeVisible();
    const archive = await readNativeSave(page, 0, ["observations", "scout"]);
    const retained = new Set(Object.values(archive!.state.observations as Record<string, Observation>)
      .filter(o => o.scoutId === archive!.state.scout.id && o.context === "schoolMatch" && o.attributeReadings.length > 0)
      .map(o => o.playerId));
    await game.navigateTo("dashboard");
    const terms = page.getByRole("button", { name: "See commission terms", exact: true });
    if (!(await terms.isVisible())) continue;
    await terms.click();
    const form = panel(page);
    const menu = form.getByRole("combobox", { name: "Client brief" });
    await expect(menu).toBeVisible();
    const offers = await menu.locator("option").evaluateAll(items =>
      items.filter(item => !/compare two prospects/i.test(item.textContent ?? "")).map(item => (item as HTMLOptionElement).value));
    for (const offerId of offers) {
      await menu.selectOption(offerId);
      const question = needsVisit ? /fresh visit/i : /offer a trial/i;
      if (!(await form.getByRole("heading", { name: question }).isVisible())) continue;
      const take = form.getByRole("button", { name: "Take commission", exact: true });
      if (!(await take.isVisible()) || !(await take.isEnabled())) continue;
      const roster = form.getByRole("combobox", { name: "Prospect from your book" });
      const candidates = await roster.locator("option").evaluateAll(items => items.map(item => (item as HTMLOptionElement).value));
      const subject = candidates.find(id => retained.has(id));
      if (!subject) continue;
      await roster.selectOption(subject);
      const name = (await roster.locator("option:checked").innerText()).split(" · ")[0];
      await take.click();
      await expect(form.getByRole("form", { name: "Advice for the client" })).toBeVisible();
      await expect.poll(async () => (await financialSave(page))?.clientFieldwork?.find(job => job.id === offerId)?.playerId).toBe(subject);
      const finances = (await financialSave(page))!;
      return { job: finances.clientFieldwork!.find(job => job.id === offerId)!, name, balance: finances.balance };
    }
  }
  throw new Error("The scout booked seven local school matches without finding a matching " + (needsVisit ? "dated visit" : "trial readiness") + " commission for someone they had observed.");
}

async function checkCompactAndDesktop(page: Page, info: TestInfo, name: string) {
  for (const [label, width, height] of [["desktop",1280,800],["compact",390,844]] as const) {
    await page.setViewportSize({ width, height });
    const form = panel(page).getByRole("form", { name: "Advice for the client" });
    await form.getByRole("group", { name: "Recommendation" }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    const audit = await new AxeBuilder({ page }).include('section[aria-label="Client fieldwork"]').analyze();
    expect(audit.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
    await capture(info, name + "-" + label + ".png", await page.screenshot());
    await form.getByRole("button", { name: /^Send advice to / }).evaluate(button => button.scrollIntoView({ block: "center" }));
    await capture(info, "client-signoff-" + label + ".png", await page.screenshot());
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function sendAdvice(page: Page, job: ClientFieldwork, decision: "pass" | "watchAgain" | "insufficient", balance: number) {
  const form = panel(page).getByRole("form", { name: "Advice for the client" });
  const choices = { pass: "Pass on this prospect", watchAgain: "Watch again", insufficient: "Insufficient evidence" };
  await form.getByRole("radio", { name: choices[decision], exact: true }).check();
  const receipt = form.getByRole("button", { name: decision === "insufficient" ? "Return without a finding" : /^Send advice to / });
  if (decision !== "insufficient") {
    await expect(receipt).toBeDisabled();
    await form.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox").first().check();
  }
  await expect(receipt).toBeEnabled();
  await receipt.click();
  await expect(form).toHaveCount(0);
  await expect.poll(async () => (await financialSave(page))?.clientFieldwork?.find(item => item.id === job.id)?.advice?.decision).toBe(decision);
  const state = (await financialSave(page))!;
  const closed = state.clientFieldwork!.find(item => item.id === job.id)!;
  const paid = decision !== "insufficient";
  expect(closed.advice!.feePaid).toBe(paid ? job.fee : 0);
  expect(state.balance).toBe(balance + closed.advice!.feePaid);
  const clientPayments = state.transactions.filter(t => t.referenceId === "fieldwork:" + job.id && t.amount > 0);
  expect(clientPayments).toHaveLength(paid ? 1 : 0);
  expect(closed.advice!.citations.length > 0).toBe(paid);
  if (paid) expect(closed.advice!.citations[0].playerId).toBe(job.playerId);
  return { client: closed.clubId, player: closed.playerId, question: closed.question, advice: closed.advice, clientPayments, balance: state.balance };
}

test("the first desk career earns a client and can give paid negative or cautious advice, or explicitly return the same question unpaid", async ({ browser, gamePage, page }, info) => {
  test.setTimeout(270_000);
  const { job, balance } = await earnCareerCommission(gamePage);
  const unsent = panel(page).getByRole("form", { name: "Advice for the client" });
  await unsent.getByRole("radio", { name: "Pass on this prospect", exact: true }).check();
  await unsent.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox").first().check();
  await checkCompactAndDesktop(page, info, "client-question");
  const unsigned = (await financialSave(page))!;
  expect(unsigned.balance).toBe(balance);
  expect(unsigned.clientFieldwork!.find(item => item.id === job.id)?.advice).toBeUndefined();
  const checkpoint = await page.context().storageState({ indexedDB: true });
  const outcomes = [];
  for (const decision of ["pass", "watchAgain", "insufficient"] as const) {
    const branch = await browser.newContext({ baseURL: new URL(page.url()).origin, storageState: checkpoint });
    branch.setDefaultTimeout(15_000);
    try {
      const fork = await branch.newPage();
      await fork.goto("/play");
      await fork.getByRole("button", { name: "Continue Career", exact: true }).click();
      await dismissCareerMomentOverlays(fork);
      await openActiveCommission(new GamePage(fork));
      const result = await sendAdvice(fork, job, decision, balance);
      await fork.reload();
      await fork.getByRole("button", { name: "Continue Career", exact: true }).click();
      await expect.poll(async () => (await financialSave(fork))?.balance).toBe(result.balance);
      const saved = (await financialSave(fork))!;
      expect(saved.clientFieldwork!.find(item => item.id === job.id)?.advice).toEqual(result.advice);
      expect(saved.transactions.filter(t => t.referenceId === "fieldwork:" + job.id && t.amount > 0)).toEqual(result.clientPayments);
      outcomes.push(result);
    } finally {
      await branch.close();
    }
  }
  expect(outcomes.map(result => result.advice!.nextStep)).toEqual(["seekAlternative", "anotherWatch", "closedWithoutOpinion"]);
  await capture(info, "same-client-decisions.json", JSON.stringify({ seed, openingBalance: balance, jobId: job.id, outcomes }, null, 2));
  gamePage.expectNoConsoleErrors();
});

/** Pick competing work from the actual Planner on the invited day. */
async function bookCompetingVisit(game: GamePage, day: number): Promise<Activity> {
  await game.navigateTo("calendar");
  const page = game.page;
  const existing = (await savedSchedule(page))?.activities[day];
  if (existing) return existing;
  const activities = page.getByRole("button", { name: /^Choose Day for / });
  const offered = await activities.allTextContents();
  for (let index = 0; index < offered.length; index++) {
    await activities.nth(index).click();
    const slot = page.locator('button[data-planner-day-button][data-day-index="' + day + '"]');
    if (!(await slot.isEnabled())) continue;
    await slot.click();
    await expect.poll(async () => Boolean((await savedSchedule(page))?.activities[day])).toBe(true);
    return (await savedSchedule(page))!.activities[day]!;
  }
  throw new Error("No available competing work can be booked on " + days[day] + " for this client invitation.");
}

test("a solo calendar conflict costs the scout a visit and a local employee can cover it without displacing the owner's booking", async ({ browser, gamePage, page }, info) => {
  test.setTimeout(270_000);
  const { job, name } = await earnCareerCommission(gamePage, true);
  expect(job.question?.kind).toBe("secondWatch");
  expect(job.visit).toBeTruthy();
  const visit = job.visit!;
  const conflict = await bookCompetingVisit(gamePage, visit.day);
  await openActiveCommission(gamePage);
  const coverage = panel(page).getByRole("region", { name: "Commission visit" });
  await expect(coverage).toContainText(visit.ground.groundName);
  const personal = coverage.getByRole("button", { name: "Cover the visit personally" });
  await expect(personal).toBeDisabled();
  await expect(coverage.getByRole("button", { name: /^Assign / })).toHaveCount(0);
  const unanswered = panel(page).getByRole("form", { name: "Advice for the client" });
  await unanswered.getByRole("radio", { name: "Watch again", exact: true }).check();
  const priorRead = unanswered.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox").first();
  if (await priorRead.isVisible()) await priorRead.check();
  await expect(unanswered.getByRole("button", { name: /^Send advice to / })).toBeDisabled();
  await coverage.scrollIntoViewIfNeeded();
  await capture(info, "solo-booking-conflict.png", await page.screenshot());
  const checkpoint = { baseURL: new URL(page.url()).origin, storageState: await page.context().storageState({ indexedDB: true }) };
  const fork = await browser.newContext(checkpoint);
  fork.setDefaultTimeout(15_000);
  try {
    const agency = await fork.newPage();
    await agency.goto("/play");
    await agency.getByRole("button", { name: "Continue Career", exact: true }).click();
    const staffed = new GamePage(agency);
    await dismissCareerMomentOverlays(agency);
    await openActiveCommission(staffed);
    // Prepared advanced-career branch. Keep the actual prospect, invitation, date,
    // notes, active client and competing booking. Supply only the tier and one employee.
    await agency.evaluate(country => {
      const api = (window as unknown as StoreWindow).__GAME_STORE__;
      const state = api.getState().gameState!;
      api.setState({ gameState: { ...state, scout: { ...state.scout, independentTier: 3 },
        finances: { ...state.finances!, independentTier: 3, employees: [...state.finances!.employees, {
          id: "browser-local-scout", name: "Sam Avery", role: "scout", quality: 75, salary: 250,
          paySatisfaction: 80, morale: 80, fatigue: 0, hiredWeek: 1, hiredSeason: 1, experience: 5,
          regionSpecialization: country, regionFocusWeeks: 0, weeklyLog: [],
        }] } } });
    }, visit.ground.country);
    const agencyCoverage = panel(agency).getByRole("region", { name: "Commission visit" });
    await expect(agencyCoverage.getByRole("button", { name: "Cover the visit personally" })).toBeDisabled();
    await agencyCoverage.getByRole("button", { name: /^Assign Sam Avery/ }).click();
    await expect.poll(async () => (await financialSave(agency))?.clientFieldwork?.find(item => item.id === job.id)?.visit?.employeeId).toBe("browser-local-scout");
    expect((await savedSchedule(agency))!.activities[visit.day]).toEqual(conflict);
    await agency.setViewportSize({ width: 390, height: 844 });
    await agencyCoverage.scrollIntoViewIfNeeded();
    await capture(info, "staff-covers-clash-compact.png", await agency.screenshot());
    await agency.setViewportSize({ width: 1280, height: 800 });
    await staffed.navigateTo("calendar");
    await staffed.advanceCanonicalWeek();
    await expect.poll(async () => (await financialSave(agency))?.clientFieldwork?.find(item => item.id === job.id)?.visit?.status).toBe("attended");
    const settled = (await financialSave(agency))?.clientFieldwork?.find(item => item.id === job.id);
    expect(settled?.visit).toMatchObject({ status: "attended", employeeId: "browser-local-scout", sourceId: visit.sourceId });
    expect(settled?.staffNote?.employeeName).toBe("Sam Avery");
    expect(settled?.advice).toBeUndefined();
    await openActiveCommission(staffed);
    const form = panel(agency).getByRole("form", { name: "Advice for the client" });
    await form.getByRole("radio", { name: "Watch again", exact: true }).check();
    await form.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox", { name: /Sam Avery/ }).check();
    await form.getByRole("button", { name: /^Send advice to / }).click();
    await expect.poll(async () => (await financialSave(agency))?.clientFieldwork?.find(item => item.id === job.id)?.advice?.sourceIds).toEqual([visit.sourceId]);
    await gamePage.navigateTo("calendar");
    await gamePage.advanceCanonicalWeek();
    await expect.poll(async () => (await financialSave(page))?.clientFieldwork?.find(item => item.id === job.id)?.visit?.status).toBe("missed");
    const missed = (await financialSave(page))?.clientFieldwork?.find(item => item.id === job.id);
    expect(missed?.visit).toMatchObject({ status: "missed", sourceId: visit.sourceId });
    expect(missed?.staffNote).toBeUndefined();
    expect(missed?.advice).toBeUndefined();
    const signed = (await financialSave(agency))?.clientFieldwork?.find(item => item.id === job.id);
    const ownContext = await browser.newContext(checkpoint);
    try {
      const own = await ownContext.newPage();
      own.setDefaultTimeout(15_000);
      await own.goto("/play");
      await own.getByRole("button", { name: "Continue Career", exact: true }).click();
      const owner = new GamePage(own);
      await dismissCareerMomentOverlays(own);
      await owner.navigateTo("calendar");
      await own.getByRole("button", { name: new RegExp("^Remove .+ from " + days[visit.day], "i") }).click();
      await openActiveCommission(owner);
      await panel(own).getByRole("button", { name: "Cover the visit personally", exact: true }).click();
      await expect.poll(async () => (await savedSchedule(own))?.activities[visit.day]?.commissionVisitId, { timeout: 20_000 }).toBe(job.id);
      const bookedOwner = { ...checkpoint, storageState: await ownContext.storageState({ indexedDB: true }) };
      const personalOutcomes: Partial<Record<"bookmark" | "signed", ClientFieldwork>> = {};
      for (const reading of ["bookmark", "signed"] as const) {
        const attended = await browser.newContext(bookedOwner);
        try {
          const viewer = await attended.newPage();
          viewer.setDefaultTimeout(15_000);
          await viewer.goto("/play");
          await viewer.getByRole("button", { name: "Continue Career", exact: true }).click();
          const attendingScout = new GamePage(viewer);
          await dismissCareerMomentOverlays(viewer);
          await attendingScout.navigateTo("calendar");
          await viewer.bringToFront();
          await attendingScout.advanceCanonicalWeek({ launchLiveSession: true, async watchSession(movie) {
            await movie.locator('[data-tutorial-id="observation-begin-session"]').click();
            const pitch = movie.getByTestId("observation-pitch");
            await pitch.getByRole("button", { name: "Track " + name + ",", exact: false }).click();
            await pitch.getByRole("button", { name: "Mark this frame", exact: true }).click();
            await expect(pitch.getByRole("status")).toContainText("Mark saved for " + name);
            const finish = movie.getByRole("button", { name: "Finish this visit", exact: true });
            await expect(finish).toBeVisible({ timeout: 25_000 });
            // A live bookmark preserves the frame. A paid assessment needs a reading
            // the named player's visible action can actually support.
            if (reading === "signed") {
              await signVisibleClientMoment(movie, name, info);
              await capture(info, "personally-witnessed-client-visit.png", await movie.screenshot());
            }
            await finish.click();
          } });
          await expect.poll(async () => (await financialSave(viewer))?.clientFieldwork?.find(item => item.id === job.id)?.visit?.status).toBe("attended");
          const saved = (await readNativeSave(viewer, 0, ["observations", "reflectionJournal", "finances", "scout", "currentWeek", "currentSeason"]))!.state as GameState;
          const witness = Object.values(saved.observations).filter(o => o.playerId === job.playerId && o.week === visit.week && o.season === visit.season && o.context === "followUpSession");
          const markIds = new Set(witness.flatMap(o => o.eyeTestMarkIds ?? []));
          const marks = Object.values(saved.reflectionJournal ?? {}).flatMap(r => r.eyeTestMarks ?? []).filter(m => markIds.has(m.id));
          await capture(info, "personal-visit-" + reading + "-evidence.json", JSON.stringify({ target: job.playerId, scout: saved.scout.id, visit,
            observations: witness.map(o => ({ id: o.id, playerId: o.playerId, scoutId: o.scoutId, context: o.context, week: o.week, season: o.season,
              watchSourceId: o.watchSourceId, activityInstanceId: o.activityInstanceId, firsthandSkills: o.firsthandSkills, markIds: o.eyeTestMarkIds,
              sourceMatchesAppointment: isCommissionVisitSource(saved, job, o.id) })),
            marks: marks.map(m => ({ id: m.id, playerId: m.playerId, description: m.description, atSeconds: m.atSeconds, interpretation: m.interpretation, supported: m.supported })) }, null, 2));
          await openActiveCommission(attendingScout);
          const answer = panel(viewer).getByRole("form", { name: "Advice for the client" });
          await answer.getByRole("radio", { name: "Pass on this prospect", exact: true }).check();
          if (reading === "bookmark") {
            await expect(answer.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox")).toHaveCount(0);
            await expect(answer.getByRole("button", { name: /^Send advice to / })).toBeDisabled();
            await answer.scrollIntoViewIfNeeded();
            await capture(info, "client-visit-bookmark-only.png", await viewer.screenshot());
            await answer.getByRole("radio", { name: "Insufficient evidence", exact: true }).check();
            await answer.getByRole("button", { name: "Return without a finding", exact: true }).click();
            await expect.poll(async () => (await financialSave(viewer))?.clientFieldwork?.find(item => item.id === job.id)?.advice?.decision).toBe("insufficient");
            personalOutcomes.bookmark = (await financialSave(viewer))!.clientFieldwork!.find(item => item.id === job.id)!;
            expect(personalOutcomes.bookmark.advice).toMatchObject({ feePaid: 0, citations: [] });
            attendingScout.expectNoConsoleErrors();
            continue;
          }
          const source = answer.getByRole("group", { name: "Evidence for the client" }).getByRole("checkbox", { name: new RegExp("S" + visit.season + " W" + visit.week + "\\b") }).first();
          await source.check();
          await answer.getByRole("button", { name: /^Send advice to / }).click();
          await expect.poll(async () => (await financialSave(viewer))?.clientFieldwork?.find(item => item.id === job.id)?.advice?.decision).toBe("pass");
          const ownReport = (await financialSave(viewer))!.clientFieldwork!.find(item => item.id === job.id)!;
          const journal = await readNativeSave(viewer, 0, ["observations"]);
          const sourceRead = ownReport.advice!.observationIds.map(id => journal!.state.observations[id] as Observation);
          expect(sourceRead.some(observation => observation.playerId === job.playerId && observation.watchSourceId === visit.sourceId
            && (observation.eyeTestMarkIds?.length ?? 0) > 0 && (observation.firsthandSkills?.length ?? 0) > 0)).toBe(true);
          personalOutcomes.signed = ownReport;
          attendingScout.expectNoConsoleErrors();
        } finally {
          await attended.close();
        }
      }
      await capture(info, "same-invitation-staff-and-solo.json", JSON.stringify({ advancedFixture: "Added independent tier 3 and local scout Sam Avery to the same real calendar booking.", conflict, solo: missed, staffed: signed, personallyRebooked: personalOutcomes.signed, personalBookmarkOnly: personalOutcomes.bookmark }, null, 2));
    } finally {
      await ownContext.close();
    }
  } finally {
    await fork.close();
  }
  gamePage.expectNoConsoleErrors();
});

test("continue to next decision stops at the opted-in visit, resumes after reload and settles a routine week", async ({ gamePage, page }, info) => {
  test.setTimeout(120_000);
  await startAtDesk(gamePage, seed);
  await bookSchool(gamePage);
  const watch = page.getByRole("checkbox", { name: "Stop for this visit", exact: true }).first();
  await watch.check();
  const advance = page.getByRole("button", { name: "Continue to next decision", exact: true });
  await advance.click();
  const decision = page.getByRole("region", { name: "Decision to make", exact: true });
  await expect(decision.getByRole("button", { name: "Attend this visit" })).toBeVisible();
  await expect.poll(async () => (await savedSchedule(page))?.decisionProgress?.pauseId).toMatch(/^watch:/);
  const pause = (await savedSchedule(page))!.decisionProgress!;
  await page.setViewportSize({ width: 390, height: 844 });
  await decision.scrollIntoViewIfNeeded();
  await capture(info, "week-decision-compact.png", await page.screenshot());
  await page.reload();
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await dismissCareerMomentOverlays(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  if (!(await advance.isVisible())) await gamePage.navigateTo("calendar");
  await advance.click();
  await expect(decision.getByRole("button", { name: "Use standing instructions" })).toBeVisible();
  expect((await savedSchedule(page))?.decisionProgress?.pauseId).toBe(pause.pauseId);
  await decision.getByRole("button", { name: "Use standing instructions" }).click();
  await expect(decision).toBeHidden();
  await advance.click();
  await expect.poll(async () => (await savedSchedule(page))?.week, { timeout: 25_000 }).toBe(2);
  await gamePage.dismissBlockingDialogs();
  await dismissCareerMomentOverlays(page);
  if (!(await advance.isVisible())) await gamePage.navigateTo("calendar");
  await advance.click();
  await expect.poll(async () => (await savedSchedule(page))?.week, { timeout: 25_000 }).toBe(3);
  const after = await readNativeSave(page, 0, ["schedule", "currentWeek", "fieldVisitRosters", "reflectionJournal"]);
  expect(Object.values(after!.state.fieldVisitRosters)).toHaveLength(1);
  expect(Object.values(after!.state.reflectionJournal).flatMap((entry: any) => entry.eyeTestMarks ?? [])).toHaveLength(0);
  await capture(info, "decision-pause-and-routine-week.json", JSON.stringify({ stopped: pause, reachedWeek: after!.state.currentWeek, teamSheets: Object.values(after!.state.fieldVisitRosters).length }, null, 2));
  gamePage.expectNoConsoleErrors();
});

test("four matched school bookings compare routine navigation with daily play on the same new-career save", async ({ browser, page, gamePage }, info) => {
  test.setTimeout(220_000);
  await startAtDesk(gamePage, seed);
  await expect.poll(async () => (await savedSchedule(page))?.week).toBe(1);
  const opening = await page.context().storageState({ indexedDB: true });
  const paths = [];
  for (const policy of ["daily", "nextDecision"] as const) {
    const branch = await browser.newContext({ baseURL: new URL(page.url()).origin, storageState: opening });
    branch.setDefaultTimeout(15_000);
    try {
      const p = await branch.newPage();
      await p.goto("/play");
      await p.getByRole("button", { name: "Continue Career", exact: true }).click();
      const game = new GamePage(p);
      await dismissCareerMomentOverlays(p);
      const weeks = [];
      const controls = await p.evaluateHandle(() => {
        const labels: string[] = [];
        document.addEventListener("click", event => {
          const button = (event.target as Element | null)?.closest("button");
          if (button) labels.push(button.getAttribute("aria-label") ?? button.innerText);
        }, true);
        return labels;
      });
      for (let week = 1; week <= 4; week++) {
        await bookSchool(game);
        const initial = await controls.evaluate(events => events.length);
        const started = Date.now();
        const pausedFor: string[] = [];
        if (policy === "daily") await game.advanceCanonicalWeek();
        else {
          const decision = p.getByRole("region", { name: "Decision to make", exact: true });
          for (let turn = 0; turn < 8 && await game.getCurrentWeek() === week; turn++) {
            await p.getByRole("button", { name: "Continue to next decision", exact: true }).click();
            await expect.poll(async () => (await game.getCurrentWeek()) !== week || await decision.isVisible(), { timeout: 25_000 }).toBe(true);
            if (await game.getCurrentWeek() !== week) break;
            pausedFor.push(await decision.getByRole("heading").innerText());
            await decision.getByRole("button", { name: "Leave for this week", exact: true }).click();
          }
          expect(await game.getCurrentWeek()).toBe(week + 1);
          await game.dismissBlockingDialogs();
        }
        const elapsedMs = Date.now() - started;
        const activations = await controls.evaluate((events, i) => events.slice(i), initial);
        await expect.poll(async () => (await savedSchedule(p))?.week).toBe(week + 1);
        await dismissCareerMomentOverlays(p);
        const row = await readNativeSave(p, 0, ["fieldVisitRosters", "finances", "currentWeek"]);
        const sheets = Object.values(row!.state.fieldVisitRosters) as { playerIds: string[]; id: string }[];
        expect(sheets).toHaveLength(week);
        weeks.push({ week, activations, elapsedMs, pausedFor, knownFromSheets: new Set(sheets.flatMap(sheet => sheet.playerIds)).size,
          bookedSheetIds: sheets.map(sheet => sheet.id), cash: row!.state.finances.balance });
      }
      game.expectNoConsoleErrors();
      paths.push({ policy, weeks });
      await controls.dispose();
    } finally {
      await branch.close();
    }
  }
  expect(paths[1].weeks.map(w => w.bookedSheetIds)).toEqual(paths[0].weeks.map(w => w.bookedSheetIds));
  const totals = paths.map(p => ({ policy: p.policy, activations: p.weeks.reduce((n,w) => n+w.activations.length,0),
    elapsedMs: p.weeks.reduce((n,w) => n+w.elapsedMs,0) }));
  expect(totals[1].activations).toBeLessThan(totals[0].activations);
  await capture(info, "matched-four-week-pacing.json", JSON.stringify({ seed, method: "Real UI button activations after booking through weekly settlement and acknowledgement. Times are scripted; the normal route selects daily focus and the accelerated route applies standing instructions.", paths, totals }, null, 2));
});
