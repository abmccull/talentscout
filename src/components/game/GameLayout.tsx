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
import { TacticalAmbientBackdrop, TalentScoutCrest } from "@/components/game/TacticalAmbientBackdrop";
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
  const SCREEN_HEADER_LABELS: Partial<Record<GameScreen, string>> = {
    dashboard: "Desk",
    calendar: "Planner",
    youthScouting: "Prospects",
    playerDatabase: "Players",
    playerProfile: "Dossier",
    reportHistory: "Reports",
    reportWriter: "Report",
    career: "Career",
    internationalView: "World",
    inbox: "Inbox",
    network: "Contacts",
    rivals: "Rivals",
    finances: "Finances",
    agency: "Agency",
    equipment: "Equipment",
    training: "Training",
    performance: "Performance",
    achievements: "Achievements",
    discoveries: "Discoveries",
    alumniDashboard: "Alumni",
    leaderboard: "Leaderboard",
    handbook: "Handbook",
    settings: "Settings",
    weekSimulation: "Week",
    fixtureBrowser: "Fixtures",
    npcManagement: "Staff",
    analytics: "Analytics",
  };
  const activeWorkspaceLabel = liveLookActive
    ? "Watch"
    : (useYouthEarlyAccessNav
        ? [
            ...youthWorkspaceItems,
            ...YOUTH_SUPPORT_ITEMS,
            { screen: "inbox" as GameScreen, label: "Inbox", icon: Mail },
          ].find((item) => item.screen === activeNavScreen)?.label
        : undefined)
      ?? SCREEN_HEADER_LABELS[currentScreen]
      ?? (activeNavScreen ? SCREEN_HEADER_LABELS[activeNavScreen] : undefined)
      ?? "TalentScout";

  const guidedNavigationDestination: GameScreen | null =
    currentGuidedTask === "openedCalendar" || currentGuidedTask === "advancedWeek"
      ? "calendar"
      : null;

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
  const firstHourSelected =
    "bg-[rgba(184,220,159,0.14)] font-bold text-[var(--primary)] ring-1 ring-inset ring-[var(--primary)]/35 shadow-[0_0_18px_rgba(184,220,159,0.14)]";
  const firstHourMobileActive = "text-[var(--primary)]";
  const mobileBottomItems = youthWorkspaceItems.filter((item) => item.screen !== "career");
  const showMobileCareerAvatar = youthWorkspaceItems.some((item) => item.screen === "career");

  return (
    <div ref={layoutRef} className="relative flex min-h-screen flex-col bg-[var(--background)] md:flex-row">
      <TacticalAmbientBackdrop />

      <a
        href="#game-main"
        className="fixed left-3 top-3 z-[70] -translate-y-20 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[#14110a] transition focus:translate-y-0"
      >
        Skip to game content
      </a>

      {watchChrome && (
        <header className="fixed inset-x-0 top-0 z-30 flex min-h-[calc(3.25rem+var(--safe-top,env(safe-area-inset-top)))] items-center justify-between border-b border-[var(--border)] bg-[#0a100c] px-3.5 pt-[var(--safe-top,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-2 w-2 rounded-full bg-[var(--primary)] shadow-[0_0_10px_rgba(184,220,159,0.85)]" aria-hidden="true" />
            <p className="text-sm font-bold tracking-tight text-white">Live Touchline</p>
          </div>
          <p className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent)]/12 px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent)] tabular-nums">
            S{currentSeason} · W{currentWeek}
          </p>
          {guidedSessionActive && <div className="ml-2"><GuidedChecklist /></div>}
        </header>
      )}

      {!watchChrome && (
      <>
      <header className="sticky top-0 z-30 grid min-h-[calc(60px+var(--safe-top,env(safe-area-inset-top)))] w-full shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border-b border-[var(--border)] bg-[#0a100c]/86 px-3 pb-2 pt-[calc(0.45rem+var(--safe-top,env(safe-area-inset-top)))] backdrop-blur-xl md:hidden">
        <div className="flex items-center gap-1.5">
          <button
            ref={menuButtonRef}
            onClick={() => setSidebarOpen(true)}
            disabled={guidedSessionActive && !allowsFiledCaseReview(currentGuidedTask, hasFiledReport, "dashboard")}
            title={guidedSessionActive ? "Finish the highlighted step first" : undefined}
            className={`atelier-glass-icon flex size-[42px] shrink-0 items-center justify-center transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} disabled:cursor-not-allowed disabled:opacity-35`}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            aria-controls="game-nav-sidebar"
          >
            <Menu size={19} aria-hidden="true" />
          </button>
          {!guidedSessionActive && <ScreenHelpButton placement="mobileHeader" />}
        </div>
        <div className="min-w-0 overflow-hidden text-center">
          <p className="truncate text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">
            TalentScout
          </p>
          <div className="mt-0.5 flex min-w-0 items-center justify-center gap-1.5">
            <p className="truncate whitespace-nowrap text-sm font-extrabold tracking-tight text-white">
              {activeWorkspaceLabel}
            </p>
            <span
              className="hidden shrink-0 rounded-full border border-[var(--accent)]/35 bg-[var(--accent)]/12 px-2 py-0.5 text-[0.6875rem] font-bold text-[#f0d39a] tabular-nums min-[350px]:inline-block"
              aria-label={`Season ${currentSeason}, Week ${currentWeek}`}
            >
              S{currentSeason} · W{currentWeek}
            </span>
          </div>
        </div>
        <div className="flex items-center justify-end gap-1.5">
          {showMobileCareerAvatar && (
            <button
              type="button"
              data-tutorial-id="mobile-nav-career"
              onClick={() => handleNavClick("career")}
              disabled={isGuidedNavigationLocked("career")}
              aria-current={activeNavScreen === "career" ? "page" : undefined}
              aria-label="Open Career profile"
              className={`relative flex size-[42px] shrink-0 items-center justify-center rounded-full border transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} ${
                activeNavScreen === "career"
                  ? "border-[var(--primary)] bg-[var(--primary)]/18 shadow-[0_0_16px_rgba(184,220,159,0.3)]"
                  : "border-[var(--border-strong)] bg-[rgba(18,27,21,0.78)]"
              } disabled:cursor-not-allowed disabled:opacity-35`}
            >
              <ScoutAvatar avatarId={scoutAvatarId} size={32} />
            </button>
          )}
          {showInboxChrome && (
          <button
            onClick={() => handleNavClick("inbox")}
            disabled={isGuidedNavigationLocked("inbox")}
            title={isGuidedNavigationLocked("inbox") ? "Finish the highlighted step first" : undefined}
            className={`atelier-glass-icon relative inline-flex size-[42px] shrink-0 items-center justify-center transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} disabled:cursor-not-allowed disabled:opacity-35`}
            aria-label={unreadCount > 0 ? `Open inbox, ${unreadCount} unread` : "Open inbox"}
          >
            <Bell size={18} className="shrink-0" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.2rem] items-center justify-center rounded-full bg-[var(--accent)] px-1 py-0.5 text-[0.6875rem] font-extrabold leading-none text-[#17130a] shadow-[0_0_10px_rgba(224,190,124,0.6)]">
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
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm md:hidden"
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
        fixed inset-y-0 left-0 z-50 flex w-72 max-w-[calc(100vw-1rem)] shrink-0 flex-col border-r border-[var(--border)] bg-[#0a100c]/95 backdrop-blur-xl md:w-[min(13.5rem,24vw)] lg:w-[min(16rem,24vw)]
        transform transition-transform duration-200 ease-in-out
        md:static md:translate-x-0
        ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
        ${mobileDrawerHidden ? "invisible pointer-events-none md:visible md:pointer-events-auto" : ""}
      `}>
        <div className="border-b border-[var(--border)] p-4 pt-[calc(1rem+var(--safe-top,env(safe-area-inset-top)))] md:pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <TalentScoutCrest size={30} />
              <div className="min-w-0">
                <h1 className="truncate font-editorial text-lg font-extrabold tracking-tight text-white">
                  Talent<span className="text-[var(--primary)]">Scout</span>
                </h1>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--accent)] tabular-nums">
                  S{currentSeason} · Week {currentWeek}
                </p>
              </div>
            </div>
            {/* Close button visible only on mobile */}
            <button
              ref={sidebarCloseRef}
              onClick={() => setSidebarOpen(false)}
              className="atelier-glass-icon flex h-10 w-10 items-center justify-center md:hidden"
              aria-label="Close sidebar"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {useYouthEarlyAccessNav && showInboxChrome && (
            <button
              data-tutorial-id="nav-inbox"
              onClick={() => handleNavClick("inbox")}
              disabled={isGuidedNavigationLocked("inbox")}
              title={isGuidedNavigationLocked("inbox") ? "Finish the highlighted step first" : undefined}
              className="mt-3.5 flex min-h-11 w-full items-center gap-3 rounded-xl border border-[var(--border)] bg-[rgba(20,30,23,0.75)] px-3 text-sm font-semibold text-[#d5dfd7] transition hover:border-[var(--accent)]/45 hover:bg-[rgba(224,190,124,0.08)] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Bell size={16} className="text-[var(--accent)]" aria-hidden="true" />
              <span className="flex-1 text-left">Inbox</span>
              {unreadCount > 0 && (
                <span className="min-w-5 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-center text-xs font-extrabold text-[#17130a]">
                  {unreadCount}
                </span>
              )}
            </button>
          )}
        </div>

        {guidedSessionActive && (
          <div
            role="status"
            className="mx-3 mt-3 rounded-xl border border-[var(--primary)]/25 bg-[var(--primary)]/[0.08] px-3 py-2 text-xs leading-5 text-[#dce6de]"
          >
            {currentGuidedTask === "openedCalendar"
              ? "Planner is highlighted. Open it to continue."
              : "Finish the highlighted step to unlock the full menu."}
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-2.5" data-tutorial-id="sidebar-nav">
          {visibleSections.map((section) => (
            <div key={section.label ?? "util"}>
              {section.label && (
                <p className="px-3 pb-1.5 pt-3.5 text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-[var(--accent)]/85">
                  {section.label}
                </p>
              )}
              {!section.label && visibleSections.length > 1 && (
                <div className="mx-3 my-2 border-t border-[var(--border)]" />
              )}
              {section.visibleItems.map(({ screen, label, icon: Icon }) => {
                const isNew = !useYouthEarlyAccessNav && !seenNav.has(screen);
                const lockState = getNavLockState(screen, tier, careerPath);
                const isTutorialLocked = isGuidedNavigationLocked(screen);
                const isLocked = lockState === "locked" || isTutorialLocked;
                const lockReason = isTutorialLocked
                  ? "Finish the highlighted step first"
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
                    className={`mb-1 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} ${
                      isLocked
                        ? "cursor-not-allowed text-zinc-600 opacity-40"
                        : activeNavScreen === screen
                          ? firstHourSelected
                          : "cursor-pointer font-medium text-[#b8c6bb] hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span className="flex-1 text-left">{label}</span>
                    {isLocked && (
                      <Lock size={12} className="text-zinc-600" aria-hidden="true" />
                    )}
                    {lockState === "preview" && !isNew && (
                      <span className="rounded-full bg-[var(--accent)]/18 px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--accent)]">
                        Preview
                      </span>
                    )}
                    {isNew && !isLocked && lockState !== "preview" && (
                      <span className="rounded-full bg-[var(--primary)]/20 px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--primary)]">
                        New
                      </span>
                    )}
                    {screen === "inbox" && !isNew && unreadCount > 0 && (
                      <span className="min-w-[18px] rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-center text-[0.6875rem] font-extrabold text-[#17130a]">
                        {unreadCount}
                      </span>
                    )}
                    {screen === "npcManagement" && !isNew && unreviewedNpcReportCount > 0 && (
                      <span className="rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[0.6875rem] font-extrabold text-[var(--primary-foreground)]">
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
        <div className="border-t border-[var(--border)] p-4 pb-[calc(1rem+var(--safe-bottom,env(safe-area-inset-bottom)))] md:pb-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Scout Card</span>
            {showCareerShortcut && (
              <button
                onClick={() => handleNavClick("career")}
                disabled={isGuidedNavigationLocked("career")}
                title={isGuidedNavigationLocked("career") ? "Finish the highlighted step first" : undefined}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] text-[#b8c6bb] transition hover:border-[var(--primary)]/50 hover:text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-35"
                aria-label="Open career screen"
              >
                <ChevronRight size={14} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <ScoutAvatar avatarId={scoutAvatarId} size={32} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">
                {scoutFirstName} {scoutLastName}
              </p>
              <p className="text-xs capitalize text-[var(--muted-foreground)]">
                Tier {tier} · {specialization} Scout
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="text-[var(--muted-foreground)]">Standing</span>
            <span className="font-bold text-[var(--primary)] tabular-nums">{formatStanding(scoutReputation)}</span>
          </div>
          <div
            role="progressbar"
            aria-label="Reputation"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={scoutReputation}
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
          >
            <div
              className="h-full rounded-full transition-all duration-300 shadow-[0_0_12px_rgba(184,220,159,0.4)]"
              style={{ width: `${scoutReputation}%`, backgroundImage: "var(--bar-gradient)" }}
            />
          </div>
        </div>
      </aside>

      {/* Main Content — Frosted 5-tab mobile bottom nav (zero clipped labels) */}
      {useYouthEarlyAccessNav && (
        <div
          data-mobile-bottom-nav="true"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[#0a100c]/94 pb-[var(--safe-bottom,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
        >
          <nav
            ref={mobileNavRef}
            aria-label="Youth Scout workspace"
            className="grid min-h-[64px] items-stretch px-1.5"
            style={{ gridTemplateColumns: `repeat(${mobileBottomItems.length}, minmax(0, 1fr))` }}
          >
            {mobileBottomItems.map(({ screen, label, icon: Icon }) => {
              const isActive = activeNavScreen === screen;
              const isTutorialLocked = isGuidedNavigationLocked(screen);
              const compactLabel = label === "Prospects" ? "Scouting" : label;
              return (
                <button
                  key={screen}
                  data-tutorial-id={`mobile-nav-${screen}`}
                  onClick={() => handleNavClick(screen)}
                  disabled={isTutorialLocked}
                  title={isTutorialLocked ? "Finish the highlighted step first" : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 ${firstHourFocus} ${
                    isTutorialLocked
                      ? "cursor-not-allowed text-zinc-600 opacity-35"
                      : isActive
                        ? firstHourMobileActive
                        : "text-[#8e9e92] hover:text-white"
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 top-0 h-[2.5px] rounded-full bg-[var(--primary)] shadow-[0_0_12px_rgba(184,220,159,0.85)]"
                    />
                  )}
                  <Icon
                    size={19}
                    className={`shrink-0 transition-transform ${isActive ? "scale-105 drop-shadow-[0_0_10px_rgba(184,220,159,0.45)]" : ""}`}
                    aria-hidden="true"
                  />
                  <span className="truncate whitespace-nowrap leading-none">{compactLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}
      </>
      )}

      <main
        id="game-main"
        ref={mainRef}
        tabIndex={-1}
        className={`relative min-w-0 flex-1 overflow-x-clip bg-transparent focus:outline-none lg:overflow-auto ${
          watchChrome
            ? "pt-[calc(3.25rem+var(--safe-top,env(safe-area-inset-top)))]"
            : `game-mobile-safe-scroll ${useYouthEarlyAccessNav ? "pb-[var(--game-mobile-nav-clearance,calc(78px+var(--safe-bottom,env(safe-area-inset-bottom))))] md:pb-0" : ""}`
        }`}
      >
        {!watchChrome && hasActiveWeekSimulation && currentScreen !== "weekSimulation" && (
          <aside
            aria-label="Week in progress"
            className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--primary)]/40 bg-[rgba(26,44,31,0.88)] px-4 py-2.5 text-sm text-white backdrop-blur-md sm:mx-6"
          >
            <p className="min-w-0">
              <strong className="text-[var(--primary)]">Week {currentWeek} in progress.</strong> Simulation paused while reviewing screens.
            </p>
            <button
              type="button"
              onClick={() => setScreen("weekSimulation")}
              className="atelier-cta min-h-10 shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-extrabold text-[var(--primary-foreground)] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              Resume Week
            </button>
          </aside>
        )}
        {saveRecoveryNotice && (
          <div className="mx-3 mt-2 flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/40 bg-[rgba(48,37,16,0.88)] px-4 py-2.5 text-sm text-amber-100 backdrop-blur-md sm:mx-6">
            <p role="status">
              <strong>Career loaded from a verified backup.</strong> {saveRecoveryNotice}
            </p>
            <button
              type="button"
              onClick={() => useGameStore.setState({ saveRecoveryNotice: null })}
              aria-label="Dismiss recovery notice"
              className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {autosaveError !== null && (
          <div
            role="alert"
            aria-live="polite"
            className="mx-3 mt-2 flex items-center justify-between gap-3 rounded-2xl border border-rose-400/40 bg-rose-950/90 px-4 py-2.5 text-sm text-white backdrop-blur-md sm:mx-6"
          >
            <span>
              <span className="font-bold">Autosave failed:</span> {autosaveError}
            </span>
            <button
              type="button"
              onClick={() => useGameStore.setState({ autosaveError: null })}
              aria-label="Dismiss autosave error"
              className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full text-rose-200 transition hover:bg-rose-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {!watchChrome && solvency?.status === "atRisk" && (
          <aside aria-label="Agency insolvency warning" className="mx-3 mt-2 rounded-2xl border border-[var(--accent)]/45 bg-[rgba(48,37,16,0.9)] px-4 py-3 text-sm text-amber-100 backdrop-blur-md sm:mx-6">
            <strong>Agency insolvency warning · {solvency.closes.length}/{AGENCY_INSOLVENT_CLOSES} weeks</strong>
            <p className="mt-1 text-xs leading-relaxed text-amber-100/85">Close at {agencyCash(AGENCY_CASH_FLOOR)} or higher to reset the count. {AGENCY_INSOLVENT_CLOSES - solvency.closes.length === 1 ? "One more week below the limit ends this career." : `${AGENCY_INSOLVENT_CLOSES - solvency.closes.length} more consecutive weeks below the limit end this career.`}</p>
            {currentScreen !== "finances" && <button type="button" className="mt-1 min-h-9 text-xs font-bold text-[var(--accent)] underline underline-offset-4" onClick={() => setScreen("finances")}>Review agency finances</button>}
          </aside>
        )}
        {!watchChrome && guidedSessionActive && <div className="relative z-20 flex justify-end px-3 pt-2"><GuidedChecklist /></div>}
        {!watchChrome && <AchievementToast />}
        <div id="game-mentor-inline" className="mx-auto max-w-6xl px-4 pt-3 empty:hidden sm:px-8" />
        {children}
      </main>
    </div>
  );
}
