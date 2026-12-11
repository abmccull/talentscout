import { Capacitor, registerPlugin } from "@capacitor/core";

export type MobilePlatform = "ios" | "android" | "web";

export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface NativePlatformAuthResult {
  available: boolean;
  authenticated: boolean;
  playerName: string | null;
  playerId: string | null;
}

export interface NativeCloudSaveReadResult {
  data: string | null;
  modifiedAt: number | null;
}

export interface TalentScoutNativePlugin {
  getSafeAreaInsets(): Promise<SafeAreaInsets>;
  beginBackgroundFlush(): Promise<{ taskId: string | null }>;
  endBackgroundFlush(options: { taskId: string | null }): Promise<void>;
  authenticatePlatformPlayer(): Promise<NativePlatformAuthResult>;
  unlockPlatformAchievement(options: { achievementId: string }): Promise<{ ok: boolean }>;
  writePlatformCloudSave(options: { slotKey: string; data: string }): Promise<{ ok: boolean }>;
  readPlatformCloudSave(options: { slotKey: string }): Promise<NativeCloudSaveReadResult>;
  deletePlatformCloudSave(options: { slotKey: string }): Promise<{ ok: boolean }>;
}

let nativePlugin: TalentScoutNativePlugin | null = null;

export function getTalentScoutNativePlugin(): TalentScoutNativePlugin | null {
  if (!isNativeMobile()) return null;
  if (!nativePlugin) {
    nativePlugin = registerPlugin<TalentScoutNativePlugin>("TalentScoutNative");
  }
  return nativePlugin;
}

export function isNativeMobile(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getMobilePlatform(): MobilePlatform {
  if (!isNativeMobile()) return "web";
  try {
    const platform = Capacitor.getPlatform();
    if (platform === "ios" || platform === "android") return platform;
  } catch {
    // Fall through to web.
  }
  return "web";
}

export function isCoarsePointerDevice(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativeMobile()) return true;
  try {
    return window.matchMedia?.("(pointer: coarse)").matches === true;
  } catch {
    return false;
  }
}

export function shouldShowKeyboardHints(): boolean {
  if (isNativeMobile()) return false;
  if (typeof window === "undefined") return true;
  try {
    return !window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
  } catch {
    return true;
  }
}
