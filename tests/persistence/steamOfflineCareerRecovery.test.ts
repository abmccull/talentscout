import "fake-indexeddb/auto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { db, deleteSave, getSaveSyncTask, loadGame, migrateSaveState } from "@/lib/db";
import { createSaveProvider } from "@/lib/saveProvider";
import type { SteamCloudSlotMeta } from "@/lib/steam/steamContract";
import { createPlacementOffer, advisePlacement } from "@/engine/youth/placementOffers";
import { generatePlayer } from "@/engine/players/generation";
import { createRNG } from "@/engine/rng";
import { getPracticeProspects, planCasePractice, resolveCasePractice } from "@/engine/scout/developmentPractice";
import { settleAlumniDebuts } from "@/engine/scout/placementLearning";
import { recordJudgmentPractice } from "@/engine/scout/development";
import { useGameStore } from "@/stores/gameStore";
import type { AlumniRecord, GameState, PlacementReport } from "@/engine/core/types";

const runtime = vi.hoisted(() => ({ online: true, account: "account-A", onRead: undefined as (() => Promise<void>) | undefined }));
vi.mock("@/lib/steam/steamInterface", () => ({
  isSteamRuntimeConfigured: () => true,
  getSteam: () => ({
    isAvailable: () => runtime.online,
    getCloudAccount: async () => runtime.account,
    listCloudSaveMetadata: async () => driver.listRevisions(cloud),
    getCloudSave: async (slot: number, digest?: string) => {
      const bytes = driver.readRevision(cloud, slot, undefined, digest);
      await runtime.onRead?.();
      return bytes && gunzipSync(bytes).toString();
    },
    setCloudSave: async (slot: number, data: string, guard: string) =>
      driver.commitRevision(cloud, slot, Buffer.from(data), "utf8", guard),
    deleteCloudSave: async (slot: number, guard: string, time: number) =>
      driver.commitRevision(cloud, slot, null, "utf8", guard, time),
  }),
}));

function account() {
  const files = new Map<string, string>();
  return { files, listFiles: () => [...files].map(([name,data]) => ({ name, size: BigInt(Buffer.byteLength(data)) })),
    readFile: (name: string) => files.get(name), writeFile: (name: string, value: string) => { files.set(name,value); return true; },
    deleteFile: (name: string) => files.delete(name) };
}
const cloud = account();
const driver = createRequire(import.meta.url)(resolve("electron/steam-cloud.js")) as {
  commitRevision(account: typeof cloud, slot: number, bytes: Buffer | null, encoding: string, guard: string, time?: number): string;
  readRevision(account: typeof cloud, slot: number, reserve?: undefined, digest?: string): Buffer | null;
  listRevisions(account: typeof cloud): SteamCloudSlotMeta[];
};
const fixture = JSON.parse(readFileSync(resolve("tests/fixtures/saves/v5-save-record.json"), "utf8"));
const stateAt = (week: number) => migrateSaveState({ ...fixture.state, currentWeek: week });
function otherDevice(slot: number, base: string, store = cloud) {
  const branch = JSON.parse(gunzipSync(driver.readRevision(store, slot, undefined, base)!).toString());
  branch.week = 9;
  branch.state.currentWeek = 9;
  branch.savedAt += 100;
  return driver.commitRevision(store, slot, Buffer.from(JSON.stringify(branch)), "utf8", base);
}
describe.sequential("player recovery after Steam reconnects", () => {
  it.each(["cancelled", "accepted"] as const)("preserves the correct cloud parent after a %s career load", async (outcome) => {
    const slot = 4;
    const slotName = "slot_4";
    const provider = createSaveProvider();
    cloud.files.clear();
    try {
      await provider.saveState(slotName, stateAt(8), "Other computer", { waitForCloud: true });
      const head = driver.listRevisions(cloud).find(row => row.slot === slot)!.digest;
      await deleteSave(slot);
      const store = useGameStore.getState;
      await store().loadGame(stateAt(2));
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      let started!: () => void;
      const read = new Promise<void>(done => { started = done; });
      runtime.onRead = () => { started(); return gate; };
      const loading = store().loadFromSlot(slot);
      await read;
      if (outcome === "cancelled") await store().loadGame(stateAt(3));
      release();
      await loading;
      runtime.onRead = undefined;
      expect(store().gameState?.currentWeek).toBe(outcome === "accepted" ? 8 : 3);
      expect((await db.steamSyncBases.get(slot))?.digest).toBe(outcome === "accepted" ? head : undefined);

      await provider.saveState(slotName, { ...store().gameState!, currentWeek: 10 }, "Next save", { awaitCloudBestEffort: true });
      const remote = driver.listRevisions(cloud).find(row => row.slot === slot)!;
      if (outcome === "accepted") {
        expect(remote.week).toBe(10);
        expect(await getSaveSyncTask("steam", slot)).toBeNull();
      } else {
        expect(remote.digest).toBe(head);
        expect((await provider.checkConflict(slotName))?.cloud.digest).toBe(head);
      }
    } finally {
      runtime.onRead = undefined;
      await deleteSave(slot);
      cloud.files.clear();
    }
  });

  it("ignores delayed read acknowledgements after an account change, a newer acknowledged head or queued work", async () => {
    const provider = createSaveProvider();
    const slot = 4;
    const slotName = "slot_4";
    cloud.files.clear();
    try {
      await provider.saveState(slotName, stateAt(2), "Other computer", { waitForCloud: true });
      const first = driver.listRevisions(cloud).find(row => row.slot === slot)!.digest!;
      await deleteSave(slot);
      const stale = (await provider.load(slotName, { deferSteamAcknowledgement: true }))!;
      runtime.account = "account-B";
      await stale.acknowledgeSteamLoad!();
      expect(await db.steamSyncBases.get(slot)).toBeUndefined();
      runtime.account = "account-A";
      const second = otherDevice(slot, first);
      await provider.loadFromSource(slotName, "steam");
      await stale.acknowledgeSteamLoad!();
      expect((await db.steamSyncBases.get(slot))?.digest).toBe(second);
      await deleteSave(slot);
      const pending = (await provider.load(slotName, { deferSteamAcknowledgement: true }))!;
      runtime.online = false;
      await provider.saveState(slotName, stateAt(12), "Offline", { awaitCloudBestEffort: true });
      runtime.online = true;
      await pending.acknowledgeSteamLoad!();
      expect(await db.steamSyncBases.get(slot)).toBeUndefined();
      expect((await getSaveSyncTask("steam", slot))?.expectedSteamDigest).toBeUndefined();
    } finally {
      runtime.online = true;
      runtime.account = "account-A";
      await deleteSave(slot);
      cloud.files.clear();
    }
  });

  it("preserves the marked frame, family advice and consumed practice across both save backends", async () => {
    const store = useGameStore.getState;
    const provider = createSaveProvider();
    const slot = 5;
    try {
      await store().startNewGame({ scoutFirstName: "Jo", scoutLastName: "Vale", scoutAge: 26,
        specialization: "youth", difficulty: "normal", selectedCountries: ["england"], startingCountry: "england",
        worldSeed: "cloud-notebook", openingMode: "tutorial", guideFirstHour: true, nationality: "English",
        skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
      store().beginSession();
      const playerId = store().gameState!.openingCase!.playerId;
      // An official public sheet or an anonymous shirt can both be a legitimate notebook mark.
      for (;;) {
        const live = store().activeSession!;
        const fact = live.fieldAccount!.witnessed.find(w => w.phaseIndex === live.currentPhaseIndex)?.facts.find(f => f.subject);
        if (fact) { expect(store().fileFieldFact(fact.factId)).toBe(true); break; }
        expect(live.currentPhaseIndex).toBeLessThan(live.phases.length - 1);
        store().advanceSessionPhase();
      }
      const session = store().activeSession!;
      const mark = session.eyeTestMarks![0];
      const state = store().gameState!;
      const youth = Object.values(state.unsignedYouth).find(y => y.player.id === playerId)!;
      const club = Object.values(state.clubs)[0];
      const work = { sessionId: session.id, season: state.currentSeason, week: state.currentWeek, playerId,
        skill: "tacticalUnderstanding" as const, independentTest: false, description: mark.description };
      const report: PlacementReport = { id: "placement-cloud", targetClubId: club.id, unsignedYouthId: youth.id,
        scoutId: state.scout.id, week: state.currentWeek, season: state.currentSeason, qualityScore: 64,
        conviction: "recommend", clubResponse: "pending", proposalMandate: { path: "independent" } };
      report.offer = createPlacementOffer(state, report, youth, club, 46, 150);
      const advised = advisePlacement({ ...state, scout: recordJudgmentPractice(state.scout, work),
        placementReports: { [report.id]: report } }, youth.id, { kind: "recommend", offerId: report.id });
      await provider.saveState("slot_5", advised, "Scout notebook", { waitForCloud: true });
      const local = await loadGame(slot);
      await deleteSave(slot);
      const remote = (await createSaveProvider().loadFromSource("slot_5", "steam"))?.state;
      for (const restored of [local, remote]) {
        expect(restored?.activeObservationSession?.eyeTestMarks).toEqual([mark]);
        expect(restored?.activeObservationSession?.fieldAccount).toEqual(JSON.parse(JSON.stringify(session.fieldAccount)));
        expect(restored?.placementReports[report.id].offer).toEqual(advised.placementReports[report.id].offer);
        expect(restored?.scout.development).toEqual(advised.scout.development);
        expect(recordJudgmentPractice(restored!.scout, work)).toBe(restored!.scout);
      }
    } finally {
      await deleteSave(slot);
      useGameStore.setState({ gameState: null, activeSession: null });
      cloud.files.clear();
    }
  }, 30000);
  it.each(["old v5", "earned lessons"] as const)("restores %s scout development through both providers", async (scenario) => {
    const slot = 5;
    const provider = createSaveProvider();
    const seed = stateAt(7);
    const prospect = generatePlayer(createRNG("keeper-practice"), {
      position: "GK", ageRange: [18, 18], abilityRange: [75, 75], nationality: "English", clubId: "town",
    });
    const playerId = prospect.id;
    const scoutId = seed.scout.id;
    const record: AlumniRecord = { id: "alumnus", caseId: "case", placementReportId: "pitch", originatingReportId: "report",
      playerId, placedClubId: "town", currentClubId: "town", placedWeek: 2, placedSeason: 1,
      seasonStats: [], milestones: [], careerUpdates: [], careerSnapshots: [], currentStatus: "academy", becameContact: false };
    let state: GameState = { ...seed, players: { [playerId]: prospect }, alumniRecords: [record],
      reports: { report: { id: "report", playerId, scoutId, caseId: "case", submittedSeason: 1, submittedWeek: 1,
        conviction: "recommend", attributeAssessments: [], strengths: [], weaknesses: [], estimatedValue: 1000,
        qualityScore: 60, summary: "A route to senior competitive minutes." } },
      placementReports: { pitch: { id: "pitch", caseId: "case", reportId: "report", scoutId, unsignedYouthId: "youth",
        targetClubId: "town", season: 1, week: 1, conviction: "recommend", qualityScore: 60, clubResponse: "accepted" } },
      observations: { tape: { id: "tape", playerId, scoutId, season: 1, week: 1, context: "liveMatch",
        matchId: "fixture", attributeReadings: [], flaggedMoments: [], notes: [], focusLens: "tactical" } },
    };
    if (scenario === "earned lessons") {
      state.scout = { ...state.scout, development: { focus: "tacticalUnderstanding", lessons: [] } };
      state.reports.report = { ...state.reports.report, seniorMinutesForecast: "debut", forecastWatchSourceIds: ["fixture:A", "fixture:B"] };
      const study = planCasePractice(state, { type: "study", slots: 1, targetId: playerId, description: "Review the keeper's positioning." });
      expect(study.scoutPractice?.observationId).toBe("tape");
      const schedule = { ...state.schedule, activities: [...state.schedule.activities] };
      schedule.activities[1] = study;
      state = resolveCasePractice({ ...state, schedule });
      const settled = settleAlumniDebuts(state.scout, state, [{ ...record, milestones: [{ type: "firstTeamDebut", sourceId: "senior-debut-fixture",
        week: state.currentWeek, season: state.currentSeason, description: "Senior debut", notified: true }] }]);
      state = { ...state, scout: settled.scout, alumniRecords: settled.records };
      expect(state.scout.development?.lessons.map(lesson => lesson.source)).toEqual(["outcome", "study"]);
      expect(state.alumniRecords[0].learningCredits).toEqual({ debut: true, forecast: true });
    }
    try {
      await provider.saveState("slot_5", state, scenario, { waitForCloud: true });
      const local = await loadGame(slot);
      await deleteSave(slot);
      const remote = (await createSaveProvider().loadFromSource("slot_5", "steam"))?.state;
      for (const restored of [local, remote]) {
        expect(restored).toBeDefined();
        const loaded = restored!;
        expect(loaded.scout.development).toEqual(state.scout.development);
        expect(loaded.scout.skillXp).toEqual(state.scout.skillXp);
        expect(loaded.alumniRecords[0].learningCredits).toEqual(state.alumniRecords[0].learningCredits);
        expect(loaded.reports.report.forecastWatchSourceIds).toEqual(state.reports.report.forecastWatchSourceIds);
        if (scenario === "earned lessons") {
          expect(loaded.observations.tape.studiedForDevelopment).toBe(true);
          expect(resolveCasePractice(loaded)).toBe(loaded);
          expect(settleAlumniDebuts(loaded.scout, loaded, loaded.alumniRecords).scout).toBe(loaded.scout);
        } else {
          expect(loaded.scout.development).toBeUndefined();
          expect(loaded.observations.tape.studiedForDevelopment).toBeUndefined();
        }
        expect(getPracticeProspects(loaded)).toEqual([]);
      }
    } finally { await deleteSave(slot); cloud.files.clear(); }
  });

  it.each([
    ["delete", "steam", 1], ["delete", "local", 2], ["upload", "steam", 3], ["upload", "local", 4],
  ] as const)("preserves both versions through %s and choosing %s", async (operation, choice, slot) => {
    const slotName = `slot_${slot}`;
    const provider = createSaveProvider();
    try {
      await provider.saveState(slotName, stateAt(2), "Shared", { waitForCloud: true });
      const base = driver.listRevisions(cloud).find(row => row.slot === slot)!.digest;
      runtime.online = false;
      if (operation === "delete") await provider.delete(slotName);
      else await provider.saveState(slotName, stateAt(3), "Local", { awaitCloudBestEffort: true });
      otherDevice(slot, base);
      runtime.online = true;
      const restarted = createSaveProvider();
      await restarted.retryPendingSync();
      const conflict = (await restarted.checkConflict(slotName))!;
      expect(conflict.cloud.preview).toContain("9");
      expect(await getSaveSyncTask("steam",slot)).toMatchObject({ status: "failed", expectedSteamDigest: base });
      if (operation === "delete") await restarted.resolveBranchChoice(slotName, choice, conflict);
      else await restarted.resolveConflict(slotName, choice, conflict);
      const expectedWeek = choice === "steam" ? 9 : operation === "delete" ? undefined : 3;
      expect((await loadGame(slot))?.currentWeek).toBe(expectedWeek);
      const remote = driver.listRevisions(cloud).find(row => row.slot === slot)!;
      expect(remote.deleted ? undefined : remote.week).toBe(expectedWeek);
      if (operation === "upload" || choice === "local") {
        const losingWeek = choice === "steam" ? 3 : 9;
        expect(await restarted.listRecoveryCopies(slotName)).toEqual(expect.arrayContaining([expect.objectContaining({ week: losingWeek })]));
      }
      expect(await restarted.checkConflict(slotName)).toBeNull();
      expect(await getSaveSyncTask("steam",slot)).toBeNull();
    } finally { runtime.online = true; await deleteSave(slot); }
  });
  it("offers two remote branches even when this installation has no local slot", async () => {
    const slot = 1;
    const slotName = "slot_1";
    cloud.files.clear();
    const original = createSaveProvider();
    try {
      await original.saveState(slotName, stateAt(2), "Shared", { waitForCloud: true });
      const common = driver.listRevisions(cloud)[0].digest;
      const second = account();
      for (const [name, data] of cloud.files) second.files.set(name, data);
      otherDevice(slot, common, second);
      await original.saveState(slotName, stateAt(3), "Other device", { waitForCloud: true });
      for (const [name, data] of second.files) cloud.files.set(name, data);
      await deleteSave(slot);
      const fresh = createSaveProvider();
      const conflict = (await fresh.checkConflict(slotName))!;
      expect(conflict.local.steamDigest).toBeTruthy();
      expect(conflict.reviewedSteamHeads).toHaveLength(2);
      const previews = [conflict.local.preview, conflict.cloud.preview];
      expect(previews).toEqual(expect.arrayContaining([expect.stringContaining("Week 3"), expect.stringContaining("Week 9")]));
      const preferred = conflict.local.preview.includes("Week 9") ? "local" : "steam";
      await fresh.resolveBranchChoice(slotName, preferred, conflict);
      expect(driver.listRevisions(cloud)).toHaveLength(1);
      expect((await loadGame(slot))?.currentWeek).toBe(9);
      expect(await fresh.listRecoveryCopies(slotName)).toEqual(expect.arrayContaining([expect.objectContaining({ week: 3 })]));
    } finally { await deleteSave(slot); cloud.files.clear(); }
  });
  it("offers a recoverable choice if an older client physically removed the acknowledged slot", async () => {
    const provider = createSaveProvider();
    const slot = 2;
    try {
      await provider.saveState("slot_2", stateAt(2), "Shared", { waitForCloud: true });
      runtime.online = false;
      await provider.saveState("slot_2", stateAt(4), "Device", { awaitCloudBestEffort: true });
      cloud.files.clear();
      runtime.online = true;
      const fresh = createSaveProvider();
      await fresh.retryPendingSync();
      const conflict = (await fresh.checkConflict("slot_2"))!;
      expect(conflict.cloud).toMatchObject({ digest: "empty", deleted: true });
      await fresh.resolveBranchChoice("slot_2", "local", conflict);
      expect(driver.listRevisions(cloud).find(row => row.slot === slot)?.week).toBe(4);
    } finally { runtime.online = true; await deleteSave(slot); cloud.files.clear(); }
  });

  it("asks before binding an unidentified offline career to a Steam account, even when that slot is empty", async () => {
    const provider = createSaveProvider();
    const slotName = "slot_1";
    cloud.files.clear();
    try {
      runtime.online = false;
      await provider.saveState(slotName, stateAt(5), "Offline", { awaitCloudBestEffort: true });
      runtime.online = true;
      runtime.account = "account-B";
      const fresh = createSaveProvider();
      await fresh.saveState(slotName, stateAt(6), "Offline", { awaitCloudBestEffort: true });
      await fresh.retryPendingSync();
      expect(cloud.files.size).toBe(0);
      const conflict = (await fresh.checkConflict(slotName))!;
      expect(conflict.cloud.digest).toBe("empty");
      await fresh.resolveBranchChoice(slotName, "local", conflict);
      expect(driver.listRevisions(cloud)[0].week).toBe(6);
    } finally { runtime.online = true; runtime.account = "account-A"; await deleteSave(1); cloud.files.clear(); }
  });
  it("keeps a queued change with the original Steam account across a restart", async () => {
    const slot = 5;
    const provider = createSaveProvider();
    try {
      await provider.saveState("slot_5", stateAt(2), "Shared", { waitForCloud: true });
      runtime.online = false;
      await provider.saveState("slot_5", stateAt(4), "Queued", { awaitCloudBestEffort: true });
      runtime.online = true;
      runtime.account = "account-B";
      await createSaveProvider().retryPendingSync();
      expect(driver.listRevisions(cloud).find(row => row.slot === slot)?.week).toBe(2);
      expect(await getSaveSyncTask("steam",slot)).toMatchObject({ status: "failed", steamAccount: "account-A" });
      runtime.account = "account-A";
      await createSaveProvider().retryPendingSync();
      expect(driver.listRevisions(cloud).find(row => row.slot === slot)?.week).toBe(4);
    } finally { runtime.online = true; runtime.account = "account-A"; await deleteSave(slot); }
  });
});
