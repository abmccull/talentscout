import type { CareerDismissal } from "@/engine/career/careerAttempt";
export interface SteamCloudSlotMeta {
  slot: number;
  name: string;
  scoutName: string;
  season: number;
  week: number;
  specialization: string;
  reputation: number;
  savedAt: number;
  digest: string;
  contentDigest: string;
  requiresReview?: boolean;
  deleted?: boolean;
  unavailable?: { reason: "future-version" | "incompatible-schema"; message: string };
}

/** Stable contract shared by platform adapters and the runtime factory. */
export interface SteamInterface {
  /** Returns true if the Steam client is available and initialized. */
  isAvailable(): boolean;

  /** Optional async readiness hook for IPC-backed adapters whose availability resolves asynchronously. */
  waitUntilReady?(): Promise<void>;

  /** Unlock a Steam achievement by its API name. */
  unlockAchievement(apiName: string): void;

  /** Save data to a Steam Cloud save slot. */
  setCloudSave(slot: number, data: string, expectedDigest?: string, account?: string): Promise<string | void>;

  /** Load data from a Steam Cloud save slot. Returns null if no data. */
  getCloudSave(slot: number, expectedDigest?: string): Promise<string | null>;

  /** List cloud slot previews without downloading the saved worlds. */
  listCloudSaveMetadata?(): Promise<SteamCloudSlotMeta[]>;

  /** Delete data from a Steam Cloud save slot. Missing slots are a no-op. */
  deleteCloudSave(slot: number, guard?: string, deletedAt?: number, account?: string): Promise<string | void>;
  getCloudAccount?(): Promise<string | null>;
  readCareerDismissal?(attemptId: string, account: string): Promise<CareerDismissal | null>;
  writeCareerDismissal?(receipt: CareerDismissal, account: string): Promise<CareerDismissal>;

  /** Returns the Steam player's display name, or null if unavailable. */
  getPlayerName(): string | null;

  /** Set Steam Rich Presence key/value pair. */
  setRichPresence(key: string, value: string): void;

  /** Reset all Steam achievements (development only). */
  resetAllAchievements(): void;
}
