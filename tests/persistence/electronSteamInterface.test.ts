import { afterEach, describe, expect, it, vi } from "vitest";

import { gzipBytes, gunzipBytes } from "@/lib/saveCompression";
import { ElectronSteamInterface } from "@/lib/steam/electronSteamInterface";

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
});

describe("ElectronSteamInterface cloud lifecycle", () => {
  it("bridges save, load, and delete through the same slot contract", async () => {
    const setCloudSave = vi.fn(async (_slot: string, _gzip: Uint8Array, _encoding: string, _expectedDigest?: string) => undefined);
    const getCloudSave = vi.fn(async () => gzipBytes(new TextEncoder().encode("save-data")));
    const deleteCloudSave = vi.fn(async () => undefined);

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        electronAPI: {
          steam: {
            isAvailable: async () => true,
            unlockAchievement: async () => undefined,
            setCloudSave,
            getCloudSave,
            deleteCloudSave,
            listCloudSaveMetadata: async () => [],
            getPlayerName: async () => "Steam Scout",
            setRichPresence: async () => undefined,
            resetAllAchievements: async () => undefined,
          },
        },
      },
    });

    const steam = new ElectronSteamInterface();
    await vi.waitFor(() => expect(steam.isAvailable()).toBe(true));

    await steam.setCloudSave(3, "save-data");
    await expect(steam.getCloudSave(3)).resolves.toBe("save-data");
    await steam.deleteCloudSave(3, "reviewed", 200);

    expect(setCloudSave).toHaveBeenCalledWith("3", expect.any(Uint8Array), "gzip", undefined, undefined);
    expect(new TextDecoder().decode(await gunzipBytes(setCloudSave.mock.calls[0][1]))).toBe("save-data");
    expect(getCloudSave).toHaveBeenCalledWith("3", "gzip", undefined);
    await expect(steam.listCloudSaveMetadata()).resolves.toEqual([]);
    expect(deleteCloudSave).toHaveBeenCalledWith("3", "reviewed", 200, undefined);
  });
});
