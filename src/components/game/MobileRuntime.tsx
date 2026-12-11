"use client";

import { useEffect, useState } from "react";
import { useMenuGameStore as useGameStore } from "@/stores/gameStoreCore";
import { AudioEngine } from "@/lib/audio/audioEngine";
import {
  getMobilePlatform,
  getTalentScoutNativePlugin,
  isNativeMobile,
  type SafeAreaInsets,
} from "@/lib/mobile/nativeRuntime";
import { resolveAndroidBackAction } from "@/lib/mobile/backNavigation";
import { triggerHaptic } from "@/lib/mobile/haptics";

function applySafeAreaCssVariables(insets: SafeAreaInsets): void {
  const root = document.documentElement.style;
  if (Number.isFinite(insets.top) && insets.top > 0) {
    root.setProperty("--safe-top", `${Math.round(insets.top)}px`);
  }
  if (Number.isFinite(insets.bottom) && insets.bottom > 0) {
    root.setProperty("--safe-bottom", `${Math.round(insets.bottom)}px`);
  }
  if (Number.isFinite(insets.left) && insets.left > 0) {
    root.setProperty("--safe-left", `${Math.round(insets.left)}px`);
  }
  if (Number.isFinite(insets.right) && insets.right > 0) {
    root.setProperty("--safe-right", `${Math.round(insets.right)}px`);
  }
}

function hasVisibleModalDialog(): boolean {
  const dialogs = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [aria-modal="true"]',
  );
  for (const node of dialogs) {
    if (node instanceof HTMLElement && node.offsetParent !== null) {
      return true;
    }
  }
  return false;
}

function hasOpenMobileDrawer(): boolean {
  const drawer = document.getElementById("game-nav-sidebar");
  return Boolean(
    drawer
    && drawer.classList.contains("translate-x-0")
    && window.innerWidth < 768,
  );
}

/**
 * Native iOS & Android lifecycle bridge mounted lazily inside `/play`.
 *
 * - Syncs OS safe-area insets into `--safe-*` CSS variables
 * - Styles native status bar and hides launch splash cleanly once hydrated
 * - Flushes gameplay autosave inside an iOS background task and pauses audio/3D
 *   rendering when the app backgrounds
 * - Handles Android hardware/gesture Back with a deterministic priority stack
 * - Coordinates soft keyboard visibility so inputs stay clear of mobile chrome
 */
export function MobileRuntime() {
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);

  useEffect(() => {
    if (!isNativeMobile()) return;

    const platform = getMobilePlatform();
    const html = document.documentElement;
    html.dataset.mobileNative = "true";
    html.dataset.mobilePlatform = platform;

    let cancelled = false;
    const removers: Array<() => Promise<void> | void> = [];

    const syncInsets = async () => {
      const native = getTalentScoutNativePlugin();
      if (!native) return;
      try {
        const insets = await native.getSafeAreaInsets();
        if (!cancelled) applySafeAreaCssVariables(insets);
      } catch {
        // Fallback to CSS env(safe-area-inset-*) defaults.
      }
    };

    const onResize = () => {
      void syncInsets();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    removers.push(() => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    });

    const onGestureUnlockAudio = () => {
      AudioEngine.getInstance().resumeFromBackground();
    };
    window.addEventListener("pointerdown", onGestureUnlockAudio, { passive: true });
    removers.push(() => window.removeEventListener("pointerdown", onGestureUnlockAudio));

    void (async () => {
      await syncInsets();
      if (cancelled) return;

      void import("@/lib/mobile/nativeSaveMirror")
        .then(({ ensureMobileMirrorsRehydrated }) => ensureMobileMirrorsRehydrated())
        .catch(() => {});
      void import("@/lib/mobile/mobilePlatformServices")
        .then(({ authenticateMobilePlatformPlayer }) => authenticateMobilePlatformPlayer())
        .catch(() => {});

      // StatusBar & SplashScreen setup
      try {
        const { StatusBar, Style } = await import("@capacitor/status-bar");
        await StatusBar.setStyle({ style: Style.Dark });
        if (platform === "android") {
          await StatusBar.setOverlaysWebView({ overlay: true });
          await StatusBar.setBackgroundColor({ color: "#0b0e12" });
        }
      } catch {
        // Non-fatal on simulators or unsupported ROMs.
      }

      try {
        const { SplashScreen } = await import("@capacitor/splash-screen");
        await SplashScreen.hide({ fadeOutDuration: 220 });
      } catch {
        // Splash may already be hidden.
      }

      if (cancelled) return;

      // App lifecycle: pause, resume, state changes, and Android Back button
      try {
        const { App } = await import("@capacitor/app");

        const handleSuspend = async () => {
          AudioEngine.getInstance().pauseForBackground();
          window.dispatchEvent(
            new CustomEvent("talentscout:mobile-lifecycle", { detail: { active: false } }),
          );
          const native = getTalentScoutNativePlugin();
          let taskId: string | null = null;
          try {
            if (native) {
              const started = await native.beginBackgroundFlush();
              taskId = started.taskId;
            }
            const { gameState, flushGameplaySave } = useGameStore.getState();
            if (gameState) {
              await flushGameplaySave();
            }
          } catch (error) {
            console.warn("[MobileRuntime] Background save flush failed:", error);
          } finally {
            if (native && taskId) {
              await native.endBackgroundFlush({ taskId }).catch(() => {});
            }
          }
        };

        const handleResume = () => {
          AudioEngine.getInstance().resumeFromBackground();
          window.dispatchEvent(
            new CustomEvent("talentscout:mobile-lifecycle", { detail: { active: true } }),
          );
          void syncInsets();
        };

        const stateHandle = await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) {
            handleResume();
          } else {
            void handleSuspend();
          }
        });
        removers.push(() => stateHandle.remove());

        const pauseHandle = await App.addListener("pause", () => {
          void handleSuspend();
        });
        removers.push(() => pauseHandle.remove());

        const resumeHandle = await App.addListener("resume", () => {
          handleResume();
        });
        removers.push(() => resumeHandle.remove());

        if (platform === "android") {
          const backHandle = await App.addListener("backButton", () => {
            const store = useGameStore.getState();
            const action = resolveAndroidBackAction({
              currentScreen: store.currentScreen,
              hasActiveCareer: Boolean(store.gameState),
              hasOpenDialog: hasVisibleModalDialog(),
              hasOpenSidebar: hasOpenMobileDrawer(),
            });

            if (action.type === "dismissOverlay" || action.type === "closeSidebar") {
              window.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
              );
              triggerHaptic("selection");
              return;
            }

            if (action.type === "navigate") {
              store.setScreen(action.target);
              triggerHaptic("selection");
              return;
            }

            setConfirmExitOpen(true);
            triggerHaptic("light");
          });
          removers.push(() => backHandle.remove());
        }
      } catch (error) {
        console.warn("[MobileRuntime] Could not attach @capacitor/app listeners:", error);
      }

      if (cancelled) return;

      // Soft keyboard coordination so fixed mobile nav yields while typing
      try {
        const { Keyboard } = await import("@capacitor/keyboard");
        const showHandle = await Keyboard.addListener("keyboardWillShow", () => {
          html.dataset.mobileKeyboard = "open";
          const active = document.activeElement;
          if (active instanceof HTMLElement) {
            window.setTimeout(() => {
              active.scrollIntoView({ block: "center", behavior: "smooth" });
            }, 60);
          }
        });
        const hideHandle = await Keyboard.addListener("keyboardWillHide", () => {
          delete html.dataset.mobileKeyboard;
        });
        removers.push(() => showHandle.remove());
        removers.push(() => hideHandle.remove());
      } catch {
        // Keyboard plugin unavailable in non-native contexts.
      }
    })();

    return () => {
      cancelled = true;
      delete html.dataset.mobileNative;
      delete html.dataset.mobilePlatform;
      delete html.dataset.mobileKeyboard;
      for (const remove of removers) {
        void Promise.resolve(remove()).catch(() => {});
      }
    };
  }, []);

  if (!confirmExitOpen) return null;

  const handleConfirmExit = async () => {
    setConfirmExitOpen(false);
    try {
      const { gameState, flushGameplaySave } = useGameStore.getState();
      if (gameState) {
        await flushGameplaySave();
      }
      const { App } = await import("@capacitor/app");
      await App.exitApp();
    } catch {
      // No-op outside Android runtime.
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="mobile-exit-dialog-title"
      aria-describedby="mobile-exit-dialog-desc"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl">
        <h2
          id="mobile-exit-dialog-title"
          className="font-editorial text-xl text-[var(--foreground)]"
        >
          Leave TalentScout?
        </h2>
        <p
          id="mobile-exit-dialog-desc"
          className="mt-2 text-sm text-[var(--muted-foreground)]"
        >
          Your current career progress will be saved automatically before closing.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setConfirmExitOpen(false)}
            className="min-h-[44px] rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-4 py-2 text-sm font-medium text-[var(--foreground)]"
          >
            Stay
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmExit()}
            className="min-h-[44px] rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Save &amp; Exit
          </button>
        </div>
      </div>
    </div>
  );
}
