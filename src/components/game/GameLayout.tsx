"use client";

import { formatStanding } from "@/engine/career/standingDisplay";

import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useShallow } from "zustand/react/shallow";
import { useGameStore, type GameScreen } from "@/stores/gameStore";
import { useTutorialStore, type TutorialSequenceId } from "@/stores/tutorialStore";
import { allowsFiledCaseReview, shouldLockGuidedNavigation } from "@/components/game/tutorial/guidedSession";
import { ScreenHelpButton } from "@/components/game/tutorial/ScreenHelpButton";
import { GuidedChecklist } from "@/components/game/tutorial/GuidedChecklist";
import { ScoutAvatar } from "@/components/game/ScoutAvatar";
import { useAudio } from "@/lib/audio/useAudio";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import {
  shouldShowYouthInbox,
  shouldShowYouthWorldCareer,
} from "@/lib/youthFirstHour";
import {
  collectYouthCasePlayerIds,
  shouldShowYouthInboxMessage,
} from "@/engine/youth/youthCaseFocus";
import { useDialogFocusTrap } from "@/lib/a11y/useDialogFocusTrap";
import { getCareerElapsedWeeks } from "@/engine/core/gameDate";
import { AGENCY_CASH_FLOOR, AGENCY_INSOLVENT_CLOSES, agencyCash } from "@/engine/finance/agencySolvency";
import { selectLatestReportsByCase } from "@/engine/reports/reportAccountability";
import {
  getYouthEarlyAccessNavigationEntries,
  getYouthEarlyAccessWorkspaceParent,
} from "@/stores/gameScreenScope";
import {
  LayoutDashboard,
  Calendar,
  CalendarDays,
  Users,
  FileText,
  Briefcase,
  Network,
  Mail,
  Settings,
  ChevronRight,
  UserCheck,
  Globe,
  Trophy,
  Award,
  BarChart3,
  GraduationCap,
  Wallet,
  Book,
  Medal,
  Wrench,
  Building2,
  X,
  BookOpen,
  Swords,
  Lock,
  Activity,
  Menu,
  Bell,
} from "lucide-react";

// ─── Sectioned Navigation ────────────────────────────────────────────────────

interface NavSection {
  label: string | null; // null = no header (utility section)
  items: { screen: GameScreen; label: string; icon: React.ElementType }[];
}

const YOUTH_NAV_ICONS: Partial<Record<GameScreen, React.ElementType>> = {
  dashboard: LayoutDashboard,
  calendar: Calendar,
  youthScouting: GraduationCap,
  reportHistory: FileText,
  internationalView: Globe,
  career: Briefcase,
  handbook: Book,
  settings: Settings,
};

function getYouthNavItems(
  group: "workspace" | "support",
): NavSection["items"] {
  return getYouthEarlyAccessNavigationEntries(group).map((entry) => ({
    ...entry,
    icon: YOUTH_NAV_ICONS[entry.screen] ?? LayoutDashboard,
  }));
}

const YOUTH_WORKSPACE_ITEMS = getYouthNavItems("workspace");
const YOUTH_SUPPORT_ITEMS = getYouthNavItems("support");

function getNavSections(specialization: string, youthEarlyAccess: boolean): NavSection[] {
  if (youthEarlyAccess) {
    return [
      { label: "Scout workspace", items: YOUTH_WORKSPACE_ITEMS },
      { label: "Support", items: YOUTH_SUPPORT_ITEMS },
    ];
  }

  const isYouth = specialization === "youth";
  return [
    {
      label: "Scouting",
      items: [
        { screen: "dashboard", label: "Dashboard", icon: LayoutDashboard },
        { screen: "calendar", label: "Calendar", icon: Calendar },
        ...(isYouth
          ? [{ screen: "youthScouting" as GameScreen, label: "Youth Hub", icon: GraduationCap }]
          : [{ screen: "playerDatabase" as GameScreen, label: "Players", icon: Users }]),
        { screen: "fixtureBrowser", label: "Fixtures", icon: CalendarDays },
        { screen: "reportHistory", label: "Reports", icon: FileText },
      ],
    },
    {
      label: "Career",
      items: [
        { screen: "career", label: "My Scout", icon: Briefcase },
        { screen: "performance", label: "Performance", icon: Activity },
        { screen: "equipment", label: "Equipment", icon: Wrench },
        { screen: "training", label: "Training", icon: BookOpen },
        { screen: "finances", label: "Finances", icon: Wallet },
        { screen: "agency", label: "Agency", icon: Building2 },
        { screen: "alumniDashboard", label: "Player portfolio", icon: Award },
      ],
    },
    {
      label: "World",
      items: [
        ...(isYouth
          ? [{ screen: "playerDatabase" as GameScreen, label: "Players", icon: Users }]
          : [{ screen: "youthScouting" as GameScreen, label: "Youth Hub", icon: GraduationCap }]),
        { screen: "discoveries", label: "Discoveries", icon: Trophy },
        { screen: "network", label: "Scout Network", icon: Network },
        { screen: "rivals", label: "Rivals", icon: Swords },
        { screen: "npcManagement", label: "Scouts", icon: UserCheck },
        { screen: "internationalView", label: "International", icon: Globe },
        { screen: "analytics", label: "Analytics", icon: BarChart3 },
        { screen: "leaderboard", label: "Leaderboard", icon: Award },
      ],
    },
    {
      label: null,
      items: [
        { screen: "inbox", label: "Inbox", icon: Mail },
        { screen: "achievements", label: "Achievements", icon: Medal },
        { screen: "handbook", label: "Handbook", icon: Book },
        { screen: "settings", label: "Settings", icon: Settings },
      ],
    },
  ];
}

// Screens that are always visible regardless of tier or week
const ALWAYS_VISIBLE = new Set<GameScreen>([
  "dashboard",
  "calendar",
  "playerDatabase",
  "achievements",
  "handbook",
  "settings",
]);

const SEEN_NAV_KEY = "talentscout_seen_nav";

function loadSeenNav(): Set<GameScreen> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(SEEN_NAV_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as GameScreen[]);
  } catch {
    return new Set();
  }
}

function saveSeenNav(seen: Set<GameScreen>): void {
  try {
    localStorage.setItem(SEEN_NAV_KEY, JSON.stringify([...seen]));
  } catch {
    // localStorage unavailable — silently ignore
  }
}

/** Extra game state needed for refined progressive disclosure gating. */
interface NavGateContext {
  tier: number;
  effectiveWeek: number;
  currentSeason: number;
  countryCount: number;
  careerPath: string;
  specialization: string;
  observationCount: number;
  reportCount: number;
  hasScheduledActivity: boolean;
  hasAttendedMatch: boolean;
}

/** Returns true if the nav item should be shown given current game state. */
function getNavVisibility(
  screen: GameScreen,
  ctx: NavGateContext,
): boolean {
  if (ALWAYS_VISIBLE.has(screen)) return true;

  const { tier, effectiveWeek, currentSeason, countryCount, specialization, observationCount, reportCount, hasScheduledActivity, hasAttendedMatch } = ctx;

  switch (screen) {
    // Inbox: always visible (essential for directives)
    case "inbox":
      return true;

    // Match and Report Writer unlock after first scheduled activity
    case "fixtureBrowser":
      return hasAttendedMatch || effectiveWeek >= 2;

    // Report History: after first report or week 3+
    case "reportHistory":
      return reportCount > 0 || effectiveWeek >= 3;

    // Career, Performance: after week 2
    case "career":
    case "performance":
      return effectiveWeek >= 2;

    // Equipment, Training: Tier 2+ (rep 25)
    case "equipment":
    case "training":
      return tier >= 2 || effectiveWeek >= 6;

    // Finances: after week 3
    case "finances":
      // Override ALWAYS_VISIBLE — finances is in that set but we want progressive
      return effectiveWeek >= 3;

    // International: Tier 2+ or multiple countries
    case "internationalView":
      return tier >= 2 || countryCount > 1;

    // Network, Rivals: Tier 2+
    case "network":
      return tier >= 2 || effectiveWeek >= 4;
    case "rivals":
      return tier >= 2;

    // Youth Hub: always for youth scouts, tier 3+ otherwise
    case "youthScouting":
      return specialization === "youth" || tier >= 3;

    // Discoveries and Analytics: Tier 3+
    case "discoveries":
    case "analytics":
      return tier >= 3;

    // Independent scouts can supervise a trainee from their home office.
    case "agency":
      return ctx.careerPath === "independent" || tier >= 3 || effectiveWeek >= 12;

    // NPC Management: Tier 4+
    case "npcManagement":
      return tier >= 4;

    // Leaderboard: after the first completed season, regardless of calendar length.
    case "leaderboard":
      return currentSeason > 1;

    default:
      return true;
  }
}

function getNavLockState(
  _screen: GameScreen,
  _tier: number,
  _careerPath: string,
): "unlocked" | "preview" | "locked" | null {
  // Agency is now always unlocked (gating is internal via tabs)
  return null;
}

const AchievementToast = dynamic(() => import("./AchievementToast").then(module => module.AchievementToast));

export function GameLayout({
  children,
  chrome = "workspace",
}: {
  children: React.ReactNode;
  chrome?: "workspace" | "watch";
}) {
  const {
    currentScreen,
    setScreen,
    autosaveError,
    solvency,
    saveRecoveryNotice,
    hasActiveWeekSimulation,
    hasGame,
    currentWeek,
    currentSeason,
    unreadCount,
    unreviewedNpcReportCount,
    tier,
    countryCount,
    careerPath,
    specialization,
    effectiveWeek,
    observationCount,
    reportCount,
    showWorldCareer,
    showInboxChrome,
    hasScheduledActivity,
    hasAttendedMatch,
    scoutAvatarId,
    scoutFirstName,
    scoutLastName,
    scoutReputation,
  } = useGameStore(useShallow((state) => {
    const gameState = state.gameState;
    return {
      currentScreen: state.currentScreen,
      setScreen: state.setScreen,
      autosaveError: state.autosaveError,
      solvency: gameState?.finances?.agencySolvency,
      saveRecoveryNotice: state.saveRecoveryNotice,
      hasActiveWeekSimulation: state.weekSimulation !== null,
      hasGame: gameState !== null,
      currentWeek: gameState?.currentWeek ?? 0,
      currentSeason: gameState?.currentSeason ?? 0,
      unreadCount: (() => {
        const inbox = gameState?.inbox ?? [];
        if (!IS_YOUTH_EARLY_ACCESS || !gameState) {
          return inbox.filter((message) => !message.read).length;
        }
        const caseIds = collectYouthCasePlayerIds(gameState);
        return inbox.filter((message) =>
          !message.read && shouldShowYouthInboxMessage(gameState, message, caseIds),
        ).length;
      })(),
      unreviewedNpcReportCount: gameState
        ? Object.values(gameState.npcReports).filter((report) => !report.reviewed).length
        : 0,
      tier: gameState?.scout.careerTier ?? 1,
      countryCount: gameState?.countries.length ?? 0,
      careerPath: gameState?.scout.careerPath ?? "club",
      specialization: gameState?.scout.primarySpecialization ?? "",
      effectiveWeek: gameState
        ? getCareerElapsedWeeks(gameState.fixtures, {
            season: gameState.currentSeason,
            week: gameState.currentWeek,
          })
        : 0,
      observationCount: gameState ? Object.keys(gameState.observations ?? {}).length : 0,
      reportCount: gameState
        ? selectLatestReportsByCase(Object.values(gameState.reports ?? {})).length
        : 0,
      showWorldCareer: !IS_YOUTH_EARLY_ACCESS || shouldShowYouthWorldCareer(gameState),
      showInboxChrome: IS_YOUTH_EARLY_ACCESS
        ? shouldShowYouthInbox(gameState)
        : true,
      hasScheduledActivity:
        gameState?.schedule?.activities?.some((activity) => activity != null) ?? false,
      hasAttendedMatch: (gameState?.playedFixtures?.length ?? 0) > 0,
      scoutAvatarId: gameState?.scout.avatarId ?? 1,
      scoutFirstName: gameState?.scout.firstName ?? "",
      scoutLastName: gameState?.scout.lastName ?? "",
      scoutReputation: gameState?.scout.reputation ?? 0,
    };
  }));
  const { playSFX } = useAudio();
  const guidedSessionInProgress = useTutorialStore((state) => state.guidedSessionActive);
  const currentGuidedTask = useTutorialStore((state) => state.currentGuidedTask);
  const hasFiledReport = useGameStore(({ gameState }) => currentGuidedTask === "advancedWeek" && Boolean(gameState && Object.values(gameState.reports ?? {}).some(report => report.scoutId === gameState.scout.id)));
  // A stale task absent from this career's mentor catalog cannot lock navigation.
  const guidedSessionActive = shouldLockGuidedNavigation(guidedSessionInProgress, currentGuidedTask);

  // All hooks must be called before any early return
  const [seenNav, setSeenNav] = useState<Set<GameScreen>>(() => loadSeenNav());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobileViewport(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const mobileDrawerOpen = isMobileViewport && sidebarOpen;
  const mobileDrawerHidden = isMobileViewport && !sidebarOpen;
  useDialogFocusTrap(sidebarRef, mobileDrawerOpen, {
    onClose: () => setSidebarOpen(false),
    initialFocusRef: sidebarCloseRef,
  });

  // Prevent body scroll when sidebar overlay is open on mobile
  useEffect(() => {
    if (sidebarOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [sidebarOpen]);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;

    main.scrollTo({ top: 0, left: 0 });
    // Mobile layouts can temporarily hand scrolling to the document while a
    // deeply placed action is brought into view. Reset both scroll owners so
    // the next workspace always opens with its title and primary context.
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [currentScreen]);

  useEffect(() => {
    const layout = layoutRef.current;
    const nav = mobileNavRef.current;
    if (!layout || !nav) return;
    const updateClearance = () => {
      const height = nav.getBoundingClientRect().height;
      if (height > 0) {
        layout.style.setProperty("--game-mobile-nav-clearance", `calc(${height}px + 1rem)`);
      } else {
        layout.style.removeProperty("--game-mobile-nav-clearance");
      }
    };
    updateClearance();
    const observer = new ResizeObserver(updateClearance);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      layout.style.removeProperty("--game-mobile-nav-clearance");
    };
  }, [chrome, hasGame, specialization]);

  if (!hasGame) return null;

  const navCtx: NavGateContext = {
    tier,
    effectiveWeek,
    currentSeason,
    countryCount,
    careerPath,
    specialization,
    observationCount,
    reportCount,
    hasScheduledActivity,
    hasAttendedMatch,
  };
  const useYouthEarlyAccessNav =
    IS_YOUTH_EARLY_ACCESS && specialization === "youth";
  const youthWorkspaceItems = showWorldCareer
    ? YOUTH_WORKSPACE_ITEMS
    : YOUTH_WORKSPACE_ITEMS.filter(
        (item) =>
          item.screen === "dashboard"
          || item.screen === "calendar"
          || item.screen === "youthScouting"
          || item.screen === "reportHistory",
      );

  const isNavScreenVisible = (screen: GameScreen): boolean => {
    if (useYouthEarlyAccessNav) {
      return youthWorkspaceItems.some((item) => item.screen === screen)
        || YOUTH_SUPPORT_ITEMS.some((item) => item.screen === screen);
    }
    return getNavVisibility(screen, navCtx);
  };

  // Build visible sections — only include sections that have at least one visible item
  const navSections = getNavSections(specialization, useYouthEarlyAccessNav);
  const visibleSections = navSections.map((section) => ({
    ...section,
    visibleItems: section.items.filter(({ screen }) =>
      isNavScreenVisible(screen),
    ),
  })).filter((section) => section.visibleItems.length > 0);
  const showCareerShortcut = isNavScreenVisible("career");
  const liveLookActive =
    currentScreen === "observation" || currentScreen === "openingDiscovery";
  const activeNavScreen = liveLookActive
    ? null
    : useYouthEarlyAccessNav
      ? getYouthEarlyAccessWorkspaceParent(currentScreen)
      : ["watchlist", "scoutedArchive", "playerComparison"].includes(currentScreen)
        ? specialization === "youth" ? "youthScouting" : "playerDatabase"
        : currentScreen;
  const activeWorkspaceLabel = liveLookActive
    ? "Watch"
    : useYouthEarlyAccessNav
      ? [
          ...youthWorkspaceItems,
          ...YOUTH_SUPPORT_ITEMS,
          { screen: "inbox" as GameScreen, label: "Inbox", icon: Mail },
        ].find((item) => item.screen === activeNavScreen)?.label ?? "TalentScout"
      : "TalentScout";

  const guidedNavigationDestination: GameScreen | null =
    currentGuidedTask === "openedCalendar" ? "calendar" : null;

  function isGuidedNavigationLocked(screen: GameScreen): boolean {
    if (!guidedSessionActive) return false;
    if (allowsFiledCaseReview(currentGuidedTask, hasFiledReport, screen)) return false;
    if (screen === currentScreen) return false;
    return screen !== guidedNavigationDestination;
  }

  function handleNavClick(screen: GameScreen): void {
    if (isGuidedNavigationLocked(screen)) return;
    if (screen !== currentScreen) {
      playSFX("click");
      void import("@/lib/mobile/haptics")
        .then(({ triggerHaptic }) => triggerHaptic("selection"))
        .catch(() => {});
    }
    const isFirstVisit = !seenNav.has(screen);
    if (isFirstVisit) {
      const next = new Set(seenNav);
      next.add(screen);
      setSeenNav(next);
      saveSeenNav(next);
    }
    setScreen(screen);
    setSidebarOpen(false);

    // Complete guided milestone when navigating to the expected screen
    if (guidedSessionActive && currentGuidedTask === "openedCalendar" && screen === "calendar") {
      useTutorialStore.getState().completeMilestone("openedCalendar");
    }

    // Auto-open screen guide on first click of a newly-visible nav item.
    if (isFirstVisit && (useGameStore.getState().gameState?.guidedSessionRequested !== false
      || useTutorialStore.getState().guidedSessionForcedReplay)) {
      setTimeout(() => {
        useTutorialStore.getState().recordScreenVisit(screen);
      }, 300);

      // Contextual mini-tutorials for specific screens on first visit.
      const contextualTriggers: Partial<Record<GameScreen, TutorialSequenceId>> = {
        equipment: "contextual:equipment",
        npcManagement: "contextual:npcManagement",
        freeAgents: "contextual:freeAgent",
        network: "contextual:network",
        rivals: "contextual:rival",
      };
      const seqId = contextualTriggers[screen];
      if (seqId) {
        setTimeout(() => {
          useTutorialStore.getState().startSequence(seqId);
        }, 800);
      }
    }
  }

  const watchChrome = chrome === "watch";
  const firstHourFocus = "focus-visible:outline-[color:var(--ring)]";
  const firstHourSelected = "bg-[color:var(--primary)]/12 font-semibold text-[color:var(--primary)] ring-1 ring-inset ring-[color:var(--primary)]/25";
  const firstHourMobileActive = "text-[color:var(--primary)]";

  return (
    <div ref={layoutRef} className="flex min-h-screen flex-col bg-[#090b0e] md:flex-row">
      <a
        href="#game-main"
        className="fixed left-3 top-3 z-[70] -translate-y-20 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition focus:translate-y-0"
      >
        Skip to game content
      </a>

      {watchChrome && (
        <header className="fixed inset-x-0 top-0 z-30 flex min-h-[calc(3rem+var(--safe-top,env(safe-area-inset-top)))] items-center justify-center border-b border-white/10 bg-[#0b0e12]/90 px-3 pt-[var(--safe-top,env(safe-area-inset-top))] backdrop-blur">
          <p className="text-sm font-semibold text-white">Watch</p>
          <p className="ml-3 text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--muted-foreground)]">
            Week {currentWeek} · Season {currentSeason}
          </p>
          {guidedSessionActive && <div className="ml-auto"><GuidedChecklist /></div>}
        </header>
      )}

      {!watchChrome && (
      <>
      <header className="sticky top-0 z-30 grid min-h-[calc(56px+var(--safe-top,env(safe-area-inset-top)))] w-full shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1 border-b border-white/10 bg-[#0b0e12]/95 px-2 pb-1 pt-[calc(0.25rem+var(--safe-top,env(safe-area-inset-top)))] backdrop-blur md:hidden">
        <div className="flex items-center">
          <button
            ref={menuButtonRef}
            onClick={() => setSidebarOpen(true)}
            disabled={guidedSessionActive && !allowsFiledCaseReview(currentGuidedTask, hasFiledReport, "dashboard")}
            title={guidedSessionActive ? "Finish the highlighted tutorial step first" : undefined}
            className={`flex size-[44px] shrink-0 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 ${firstHourFocus} disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent`}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            aria-controls="game-nav-sidebar"
          >
            <Menu size={21} aria-hidden="true" />
          </button>
        </div>
        <div className="min-w-0 text-center">
          <p className="truncate whitespace-nowrap text-sm font-semibold leading-tight text-white">{activeWorkspaceLabel}</p>
          <p
            className="truncate whitespace-nowrap text-eyebrow font-medium text-quiet"
            aria-label={`Season ${currentSeason}, Week ${currentWeek}`}
          >
            S{currentSeason} · W{currentWeek}
          </p>
        </div>
        <div className="flex items-center justify-end">
          {!guidedSessionActive && <ScreenHelpButton placement="mobileHeader" />}
          {showInboxChrome && (
          <button
            onClick={() => handleNavClick("inbox")}
            disabled={isGuidedNavigationLocked("inbox")}
            title={isGuidedNavigationLocked("inbox") ? "Finish the highlighted tutorial step first" : undefined}
            className={`relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-zinc-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 ${firstHourFocus} disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent`}
            aria-label={unreadCount > 0 ? `Open inbox, ${unreadCount} unread` : "Open inbox"}
          >
            <Bell size={20} className="shrink-0" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 text-eyebrow font-bold leading-none text-zinc-950">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
          )}
        </div>
      </header>

      {/* Mobile backdrop overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar — desktop: static, mobile: slide-over overlay */}
      <aside
        id="game-nav-sidebar"
        ref={sidebarRef}
        aria-label="Game navigation"
        aria-hidden={mobileDrawerHidden || undefined}
        inert={mobileDrawerHidden || undefined}
        className={`
        fixed inset-y-0 left-0 z-50 flex w-72 max-w-[calc(100vw-1rem)] shrink-0 flex-col md:w-[min(12rem,24vw)] lg:w-[min(15rem,24vw)] border-r border-white/10 bg-[#0b0e12]
        transform transition-transform duration-200 ease-in-out
        md:static md:translate-x-0
        ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
        ${mobileDrawerHidden ? "invisible pointer-events-none md:visible md:pointer-events-auto" : ""}
      `}>
        <div className="border-b border-white/10 p-4">
          <div className="flex items-center justify-between">
            <h1 className="min-w-0 font-editorial text-2xl tracking-tight [overflow-wrap:anywhere]">
              Talent<span className="text-[var(--primary)]">Scout</span>
            </h1>
            {/* Close button visible only on mobile */}
            <button
              ref={sidebarCloseRef}
              onClick={() => setSidebarOpen(false)}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/5 hover:text-white md:hidden"
              aria-label="Close sidebar"
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
          {useYouthEarlyAccessNav && (
            <span className="mt-2 inline-flex rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-1 text-eyebrow font-semibold uppercase tracking-[0.14em] text-amber-200">
              Youth Scout · Early Access
            </span>
          )}
          <p className="mt-2 text-xs text-zinc-400">
            Week {currentWeek} — Season {currentSeason}
          </p>
          {useYouthEarlyAccessNav && showInboxChrome && (
            <button
              data-tutorial-id="nav-inbox"
              onClick={() => handleNavClick("inbox")}
              disabled={isGuidedNavigationLocked("inbox")}
              title={isGuidedNavigationLocked("inbox") ? "Finish the highlighted tutorial step first" : undefined}
              className="mt-3 flex min-h-11 w-full items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-sm text-zinc-300 transition hover:border-amber-400/30 hover:bg-amber-400/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/10 disabled:hover:bg-white/[0.03]"
            >
              <Bell size={16} aria-hidden="true" />
              <span className="flex-1 text-left">Inbox</span>
              {unreadCount > 0 && (
                <span className="min-w-5 rounded-full bg-amber-400 px-1.5 py-0.5 text-center text-eyebrow font-bold text-zinc-950">
                  {unreadCount}
                </span>
              )}
            </button>
          )}
        </div>

        {guidedSessionActive && (
          <div
            role="status"
            className="mx-3 mt-3 rounded-lg border border-[color:var(--primary)]/20 bg-[color:var(--primary)]/[0.06] px-3 py-2 text-xs leading-5 text-zinc-300"
          >
            {currentGuidedTask === "openedCalendar"
              ? "Planner is highlighted. Open it to continue."
              : "Guided assignment in progress. Finish the highlighted action to unlock navigation."}
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-2" data-tutorial-id="sidebar-nav">
          {visibleSections.map((section) => (
            <div key={section.label ?? "util"}>
              {section.label && (
                <p className="px-3 pb-1 pt-4 text-eyebrow font-semibold uppercase tracking-[0.16em] text-zinc-400">
                  {section.label}
                </p>
              )}
              {!section.label && visibleSections.length > 1 && (
                <div className="mx-3 my-2 border-t border-zinc-800" />
              )}
              {section.visibleItems.map(({ screen, label, icon: Icon }) => {
                const isNew = !useYouthEarlyAccessNav && !seenNav.has(screen);
                const lockState = getNavLockState(screen, tier, careerPath);
                const isTutorialLocked = isGuidedNavigationLocked(screen);
                const isLocked = lockState === "locked" || isTutorialLocked;
                const lockReason = isTutorialLocked
                  ? "Finish the highlighted tutorial step first"
                  : isLocked
                    ? "Unlocks at Tier 3"
                    : undefined;
                return (
                  <button
                    key={screen}
                    data-tutorial-id={`nav-${screen}`}
                    onClick={() => !isLocked && handleNavClick(screen)}
                    disabled={isLocked}
                    title={lockReason}
                    aria-current={activeNavScreen === screen ? "page" : undefined}
                    className={`mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} ${
                      isLocked
                        ? "cursor-not-allowed opacity-40 text-zinc-600"
                        : activeNavScreen === screen
                          ? firstHourSelected
                          : "cursor-pointer text-zinc-300 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span className="flex-1 text-left">{label}</span>
                    {isLocked && (
                      <Lock size={12} className="text-zinc-600" aria-hidden="true" />
                    )}
                    {lockState === "preview" && !isNew && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-eyebrow font-bold text-amber-400">
                        Preview
                      </span>
                    )}
                    {isNew && !isLocked && lockState !== "preview" && (
                      <span className="rounded-full bg-[color:var(--success)]/20 px-1.5 py-0.5 text-eyebrow font-bold text-[var(--foreground)]">
                        New
                      </span>
                    )}
                    {screen === "inbox" && !isNew && unreadCount > 0 && (
                      <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-eyebrow font-bold text-white min-w-[18px] text-center">
                        {unreadCount}
                      </span>
                    )}
                    {screen === "npcManagement" && !isNew && unreviewedNpcReportCount > 0 && (
                      <span className="rounded-full bg-[color:var(--success)] px-1.5 py-0.5 text-eyebrow font-bold text-[color:var(--success-foreground)]">
                        {unreviewedNpcReportCount}
                      </span>
                    )}
                  </button>
                );
              })}
              {section.label === "Support" && <ScreenHelpButton />}
            </div>
          ))}
          {!visibleSections.some((section) => section.label === "Support") && <ScreenHelpButton />}
        </nav>

        {/* Scout Info */}
        <div className="border-t border-white/10 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-400">Scout</span>
            {showCareerShortcut && (
              <button
                onClick={() => handleNavClick("career")}
                disabled={isGuidedNavigationLocked("career")}
                title={isGuidedNavigationLocked("career") ? "Finish the highlighted tutorial step first" : undefined}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/5 hover:text-[color:var(--primary)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
                aria-label="Open career screen"
              >
                <ChevronRight size={12} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <ScoutAvatar avatarId={scoutAvatarId} size={32} />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">
                {scoutFirstName} {scoutLastName}
              </p>
              <p className="text-xs text-zinc-400 capitalize">
                {specialization} Scout — Tier {tier}
              </p>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Reputation</span>
            <span className="text-[color:var(--success)]">{formatStanding(scoutReputation)}</span>
          </div>
          <div role="progressbar" aria-label="Reputation" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={scoutReputation} className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-[color:var(--success)] transition-all"
              style={{ width: `${scoutReputation}%` }}
            />
          </div>
        </div>
      </aside>

      {/* Main Content — extra top padding on mobile for hamburger button */}
      {useYouthEarlyAccessNav && (
        <div
          data-mobile-bottom-nav="true"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0b0e12]/98 pb-[var(--safe-bottom,env(safe-area-inset-bottom))] backdrop-blur md:hidden"
        >
          <nav
            ref={mobileNavRef}
            aria-label="Youth Scout workspace"
            className="flex min-h-[64px] flex-nowrap items-stretch gap-0.5 overflow-x-auto px-1 text-[0.6875rem] sm:text-xs"
          >
            {youthWorkspaceItems.map(({ screen, label, icon: Icon }) => {
              const isActive = activeNavScreen === screen;
              const isTutorialLocked = isGuidedNavigationLocked(screen);
              return (
                <button
                  key={screen}
                  data-tutorial-id={`mobile-nav-${screen}`}
                  onClick={() => handleNavClick(screen)}
                  disabled={isTutorialLocked}
                  title={isTutorialLocked ? "Finish the highlighted tutorial step first" : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex min-h-[44px] min-w-max flex-1 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md px-1.5 py-1 font-semibold transition focus-visible:outline focus-visible:outline-2 sm:px-2.5 ${firstHourFocus} ${
                    isTutorialLocked
                      ? "cursor-not-allowed text-zinc-600 opacity-40"
                      : isActive
                        ? firstHourMobileActive
                        : "text-zinc-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon size={18} className="shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap text-center leading-tight">{label}</span>
                </button>
              );
            })}
          </nav>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-[#0b0e12]/90 to-transparent sm:hidden"
          />
        </div>
      )}
      </>
      )}

      <main
        id="game-main"
        ref={mainRef}
        tabIndex={-1}
        className={`relative min-w-0 flex-1 overflow-x-clip lg:overflow-auto bg-[var(--background)] focus:outline-none ${
          watchChrome
            ? "pt-[calc(3rem+var(--safe-top,env(safe-area-inset-top)))]"
            : `game-mobile-safe-scroll ${useYouthEarlyAccessNav ? "pb-[var(--game-mobile-nav-clearance,calc(76px+var(--safe-bottom,env(safe-area-inset-bottom))))] md:pb-0" : ""}`
        }`}
      >
        {!watchChrome && hasActiveWeekSimulation && currentScreen !== "weekSimulation" && (
          <aside
            aria-label="Week in progress"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--primary)]/35 bg-[color:var(--primary)]/12 px-4 py-2 text-sm text-white"
          >
            <p className="min-w-0">
              <strong>Week {currentWeek} in progress.</strong> Your week simulation is paused while you inspect other screens.
            </p>
            <button
              type="button"
              onClick={() => setScreen("weekSimulation")}
              className="min-h-11 shrink-0 rounded-md bg-[color:var(--primary)] px-3 py-1.5 text-xs font-semibold text-[color:var(--primary-foreground)] transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              Resume Week
            </button>
          </aside>
        )}
        {saveRecoveryNotice && (
          <div className="flex items-center justify-between gap-3 bg-amber-950 px-4 py-2.5 text-sm text-amber-100">
            <p role="status">
              <strong>Career loaded from a verified backup.</strong> {saveRecoveryNotice}
            </p>
            <button
              type="button"
              onClick={() => useGameStore.setState({ saveRecoveryNotice: null })}
              aria-label="Dismiss recovery notice"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {autosaveError !== null && (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-center justify-between gap-3 bg-red-900/90 px-4 py-2.5 text-sm text-white"
          >
            <span>
              <span className="font-semibold">Autosave failed:</span> {autosaveError}
            </span>
            <button
              type="button"
              onClick={() => useGameStore.setState({ autosaveError: null })}
              aria-label="Dismiss autosave error"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-red-200 transition hover:bg-red-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {!watchChrome && solvency?.status === "atRisk" && (
          <aside aria-label="Agency insolvency warning" className="border-y border-amber-400/45 bg-amber-950 px-4 py-2.5 text-sm text-amber-100">
            <strong>Agency insolvency warning · {solvency.closes.length}/{AGENCY_INSOLVENT_CLOSES} weeks</strong>
            <p>Close at {agencyCash(AGENCY_CASH_FLOOR)} or higher to reset the count. {AGENCY_INSOLVENT_CLOSES - solvency.closes.length === 1 ? "One more week below the limit ends this career." : `${AGENCY_INSOLVENT_CLOSES - solvency.closes.length} more consecutive weeks below the limit end this career.`}</p>
            {currentScreen !== "finances" && <button type="button" className="min-h-9 font-medium underline underline-offset-4" onClick={() => setScreen("finances")}>Review agency finances</button>}
          </aside>
        )}
        {!watchChrome && guidedSessionActive && <div className="relative z-20 flex justify-end px-3"><GuidedChecklist /></div>}
        {!watchChrome && <AchievementToast />}
        <div id="game-mentor-inline" className="mx-auto max-w-6xl px-4 pt-3 empty:hidden sm:px-8" />
        {children}
      </main>
    </div>
  );
}
