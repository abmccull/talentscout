import {
  listSaves,
  migrateSaveRecord,
  readLocalSaveCandidate,
  saveGameWithResult,
  MAX_MANUAL_SLOTS,
  type SaveRecord,
} from "@/lib/db";
import { CURRENT_SAVE_SCHEMA_VERSION, serializeSaveEnvelope } from "@/lib/saveEnvelope";
import { getTalentScoutNativePlugin, isNativeMobile } from "./nativeRuntime";

const MIRROR_DIRECTORY = "saves";

const MIRRORED_LOCAL_STORAGE_KEYS = [
  "talentscout_achievements",
  "talentscout_achievement_unlocks",
  "talentscout_haptics_enabled",
  "talentscout_audio_volumes",
  "talentscout_settings",
  "talentscout-tutorial",
  "talentscout_legacy",
] as const;

export interface MobileSaveStorageDriver {
  writeLocalFile(slotKey: string, payload: string): Promise<boolean>;
  readLocalFile(slotKey: string): Promise<string | null>;
  deleteLocalFile(slotKey: string): Promise<void>;
  writeCloudFile(slotKey: string, payload: string): Promise<boolean>;
  readCloudFile(slotKey: string): Promise<string | null>;
  deleteCloudFile(slotKey: string): Promise<void>;
  writePreference(key: string, value: string): Promise<void>;
  readPreference(key: string): Promise<string | null>;
}

function canonicalSlotKey(slot: number): string {
  return slot === 0 ? "autosave" : `slot_${slot}`;
}

function allCanonicalSlots(): number[] {
  const slots = [0];
  for (let slot = 1; slot <= MAX_MANUAL_SLOTS; slot += 1) {
    slots.push(slot);
  }
  return slots;
}

function createCapacitorStorageDriver(): MobileSaveStorageDriver {
  return {
    async writeLocalFile(slotKey: string, payload: string): Promise<boolean> {
      try {
        const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
        const tmpPath = `${MIRROR_DIRECTORY}/${slotKey}.tsave.tmp`;
        const finalPath = `${MIRROR_DIRECTORY}/${slotKey}.tsave`;
        await Filesystem.writeFile({
          path: tmpPath,
          data: payload,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
          recursive: true,
        });
        await Filesystem.rename({
          from: tmpPath,
          to: finalPath,
          directory: Directory.Data,
          toDirectory: Directory.Data,
        });
        return true;
      } catch {
        return false;
      }
    },

    async readLocalFile(slotKey: string): Promise<string | null> {
      try {
        const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
        const result = await Filesystem.readFile({
          path: `${MIRROR_DIRECTORY}/${slotKey}.tsave`,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
        });
        return typeof result.data === "string" ? result.data : null;
      } catch {
        return null;
      }
    },

    async deleteLocalFile(slotKey: string): Promise<void> {
      try {
        const { Filesystem, Directory } = await import("@capacitor/filesystem");
        await Filesystem.deleteFile({
          path: `${MIRROR_DIRECTORY}/${slotKey}.tsave`,
          directory: Directory.Data,
        });
      } catch {
        // File may not exist yet.
      }
    },

    async writeCloudFile(slotKey: string, payload: string): Promise<boolean> {
      const native = getTalentScoutNativePlugin();
      if (!native) return false;
      try {
        const res = await native.writePlatformCloudSave({ slotKey, data: payload });
        return res.ok === true;
      } catch {
        return false;
      }
    },

    async readCloudFile(slotKey: string): Promise<string | null> {
      const native = getTalentScoutNativePlugin();
      if (!native) return null;
      try {
        const res = await native.readPlatformCloudSave({ slotKey });
        return typeof res.data === "string" && res.data.length > 0 ? res.data : null;
      } catch {
        return null;
      }
    },

    async deleteCloudFile(slotKey: string): Promise<void> {
      const native = getTalentScoutNativePlugin();
      if (!native) return;
      try {
        await native.deletePlatformCloudSave({ slotKey });
      } catch {
        // Non-fatal offline deletion error.
      }
    },

    async writePreference(key: string, value: string): Promise<void> {
      try {
        const { Preferences } = await import("@capacitor/preferences");
        await Preferences.set({ key, value });
      } catch {
        // Ignore unavailable preferences.
      }
    },

    async readPreference(key: string): Promise<string | null> {
      try {
        const { Preferences } = await import("@capacitor/preferences");
        const res = await Preferences.get({ key });
        return res.value ?? null;
      } catch {
        return null;
      }
    },
  };
}

function parseMirroredRecord(raw: string | null): SaveRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return migrateSaveRecord(parsed);
  } catch {
    return null;
  }
}

function selectNewestMirroredRecord(
  localRaw: string | null,
  cloudRaw: string | null,
): SaveRecord | null {
  const local = parseMirroredRecord(localRaw);
  const cloud = parseMirroredRecord(cloudRaw);
  if (local && cloud) {
    return cloud.savedAt > local.savedAt ? cloud : local;
  }
  return cloud ?? local;
}

let rehydrationPromise: Promise<number> | null = null;

export function resetMobileRehydrationForTests(): void {
  rehydrationPromise = null;
}

export async function mirrorPreferencesToNative(
  driver: MobileSaveStorageDriver = createCapacitorStorageDriver(),
): Promise<void> {
  if (typeof window === "undefined") return;
  for (const key of MIRRORED_LOCAL_STORAGE_KEYS) {
    try {
      const value = window.localStorage.getItem(key);
      if (value !== null) {
        await driver.writePreference(`ls:${key}`, value);
      }
    } catch {
      // Skip restricted keys.
    }
  }
}

export async function rehydratePreferencesFromNative(
  driver: MobileSaveStorageDriver = createCapacitorStorageDriver(),
): Promise<number> {
  if (typeof window === "undefined") return 0;
  let restored = 0;
  for (const key of MIRRORED_LOCAL_STORAGE_KEYS) {
    try {
      if (window.localStorage.getItem(key) !== null) continue;
      const backedUp = await driver.readPreference(`ls:${key}`);
      if (backedUp !== null) {
        window.localStorage.setItem(key, backedUp);
        restored += 1;
      }
    } catch {
      // Ignore restricted storage.
    }
  }
  return restored;
}

export async function mirrorSaveSlotToMobile(
  slot: number,
  driver: MobileSaveStorageDriver = createCapacitorStorageDriver(),
  forceForTests = false,
): Promise<boolean> {
  if (!forceForTests && !isNativeMobile()) return false;
  const candidate = await readLocalSaveCandidate(slot);
  if (!candidate) return false;
  const payload = serializeSaveEnvelope({
    ...candidate.record,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
  });
  const slotKey = canonicalSlotKey(slot);
  const [localOk, cloudOk] = await Promise.all([
    driver.writeLocalFile(slotKey, payload),
    driver.writeCloudFile(slotKey, payload),
  ]);
  void mirrorPreferencesToNative(driver);
  return localOk || cloudOk;
}

export async function deleteMobileMirroredSave(
  slot: number,
  driver: MobileSaveStorageDriver = createCapacitorStorageDriver(),
  forceForTests = false,
): Promise<void> {
  if (!forceForTests && !isNativeMobile()) return;
  const slotKey = canonicalSlotKey(slot);
  await Promise.all([
    driver.deleteLocalFile(slotKey),
    driver.deleteCloudFile(slotKey),
  ]);
}

/**
 * Rehydrates IndexedDB from the native filesystem & OS cloud mirror when
 * WebView storage was purged (e.g., iOS low-storage eviction or device restore).
 * Safe to call repeatedly — runs once per session unless reset.
 */
export async function rehydrateIndexedDbFromMobileMirror(
  driver: MobileSaveStorageDriver = createCapacitorStorageDriver(),
  forceForTests = false,
): Promise<number> {
  if (!forceForTests && !isNativeMobile()) return 0;

  await rehydratePreferencesFromNative(driver);

  const existingSaves = await listSaves();
  const existingSlots = new Set(existingSaves.map((entry) => entry.slot));

  let restoredCount = 0;
  for (const slot of allCanonicalSlots()) {
    if (existingSlots.has(slot)) continue;
    const slotKey = canonicalSlotKey(slot);
    const [localRaw, cloudRaw] = await Promise.all([
      driver.readLocalFile(slotKey),
      driver.readCloudFile(slotKey),
    ]);
    const record = selectNewestMirroredRecord(localRaw, cloudRaw);
    if (!record) continue;
    try {
      await saveGameWithResult(slot, record.name, record.state);
      restoredCount += 1;
    } catch (error) {
      console.warn(`[MobileSaveMirror] Skipping invalid mirrored slot ${slotKey}:`, error);
    }
  }
  return restoredCount;
}

export function ensureMobileMirrorsRehydrated(): Promise<number> {
  if (!isNativeMobile()) return Promise.resolve(0);
  if (!rehydrationPromise) {
    rehydrationPromise = rehydrateIndexedDbFromMobileMirror().catch((error) => {
      console.warn("[MobileSaveMirror] Rehydration failed:", error);
      return 0;
    });
  }
  return rehydrationPromise;
}
