import { getSteamAchievementName } from "@/lib/steam/achievementMap";
import {
  getTalentScoutNativePlugin,
  isNativeMobile,
  type NativePlatformAuthResult,
  type TalentScoutNativePlugin,
} from "./nativeRuntime";

const PENDING_ACHIEVEMENTS_KEY = "talentscout_mobile_pending_achievements";

export interface PendingAchievementStore {
  read(): Promise<string[]>;
  write(ids: string[]): Promise<void>;
}

function createCapacitorPendingStore(): PendingAchievementStore {
  return {
    async read(): Promise<string[]> {
      try {
        const { Preferences } = await import("@capacitor/preferences");
        const { value } = await Preferences.get({ key: PENDING_ACHIEVEMENTS_KEY });
        if (!value) return [];
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed)
          ? parsed.filter((item): item is string => typeof item === "string")
          : [];
      } catch {
        return [];
      }
    },
    async write(ids: string[]): Promise<void> {
      try {
        const { Preferences } = await import("@capacitor/preferences");
        await Preferences.set({
          key: PENDING_ACHIEVEMENTS_KEY,
          value: JSON.stringify(ids),
        });
      } catch {
        // Ignore unavailable preferences.
      }
    },
  };
}

let cachedAuth: NativePlatformAuthResult | null = null;

export function getCachedMobilePlatformAuth(): NativePlatformAuthResult | null {
  return cachedAuth;
}

export async function authenticateMobilePlatformPlayer(
  pluginOverride?: TalentScoutNativePlugin | null,
  pendingStore: PendingAchievementStore = createCapacitorPendingStore(),
): Promise<NativePlatformAuthResult | null> {
  const plugin = pluginOverride !== undefined ? pluginOverride : getTalentScoutNativePlugin();
  if (!plugin) return null;
  try {
    const auth = await plugin.authenticatePlatformPlayer();
    cachedAuth = auth;
    if (auth.authenticated) {
      await flushQueuedMobileAchievements(plugin, pendingStore);
    }
    return auth;
  } catch {
    return null;
  }
}

export async function unlockMobilePlatformAchievement(
  achievementId: string,
  pluginOverride?: TalentScoutNativePlugin | null,
  pendingStore: PendingAchievementStore = createCapacitorPendingStore(),
): Promise<boolean> {
  const plugin = pluginOverride !== undefined ? pluginOverride : getTalentScoutNativePlugin();
  if (!plugin && !isNativeMobile()) return false;

  const platformId = getSteamAchievementName(achievementId) ?? achievementId;
  if (plugin) {
    try {
      const res = await plugin.unlockPlatformAchievement({ achievementId: platformId });
      if (res.ok) return true;
    } catch {
      // Queue for retry when connectivity or Game Center/Play Games returns.
    }
  }

  const queued = await pendingStore.read();
  if (!queued.includes(platformId)) {
    await pendingStore.write([...queued, platformId]);
  }
  return false;
}

export async function flushQueuedMobileAchievements(
  pluginOverride?: TalentScoutNativePlugin | null,
  pendingStore: PendingAchievementStore = createCapacitorPendingStore(),
): Promise<number> {
  const plugin = pluginOverride !== undefined ? pluginOverride : getTalentScoutNativePlugin();
  if (!plugin) return 0;

  const queued = await pendingStore.read();
  if (queued.length === 0) return 0;

  const remaining: string[] = [];
  let flushed = 0;
  for (const platformId of queued) {
    try {
      const res = await plugin.unlockPlatformAchievement({ achievementId: platformId });
      if (res.ok) {
        flushed += 1;
      } else {
        remaining.push(platformId);
      }
    } catch {
      remaining.push(platformId);
    }
  }
  await pendingStore.write(remaining);
  return flushed;
}
