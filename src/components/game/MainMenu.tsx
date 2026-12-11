"use client";

import { useEffect, useState, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useMenuGameStore as useGameStore, type SaveSlotSummary } from "@/stores/gameStoreCore";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertTriangle,
  ChevronRight,
  Cloud,
  FolderOpen,
  Loader2,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ScreenBackground } from "@/components/ui/screen-background";
import { TacticalAmbientBackdrop, TalentScoutCrest } from "@/components/game/TacticalAmbientBackdrop";
import { CUSTOM_SETUP_REQUEST_KEY } from "@/components/game/new-game/scoutCardPresets";
import { saveConflictCopy, unavailableSaveLabel } from "./saveConflictCopy";
import { AuthModal } from "./AuthModal";
import { hasNoLocalSaveDatabase } from "@/lib/saveDatabase";
import { isSteamRuntimeConfigured } from "@/lib/steam/steamInterface";
import { SUPABASE_CONFIGURED } from "@/lib/supabaseConfiguration";
import { getScenarioById } from "@/engine/scenarios/scenarioSetup";
import {
  BETA_CLOUD_SAVES_ENABLED,
  BETA_CLOUD_SAVES_MESSAGE,
} from "@/config/beta";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { useAudio } from "@/lib/audio/useAudio";

// Session flag — splash only shown once per browser session.
let splashShownThisSession = false;

function getSaveSourceLabel(source: SaveSlotSummary["source"]): string {
  if (source === "supabase") return "Cloud";
  if (source === "steam") return "Steam";
  return "Local";
}

export function MainMenu() {
  const {
    setScreen,
    saveSlots,
    refreshSaveSlots,
    loadFromSlot,
    deleteSlot,
    isLoadingSave,
    saveConflict,
    dismissSaveConflict,
    resolveSaveConflict,
    isResolvingSaveConflict,
    selectedScenarioId,
    setSelectedScenario,
    careerDismissal,
    dismissCareerDismissal,
  } = useGameStore(useShallow((state) => ({
    setScreen: state.setScreen,
    saveSlots: state.saveSlots,
    refreshSaveSlots: state.refreshSaveSlots,
    loadFromSlot: state.loadFromSlot,
    deleteSlot: state.deleteSlot,
    isLoadingSave: state.isLoadingSave,
    saveConflict: state.saveConflict,
    dismissSaveConflict: state.dismissSaveConflict,
    resolveSaveConflict: state.resolveSaveConflict,
    isResolvingSaveConflict: state.isResolvingSaveConflict,
    selectedScenarioId: state.selectedScenarioId,
    setSelectedScenario: state.setSelectedScenario,
    careerDismissal: state.careerDismissal,
    dismissCareerDismissal: state.dismissCareerDismissal,
  })));

  const {
    isLoading: isAuthLoading,
    isAuthenticated,
    displayName,
    signOut,
    cloudSaveEnabled,
  } = useAuthStore(useShallow((state) => ({
    isLoading: state.isLoading,
    isAuthenticated: state.isAuthenticated,
    displayName: state.displayName,
    signOut: state.signOut,
    cloudSaveEnabled: state.cloudSaveEnabled,
  })));

  const { volumes, toggleMute } = useAudio();

  const [showLoadPicker, setShowLoadPicker] = useState(false);
  const [showSplash, setShowSplash] = useState(!splashShownThisSession);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [deleteConfirmSlot, setDeleteConfirmSlot] = useState<number | null>(null);
  const [deletingSlot, setDeletingSlot] = useState<number | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const splashTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let current = true;
    const discoverSaves = async () => {
      const { gameState, saveSlots, saveRecoveryCopies, saveSyncStatus } = useGameStore.getState();
      const hasKnownData = gameState || saveSlots.length || saveRecoveryCopies.length
        || saveSyncStatus.pendingCount || saveSyncStatus.failedCount || saveSyncStatus.lastError;
      const hasRemoteSource = isSteamRuntimeConfigured()
        || (BETA_CLOUD_SAVES_ENABLED && isAuthenticated && cloudSaveEnabled);
      if (!hasKnownData && !hasRemoteSource && await hasNoLocalSaveDatabase()) return;
      if (current) await refreshSaveSlots();
    };
    void discoverSaves();
    return () => { current = false; };
  }, [refreshSaveSlots, isAuthenticated, cloudSaveEnabled]);

  useEffect(() => {
    if (!showSplash) return;
    splashShownThisSession = true;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShowSplash(false);
      return;
    }

    const handleSplashKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setShowSplash(false);
      }
    };

    window.addEventListener("keydown", handleSplashKeyDown);
    splashTimerRef.current = setTimeout(() => setShowSplash(false), 2200);
    return () => {
      window.removeEventListener("keydown", handleSplashKeyDown);
      clearTimeout(splashTimerRef.current);
    };
  }, [showSplash]);

  useEffect(() => {
    if (!saveConflict) {
      setConflictError(null);
      return;
    }

    const handleConflictKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isResolvingSaveConflict) {
        event.preventDefault();
        setConflictError(null);
        dismissSaveConflict();
      }
    };

    window.addEventListener("keydown", handleConflictKeyDown);
    return () => {
      window.removeEventListener("keydown", handleConflictKeyDown);
    };
  }, [saveConflict, isResolvingSaveConflict, dismissSaveConflict]);

  const compatibleSaveSlots = IS_YOUTH_EARLY_ACCESS
    ? saveSlots.filter(
        (save) => save.specialization === "youth" || Boolean(save.unavailable),
      )
    : saveSlots;
  const autosave = compatibleSaveSlots.find((s) => s.slot === 0);
  const manualSaves = compatibleSaveSlots.filter((s) => s.slot > 0);
  const unsupportedSaveCount = saveSlots.length - compatibleSaveSlots.length;
  const continueSave = [...compatibleSaveSlots]
    .filter((save) => !save.unavailable)
    .sort((left, right) => right.savedAt - left.savedAt)[0];

  const handleContinue = async () => {
    if (continueSave) {
      await handleLoad(continueSave.slot);
    }
  };

  const handleLoad = async (slot: number) => {
    setDeleteConfirmSlot(null);
    setConflictError(null);
    setLoadError(null);
    try {
      await loadFromSlot(slot);
      if (!useGameStore.getState().saveConflict) setShowLoadPicker(false);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load this career.");
    }
  };

  const handleResolveConflict = async (preferredSource: SaveSlotSummary["source"]) => {
    if (!saveConflict) return;
    try {
      setConflictError(null);
      await resolveSaveConflict(saveConflict.slot, preferredSource);
      if (!useGameStore.getState().saveConflict) {
        setShowLoadPicker(false);
      }
    } catch (error) {
      setConflictError(
        error instanceof Error ? error.message : "Unable to resolve this save conflict.",
      );
    }
  };

  const handleDelete = async (slot: number) => {
    setDeletingSlot(slot);
    try {
      await deleteSlot(slot);
      setDeleteConfirmSlot((current) => (current === slot ? null : current));
    } finally {
      setDeletingSlot(null);
    }
  };

  const formatDate = (timestamp: number) => {
    if (timestamp === 0) return "Date unavailable";
    const d = new Date(timestamp);
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const hasSaveEntries = compatibleSaveSlots.length > 0;
  const hasLoadableSave = Boolean(continueSave);
  const cloudAuthAvailable = BETA_CLOUD_SAVES_ENABLED && SUPABASE_CONFIGURED;
  const pendingScenario = selectedScenarioId
    ? getScenarioById(selectedScenarioId)
    : undefined;

  const openCareerSetup = (customSetup: boolean) => {
    if (selectedScenarioId) {
      setSelectedScenario(null);
    }
    try {
      if (customSetup) {
        window.sessionStorage.setItem(CUSTOM_SETUP_REQUEST_KEY, "1");
      } else {
        window.sessionStorage.removeItem(CUSTOM_SETUP_REQUEST_KEY);
      }
    } catch {
      // sessionStorage unavailable
    }
    setScreen("newGame");
  };

  if (showSplash) {
    return (
      <main
        className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[var(--background)] px-6"
        data-testid="main-menu-splash"
        aria-labelledby="talentscout-splash-title"
      >
        <ScreenBackground src="/images/backgrounds/loading.png" opacity={0.55} />
        <TacticalAmbientBackdrop variant="hero" />
        <div className="relative z-10 flex flex-col items-center text-center animate-[splashFadeIn_700ms_ease-out_both]">
          <TalentScoutCrest size={76} className="mb-5" />
          <h1
            id="talentscout-splash-title"
            className="text-5xl font-extrabold tracking-tight text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.75)] sm:text-7xl"
          >
            Talent<span className="text-[var(--primary)]">Scout</span>
          </h1>
          <p className="mt-3 text-base font-medium tracking-wide text-[#cdd8cf] animate-[splashFadeIn_900ms_ease-out_300ms_both]">
            Spot greatness before anyone else.
          </p>
        </div>
        <button
          type="button"
          aria-label="Skip intro"
          onClick={() => setShowSplash(false)}
          className="atelier-pill absolute bottom-[calc(1.5rem+var(--safe-bottom,env(safe-area-inset-bottom)))] right-6 z-10 min-h-11 px-4 text-xs font-bold backdrop-blur-md transition hover:border-[var(--primary)]/50 hover:text-white"
        >
          Skip
        </button>
        <style>{`
          @keyframes splashFadeIn {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}</style>
      </main>
    );
  }

  if (isLoadingSave) {
    return (
      <main
        className="relative flex min-h-dvh flex-col items-center justify-center bg-[var(--background)]"
        aria-busy="true"
      >
        <TacticalAmbientBackdrop />
        <div className="relative z-10 flex flex-col items-center">
          <Loader2 className="h-9 w-9 animate-spin text-[var(--primary)]" />
          <p className="mt-4 text-sm font-semibold text-[#cdd8cf]">Loading career…</p>
        </div>
      </main>
    );
  }

  const conflictCopy = saveConflict && saveConflictCopy(saveConflict.conflict, getSaveSourceLabel(saveConflict.conflict.cloud.source));

  return (
    <main className="relative isolate flex min-h-dvh flex-col justify-between overflow-x-hidden bg-[var(--background)] px-5 pb-[calc(1.75rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-[calc(0.85rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-10">
      {/* Luminous dusk stadium & floodlit pitch backdrop */}
      <div
        className="absolute inset-0 -z-20 bg-cover bg-center scale-[1.02]"
        style={{ backgroundImage: "url('/images/backgrounds/activities/touchline-documentary.webp')" }}
        aria-hidden="true"
      />
      <div
        className="absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(110% 55% at 50% 12%, rgba(74, 128, 86, 0.28) 0%, rgba(15, 25, 19, 0.56) 52%, rgba(9, 14, 11, 0.94) 100%), linear-gradient(180deg, rgba(9,14,11,0.72) 0%, rgba(11,17,13,0.38) 38%, rgba(9,14,11,0.92) 84%, #090e0b 100%)",
        }}
        aria-hidden="true"
      />

      {/* Top utility bar — circular frosted audio & settings icons */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={toggleMute}
          title={volumes.muted ? "Unmute audio" : "Mute audio"}
          aria-label={volumes.muted ? "Unmute audio" : "Mute audio"}
          className="atelier-glass-icon flex h-11 w-11 items-center justify-center transition"
        >
          {volumes.muted ? (
            <VolumeX size={18} aria-hidden="true" />
          ) : (
            <Volume2 size={18} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          data-testid="main-menu-settings"
          onClick={() => setScreen("settings")}
          aria-label="Settings"
          title="Settings"
          className="atelier-glass-icon flex h-11 w-11 items-center justify-center transition"
        >
          <Settings size={18} aria-hidden="true" />
        </button>
      </header>

      {/* Hero emblem & wordmark */}
      <section className="relative z-10 mx-auto my-auto flex w-full max-w-md flex-col items-center py-6 text-center">
        <TalentScoutCrest size={78} className="mb-4" />
        <p className="dossier-eyebrow">Football Scouting Career</p>
        <h1 className="mt-2 text-5xl font-extrabold leading-[0.98] tracking-tight text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)] sm:text-6xl">
          Talent<span className="text-[var(--primary)]">Scout</span>
        </h1>
        <p className="mt-3 max-w-xs text-sm font-medium leading-relaxed text-[#d7e2d9] sm:text-base">
          Spot greatness before anyone else.
        </p>

        {careerDismissal && (
          <section
            aria-labelledby="ironman-recap-title"
            role="status"
            className="atelier-card mt-5 w-full p-4 text-left text-zinc-100"
          >
            <h2 id="ironman-recap-title" className="text-lg font-extrabold text-white">Ironman career ended</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#c9d6cc]">
              {careerDismissal.clubName} dismissed {careerDismissal.scoutName} after Season {careerDismissal.season} · Week {careerDismissal.week}.
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={dismissCareerDismissal}>
              Dismiss recap
            </Button>
          </section>
        )}
        {loadError && (
          <p role="alert" className="mt-4 w-full rounded-2xl border border-rose-400/40 bg-rose-950/85 p-3 text-xs text-rose-100 backdrop-blur-md">
            {loadError}
          </p>
        )}
      </section>

      {/* Bottom thumb-zone action deck */}
      <section className="relative z-10 mx-auto w-full max-w-md">
        {!showLoadPicker ? (
          <div className="flex flex-col gap-3" data-testid="main-menu-actions">
            {hasLoadableSave && continueSave ? (
              <>
                <div className="atelier-card-active p-4 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="dossier-eyebrow">Resume Career</p>
                      <p className="mt-0.5 truncate text-base font-extrabold text-white">
                        {continueSave.scoutName || continueSave.name}
                      </p>
                      <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
                        Season {continueSave.season} · Week {continueSave.week}
                      </p>
                    </div>
                    <Badge variant="gold" className="shrink-0">
                      {getSaveSourceLabel(continueSave.source)}
                    </Badge>
                  </div>
                  <Button
                    variant="default"
                    size="lg"
                    className="mt-3.5 w-full justify-between rounded-xl text-sm font-extrabold uppercase tracking-[0.06em]"
                    onClick={() => void handleContinue()}
                  >
                    <span>
                      {continueSave.recovery
                        ? "Continue from Backup"
                        : continueSave.localUnavailable
                          ? "Continue from Cloud"
                          : "Continue Career"}
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    variant="outline"
                    size="default"
                    className="w-full"
                    onClick={() => openCareerSetup(false)}
                  >
                    <Plus size={16} aria-hidden="true" />
                    New Career
                  </Button>
                  <Button
                    variant="outline"
                    size="default"
                    className="w-full"
                    disabled={!hasSaveEntries}
                    onClick={() => setShowLoadPicker(true)}
                  >
                    <FolderOpen size={16} aria-hidden="true" />
                    Load Saves
                  </Button>
                </div>
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => openCareerSetup(true)}
                    className="min-h-10 px-2 text-xs font-semibold text-[#c5d4c8] underline-offset-4 transition hover:text-white hover:underline"
                  >
                    Custom Setup
                  </button>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setScreen("futureRoadmap")}
                    className="min-h-10 px-2 text-xs font-semibold text-[#c5d4c8] underline-offset-4 transition hover:text-white hover:underline"
                  >
                    What&apos;s Coming
                  </button>
                </div>
              </>
            ) : (
              <>
                <Button
                  variant="default"
                  size="lg"
                  className="min-h-[56px] w-full justify-center gap-2 rounded-2xl text-base font-extrabold uppercase tracking-[0.06em]"
                  onClick={() => openCareerSetup(false)}
                >
                  <span>Start Career</span>
                  <ChevronRight size={19} aria-hidden="true" />
                </Button>
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => openCareerSetup(true)}
                    className="min-h-10 px-2 text-xs font-semibold text-[#c5d4c8] underline-offset-4 transition hover:text-white hover:underline"
                  >
                    Custom Setup
                  </button>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setScreen("futureRoadmap")}
                    className="min-h-10 px-2 text-xs font-semibold text-[#c5d4c8] underline-offset-4 transition hover:text-white hover:underline"
                  >
                    What&apos;s Coming
                  </button>
                  {hasSaveEntries && (
                    <>
                      <span className="text-white/20" aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setShowLoadPicker(true)}
                        className="min-h-10 px-2 text-xs font-semibold text-[#c5d4c8] underline-offset-4 transition hover:text-white hover:underline"
                      >
                        Load Career
                      </button>
                    </>
                  )}
                </div>
              </>
            )}

            {continueSave?.recovery && (
              <div
                className="flex gap-2 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 p-3 text-left backdrop-blur-md"
                role="status"
              >
                <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-amber-100">
                  Your newest local save could not be verified, so Continue will use the last safe backup.
                </p>
              </div>
            )}
            {continueSave?.localUnavailable && !continueSave.recovery && (
              <div
                className="flex gap-2 rounded-2xl border border-sky-400/35 bg-sky-400/10 p-3 text-left backdrop-blur-md"
                role="status"
              >
                <Cloud size={16} className="mt-0.5 shrink-0 text-sky-300" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-sky-100">
                  Local save unavailable — Continue will restore your verified cloud copy.
                </p>
              </div>
            )}
            {!hasLoadableSave && compatibleSaveSlots.some((save) => save.unavailable) && (
              <div
                className="flex gap-2 rounded-2xl border border-rose-400/35 bg-rose-400/10 p-3 text-left backdrop-blur-md"
                role="alert"
              >
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-300" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-rose-100">
                  No safe copy can be loaded. Open Load Saves to inspect.
                </p>
              </div>
            )}
            {!IS_YOUTH_EARLY_ACCESS && (
              <Button
                variant="outline"
                size="default"
                className="w-full"
                onClick={() => setScreen("scenarioSelect")}
              >
                Scenarios
              </Button>
            )}
            {!IS_YOUTH_EARLY_ACCESS && pendingScenario && (
              <div className="atelier-card px-3.5 py-2.5 text-left">
                <p className="text-xs font-bold text-[var(--accent)]">
                  Pending scenario: {pendingScenario.name}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                  Use Scenarios to continue it, or Start Career for a standard run.
                </p>
              </div>
            )}
            {IS_YOUTH_EARLY_ACCESS && unsupportedSaveCount > 0 && (
              <p className="rounded-xl border border-[var(--border)] bg-[rgba(15,23,18,0.75)] px-3 py-2 text-center text-[11px] text-[var(--muted-foreground)]">
                {unsupportedSaveCount} career save{unsupportedSaveCount === 1 ? "" : "s"} from another path safely stored.
              </p>
            )}
            {cloudAuthAvailable && (
              <div className="mt-1 flex flex-col items-center gap-1.5">
                {isAuthLoading ? (
                  <p className="text-xs text-[var(--muted-foreground)]">Checking cloud account…</p>
                ) : isAuthenticated ? (
                  <>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Signed in as {displayName ?? "Scout"} · {cloudSaveEnabled ? BETA_CLOUD_SAVES_MESSAGE : "Cloud sync off"}
                    </p>
                    <button
                      onClick={() => void signOut()}
                      className="flex items-center gap-1 text-xs text-zinc-400 transition hover:text-white"
                    >
                      <LogOut size={11} aria-hidden="true" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setShowAuthModal(true)}>
                    Sign In for Cloud Sync
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="atelier-card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="dossier-eyebrow">Saved Careers</p>
                <h2 className="text-lg font-extrabold text-white">Load Career</h2>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeleteConfirmSlot(null);
                  setShowLoadPicker(false);
                }}
              >
                Back
              </Button>
            </div>

            {autosave && (
              <div className="space-y-1.5">
                <SaveSlotCard
                  save={autosave}
                  label="Autosave"
                  onLoad={() => void handleLoad(autosave.slot)}
                  onDelete={() => setDeleteConfirmSlot(autosave.slot)}
                  formatDate={formatDate}
                />
                {deleteConfirmSlot === autosave.slot && (
                  <InlineDeleteConfirm
                    label="Autosave"
                    isLoading={deletingSlot === autosave.slot}
                    onCancel={() => setDeleteConfirmSlot(null)}
                    onConfirm={() => void handleDelete(autosave.slot)}
                  />
                )}
              </div>
            )}

            {manualSaves.map((save) => (
              <div key={save.slot} className="space-y-1.5">
                <SaveSlotCard
                  save={save}
                  label={save.name}
                  onLoad={() => void handleLoad(save.slot)}
                  onDelete={() => setDeleteConfirmSlot(save.slot)}
                  formatDate={formatDate}
                />
                {deleteConfirmSlot === save.slot && (
                  <InlineDeleteConfirm
                    label={save.name}
                    isLoading={deletingSlot === save.slot}
                    onCancel={() => setDeleteConfirmSlot(null)}
                    onConfirm={() => void handleDelete(save.slot)}
                  />
                )}
              </div>
            ))}

            {compatibleSaveSlots.length === 0 && (
              <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                No career saves found yet.
              </p>
            )}
          </div>
        )}
      </section>

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
      />

      {saveConflict && conflictCopy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="main-menu-save-conflict-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isResolvingSaveConflict) {
              setConflictError(null);
              dismissSaveConflict();
            }
          }}
        >
          <div className="w-full max-w-lg space-y-4 rounded-xl border border-amber-500/35 bg-[#121413] p-5 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                size={18}
                className="mt-0.5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2
                  id="main-menu-save-conflict-title"
                  className="text-base font-semibold text-amber-100"
                >
                  Save Conflict Detected
                </h2>
                <p className="text-xs leading-relaxed text-amber-200/90">
                  {conflictCopy.description}
                </p>
              </div>
            </div>

            {conflictError && (
              <div
                className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
                role="alert"
              >
                {conflictError}
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-zinc-800 bg-[#0c0c0c] p-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                  {saveConflict.conflict.local.steamDigest ? "Steam version" : "This device"}
                </p>
                <p className="mt-1.5 text-xs text-zinc-100">
                  {saveConflict.conflict.local.preview}
                </p>
                <p className="mt-1.5 text-xs text-zinc-400">
                  {formatDate(saveConflict.conflict.local.timestamp)}
                </p>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-[#0c0c0c] p-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                  {getSaveSourceLabel(saveConflict.conflict.cloud.source)}
                </p>
                <p className="mt-1.5 text-xs text-zinc-100">
                  {saveConflict.conflict.cloud.preview}
                </p>
                <p className="mt-1.5 text-xs text-zinc-400">
                  {formatDate(saveConflict.conflict.cloud.timestamp)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={isResolvingSaveConflict}
                onClick={() => void handleResolveConflict("local")}
              >
                {isResolvingSaveConflict ? (
                  <Loader2 size={14} className="mr-1.5 animate-spin" aria-hidden="true" />
                ) : null}
                {conflictCopy.keep}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={isResolvingSaveConflict}
                onClick={() => void handleResolveConflict(saveConflict.conflict.cloud.source)}
              >
                {conflictCopy.useCloud}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={isResolvingSaveConflict}
                onClick={() => {
                  setConflictError(null);
                  dismissSaveConflict();
                }}
                className="text-zinc-300 hover:text-white"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

// ─── SaveSlotCard ─────────────────────────────────────────────────────────────

function InlineDeleteConfirm({
  label,
  isLoading,
  onConfirm,
  onCancel,
}: {
  label: string;
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2">
      <p className="flex-1 text-xs text-amber-200">
        Delete {label} and its recovery copies from this device? Cloud deletion will be queued if sync is enabled.
      </p>
      <Button
        size="sm"
        variant="destructive"
        onClick={onConfirm}
        disabled={isLoading}
        className="h-7 px-2 text-xs"
      >
        {isLoading ? (
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
        ) : (
          "Delete"
        )}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={onCancel}
        disabled={isLoading}
        className="h-7 px-2 text-xs"
      >
        Cancel
      </Button>
    </div>
  );
}

function SaveSlotCard({
  save,
  label,
  onLoad,
  onDelete,
  formatDate,
}: {
  save: SaveSlotSummary;
  label: string;
  onLoad: () => void;
  onDelete: () => void;
  formatDate: (ts: number) => string;
}) {
  const isUnavailable = Boolean(save.unavailable);
  const statusId = `main-menu-save-${save.slot}-${save.source}-status`;
  const loadLabel = save.recovery
    ? `Load ${label} from verified backup`
    : save.localUnavailable
      ? `Load ${label} from cloud recovery`
      : `Load ${label}`;

  return (
    <Card
      className={`transition ${
        isUnavailable
          ? "border-red-500/25 bg-red-950/10"
          : "hover:border-emerald-500/50"
      }`}
    >
      <CardContent className="flex items-center justify-between p-4">
        <button
          onClick={onLoad}
          disabled={isUnavailable}
          aria-label={loadLabel}
          aria-describedby={
            save.recovery || save.unavailable || save.localUnavailable
              ? statusId
              : undefined
          }
          className="min-w-0 flex-1 text-left disabled:cursor-not-allowed"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-white">{label}</p>
            <Badge variant="secondary" className="text-[10px] uppercase">
              {getSaveSourceLabel(save.source)}
            </Badge>
            {save.recovery && (
              <Badge className="border border-amber-400/30 bg-amber-400/10 text-[10px] text-amber-300">
                Verified backup
              </Badge>
            )}
            {save.unavailable && (
              <Badge className="border border-red-400/30 bg-red-400/10 text-[10px] text-red-300">
                {unavailableSaveLabel(save.unavailable)}
              </Badge>
            )}
            {save.localUnavailable && (
              <Badge className="border border-sky-400/30 bg-sky-400/10 text-[10px] text-sky-300">
                Cloud recovery
              </Badge>
            )}
          </div>
          {save.season > 0 && <p className="text-xs text-zinc-400">
            {save.scoutName} &middot; {save.specialization} &middot; S
            {save.season} W{save.week}
          </p>}
          {save.season > 0 && <p className="text-xs text-zinc-500">
            Rep: {Math.round(save.reputation)} &middot; {formatDate(save.savedAt)}
          </p>}
          {(save.recovery || save.unavailable || save.localUnavailable) && (
            <span
              id={statusId}
              className={`mt-1.5 block text-xs leading-relaxed ${
                save.unavailable
                  ? "text-red-300"
                  : save.localUnavailable
                    ? "text-sky-300"
                    : "text-amber-300"
              }`}
              role="status"
            >
              {save.unavailable
                ? save.unavailable.message
                : save.localUnavailable
                  ? "The local copy is unavailable; this verified remote copy can still be loaded."
                  : save.recovery?.message ??
                    "The newest generation is damaged; this is the last verified backup."}
            </span>
          )}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="ml-3 rounded p-1.5 text-zinc-500 transition hover:bg-red-500/10 hover:text-red-400"
          aria-label={`Delete ${label}`}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </CardContent>
    </Card>
  );
}
