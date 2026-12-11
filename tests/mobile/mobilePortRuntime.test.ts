import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAndroidBackAction } from "@/lib/mobile/backNavigation";
import { isHapticsEnabled, setHapticsEnabled } from "@/lib/mobile/haptics";
import {
  authenticateMobilePlatformPlayer,
  flushQueuedMobileAchievements,
  unlockMobilePlatformAchievement,
  type PendingAchievementStore,
} from "@/lib/mobile/mobilePlatformServices";
import {
  deleteMobileMirroredSave,
  mirrorSaveSlotToMobile,
  rehydrateIndexedDbFromMobileMirror,
  resetMobileRehydrationForTests,
  type MobileSaveStorageDriver,
} from "@/lib/mobile/nativeSaveMirror";
import type { TalentScoutNativePlugin } from "@/lib/mobile/nativeRuntime";
import { db, listSaves, migrateSaveRecord, saveGameWithResult } from "@/lib/db";
import { useSettingsStore } from "@/stores/settingsStore";
import goldenSaveFixture from "../fixtures/saves/v5-save-record.json";

function createMemoryMobileDriver(): {
  driver: MobileSaveStorageDriver;
  localFiles: Map<string, string>;
  cloudFiles: Map<string, string>;
  prefs: Map<string, string>;
} {
  const localFiles = new Map<string, string>();
  const cloudFiles = new Map<string, string>();
  const prefs = new Map<string, string>();

  const driver: MobileSaveStorageDriver = {
    async writeLocalFile(slotKey, payload) {
      localFiles.set(slotKey, payload);
      return true;
    },
    async readLocalFile(slotKey) {
      return localFiles.get(slotKey) ?? null;
    },
    async deleteLocalFile(slotKey) {
      localFiles.delete(slotKey);
    },
    async writeCloudFile(slotKey, payload) {
      cloudFiles.set(slotKey, payload);
      return true;
    },
    async readCloudFile(slotKey) {
      return cloudFiles.get(slotKey) ?? null;
    },
    async deleteCloudFile(slotKey) {
      cloudFiles.delete(slotKey);
    },
    async writePreference(key, value) {
      prefs.set(key, value);
    },
    async readPreference(key) {
      return prefs.get(key) ?? null;
    },
  };

  return { driver, localFiles, cloudFiles, prefs };
}

function createMemoryPendingStore(): PendingAchievementStore & { items: string[] } {
  const store = {
    items: [] as string[],
    async read() {
      return [...store.items];
    },
    async write(ids: string[]) {
      store.items = [...ids];
    },
  };
  return store;
}

describe("Mobile port runtime", () => {
  beforeEach(async () => {
    resetMobileRehydrationForTests();
    await db.saves.clear();
  });

  describe("Android hardware/gesture back priority", () => {
    it("dismisses open dialogs before closing sidebars or navigating", () => {
      expect(
        resolveAndroidBackAction({
          currentScreen: "playerProfile",
          hasActiveCareer: true,
          hasOpenDialog: true,
          hasOpenSidebar: true,
        }),
      ).toEqual({ type: "dismissOverlay" });
    });

    it("closes the mobile drawer before navigating away", () => {
      expect(
        resolveAndroidBackAction({
          currentScreen: "reportHistory",
          hasActiveCareer: true,
          hasOpenDialog: false,
          hasOpenSidebar: true,
        }),
      ).toEqual({ type: "closeSidebar" });
    });

    it("navigates subscreens back to their parent workspace", () => {
      expect(
        resolveAndroidBackAction({
          currentScreen: "playerProfile",
          hasActiveCareer: true,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "navigate", target: "youthScouting" });

      expect(
        resolveAndroidBackAction({
          currentScreen: "newGame",
          hasActiveCareer: false,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "navigate", target: "mainMenu" });
    });

    it("prompts for exit confirmation on top-level Desk and Main Menu", () => {
      expect(
        resolveAndroidBackAction({
          currentScreen: "dashboard",
          hasActiveCareer: true,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "confirmExit" });

      expect(
        resolveAndroidBackAction({
          currentScreen: "mainMenu",
          hasActiveCareer: false,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "confirmExit" });
    });

    it("never abruptly exits live observation or week simulation", () => {
      expect(
        resolveAndroidBackAction({
          currentScreen: "observation",
          hasActiveCareer: true,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "dismissOverlay" });

      expect(
        resolveAndroidBackAction({
          currentScreen: "weekSimulation",
          hasActiveCareer: true,
          hasOpenDialog: false,
          hasOpenSidebar: false,
        }),
      ).toEqual({ type: "dismissOverlay" });
    });
  });

  describe("Durable native save mirror and IndexedDB eviction recovery", () => {
    it("mirrors a committed career and rehydrates Dexie cleanly after an OS storage wipe", async () => {
      const mem = createMemoryMobileDriver();
      const migrated = migrateSaveRecord(structuredClone(goldenSaveFixture));
      const state = migrated.state;

      await saveGameWithResult(0, "Autosave", state);
      const mirrored = await mirrorSaveSlotToMobile(0, mem.driver, true);
      expect(mirrored).toBe(true);
      expect(mem.localFiles.has("autosave")).toBe(true);
      expect(mem.cloudFiles.has("autosave")).toBe(true);

      // Simulate iOS WKWebView evicting the entire IndexedDB database under storage pressure.
      await Promise.all(db.tables.map((table) => table.clear()));
      expect(await listSaves()).toHaveLength(0);

      // Inject a corrupt slot alongside the healthy autosave to verify resilience.
      mem.localFiles.set("slot_2", "{not valid json");

      const restoredCount = await rehydrateIndexedDbFromMobileMirror(mem.driver, true);
      expect(restoredCount).toBe(1);

      const restoredSaves = await listSaves();
      expect(restoredSaves).toHaveLength(1);
      expect(restoredSaves[0]?.slot).toBe(0);
      expect(restoredSaves[0]?.scoutName).toBe(migrated.scoutName);

      // Deleting removes both local and cloud mirrors cleanly.
      await deleteMobileMirroredSave(0, mem.driver, true);
      expect(mem.localFiles.has("autosave")).toBe(false);
      expect(mem.cloudFiles.has("autosave")).toBe(false);
    });
  });

  describe("Mobile platform achievements offline queue & retry", () => {
    it("queues achievements while offline and flushes them once authenticated", async () => {
      const pendingStore = createMemoryPendingStore();
      const unlockedRemote: string[] = [];

      const offlinePlugin: TalentScoutNativePlugin = {
        getSafeAreaInsets: vi.fn(),
        beginBackgroundFlush: vi.fn(),
        endBackgroundFlush: vi.fn(),
        authenticatePlatformPlayer: vi.fn(async () => ({
          available: true,
          authenticated: false,
          playerName: null,
          playerId: null,
        })),
        unlockPlatformAchievement: vi.fn(async () => ({ ok: false })),
        writePlatformCloudSave: vi.fn(),
        readPlatformCloudSave: vi.fn(),
        deletePlatformCloudSave: vi.fn(),
      };

      const queuedOk = await unlockMobilePlatformAchievement(
        "first_report",
        offlinePlugin,
        pendingStore,
      );
      expect(queuedOk).toBe(false);
      expect(pendingStore.items.length).toBe(1);

      const onlinePlugin: TalentScoutNativePlugin = {
        ...offlinePlugin,
        authenticatePlatformPlayer: vi.fn(async () => ({
          available: true,
          authenticated: true,
          playerName: "ScoutOne",
          playerId: "gc-123",
        })),
        unlockPlatformAchievement: vi.fn(async ({ achievementId }) => {
          unlockedRemote.push(achievementId);
          return { ok: true };
        }),
      };

      const auth = await authenticateMobilePlatformPlayer(onlinePlugin, pendingStore);
      expect(auth?.authenticated).toBe(true);
      expect(unlockedRemote.length).toBe(1);
      expect(pendingStore.items).toHaveLength(0);

      // Subsequent flush with empty queue is a clean no-op.
      expect(await flushQueuedMobileAchievements(onlinePlugin, pendingStore)).toBe(0);
    });
  });

  describe("Mobile settings integration", () => {
    it("syncs hapticsEnabled and persists touchlineVisualMode", () => {
      useSettingsStore.getState().setSetting("hapticsEnabled", false);
      expect(isHapticsEnabled()).toBe(false);

      useSettingsStore.getState().setSetting("touchlineVisualMode", "2d");
      expect(useSettingsStore.getState().touchlineVisualMode).toBe("2d");

      useSettingsStore.getState().resetDefaults();
      expect(useSettingsStore.getState().hapticsEnabled).toBe(true);
      expect(isHapticsEnabled()).toBe(true);
      expect(useSettingsStore.getState().touchlineVisualMode).toBe("auto");
      setHapticsEnabled(true);
    });
  });
});
