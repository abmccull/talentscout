import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { SteamCloudSlotMeta } from "@/lib/steam/steamContract";
import type { CareerDismissal } from "@/engine/career/careerAttempt";

function storage() {
  const files = new Map<string, string>();
  return {
    files,
    isEnabledForAccount: vi.fn(() => true),
    isEnabledForApp: vi.fn(() => true),
    readFile: vi.fn((name: string) => files.get(name)!),
    writeFile: vi.fn((name: string, data: string) => { files.set(name, data); return true; }),
    deleteFile: vi.fn((name: string) => files.delete(name)),
    listFiles: vi.fn(() => [...files].map(([name, data]) => ({ name, size: BigInt(Buffer.byteLength(data)) }))),
  };
}
type Cloud = ReturnType<typeof storage>;
const driver = createRequire(import.meta.url)(resolve("electron/steam-cloud.js")) as {
  commitSlot(cloud: Cloud, slot: number, bytes: Buffer | null, encoding?: string, expected?: string): void;
  listMetadata(cloud: Cloud): SteamCloudSlotMeta[];
  readSlot(cloud: Cloud, slot: number, reserve?: (size: number) => void, expected?: string): Buffer | null;
  writeCareerDismissal(cloud: Cloud, receipt: CareerDismissal): CareerDismissal;
  readCareerDismissal(cloud: Cloud, attemptId: string): CareerDismissal | null;
  INDEX_FILE: string;
  STEAM_USER_QUOTA_BYTES: number;
};

function record(slot: number, savedAt: number, marker = "first") {
  return { schemaVersion: 5, slot, name: "Career", scoutName: "Marta Sørensen", season: 1, week: 1,
    specialization: "youth", reputation: 8, savedAt, state: { marker } };
}
function write(cloud: Cloud, slot: number, savedAt: number, marker?: string, expected?: string) {
  const data = Buffer.from(JSON.stringify(record(slot, savedAt, marker)));
  driver.commitSlot(cloud, slot, gzipSync(data), "gzip", expected);
}
function rejectIndexFinalization(cloud: Cloud) {
  cloud.writeFile.mockImplementation((name, data) => {
    if (name === driver.INDEX_FILE && !JSON.parse(data).pending) return false;
    cloud.files.set(name, data);
    return true;
  });
}
function resume(cloud: Cloud) {
  cloud.writeFile.mockImplementation((name, data) => { cloud.files.set(name, data); return true; });
}

describe("Steam Cloud v5 wire and bounded metadata journal", () => {
  it("keeps verified Ironman dismissals independent of individual save slots", () => {
    const cloud = storage();
    const receipt: CareerDismissal = {
      attemptId: "career_0123456789abcdef0123456789abcdef", reason: "ironman-fired",
      scoutName: "A Scout", clubName: "Riverside", season: 2, week: 46,
    };
    write(cloud, 1, 10);
    expect(driver.readCareerDismissal(cloud, receipt.attemptId)).toBeNull();
    expect(driver.writeCareerDismissal(cloud, receipt)).toEqual(receipt);
    expect(driver.writeCareerDismissal(cloud, { ...receipt, week: 45 })).toEqual(receipt);
    driver.commitSlot(cloud, 1, null);
    expect(driver.readCareerDismissal(cloud, receipt.attemptId)).toEqual(receipt);
    cloud.readFile.mockImplementationOnce(() => { throw new Error("Cloud read interrupted."); });
    expect(() => driver.readCareerDismissal(cloud, receipt.attemptId)).toThrow("Cloud read interrupted.");
    cloud.isEnabledForAccount.mockReturnValueOnce(false);
    expect(driver.readCareerDismissal(cloud, receipt.attemptId)).toBeNull();
    expect(driver.readCareerDismissal(cloud, "legacy_0123456789abcdef")).toBeNull();
    expect(() => driver.readCareerDismissal(cloud, "../../other")).toThrow(/attempt identity/);
  });
  it("keeps the in-progress index under 4 KiB with six maximally escaped labels", () => {
    const cloud = storage();
    const sizes: number[] = [];
    cloud.writeFile.mockImplementation((file, raw) => {
      if (file === driver.INDEX_FILE) sizes.push(Buffer.byteLength(raw));
      cloud.files.set(file, raw);
      return true;
    });
    for (const slot of [0, 1, 2, 3, 4, 5, 0]) {
      const data = { ...record(slot, 1700000000000 + sizes.length), name: '"'.repeat(150), scoutName: "\\".repeat(150) };
      driver.commitSlot(cloud, slot, Buffer.from(JSON.stringify(data)), "utf8");
    }
    expect(Math.max(...sizes)).toBeLessThan(4096);
    expect(driver.listMetadata(cloud)).toHaveLength(6);
  });

  it("keeps six readable previews under 4 KiB and obtains them in one read", () => {
    const cloud = storage();
    for (let slot = 0; slot <= 5; slot++) write(cloud, slot, 10 + slot);
    expect(Buffer.byteLength(cloud.files.get(driver.INDEX_FILE)!)).toBeLessThan(4096);
    cloud.readFile.mockClear();
    const rows = driver.listMetadata(cloud);
    expect(rows.map(row => row.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rows[0].scoutName).toBe("Marta Sørensen");
    expect(cloud.readFile.mock.calls).toEqual([[driver.INDEX_FILE]]);
    const wire = cloud.files.get("talentscout_2.json")!;
    expect(wire).toMatch(/^TSGZ1:/);
    expect(JSON.parse(gunzipSync(driver.readSlot(cloud, 2)!).toString())).toEqual(record(2, 12));
    driver.commitSlot(cloud, 2, null);
    expect(driver.listMetadata(cloud).map(row => row.slot)).toEqual([0, 1, 3, 4, 5]);
  });

  it("accounts for base64, metadata and every file when the per-user quota is nearly full", () => {
    const cloud = storage();
    write(cloud, 1, 10);
    const old = cloud.files.get("talentscout_1.json")!;
    const index = cloud.files.get(driver.INDEX_FILE)!;
    cloud.files.set("another-file", "a".repeat(driver.STEAM_USER_QUOTA_BYTES - Buffer.byteLength(old) - Buffer.byteLength(index)));
    cloud.writeFile.mockClear();
    expect(() => write(cloud, 2, 20)).toThrow(/12 MiB per-user quota/);
    expect(() => write(cloud, 1, 20)).toThrow(/12 MiB per-user quota/);
    expect(cloud.writeFile).not.toHaveBeenCalled();
    expect(cloud.files.get("talentscout_1.json")).toBe(old);
    expect(cloud.files.has("talentscout_2.json")).toBe(false);
    driver.commitSlot(cloud, 1, null);
    expect(driver.listMetadata(cloud)).toEqual([]);
  });

  it.each(["isEnabledForAccount", "isEnabledForApp"] as const)("surfaces disabled %s before storage I/O", flag => {
    const cloud = storage();
    cloud[flag].mockReturnValue(false);
    expect(() => write(cloud, 1, 10)).toThrow(/disabled/);
    expect(() => driver.listMetadata(cloud)).toThrow(/disabled/);
    expect(() => driver.readSlot(cloud, 1)).toThrow(/disabled/);
    expect(() => driver.commitSlot(cloud, 1, null)).toThrow(/disabled/);
    expect(cloud.listFiles).not.toHaveBeenCalled();
  });

  it("distinguishes interrupted same-length writes by digest, including a third-device edit", () => {
    const cloud = storage();
    write(cloud, 1, 100);
    const older = cloud.files.get("talentscout_1.json")!;
    // Equal-length base64 bodies are common when only the savedAt field changes.
    const equalSizeAt = (start: number) => {
      for (let at = start; at < start + 100; at++) {
        const bytes = gzipSync(JSON.stringify(record(1, at)), { level: 6 });
        if ("TSGZ1:".length + bytes.toString("base64").length === older.length) return at;
      }
      throw Error("Fixture lacks a same-sized generation");
    };
    const savedAt = equalSizeAt(101);
    rejectIndexFinalization(cloud);
    expect(() => write(cloud, 1, savedAt)).toThrow(/finalization/);
    const newer = cloud.files.get("talentscout_1.json")!;
    expect(newer.length).toBe(older.length);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(savedAt);
    cloud.files.set("talentscout_1.json", older);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(100);
    const third = equalSizeAt(savedAt + 1);
    const foreign = "TSGZ1:" + gzipSync(JSON.stringify(record(1, third)), { level: 6 }).toString("base64");
    cloud.files.set("talentscout_1.json", foreign);
    expect(driver.listMetadata(cloud)[0]).toMatchObject({ savedAt: third, requiresReview: true });
    expect(() => write(cloud, 1, savedAt)).toThrow(/another device/);
    expect(cloud.files.get("talentscout_1.json")).toBe(foreign);
    cloud.files.set("talentscout_1.json", newer);
    resume(cloud);
    write(cloud, 1, savedAt);
    expect(JSON.parse(cloud.files.get(driver.INDEX_FILE)!)).not.toHaveProperty("pending");
  });

  it("preserves the last good revision on a refused slot write or refused delete", () => {
    const cloud = storage();
    write(cloud, 0, 20);
    const older = cloud.files.get("talentscout_0.json");
    cloud.writeFile.mockImplementation((name, data) => {
      if (name === "talentscout_0.json") return false;
      cloud.files.set(name, data);
      return true;
    });
    expect(() => write(cloud, 0, 21)).toThrow(/refused/);
    expect(cloud.files.get("talentscout_0.json")).toBe(older);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(20);
    resume(cloud);
    cloud.deleteFile.mockImplementationOnce(() => false);
    expect(() => driver.commitSlot(cloud, 0, null)).toThrow(/refused/);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(20);
    expect(cloud.files.get("talentscout_0.json")).toBe(older);
    driver.commitSlot(cloud, 0, null);
    expect(driver.listMetadata(cloud)).toEqual([]);
  });

  it("keeps a third-device revision that arrives between the slot write and index finalization", () => {
    const cloud = storage();
    write(cloud, 1, 100);
    const foreign = "TSGZ1:" + gzipSync(JSON.stringify(record(1, 102))).toString("base64");
    cloud.writeFile.mockImplementation((name, data) => {
      cloud.files.set(name, name === "talentscout_1.json" ? foreign : data);
      return true;
    });
    expect(() => write(cloud, 1, 101)).toThrow(/Another device/);
    expect(cloud.files.get("talentscout_1.json")).toBe(foreign);
    const third = driver.listMetadata(cloud)[0];
    expect(third).toMatchObject({ savedAt: 102, requiresReview: true });
    expect(JSON.parse(cloud.files.get(driver.INDEX_FILE)!)).toHaveProperty("pending");
    resume(cloud);
    expect(() => write(cloud, 1, 105)).toThrow(/another device/);
    write(cloud, 2, 106);
    expect(driver.listMetadata(cloud)[0]).toMatchObject({ savedAt: 102, requiresReview: true });
    write(cloud, 1, 101, undefined, third.digest);
    expect(driver.listMetadata(cloud)[0].requiresReview).toBeUndefined();
  });

  it("replaces a newer branch only when the player reviewed its exact digest", () => {
    const cloud = storage();
    write(cloud, 1, 50);
    const first = driver.listMetadata(cloud)[0].digest;
    write(cloud, 1, 60);
    const second = driver.listMetadata(cloud)[0].digest;
    expect(() => driver.readSlot(cloud, 1, undefined, first)).toThrow(/changed after/);
    expect(driver.readSlot(cloud, 1, undefined, second)).toBeInstanceOf(Buffer);
    expect(() => write(cloud, 1, 40)).toThrow(/newer/);
    expect(() => write(cloud, 1, 40, "selected", first)).toThrow(/changed after/);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(60);
    write(cloud, 1, 40, "selected", second);
    write(cloud, 1, 40, "selected", second);
    expect(driver.listMetadata(cloud)[0].savedAt).toBe(40);
  });
});
