import type { SteamCloudSlotMeta } from "@/lib/steam/steamContract";
import type { CareerDismissal } from "@/engine/career/careerAttempt";

interface ElectronAPI {
  steam: {
    isAvailable: () => Promise<boolean>;
    unlockAchievement: (name: string) => Promise<void>;
    setCloudSave(slot: string, data: Uint8Array, encoding: "gzip", expectedDigest?: string, account?: string): Promise<string>;
    getCloudSave(slot: string, encoding: "gzip", expectedDigest?: string): Promise<Uint8Array | null>;
    listCloudSaveMetadata(): Promise<SteamCloudSlotMeta[]>;
    getCloudAccount: () => Promise<string | null>;
    readCareerDismissal: (attemptId: string, account: string) => Promise<CareerDismissal | null>;
    writeCareerDismissal: (receipt: CareerDismissal, account: string) => Promise<CareerDismissal>;
    deleteCloudSave: (slot: string, guard?: string, deletedAt?: number, account?: string) => Promise<string>;
    getPlayerName: () => Promise<string>;
    setRichPresence: (key: string, value: string) => Promise<void>;
    resetAllAchievements: () => Promise<void>;
  };
  dialog: {
    saveFile: (data: string, filename: string) => Promise<boolean>;
    openFile: () => Promise<string | null>;
  };
  window?: {
    setFullScreen: (enabled: boolean) => Promise<boolean>;
    isFullScreen: () => Promise<boolean>;
    onFullScreenChange: (listener: (enabled: boolean) => void) => () => void;
  };
  game?: {
    onFlushSaveRequest: (listener: (requestId: number) => void) => () => void;
    notifySaveFlushed: (result: {
      requestId: number;
      status: "saved" | "failed";
    }) => Promise<{ ok: boolean }>;
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
