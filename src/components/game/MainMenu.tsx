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
  Cloud,
  Loader2,
  LogOut,
  Map,
  Settings,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ScreenBackground } from "@/components/ui/screen-background";
import { saveConflictCopy, unavailableSaveLabel } from "./saveConflictCopy";
import { APP_VERSION_LABEL } from "@/config/version";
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

  if (showSplash) {
    return (
      <main
        className="relative flex min-h-screen flex-col items-center justify-center bg-[#0a0a0a]"
        data-testid="main-menu-splash"
        aria-labelledby="talentscout-splash-title"
      >
        <ScreenBackground src="/images/backgrounds/loading.png" opacity={0.6} />
        <div className="relative z-10 animate-[splashFadeIn_800ms_ease-out_both] text-center">
          <h1
            id="talentscout-splash-title"
            className="mb-3 text-5xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)] sm:text-7xl"
          >
            Talent<span className="text-amber-400 drop-shadow-[0_0_24px_rgba(212,168,67,0.5)]">Scout</span>
          </h1>
          <p className="text-lg tracking-wide text-zinc-400 animate-[splashFadeIn_1000ms_ease-out_400ms_both] drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
            The scout&apos;s eye sees what others miss
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowSplash(false)}
          className="absolute bottom-6 right-6 z-10 min-h-11 rounded-lg border border-white/15 bg-black/35 px-4 text-sm font-medium text-zinc-300 backdrop-blur transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ring)]"
        >
          Skip intro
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
        className="relative flex min-h-screen flex-col items-center justify-center bg-[#0a0a0a]"
        aria-busy="true"
      >
        <ScreenBackground src="/images/backgrounds/menu-bg-1.png" opacity={0.8} />
        <div className="relative z-10">
          <Loader2 className="h-8 w-8 animate-spin text-[color:var(--primary)]" />
          <p className="mt-4 text-zinc-400">Loading save...</p>
        </div>
      </main>
    );
  }

  const conflictCopy = saveConflict && saveConflictCopy(saveConflict.conflict, getSaveSourceLabel(saveConflict.conflict.cloud.source));

  return (
    <main className="relative isolate flex min-h-dvh flex-col items-start justify-center bg-[var(--background)] px-6 pb-[calc(2.5rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-[calc(2.5rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-12 lg:px-24">
      <div className="absolute inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: "url('/images/backgrounds/activities/touchline-documentary.webp')" }} aria-hidden="true" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(16,20,17,.97)_0%,rgba(16,20,17,.88)_40%,rgba(16,20,17,.28)_100%)] max-sm:bg-black/65" aria-hidden="true" />
      {/* Title */}
      <div className="relative z-10 mb-8 max-w-2xl text-left md:mb-10">
        {IS_YOUTH_EARLY_ACCESS && (
          <Badge className="mb-5 rounded-none border-0 bg-transparent px-0 text-xs font-medium uppercase tracking-[0.16em] text-[var(--primary)]">
            Youth Scout Career · Early Access
          </Badge>
        )}
        <h1 className="mb-5 font-editorial text-5xl leading-none tracking-tight text-[var(--foreground)] sm:text-7xl lg:text-8xl">
          Talent <span className="text-[var(--primary)]">Scout</span>
        </h1>
        <p className="max-w-lg text-lg leading-relaxed text-zinc-200">
          {IS_YOUTH_EARLY_ACCESS
            ? "Discover young players. Build the evidence. Back your judgement."
            : "Football Scout Career Simulator"}
        </p>

      </div>

      {careerDismissal && (
        <section aria-labelledby="ironman-recap-title" role="status" className="relative z-10 mb-6 max-w-lg rounded-lg border border-white/20 bg-black/55 p-4 text-zinc-100">
          <h2 id="ironman-recap-title" className="font-editorial text-2xl">Ironman career ended</h2>
          <p className="mt-2 text-sm leading-relaxed">
            {careerDismissal.clubName} dismissed {careerDismissal.scoutName} after the season review.
            Season {careerDismissal.season} · Week {careerDismissal.week}
          </p>
          <p className="mt-2 text-sm leading-relaxed">Previous saves of this attempt open this recap. You can start a new career with the same seed.</p>
          <Button variant="outline" className="mt-3" onClick={dismissCareerDismissal}>Dismiss recap</Button>
        </section>
      )}
      {loadError && <p role="alert" className="relative z-10 mb-4 max-w-lg rounded-lg bg-black/75 p-3 text-sm text-rose-100">{loadError}</p>}

      {!showLoadPicker ? (
        <div
          className="relative z-10 flex w-full max-w-sm flex-col gap-2"
          data-testid="main-menu-actions"
        >
          <Button
            variant="default"
            size="lg"
            className={hasLoadableSave ? "w-full justify-between text-base" : "hidden"}
            disabled={!hasLoadableSave}
            onClick={() => void handleContinue()}
          >
            {continueSave?.recovery
              ? "Continue Career from Verified Backup"
              : continueSave?.localUnavailable
                ? "Continue Career from Cloud Recovery"
                : "Continue Career"}
          </Button>
          <Button
            size="lg"
            variant={hasLoadableSave ? "outline" : "default"}
            className="w-full justify-between text-base"
            onClick={() => {
              if (selectedScenarioId) {
                setSelectedScenario(null);
              }
              setScreen("newGame");
            }}
          >
            {IS_YOUTH_EARLY_ACCESS ? "Start Youth Scout Career" : "New Game"}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className={hasSaveEntries ? "w-full justify-between text-base" : "hidden"}
            disabled={!hasSaveEntries}
            onClick={() => setShowLoadPicker(true)}
          >
            Load Career
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="w-full text-base"
            data-testid="main-menu-settings"
            onClick={() => setScreen("settings")}
          >
            <Settings size={16} className="mr-2" aria-hidden="true" />
            Settings
          </Button>
          <Button
            variant="ghost"
            size="lg"
            className="w-full text-base text-zinc-300"
            onClick={() => setScreen("futureRoadmap")}
          >
            <Map size={16} className="mr-2" aria-hidden="true" />
            What&apos;s Coming
          </Button>

          <Button
            variant="ghost"
            size="lg"
            className="w-full text-base text-zinc-300"
            onClick={toggleMute}
            title={volumes.muted ? "Unmute audio" : "Mute audio"}
          >
            {volumes.muted ? (
              <VolumeX size={18} className="mr-2" aria-hidden="true" />
            ) : (
              <Volume2 size={18} className="mr-2" aria-hidden="true" />
            )}
            {volumes.muted ? "Unmute" : "Mute"}
          </Button>

          {continueSave?.recovery && (
            <div
              className="flex gap-2 rounded-lg border border-amber-400/25 bg-amber-400/10 p-3 text-left"
              role="status"
            >
              <ShieldCheck
                size={16}
                className="mt-0.5 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-amber-100">
                Your newest local save could not be verified, so Continue Career will use the last safe backup.
              </p>
            </div>
          )}
          {continueSave?.localUnavailable && !continueSave.recovery && (
            <div
              className="flex gap-2 rounded-lg border border-sky-400/25 bg-sky-400/10 p-3 text-left"
              role="status"
            >
              <Cloud
                size={16}
                className="mt-0.5 shrink-0 text-sky-300"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-sky-100">
                The local save is unavailable, so Continue Career will use the verified cloud copy.
              </p>
            </div>
          )}
          {!hasLoadableSave && compatibleSaveSlots.some((save) => save.unavailable) && (
            <div
              className="flex gap-2 rounded-lg border border-red-400/25 bg-red-400/10 p-3 text-left"
              role="alert"
            >
              <AlertTriangle
                size={16}
                className="mt-0.5 shrink-0 text-red-300"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-red-100">
                No safe copy can be loaded. Open Load Career to see which save needs attention.
              </p>
            </div>
          )}
          {!IS_YOUTH_EARLY_ACCESS && (
            <Button
              variant="outline"
              size="lg"
              className="w-full text-base"
              onClick={() => setScreen("scenarioSelect")}
            >
              Scenarios
            </Button>
          )}

          {!IS_YOUTH_EARLY_ACCESS && pendingScenario && (
            <div className="rounded-md border border-amber-500/20 bg-amber-500/10 px-3 py-2.5">
              <p className="text-xs font-medium text-amber-200">
                Pending scenario: {pendingScenario.name}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                Use Scenarios to continue it. New Game clears this selection and
                starts a standard career.
              </p>
            </div>
          )}

          {IS_YOUTH_EARLY_ACCESS && unsupportedSaveCount > 0 && (
            <p className="rounded-md border border-zinc-700/70 bg-zinc-900/80 px-3 py-2 text-center text-[11px] leading-relaxed text-zinc-400">
              {unsupportedSaveCount} career save{unsupportedSaveCount === 1 ? "" : "s"} from
              another scouting path {unsupportedSaveCount === 1 ? "is" : "are"} safely stored
              and hidden while you play as a Youth Scout.
            </p>
          )}

          {cloudAuthAvailable && (
            <div className="mt-2 flex flex-col items-center gap-1.5">
            {isAuthLoading ? (
              <p className="max-w-xs text-center text-xs text-zinc-500">
                Checking cloud account…
              </p>
            ) : isAuthenticated ? (
              <>
                <p className="text-xs text-zinc-400">
                  Signed in as {displayName ?? "Scout"}
                </p>
                <p className="max-w-xs text-center text-xs text-zinc-500">
                  {cloudSaveEnabled
                    ? BETA_CLOUD_SAVES_MESSAGE
                    : "Signed in. Turn on cloud saves in Settings to sync this device."}
                </p>
                {isAuthenticated && (
                  <button
                    onClick={() => void signOut()}
                    className="flex items-center gap-1 text-xs text-zinc-600 transition hover:text-zinc-400"
                  >
                    <LogOut size={11} aria-hidden="true" />
                    Sign Out {displayName ? `(${displayName})` : ""}
                  </button>
                )}
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setShowAuthModal(true)}
                >
                  Sign In
                </Button>
                <p className="max-w-xs text-center text-xs text-zinc-500">
                  Sign in to connect a cloud account. Turn on Cloud Save Sync in
                  Settings when you want this device to sync.
                </p>
              </>
            )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative z-10 w-full max-w-md space-y-3 px-4">
          <h2 className="text-center text-lg font-semibold text-white">
            Load Career
          </h2>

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
            <p className="text-center text-sm text-zinc-500">
              No Youth Scout career saves found.
            </p>
          )}

          {IS_YOUTH_EARLY_ACCESS && unsupportedSaveCount > 0 && (
            <p className="text-center text-xs leading-relaxed text-zinc-500">
              Saves from other scouting careers remain safely stored and will reappear when those careers are available.
            </p>
          )}

          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              setDeleteConfirmSlot(null);
              setShowLoadPicker(false);
            }}
          >
            Back
          </Button>
        </div>
      )}

      <p className="relative z-10 mt-10 text-xs text-zinc-400">
        {APP_VERSION_LABEL} — The scout&apos;s eye sees what others miss
      </p>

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
