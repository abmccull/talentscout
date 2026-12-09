import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import golden from "../fixtures/saves/v5-save-record.json";
import { CURRENT_SAVE_SCHEMA_VERSION, createSaveEnvelope, serializeSaveEnvelope } from "@/lib/saveEnvelope";
import { gzipBytes } from "@/lib/saveCompression";
import {
  db, deleteSave, listSaveArchives, loadGameWithRecovery, migrateSaveRecord, saveGameWithResult,
  setPersistenceFaultInjectorForTests,
} from "@/lib/db";
import { type StoredSaveRecord } from "@/lib/localSaveCodec";
import { buildFieldVisit, revealFieldVisit } from "@/engine/fieldwork/account";
import { createTournamentGroundAssignment, resolveGroundBooking } from "@/engine/world/observationGrounds";
import type { ObservationSession } from "@/engine/observation/types";

const slot = 2;
async function installV5() {
  await deleteSave(slot);
  const state = {
    ...golden.state,
    activeFixtureWatch: { fixtureId: "legacy", currentPhase: 2,
      focusSelections: [{ playerId: "home-seven", lens: "technical", phases: [0, 2] }] },
    reflectionJournal: {
      account: { playerIds: ["home-seven"], eyeTestMarks: [1, 2, 3].map((version) => ({
        id: "source-" + version, phaseIndex: 2, frameIndex: 2, playerId: "home-seven",
        factId: "observed-" + version, atSeconds: version === 1 ? 4 : 3.55,
        note: "I could not see the receiving foot.",
      })) },
    },
  };
  const { state: _state, ...meta } = golden;
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  const row: StoredSaveRecord = { ...meta, slot, fieldworkSlot: slot, storageRevision: 3, logicalBytes: bytes.length, compressedState: await gzipBytes(bytes) };
  await db.saves.put(row);
  return { state, row };
}

afterEach(() => setPersistenceFaultInjectorForTests(null));

describe("fieldwork envelope upgrades", () => {
  it("resumes a switched tournament visit and rejects overlapping or mismatched physical sources", async () => {
    const state = migrateSaveRecord(golden).state;
    const date = {seed:state.seed, season:state.currentSeason, week:state.currentWeek, day:2, country:"england", setting:"tournament" as const};
    const host = createTournamentGroundAssignment(date);
    const grounds = host.groupPitchIds.map(pitchId => resolveGroundBooking({...date, groundId:host.groundId, pitchId, stage:"group"}));
    const pitches = grounds.map((ground, index) => {
      const sourceId = ["ground", state.seed, ground.pitchId, date.season, date.week, date.day, "regional cup"].join(":");
      const account = buildFieldVisit({sourceId, ground, periods:[13, 32],
        roster:[{id:"guest-" + index, name:"Guest " + index, position:"CM"}]});
      const revealed = revealFieldVisit({fieldAccount:account,state:"active",currentPhaseIndex:index} as ObservationSession);
      return {id:ground.pitchId, ground, account:revealed.fieldAccount!};
    });
    const [first, second] = pitches;
    const session = { id:"group-visit", mode:"fullObservation", activityType:"youthTournament", state:"active",
      currentPhaseIndex:1, observationGround:second.ground, fieldAccount:second.account, fieldPitches:[first],
      nextFieldPitchId:first.id, startedAtSeason:date.season, startedAtWeek:date.week, watchedDayIndex:date.day,
      watchSourceId:first.account.sourceId } as ObservationSession;
    const persist = (changes:Partial<ObservationSession>) => saveGameWithResult(slot, golden.name, {
      ...state, activeObservationSession:{...session,...changes},
    });
    await deleteSave(slot);
    await persist({});
    const restored = (await loadGameWithRecovery(slot))?.state.activeObservationSession;
    expect(restored).toMatchObject({observationGround:second.ground, fieldAccount:second.account, fieldPitches:[first], nextFieldPitchId:first.id});
    const overlap = revealFieldVisit({ ...session, fieldAccount:first.account });
    await expect(persist({fieldPitches:[{...first,account:overlap.fieldAccount!}]})).rejects.toThrow(/overlapping tournament attendance/);
    await expect(persist({fieldPitches:[{...first,id:second.id}]})).rejects.toThrow(/booked tournament pitch/);
    await expect(persist({fieldPitches:[{...first,id:second.id,ground:second.ground}]})).rejects.toThrow(/booked tournament pitch/);
    await expect(persist({fieldPitches:[{...first,account:{...first.account,sourceId:second.account.sourceId,witnessed:[]}}]})).rejects.toThrow(/tournament match source/);
    await expect(persist({fieldPitches:[{...first,account:{...first.account,sourceId:first.account.sourceId + "-different",witnessed:[]}}]})).rejects.toThrow(/tournament match source/);
    await expect(persist({nextFieldPitchId:"unbooked pitch"})).rejects.toThrow(/next tournament pitch/);
    expect((await loadGameWithRecovery(slot))?.state.activeObservationSession).toEqual(restored);
  });
  it("opens v5 read-only, verifies before promotion, retains the bytes across future autosaves and preserves old marks on export", async () => {
    const { state, row } = await installV5();
    const read = await loadGameWithRecovery(slot);
    expect(read?.state.activeFixtureWatch).toEqual(state.activeFixtureWatch);
    expect(read?.state.reflectionJournal).toEqual(state.reflectionJournal);
    expect(read?.record.schemaVersion).toBe(6);
    expect(await db.saves.get(slot)).toEqual(row);
    expect(await listSaveArchives(slot)).toHaveLength(0);
    const first = await saveGameWithResult(slot, golden.name, read!.state);
    expect(first).toMatchObject({ wrote: true, record: { schemaVersion: 6, storageRevision: 4 } });
    const second = await saveGameWithResult(slot, golden.name, read!.state);
    expect(second.wrote).toBe(false);
    const archive = (await listSaveArchives(slot))[0];
    expect((await db.saveArchives.get(archive.id))?.record).toEqual(row);
    for (let week = 8; week < 14; week++) await saveGameWithResult(slot, golden.name, { ...read!.state, currentWeek: week });
    expect((await db.saveArchives.get(archive.id))?.record).toEqual(row);
    const portable = serializeSaveEnvelope(createSaveEnvelope(read!.state, read!.record.savedAt));
    expect(JSON.parse(portable).schemaVersion).toBe(6);
    expect(JSON.parse(portable).state.reflectionJournal).toEqual(state.reflectionJournal);
    expect((await loadGameWithRecovery(slot))?.state.activeFixtureWatch).toEqual(state.activeFixtureWatch);
  });

  it("rejects an older binary's native put without letting it change the newer head", async () => {
    const { state } = await installV5();
    await saveGameWithResult(slot, golden.name, state);
    const head = (await db.saves.get(slot))!;
    const { fieldworkSlot: _key, ...v5Writer } = head;
    const tx = db.backendDB().transaction("saves", "readwrite");
    expect(() => tx.objectStore("saves").put({ ...v5Writer, schemaVersion: 5 })).toThrow(expect.objectContaining({ name: "DataError" }));
    expect(await db.saves.get(slot)).toEqual(head);
  });

  it("keeps the source and revision intact after a failure between backup and head promotion", async () => {
    const { row } = await installV5();
    const read = (await loadGameWithRecovery(slot))!;
    setPersistenceFaultInjectorForTests(stage => { if (stage === "after-archive-before-head") throw new Error("interrupt upgrade"); });
    await expect(saveGameWithResult(slot, golden.name, read.state)).rejects.toThrow("interrupt upgrade");
    expect(await db.saves.get(slot)).toEqual(row);
    expect(await listSaveArchives(slot)).toHaveLength(0);
  });

  it("preserves newer saves during read and autosave, including unknown fieldwork content inside a supported envelope", async () => {
    const { row } = await installV5();
    await db.saves.update(slot, { schemaVersion: CURRENT_SAVE_SCHEMA_VERSION + 1 });
    const own = migrateSaveRecord(golden);
    await expect(loadGameWithRecovery(slot)).rejects.toMatchObject({ code: "FUTURE_VERSION" });
    await expect(saveGameWithResult(slot, golden.name, own.state)).rejects.toMatchObject({ code: "FUTURE_VERSION" });
    expect((await db.saves.get(slot))?.compressedState).toEqual(row.compressedState);
    const bytes = new TextEncoder().encode(JSON.stringify({ ...golden.state, fieldworkExposureHistory: { version: 2, visits: [] } }));
    const nested = { ...row, schemaVersion: 6, logicalBytes: bytes.length, compressedState: await gzipBytes(bytes) };
    await db.saves.put(nested);
    await expect(saveGameWithResult(slot, golden.name, own.state)).rejects.toMatchObject({ code: "FUTURE_VERSION" });
    expect(await db.saves.get(slot)).toEqual(nested);
  });

  it("accepts a witnessed shirt and its source-bound identification but rejects privately indexed unwitnessed shirts", () => {
    const fact = { sourceId: "pitch-one", phaseIndex: 1, minute: 27, factId: "f-27", text: "Home 8 delays the break.",
      subject: { alias: 8, label: "Home 8" } };
    const journal = {
      fieldAccounts: [fact], fieldIdentityIndex: { "pitch-one#8": "person" },
      eyeTestMarks: [{ id: "note", phaseIndex: 1, playerId: "shirt:8", factId: "f-27", contextual: true }],
      fieldIdentifications: [{ sourceId: "pitch-one", alias: 8, markId: "note", source: "sheet", sourceName: "Matchday sheet",
        date: { week: 8, season: 2 }, confirmed: { playerId: "person", name: "Alex Wood" } }],
      fieldworkRoster: ["person"],
    };
    const record = (entry: unknown) => migrateSaveRecord({ ...golden, schemaVersion: 6, state: { ...golden.state, reflectionJournal: { account: entry } } });
    expect(record(journal).state.reflectionJournal.account.fieldworkRoster).toEqual(["person"]);
    expect(() => record({ ...journal, fieldIdentityIndex: { ...journal.fieldIdentityIndex, "pitch-two#8": "secret" } })).toThrow(/field notebook/);
    expect(() => record({ ...journal, fieldIdentifications: [{ ...journal.fieldIdentifications[0], sourceId: "pitch-two" }] })).toThrow(/field notebook/);
    expect(() => record({ ...journal, fieldworkRoster: ["secret"] })).toThrow(/field notebook/);
  });
});
