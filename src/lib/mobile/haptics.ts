import { isNativeMobile } from "./nativeRuntime";

export type SemanticHaptic =
  | "selection"
  | "light"
  | "medium"
  | "success"
  | "warning"
  | "error";

const HAPTICS_STORAGE_KEY = "talentscout_haptics_enabled";

let hapticsEnabledCache: boolean | null = null;

export function isHapticsEnabled(): boolean {
  if (hapticsEnabledCache !== null) return hapticsEnabledCache;
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(HAPTICS_STORAGE_KEY);
    hapticsEnabledCache = raw === null ? true : raw !== "false";
  } catch {
    hapticsEnabledCache = true;
  }
  return hapticsEnabledCache;
}

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledCache = enabled;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore restricted storage environments.
  }
}

export function triggerHaptic(kind: SemanticHaptic): void {
  if (!isNativeMobile() || !isHapticsEnabled()) return;
  void (async () => {
    try {
      const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
      switch (kind) {
        case "selection":
          await Haptics.selectionChanged();
          break;
        case "light":
          await Haptics.impact({ style: ImpactStyle.Light });
          break;
        case "medium":
          await Haptics.impact({ style: ImpactStyle.Medium });
          break;
        case "success":
          await Haptics.notification({ type: NotificationType.Success });
          break;
        case "warning":
          await Haptics.notification({ type: NotificationType.Warning });
          break;
        case "error":
          await Haptics.notification({ type: NotificationType.Error });
          break;
      }
    } catch {
      // Never block or throw gameplay actions on haptic hardware errors.
    }
  })();
}
