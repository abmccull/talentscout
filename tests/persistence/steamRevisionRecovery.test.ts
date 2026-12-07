import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { SteamCloudSlotMeta } from "@/lib/steam/steamContract";
import { CURRENT_SAVE_SCHEMA_VERSION } from "@/lib/saveEnvelope";

function account() {
  const files = new Map<string, string>();
  return {
    files,
    listFiles: vi.fn(() => [...files].map(([name, data]) => ({ name, size: BigInt(Buffer.byteLength(data)) }))),
    writeFile: vi.fn((name: string, data: string) => { files.set(name, data); return true; }),
    readFile: vi.fn((name: string) => files.get(name)),
    deleteFile: vi.fn((name: string) => files.delete(name)),
  };
}
type Account = ReturnType<typeof account>;
const native = createRequire(import.meta.url)(resolve("electron/steam-cloud.js")) as {
  commitRevision(store: Account, slot: number, bytes: Buffer | null, encoding: string, guard: string, deletedAt?: number): string;
  listRevisions(store: Account): SteamCloudSlotMeta[];
  readRevision(store: Account, slot: number, reserve?: (bytes: number) => void, id?: string): Buffer | null;
  commitSlot(store: Account, slot: number, bytes: Buffer, encoding: string): void;
  ACCOUNT_BYTES: number; ACCOUNT_FILES: number;
};
function record(week: number, slot = 0, schemaVersion = 5) {
  return Buffer.from(JSON.stringify({ slot, savedAt: week * 100, season: 1, week, scoutName: "J. Moss",
    specialization: "youth", reputation: 10, name: "Shared career", schemaVersion, state: { currentWeek: week } }));
}
function upload(store: Account, week: number, base: string, slot = 0) {
  return native.commitRevision(store, slot, gzipSync(record(week, slot)), "gzip", base);
}
function week(store: Account, id?: string) {
  const save = native.readRevision(store, 0, undefined, id);
  return save && JSON.parse(gunzipSync(save).toString()).week;
}
describe("Steam careers changed on two devices", () => {
  it("lists a newer-build revision in its real slot and blocks its older branch", () => {
    const cloud = account();
    const ancestor = upload(cloud, 2, "empty");
    const futureId = "a".repeat(64);
    cloud.files.set(`tsv${CURRENT_SAVE_SCHEMA_VERSION + 1}_0_s_${futureId}_${ancestor}.json`, "new format");
    expect(native.listRevisions(cloud)).toMatchObject([{
      slot: 0, digest: futureId, unavailable: { reason: "future-version" },
    }]);
    expect(() => week(cloud)).toThrow(/newer version/);
    expect(() => upload(cloud, 3, ancestor)).toThrow(/newer version/);
  });

  it.each(["upload", "delete"])("rejects an ordinary %s based on a superseded generation", operation => {
    const cloud = account();
    const common = upload(cloud, 2, "empty");
    const next = upload(cloud, 9, common);
    const before = new Map(cloud.files);
    expect(() => operation === "delete" ? native.commitRevision(cloud, 0, null, "utf8", common, 1200) :
      upload(cloud, 3, common)).toThrow(/CONFLICT/);
    expect(cloud.files).toEqual(before);
    expect(week(cloud, next)).toBe(9);
  });

  it.each(["upload", "delete"])("discovers simultaneous %s without trusting either machine's metadata cache", operation => {
    const deviceA = account();
    const deviceB = account();
    const common = upload(deviceA, 2, "empty");
    for (const [name, data] of deviceA.files) deviceB.files.set(name, data);
    const first = operation === "upload" ? upload(deviceA, 3, common) :
      native.commitRevision(deviceA, 0, null, "utf8", common, 1200);
    const second = upload(deviceB, 9, common);
    // Steam delivered each device's files after both clients had quit, then lost the sidecar.
    for (const [name, data] of deviceA.files) deviceB.files.set(name, data);
    deviceB.files.delete("talentscout_revisions.json");
    const choices = native.listRevisions(deviceB);
    expect(choices.map(row => row.digest).sort()).toEqual([first, second].sort());
    expect(choices.every(row => row.requiresReview)).toBe(true);
    expect(week(deviceB, first)).toBe(operation === "upload" ? 3 : null);
    expect(week(deviceB, second)).toBe(9);
    expect(() => native.readRevision(deviceB, 0)).toThrow(/Choose/);
    const reviewed = "review:" + [first, second].sort().join(",");
    const chosen = upload(deviceB, 9, reviewed);
    expect(week(deviceB, chosen)).toBe(9);
    expect(upload(deviceB, 9, reviewed)).toBe(chosen);
    expect(native.listRevisions(deviceB)).toHaveLength(1);
  });

  it("keeps one recovery generation, reads the six-slot cache once, and rebuilds it after interrupted writes", () => {
    const cloud = account();
    for (let slot = 0; slot < 6; slot++) {
      let head = "empty";
      for (let step = 1; step <= 8; step++) head = upload(cloud, step, head, slot);
    }
    expect(cloud.files.size).toBe(13);
    cloud.readFile.mockClear();
    expect(native.listRevisions(cloud)).toHaveLength(6);
    expect(cloud.readFile.mock.calls).toEqual([["talentscout_revisions.json"]]);
    cloud.files.set("talentscout_revisions.json", "{");
    expect(native.listRevisions(cloud).map(row => row.week)).toEqual(Array(6).fill(8));
    cloud.readFile.mockClear();
    expect(native.listRevisions(cloud)).toHaveLength(6);
    expect(cloud.readFile.mock.calls).toEqual([["talentscout_revisions.json"]]);
  });

  it("writes and reads a v6 fieldwork revision over an original v5 Steam slot", () => {
    const cloud = account();
    native.commitSlot(cloud, 0, record(3), "utf8");
    const previous = native.listRevisions(cloud)[0];
    const upgraded = native.commitRevision(cloud, 0, gzipSync(record(4, 0, 6)), "gzip", previous.digest);
    const restored = native.readRevision(cloud, 0, undefined, upgraded);
    expect(JSON.parse(gunzipSync(restored!).toString())).toMatchObject({ schemaVersion: 6, week: 4 });
    expect(cloud.files.has("talentscout_0.json")).toBe(true);
    expect(() => native.commitRevision(cloud, 0, gzipSync(record(5, 0, CURRENT_SAVE_SCHEMA_VERSION + 1)), "gzip", upgraded)).toThrow();
    expect(week(cloud)).toBe(4);
  });

  it("publishes compact history as v8 and retains the v7 source after later saves", () => {
    const cloud = account();
    const source = native.commitRevision(cloud, 0, record(3, 0, 7), "utf8", "empty");
    const seasonRatings = [[1, 1, 7.1, 14, 3, 2, 0], [1, 2, 6.4, 2, 1, 0, 0, 0]];
    const loanHistory = [{ id: "loan", archivedWageContribution: [1, 500, 4, 2] }];
    const write = (at: number, parent: string) => {
      const raw = JSON.parse(record(at, 0, 7).toString());
      raw.state = { ...raw.state, players: { scoutTarget: { seasonRatings } }, loanHistory };
      return native.commitRevision(cloud, 0, gzipSync(JSON.stringify(raw)), "gzip", parent);
    };
    const first = write(4, source);
    const next = write(5, first);
    const last = write(6, next);
    expect([...cloud.files.keys()].some(name => name.startsWith(`tsv7_0_s_${source}_`))).toBe(true);
    expect(cloud.files.has(`tsv8_base_0_${source}.json`)).toBe(true);
    expect([...cloud.files.keys()].some(name => name.startsWith(`tsv8_0_s_${last}_`))).toBe(true);
    const restored = JSON.parse(gunzipSync(native.readRevision(cloud, 0, undefined, last)!).toString());
    expect(restored).toMatchObject({ schemaVersion: 8, state: { players: { scoutTarget: { seasonRatings } }, loanHistory } });
    expect(() => upload(cloud, 7, last)).toThrow(/newer save format/);
  });

  it("keeps both downgrade checkpoints and a v7 tombstone after mature Steam generations", () => {
    const cloud = account();
    const base = upload(cloud, 1, "empty");
    const write = (week: number, version: number, guard: string) => native.commitRevision(cloud, 0, record(week, 0, version), "utf8", guard);
    const six = write(2, 6, base), seven = write(3, 7, six);
    expect(() => write(4, 6, seven)).toThrow(/newer save format/);
    const next = write(4, 7, seven);
    const last = write(5, 7, next);
    const removed = native.commitRevision(cloud, 0, null, "utf8", last, 5600);
    expect(native.readRevision(cloud, 0, undefined, removed)).toBeNull();
    expect([...cloud.files.keys()].some(name => name.startsWith("tsv7_0_d_"))).toBe(true);
    for (const [version, revision] of [[5, base], [6, six]] as const) {
      expect([...cloud.files.keys()].some(name => name.startsWith(`tsv${version}_0_s_${revision}_`))).toBe(true);
    }
  });

  it("imports a fixed-name v5 career by digest and preserves it while new revisions are compacted", () => {
    const cloud = account();
    native.commitSlot(cloud, 0, record(2), "utf8");
    const legacy = native.listRevisions(cloud)[0];
    expect(week(cloud, legacy.digest)).toBe(2);
    const a = upload(cloud, 4, legacy.digest);
    const b = upload(cloud, 5, a);
    upload(cloud, 6, b);
    expect(native.listRevisions(cloud).map(row => row.week)).toEqual([6]);
    expect(cloud.files.has("talentscout_0.json")).toBe(true);
  });

  it.each(["bytes", "files"])("retains every existing career if the %s limit would be exceeded", limit => {
    const cloud = account();
    const head = upload(cloud, 9, "empty");
    const original = new Map(cloud.files);
    const actual = cloud.listFiles.getMockImplementation()!;
    cloud.listFiles.mockImplementation(() => [...actual(), ...(limit === "bytes" ?
      [{ name: "other", size: BigInt(native.ACCOUNT_BYTES - 1) }] :
      Array.from({ length: native.ACCOUNT_FILES - original.size }, (_, i) => ({ name: "other" + i, size: BigInt(1) })))]);
    expect(() => upload(cloud, 10, head)).toThrow(/capacity is full for slot 0/);
    expect(cloud.files).toEqual(original);
    expect(week(cloud, head)).toBe(9);
  });
});
