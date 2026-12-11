"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { setRendererDiagnosticContext } from "@/lib/rendererDiagnostics";
import dynamic from "next/dynamic";
import { useShallow } from "zustand/react/shallow";
import { useMenuGameStore as useGameStore, type GameScreen } from "@/stores/gameStoreCore";
import { resolveGameScreenForBuild } from "@/stores/gameScreenScope";
import { SettingsApplier } from "@/components/game/SettingsApplier";
import { useKeyboardNav, setFeedbackOpenHandler, setQuickSaveHandler } from "@/lib/useKeyboardNav";
import { GameScreenLoading } from "@/components/game/GameScreenLoading";
import { ScreenErrorBoundary } from "@/components/game/ScreenErrorBoundary";
import { useSettingsStore } from "@/stores/settingsStore";
import { selectNextCareerMoment } from "@/engine/career/careerMoments";


// Test tooling can hydrate the full store before the first career exists.
if (typeof window !== "undefined" &&
    (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_E2E_BRIDGE === "true")) {
  void import("@/stores/gameStore");
}

const WorkspaceScreen = dynamic(
  () => import("@/components/game/WorkspaceScreen").then(module => module.WorkspaceScreen),
  { ssr: false, loading: GameScreenLoading },
);

const QuickSaveManager = dynamic(
  () => import("@/components/game/SaveLoadModal").then((mod) => mod.SaveLoadModal),
  { ssr: false },
);
const ClosedAgencyArchive = dynamic(
  () => import("@/components/game/agency/ClosedAgencyArchive").then(module => module.ClosedAgencyArchive),
  { ssr: false, loading: GameScreenLoading },
);

function DialogLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 px-4 text-sm text-zinc-200 backdrop-blur-sm"
    >
      Loading dialog&hellip;
    </div>
  );
}

// Keep the route shell small. The immediately requested menu is its own chunk,
// followed by career creation and the primary dashboard only when selected.
const MainMenu = dynamic(
  () => import("@/components/game/MainMenu").then((module) => module.MainMenu),
  { ssr: false, loading: GameScreenLoading },
);
const NewGameScreen = dynamic(
  () => import("@/components/game/NewGameScreen").then((module) => module.NewGameScreen),
  { ssr: false, loading: GameScreenLoading },
);
// Optional UI runtimes are isolated from both the menu and workspace chunks.
const AchievementRuntime = dynamic(
  () => import("@/components/game/AchievementRuntime").then((module) => module.AchievementRuntime),
  { ssr: false },
);
const TutorialRuntime = dynamic(
  () => import("@/components/game/tutorial/TutorialRuntime").then((module) => module.TutorialRuntime),
  { ssr: false },
);
const AuthRuntime = dynamic(
  () => import("@/components/game/AuthRuntime").then((module) => module.AuthRuntime),
  { ssr: false },
);
const PersistenceRuntime = dynamic(
  () => import("@/components/game/PersistenceRuntime").then((module) => module.PersistenceRuntime),
  { ssr: false },
);
const MobileRuntime = dynamic(
  () => import("@/components/game/MobileRuntime").then((module) => module.MobileRuntime),
  { ssr: false },
);
const ScreenMusicRuntime = dynamic(
  () => import("@/components/game/ScreenMusicRuntime").then((module) => module.ScreenMusicRuntime),
  { ssr: false },
);
const Celebration = dynamic(
  () => import("@/components/game/effects/Celebration").then((module) => module.Celebration),
  { ssr: false, loading: DialogLoading },
);
const CareerMomentOverlay = dynamic(
  () => import("@/components/game/consequence-cinema/CareerMomentOverlay")
    .then((module) => module.CareerMomentOverlay),
  { ssr: false, loading: DialogLoading },
);
const InsightPayoff = dynamic(
  () => import("@/components/game/InsightPayoff").then((module) => module.InsightPayoff),
  { ssr: false, loading: DialogLoading },
);
const ScenarioOutcomeOverlay = dynamic(
  () => import("@/components/game/ScenarioOutcomeOverlay").then((module) => module.ScenarioOutcomeOverlay),
  { ssr: false, loading: DialogLoading },
);
const FeedbackModal = dynamic(
  () => import("@/components/game/FeedbackModal").then((module) => module.FeedbackModal),
  { ssr: false, loading: DialogLoading },
);

function ScreenContent({ currentScreen }: { currentScreen: GameScreen }) {
  if (currentScreen === "mainMenu") return <MainMenu />;
  if (currentScreen === "newGame") return <NewGameScreen />;
  return <WorkspaceScreen currentScreen={currentScreen} fallback={<MainMenu />} />;
}

function ActiveScreen({ onSave }: { onSave: () => void }) {
  const { currentScreen, hasActiveCareer, bankrupt, setScreen } = useGameStore(useShallow((state) => ({
    currentScreen: state.currentScreen,
    hasActiveCareer: state.gameState !== null,
    bankrupt: state.gameState?.finances?.agencySolvency?.status === "bankrupt",
    setScreen: state.setScreen,
  })));
  const resolvedScreen = resolveGameScreenForBuild(currentScreen, hasActiveCareer);
  const screenRef = useRef<HTMLDivElement>(null);
  const previousScreen = useRef(resolvedScreen);
  const keyboardInput = useRef(false);

  useEffect(() => {
    const keyboard = () => { keyboardInput.current = true; };
    const pointer = () => { keyboardInput.current = false; };
    const click = (event: MouseEvent) => { keyboardInput.current = event.detail === 0; };
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("keydown", keyboard, true);
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("click", click, true);
    };
  }, []);

  useEffect(() => {
    const changed = previousScreen.current !== resolvedScreen;
    previousScreen.current = resolvedScreen;
    const screen = screenRef.current;
    if (!changed || !keyboardInput.current || !screen) return;

    // Workspaces mount through dynamic imports. Follow the landmark into the
    // new tree after its real contents arrive, and leave explicit focus alone.
    const focusWorkspace = () => {
      if (!keyboardInput.current || document.activeElement !== document.body) return true;
      const target = screen.querySelector<HTMLElement>("main");
      if (!target) return false;
      if (target.tabIndex < 0) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      return document.activeElement === target;
    };
    if (focusWorkspace()) return;
    const observer = new MutationObserver(() => {
      if (focusWorkspace()) observer.disconnect();
    });
    observer.observe(screen, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [resolvedScreen]);

  useEffect(() => {
    if (resolvedScreen !== currentScreen) {
      setScreen(resolvedScreen);
    }
  }, [currentScreen, resolvedScreen, setScreen]);

  if (bankrupt && resolvedScreen !== "mainMenu" && resolvedScreen !== "newGame" && resolvedScreen !== "scenarioSelect") {
    return <ClosedAgencyArchive onSave={onSave} />;
  }

  return (
    <div
      key={resolvedScreen}
      ref={screenRef}
      data-game-screen={resolvedScreen}
      className="game-screen-enter"
    >
      {resolvedScreen === "openingDiscovery" && (
        <div id="game-mentor-standalone" className="mx-auto max-w-6xl px-4 pt-3 empty:hidden sm:px-8" />
      )}
      <ScreenContent currentScreen={resolvedScreen} />
    </div>
  );
}

export default function Home() {
  const diagnostics = useGameStore(useShallow((state) => ({
    screen: state.currentScreen,
    week: state.gameState?.currentWeek,
    season: state.gameState?.currentSeason,
    specialization: state.gameState?.scout.primarySpecialization,
    workerRoute: state.lastWeeklyExecutionRoute,
  })));
  useEffect(() => {
    setRendererDiagnosticContext(diagnostics);
    return () => setRendererDiagnosticContext({});
  }, [diagnostics]);
  const activeCareerId = useGameStore((s) => s.gameState?.finances?.agencySolvency?.status === "bankrupt" ? undefined : s.gameState?.scout.id);
  const setScreen = useGameStore((s) => s.setScreen);
  const pendingCelebration = useGameStore((s) => s.pendingCelebration);
  const hasWeekSummary = useGameStore((s) => s.lastWeekSummary !== null);
  const dismissCelebration = useGameStore((s) => s.dismissCelebration);
  const careerMoments = useGameStore((s) => s.gameState?.careerMoments);
  const hasCareerStoryArchive = useGameStore((s) => s.gameState?.scout.primarySpecialization === "youth");
  const viewingArchiveLink = useGameStore((s) =>
    (s.currentScreen === "career" && s.requestedCareerMomentId !== null)
    || (s.currentScreen === "reportHistory" && s.requestedReportId !== null && !!s.gameState?.reports[s.requestedReportId]),
  );
  const openCareerMomentArchive = useGameStore((s) => s.openCareerMomentArchive);
  const acknowledgeCareerMoment = useGameStore((s) => s.acknowledgeCareerMoment);
  const suppressCareerMoments = useGameStore((s) => s.suppressCareerMoments);
  const suppressCareerMoment = useGameStore((s) => s.suppressCareerMoment);
  const lastInsightResult = useGameStore((s) => s.lastInsightResult);
  const dismissInsightResult = useGameStore((s) => s.dismissInsightResult);
  const hasScenarioOutcome = useGameStore(
    (s) => s.scenarioOutcome !== null && s.scenarioOutcomeScenarioId !== null,
  );
  const [saveMessage, setSaveMessage] = useState("");
  const saving = useRef(false);
  const [chooseSaveSlot, setChooseSaveSlot] = useState(false);
  useEffect(() => {
    const save = async () => {
      const store = useGameStore.getState();
      if (!store.gameState || saving.current || store.isSaving) return;
      saving.current = true;
      setSaveMessage("Saving career…");
      try {
        const { availableQuickSaveSlot } = await import("@/lib/quickSave");
        const slot = await availableQuickSaveSlot();
        if (slot === null) {
          setSaveMessage("");
          setChooseSaveSlot(true);
          return;
        }
        await store.saveToSlot(slot, `Save ${slot}`);
        setSaveMessage(`Saved to slot ${slot}`);
      } catch {
        setSaveMessage("Could not save your career. Please try again.");
      } finally {
        saving.current = false;
      }
    };
    setQuickSaveHandler(() => void save());
    return () => setQuickSaveHandler(null);
  }, []);
  useEffect(() => {
    if (!saveMessage || saving.current) return;
    const timeout = window.setTimeout(() => setSaveMessage(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [saveMessage]);
  const cinematicMoments = useSettingsStore((s) => s.cinematicMoments);
  const autoOpenCareerDefiningMoments = useSettingsStore(
    (s) => s.autoOpenCareerDefiningMoments,
  );
  const nextCareerMoment = selectNextCareerMoment(careerMoments, {
    cinematicMoments,
    allowMinor: cinematicMoments === "full",
  });

  useEffect(() => {
    if (cinematicMoments === "off" && careerMoments?.pending.length) {
      suppressCareerMoments("Cinematic moments are disabled in settings.");
      return;
    }
    if (
      nextCareerMoment?.magnitude === "careerDefining"
      && !autoOpenCareerDefiningMoments
    ) {
      suppressCareerMoment(
        nextCareerMoment.id,
        "Automatic career-defining moments are disabled in settings.",
      );
    }
  }, [
    autoOpenCareerDefiningMoments,
    careerMoments?.pending.length,
    cinematicMoments,
    nextCareerMoment?.id,
    nextCareerMoment?.magnitude,
    suppressCareerMoment,
    suppressCareerMoments,
  ]);

  // Feedback modal state (opened via F1 or Settings)
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  // Register the F1 → feedback handler
  const openFeedback = useCallback(() => setIsFeedbackOpen(true), []);
  useEffect(() => {
    setFeedbackOpenHandler(openFeedback);
    return () => setFeedbackOpenHandler(null);
  }, [openFeedback]);

  // ScreenErrorBoundary recovery: navigate back to dashboard
  const handleErrorRecover = useCallback(() => {
    setScreen("dashboard");
  }, [setScreen]);

  // Warm the six permanent Youth Scout workspaces once a career is active.
  // These are primary navigation, not speculative features: fetching their
  // small split chunks while the player reads the Desk prevents first-visit
  // stalls without inflating /play startup.
  useEffect(() => {
    if (!activeCareerId || typeof window === "undefined") return;
    let cancelled = false;
    void import("@/lib/weeklySimulationWorkerClient").then(
      ({ warmWeeklySimulationWorker }) => {
        if (!cancelled) warmWeeklySimulationWorker();
      },
    );
    const prefetch = () => {
      if (cancelled) return;
      const career = useGameStore.getState().gameState;
      if (career) {
        void import("@/lib/weeklySimulationWorkerClient").then(
          ({ primeWeeklySimulationWorker }) => {
            if (!cancelled) primeWeeklySimulationWorker(career);
          },
        );
      }
      void Promise.all([
        import("@/components/game/CalendarScreen"),
        import("@/components/game/YouthScoutingScreen"),
        import("@/components/game/ReportHistory"),
        import("@/components/game/InternationalScreen"),
        import("@/components/game/CareerScreen"),
      ]);
    };
    const timeoutId = window.setTimeout(prefetch, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [activeCareerId]);

  // Register global keyboard shortcuts (Esc, 1-8, Space, ?, F1).
  // Called here — at the root — so the listener is active on every screen.
  useKeyboardNav();

  // A single modal owner prevents competing focus traps. Lower-priority
  // moments remain queued and present after the active layer closes.
  const showCelebration = Boolean(activeCareerId && pendingCelebration && !hasWeekSummary);
  const showInsight = Boolean(activeCareerId && lastInsightResult && !hasWeekSummary && !showCelebration);
  const showScenario = Boolean(
    activeCareerId
    && hasScenarioOutcome
    && !hasWeekSummary
    && !showCelebration
    && !showInsight,
  );
  const showFeedback = Boolean(
    isFeedbackOpen
    && !hasWeekSummary
    && !showCelebration
    && !showInsight
    && !showScenario,
  );
  const showCareerMoment = Boolean(
    activeCareerId && nextCareerMoment && !viewingArchiveLink
    && !hasWeekSummary
    && !showCelebration
    && !showInsight
    && !showScenario
    && !isFeedbackOpen
    && (nextCareerMoment.magnitude !== "careerDefining" || autoOpenCareerDefiningMoments),
  );

  return (
    <>
      <div role="status" className={saveMessage ? "fixed bottom-4 right-4 z-50 rounded-md bg-[var(--background)] px-4 py-2 text-sm shadow-lg" : "sr-only"}>
        {saveMessage}
      </div>
      {/* Auth is optional gameplay infrastructure. Initialize it after the
          route shell so Supabase does not block the first workspace render. */}
      {chooseSaveSlot && <QuickSaveManager isOpen onClose={() => setChooseSaveSlot(false)} />}
      <AuthRuntime />
      <PersistenceRuntime />
      <MobileRuntime />
      <ScreenMusicRuntime />
      {/* SettingsApplier applies CSS classes to <html> for font size,
          colorblind filters, and reduced motion. Renders no visible UI. */}
      <SettingsApplier />
      <ScreenErrorBoundary onRecover={handleErrorRecover}>
        <ActiveScreen onSave={() => setChooseSaveSlot(true)} />
      </ScreenErrorBoundary>
      {/* Career-only runtimes keep tutorial and achievement state out of the
          launch path while retaining their existing priority and evaluation. */}
      {activeCareerId && (
        <>
          {!hasWeekSummary && !showCelebration && !showInsight && !showScenario && !showFeedback && !showCareerMoment && <TutorialRuntime />}
          <AchievementRuntime />
        </>
      )}
      {/* Celebration overlay — shows tier-appropriate animation on key milestones. */}
      {/* A completed week and its milestone are one sequence, not two stacked
          modal layers. Keep the celebration queued until the player closes the
          week summary so a late-loaded celebration cannot intercept that
          summary's controls or expose two aria-modal dialogs at once. */}
      {showCelebration && pendingCelebration && (
        <Celebration
          tier={pendingCelebration.tier}
          title={pendingCelebration.title}
          description={pendingCelebration.description}
          onDismiss={dismissCelebration}
        />
      )}
      {/* Insight payoff overlay — shows result after using an Insight action. */}
      {showInsight && lastInsightResult && (
        <InsightPayoff
          result={lastInsightResult}
          actionName={lastInsightResult.actionId?.replace(/([A-Z])/g, " $1").trim() ?? "Insight"}
          onDismiss={dismissInsightResult}
        />
      )}
      {/* Load the scenario overlay only after an outcome has been latched. */}
      {showScenario && <ScenarioOutcomeOverlay />}
      {/* Feedback modal — opened via F1 shortcut or Settings screen */}
      {showFeedback && (
        <FeedbackModal
          isOpen
          onClose={() => setIsFeedbackOpen(false)}
        />
      )}
      {showCareerMoment && nextCareerMoment && (
          <CareerMomentOverlay
            moment={nextCareerMoment}
            onDismiss={() => acknowledgeCareerMoment(nextCareerMoment.id)}
            hasCareerStoryArchive={hasCareerStoryArchive}
            onOpenArchive={() => openCareerMomentArchive(nextCareerMoment.id)}
          />
        )}
    </>
  );
}
