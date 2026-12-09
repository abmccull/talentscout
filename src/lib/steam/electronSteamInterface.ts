/**
 * Electron-backed Steam interface implementation.
 *
 * Bridges the synchronous SteamInterface API to Electron's async IPC layer.
 * For synchronous methods (isAvailable, getPlayerName) we eagerly pre-fetch
 * the values via IPC and cache them; the interface contract is met immediately
 * after the first resolution, which happens before any meaningful game action.
 *
 * Falls back gracefully to no-op behaviour if window.electronAPI is undefined
 * (e.g. plain web builds that import this module).
 */

import { gzipBytes, gunzipBytes } from "@/lib/saveCompression";
import type { CareerDismissal } from "@/engine/career/careerAttempt";
import type { SteamCloudSlotMeta, SteamInterface } from "./steamContract";

// ---------------------------------------------------------------------------
// Type guard
// ---------------------------------------------------------------------------

function hasElectronAPI(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as { electronAPI?: unknown }).electronAPI !== "undefined" &&
    (window as { electronAPI?: { steam?: unknown } }).electronAPI?.steam !==
      undefined
  );
}

function api() {
  return (window as unknown as { electronAPI: NonNullable<Window["electronAPI"]> }).electronAPI;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export class ElectronSteamInterface implements SteamInterface {
  /** Cached result of the async steam:isAvailable IPC call. */
  private _available = false;

  /** Cached result of the async steam:getPlayerName IPC call. */
  private _playerName: string | null = null;

  /** Resolves once the initial steam:isAvailable IPC check has settled. */
  private readonly _readyPromise: Promise<void>;

  constructor() {
    if (!hasElectronAPI()) {
      this._readyPromise = Promise.resolve();
      return;
    }

    // Eagerly populate synchronous caches and track readiness for async callers.
    this._readyPromise = api()
      .steam.isAvailable()
      .then((result: boolean) => {
        this._available = result;
      })
      .catch(() => {
        this._available = false;
      });

    api()
      .steam.getPlayerName()
      .then((name: string) => {
        this._playerName = name ?? null;
      })
      .catch(() => {
        this._playerName = null;
      });
  }

  // -------------------------------------------------------------------------
  // SteamInterface implementation
  // -------------------------------------------------------------------------

  isAvailable(): boolean {
    return this._available;
  }

  waitUntilReady(): Promise<void> {
    return this._readyPromise;
  }

  unlockAchievement(apiName: string): void {
    if (!hasElectronAPI()) return;
    // Fire-and-forget — the interface contract is void, not Promise<void>.
    api().steam.unlockAchievement(apiName).catch((err: unknown) => {
      console.warn("[ElectronSteam] unlockAchievement failed:", err);
    });
  }

  async setCloudSave(slot: number, data: string, expectedDigest?: string, account?: string): Promise<string | void> {
    if (!hasElectronAPI()) throw new Error("Steam Cloud is unavailable.");
    const bytes = new TextEncoder().encode(data);
    return api().steam.setCloudSave(String(slot), await gzipBytes(bytes), "gzip", expectedDigest, account);
  }

  async getCloudSave(slot: number, expectedDigest?: string): Promise<string | null> {
    if (!hasElectronAPI()) return null;
    const gzip = await api().steam.getCloudSave(String(slot), "gzip", expectedDigest);
    if (gzip === null) return null;
    const bytes = await gunzipBytes(gzip);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  }

  async listCloudSaveMetadata(): Promise<SteamCloudSlotMeta[]> {
    if (!hasElectronAPI()) return [];
    return api().steam.listCloudSaveMetadata();
  }

  async getCloudAccount(): Promise<string | null> {
    return hasElectronAPI() ? api().steam.getCloudAccount() : null;
  }

  async readCareerDismissal(attemptId: string, account: string): Promise<CareerDismissal | null> {
    return hasElectronAPI() && api().steam.readCareerDismissal
      ? api().steam.readCareerDismissal(attemptId, account)
      : null;
  }

  async writeCareerDismissal(receipt: CareerDismissal, account: string): Promise<CareerDismissal> {
    if (!hasElectronAPI() || !api().steam.writeCareerDismissal) throw new Error("Steam Ironman sync is unavailable.");
    return api().steam.writeCareerDismissal(receipt, account);
  }

  async deleteCloudSave(slot: number, guard?: string, deletedAt?: number, account?: string): Promise<string | void> {
    if (!hasElectronAPI()) return;
    return api().steam.deleteCloudSave(String(slot), guard, deletedAt, account);
  }

  getPlayerName(): string | null {
    return this._playerName;
  }

  setRichPresence(key: string, value: string): void {
    if (!hasElectronAPI()) return;
    // Fire-and-forget — the interface contract is void, not Promise<void>.
    api().steam.setRichPresence(key, value).catch((err: unknown) => {
      console.warn("[ElectronSteam] setRichPresence failed:", err);
    });
  }

  resetAllAchievements(): void {
    if (!hasElectronAPI()) return;
    // Fire-and-forget — IPC handler may not yet exist in main.js; fails silently.
    (api().steam as unknown as { resetAllAchievements?: () => Promise<void> })
      .resetAllAchievements?.()
      ?.catch((err: unknown) => {
        console.warn("[ElectronSteam] resetAllAchievements failed:", err);
      });
  }
}
