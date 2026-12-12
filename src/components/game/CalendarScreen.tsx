"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "@/stores/gameStore";
import {
  useGuardedWeekAdvance,
  WeekAdvanceConfirmDialog,
} from "./settings/useGuardedWeekAdvance";
import { GameLayout } from "./GameLayout";
import { DevelopmentLessons } from "./career/ScoutDevelopmentPanel";
import { isYouthOpeningShell } from "@/lib/youthFirstHour";
import { FiledCaseReceipt } from "./calendar/FiledCaseReceipt";
import { openingFollowUpDayIndex } from "@/engine/youth/openingFollowUp";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  X,
  AlertTriangle,
  Info,
  CalendarDays,
  MapPin,
  Eye,
  Target,
  Zap,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import type {
  Activity,
  ActivityType,
  PlacementPitchPosture,
  PlacementSupportCondition,
} from "@/engine/core/types";
import {
  getUpcomingSeasonEvents,
  isInternationalBreak,
  getSeasonPhase,
} from "@/engine/core/seasonEvents";
import {
  isTransferWindowOpen,
  getCurrentTransferWindow,
  isDeadlineDayPressure,
} from "@/engine/core/transferWindow";
import { canScheduleActivity, countOpenScheduleDays, getScheduledActivityInstances, isElapsedScheduleSlot, isForcedRestRequired, isPlacementAudienceEdit, removeActivity } from "@/engine/core/calendar";
import { canBookGroundTarget, otherActivityGrounds, withActivityGround } from "@/engine/world/observationBooking";
import { CONTINENTAL_MATCH_DAY, continentalVisitRestriction } from "@/engine/world/continentalCompetition";
import { ACTIVITY_DISPLAY } from "./calendar/ActivityCard";
import { ActivityPanel, type MatchBrowseState } from "./calendar/ActivityPanel";
import { PlannerCompareTray } from "./calendar/PlannerCompareTray";
import { PLANNER_DESKTOP_QUERY, PlannerOpportunitySheet } from "./calendar/PlannerOpportunitySheet";
import { resolvePendingFeaturedActivity } from "./calendar/pendingFocus";
import { FieldworkPlanQueue } from "./calendar/FieldworkPlanQueue";
import { CalendarWatchQuestions } from "./calendar/CalendarWatchQuestions";
import { CommissionCoverage } from "./career/CommissionCoverage";
import { PlannerWeekStrip } from "./calendar/PlannerWeekStrip";
import { GoalkeeperMandatePanel } from "./calendar/GoalkeeperMandatePanel";
import { ReserveDeadlineEntry } from "./agency/ProspectBackingEntry";
import { TerritoryCalendarNotice } from "./agency/TerritoryTrialPanel";
import { ContinentalResults } from "./calendar/ContinentalResults";
import { ContinueDecisionButton, WeekDecisionPrompt } from "./calendar/WeekDecisionControls";
import { PlannerWeeklyStanceCard } from "./calendar/PlannerWeeklyStanceCard";
import { buildPlannerCareerPressure } from "./calendar/plannerCareerPressure";
import { nextPlannerWork, suggestYouthWeek } from "./calendar/suggestYouthWeek";
import { TargetPicker } from "./calendar/TargetPicker";
import { WeeklyStrategyPanel } from "./calendar/WeeklyStrategyPanel";
import { useTranslations } from "next-intl";
import { useAudio } from "@/lib/audio/useAudio";
import { isScoutAbroad } from "@/engine/world/travel";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { generateWeekPreview } from "@/engine/core/weekPreview";
import type { WeekPreview } from "@/engine/core/weekPreview";
import { BatchSummary } from "./BatchSummary";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { assessYouthMobility } from "@/engine/youth/youthMobility";
import { projectProspectiveDevelopmentEnvironment } from "@/engine/world/developmentEnvironment";
import { getWorldConditionModifiers } from "@/engine/world";
import { normalizeCountryKey } from "@/lib/country";
import { getSeasonLength } from "@/engine/core/gameDate";
import {
  normalizeWeeklyStrategyState,
  WEEKLY_INTENTS,
} from "@/engine/core/weeklyStrategy";
import {
  deriveCareerFingerprintAuthority,
  deriveCareerFingerprintProjection,
} from "@/engine/career/fingerprint";

const ReturningProspectNotice = lazy(() => import("./calendar/ReturningProspectNotice").then(m => ({ default: m.ReturningProspectNotice })));

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const FixtureCoverageChoices = lazy(() => import("./calendar/FixtureCoverageChoices"));

const SEASON_PHASE_CLASSES: Record<
  "preseason" | "earlyseason" | "midseason" | "lateseason" | "endseason",
  string
> = {
  preseason:   "bg-sky-500/15 text-sky-400 border-sky-500/30",
  earlyseason: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  midseason:   "bg-blue-500/15 text-blue-400 border-blue-500/30",
  lateseason:  "bg-amber-500/15 text-amber-400 border-amber-500/30",
  endseason:   "bg-red-500/15 text-red-400 border-red-500/30",
};

function fatigueSeverity(fatigue: number): "ok" | "warn" | "danger" {
  if (fatigue >= 75) return "danger";
  if (fatigue >= 50) return "warn";
  return "ok";
}

export function CalendarScreen() {
  const {
    gameState,
    scheduleActivity,
    unscheduleActivity,
    getClub,
    lastWeekSummary,
    pendingCelebrationTitle,
    dismissWeekSummary,
    getAvailableCalendarActivities,
    pendingCalendarActivity,
    setPendingCalendarActivity,
    autoSchedule,
    setWeeklyIntent,
    setDelegationPolicy,
    batchSummary,
    dismissBatchSummary,
  } = useGameStore(useShallow((state) => ({
    gameState: state.gameState,
    scheduleActivity: state.scheduleActivity,
    unscheduleActivity: state.unscheduleActivity,
    getClub: state.getClub,
    lastWeekSummary: state.lastWeekSummary,
    pendingCelebrationTitle: state.pendingCelebration?.title ?? null,
    dismissWeekSummary: state.dismissWeekSummary,
    getAvailableCalendarActivities: state.getAvailableCalendarActivities,
    pendingCalendarActivity: state.pendingCalendarActivity,
    setPendingCalendarActivity: state.setPendingCalendarActivity,
    autoSchedule: state.autoSchedule,
    setWeeklyIntent: state.setWeeklyIntent,
    setDelegationPolicy: state.setDelegationPolicy,
    batchSummary: state.batchSummary,
    dismissBatchSummary: state.dismissBatchSummary,
  })));

  const t = useTranslations("calendar");
  const { playSFX } = useAudio();
  const {
    request: requestWeekAdvance,
    pending: weekAdvancePending,
    confirm: confirmWeekAdvance,
    cancel: cancelWeekAdvance,
  } = useGuardedWeekAdvance();

  // The inline board and phone sheet share the same fixture browse position.
  const [matchBrowse, setMatchBrowse] = useState<MatchBrowseState>({ leagueId: "all", query: "", page: 0 });
  const engineActivities = useMemo(() => gameState ? getAvailableCalendarActivities("planner") : [], [gameState, getAvailableCalendarActivities]);
  const [coverageOpen, setCoverageOpen] = useState(false);

  // When navigating from PlayerProfile quick actions, clear pending on unmount
  // so it doesn't persist if the user navigates away without scheduling.
  // The pending activity is surfaced in the ActivityPanel as a highlighted suggestion.
  useEffect(() => {
    return () => { setPendingCalendarActivity(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Week preview panel collapsed state
  const [previewCollapsed, setPreviewCollapsed] = useState(true);
  const [showAllPreviewMatches, setShowAllPreviewMatches] = useState(false);

  // Click-to-place: selected activity + pending day for targetPool activities
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(() =>
    pendingCalendarActivity && ["followUpSession", "writePlacementReport", "academyTrialDay", "watchVideo", "study"].includes(pendingCalendarActivity.type)
      ? resolvePendingFeaturedActivity(engineActivities, pendingCalendarActivity, gameState?.players)
      : null,
  );
  const [selectedPendingDay, setSelectedPendingDay] = useState<number | null>(null);
  const [placementYouthId, setPlacementYouthId] = useState<string | null>(null);
  const [placementPitchPosture, setPlacementPitchPosture] = useState<PlacementPitchPosture>("evidenceLed");
  const [placementSupportCondition, setPlacementSupportCondition] = useState<PlacementSupportCondition>("none");
  const [showMobileOpportunitySheet, setShowMobileOpportunitySheet] = useState(false);
  const closeOpportunitySheet = useCallback(() => setShowMobileOpportunitySheet(false), []);
  const [plannerReceipt, setPlannerReceipt] = useState<string | null>(null);

  // Drag-and-drop state
  const [dragOverDay, setDragOverDay] = useState<number | null>(null);

  // Hover state for multi-slot preview during click-to-place
  const [hoverDay, setHoverDay] = useState<number | null>(null);

  // Empty-day warning dialog
  const [showEmptyDayWarning, setShowEmptyDayWarning] = useState(false);
  const weekSummaryDialogRef = useRef<HTMLDivElement>(null);
  const weekSummaryDismissRef = useRef<HTMLButtonElement>(null);
  const emptyDayDialogRef = useRef<HTMLDivElement>(null);
  const emptyDayCancelRef = useRef<HTMLButtonElement>(null);
  const advanceWeekButtonRef = useRef<HTMLButtonElement>(null);
  const opportunityBoardRef = useRef<HTMLDivElement>(null);

  const closeEmptyDayWarning = useCallback(() => {
    setShowEmptyDayWarning(false);
    window.requestAnimationFrame(() => advanceWeekButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!lastWeekSummary) return;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    weekSummaryDismissRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissWeekSummary();
        return;
      }
      if (event.key !== "Tab" || !weekSummaryDialogRef.current) return;
      const focusable = [...weekSummaryDialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (!pendingCelebrationTitle && previousFocus && document.contains(previousFocus)) {
        window.requestAnimationFrame(() => previousFocus.focus());
      }
    };
  }, [dismissWeekSummary, lastWeekSummary, pendingCelebrationTitle]);

  useEffect(() => {
    if (!showEmptyDayWarning) return;
    emptyDayCancelRef.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeEmptyDayWarning();
        return;
      }
      if (e.key !== "Tab" || !emptyDayDialogRef.current) return;
      const focusable = [...emptyDayDialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [closeEmptyDayWarning, showEmptyDayWarning]);

  // Escape to deselect click-to-place activity
  useEffect(() => {
    if (!selectedActivity) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !showMobileOpportunitySheet) {
        setSelectedActivity(null);
        setPlacementYouthId(null);
        setHoverDay(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedActivity, showMobileOpportunitySheet]);

  useEffect(() => {
    if (!plannerReceipt) return;
    const timeout = window.setTimeout(() => setPlannerReceipt(null), 2600);
    return () => window.clearTimeout(timeout);
  }, [plannerReceipt]);

  useEffect(() => {
    if (!gameState || !isYouthOpeningShell(gameState)) return;
    const dayIndex = openingFollowUpDayIndex(gameState);
    if (dayIndex < 0) return;
    const opening = gameState.openingCase;
    const youth = opening ? gameState.unsignedYouth[opening.youthId] : undefined;
    const name = youth
      ? `${youth.player.firstName} ${youth.player.lastName}`
      : "The kid";
    setPlannerReceipt(`${name} is on the week. Second look booked.`);
    // Opening receipt only on first landing after file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState?.openingCase?.id]);

  // Stable callback for resolving club IDs to names in ActivityPanel
  const resolveClubName = useCallback(
    (id: string) => getClub(id)?.name ?? id,
    [getClub],
  );

  // Week preview — computed once per render from game state.
  // Must be called before any early return to satisfy Rules of Hooks.
  // Returns a stub when gameState is null; keeps hooks unconditional.
  const weekPreview: WeekPreview = useMemo(
    () =>
      gameState
        ? generateWeekPreview(gameState)
        : { relevantMatches: [], totalFixtures: 0, congestion: "light" as const, fatigueWarning: false, isAbroad: false, suggestions: [] },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gameState?.currentWeek, gameState?.watchlist, gameState?.managerDirectives, gameState?.scout?.fatigue],
  );

  const careerPressure = useMemo(
    () => gameState
      ? buildPlannerCareerPressure(
          deriveCareerFingerprintProjection(deriveCareerFingerprintAuthority(gameState)),
        )
      : null,
    [gameState],
  );

  const workShortcut = useMemo(() => gameState && nextPlannerWork(gameState), [gameState]);

  if (!gameState || !careerPressure) return null;

  const { schedule, currentWeek, currentSeason, scout } = gameState;
  const weeklyStrategy = normalizeWeeklyStrategyState(
    gameState.weeklyStrategy,
    currentWeek,
    currentSeason,
  );
  const seasonLength = getSeasonLength(gameState.fixtures, currentSeason);
  const activities = schedule.activities ?? [];
  const activityStartDays = new Set(getScheduledActivityInstances(schedule).map(booking => booking.dayIndex));
  const openingShell = isYouthOpeningShell(gameState);
  const bookedPlayerNames: Record<string, string> = {};
  for (const activity of activities) {
    if (!activity?.targetId) continue;
    const youth = Object.values(gameState.unsignedYouth).find(
      (item) => item.player.id === activity.targetId,
    );
    if (youth) {
      bookedPlayerNames[activity.targetId] = `${youth.player.firstName} ${youth.player.lastName}`;
    }
  }
  const slotsUsed = activities.filter(Boolean).length;
  const maxSlots = 7;
  const severity = fatigueSeverity(scout.fatigue);

  const seasonPhase = getSeasonPhase(currentWeek, seasonLength);
  const upcomingEvents = getUpcomingSeasonEvents(gameState.seasonEvents, currentWeek, 3);
  const internationalBreak = isInternationalBreak(gameState.seasonEvents, currentWeek);
  const abroad = isScoutAbroad(scout, currentWeek, gameState.currentSeason);
  const abroadCountry = abroad ? scout.travelBooking!.destinationCountry : null;

  // Transfer window state
  const twArray = gameState.transferWindow ? [gameState.transferWindow] : [];
  const transferWindowActive = isTransferWindowOpen(twArray, currentWeek);
  const currentWindow = getCurrentTransferWindow(twArray, currentWeek);
  const isDeadlineDay = currentWindow ? isDeadlineDayPressure(currentWindow, currentWeek) : false;

  const allLeagues = [...Object.values(gameState.leagues), ...(gameState.continentalCompetitions ?? [])];
  const fixtureLeagueById: Record<string, string> = {};
  for (const activity of engineActivities) {
    if (activity.type !== "attendMatch" || !activity.targetId) continue;
    const fixture = gameState.fixtures[activity.targetId];
    if (fixture) fixtureLeagueById[fixture.id] = fixture.leagueId;
  }
  const prepareMatchActivity = (activity: Activity) => withActivityGround(gameState, activity);
  const getMatchTravelRestriction = (activity: Activity) => {
    if (activity.type !== "attendMatch" || !activity.targetId) return;
    const fixture = gameState.fixtures[activity.targetId];
    if (fixture) return continentalVisitRestriction(gameState, fixture, CONTINENTAL_MATCH_DAY);
  };
  const pitchOptions = placementYouthId ? getPlacementPitchOptions(gameState, placementYouthId) : undefined;
  const placementClubShortlist = pitchOptions
    ? pitchOptions.clubs.map((club) => {
        const selectedPlacementYouth = pitchOptions.youth;
        const league = gameState.leagues[club.leagueId];
        const countryKey = normalizeCountryKey(league?.country);
        const regionalKnowledge = countryKey
          ? gameState.regionalKnowledge[countryKey]
            ?? Object.values(gameState.regionalKnowledge).find(
              (knowledge) => normalizeCountryKey(knowledge.countryId) === countryKey,
            )
          : undefined;
        const developmentEnvironment = projectProspectiveDevelopmentEnvironment(
          gameState,
          selectedPlacementYouth.player,
          club.id,
        );
        const mobility = league
          ? assessYouthMobility({
              youth: selectedPlacementYouth,
              targetClub: club,
              targetLeague: league,
              targetRegionalKnowledge: regionalKnowledge,
              worldContext: getWorldConditionModifiers(gameState, league.country),
              developmentEnvironment,
            })
          : undefined;
        const relationship = Math.max(
          0,
          ...Object.values(gameState.contacts)
            .filter((contact) =>
              contact.organization === club.name
              || (countryKey && normalizeCountryKey(contact.country ?? contact.region) === countryKey),
            )
            .map((contact) => contact.relationship),
        );
        const squadCount = club.playerIds.length + (club.academyPlayerIds?.length ?? 0);
        const coverageTier = league?.coverageTier
          ?? (Object.values(gameState.fixtures).some((fixture) => fixture.leagueId === league?.id)
            ? "full"
            : "abstract");
        return {
          club,
          league,
          developmentEnvironment,
          mobility,
          relationship,
          squadCount,
          coverageTier,
        };
      })
    : [];

  const planningLocked = isWeekPlanningLocked(gameState);
  const canScheduleAt = (activity: Activity, dayIndex: number): boolean => {
    if (planningLocked || !canBookGroundTarget(gameState, activity, dayIndex)) return false;
    const baseSchedule = isPlacementAudienceEdit(schedule.activities[dayIndex], activity)
      ? removeActivity(schedule, dayIndex)
      : schedule;
    return canScheduleActivity(baseSchedule, activity, dayIndex, scout);
  };

  const translateDayLabel = (key: string) => t(`dayLabels.${key as (typeof DAY_KEYS)[number]}`);

  const announcePlannerReceipt = (message: string) => {
    setPlannerReceipt(message);
  };

  const commitToSchedule = (activity: Activity, dayIndex: number): boolean => {
    const liveState = useGameStore.getState().gameState ?? gameState;
    if (isWeekPlanningLocked(liveState) || !canBookGroundTarget(liveState, activity, dayIndex)) return false;
    const liveSchedule = liveState.schedule;
    const liveBaseSchedule = isPlacementAudienceEdit(liveSchedule.activities[dayIndex], activity)
      ? removeActivity(liveSchedule, dayIndex)
      : liveSchedule;
    if (!canScheduleActivity(liveBaseSchedule, activity, dayIndex, liveState.scout)) return false;
    const before = liveSchedule.activities[dayIndex];
    scheduleActivity(activity, dayIndex);
    const saved = useGameStore.getState().gameState?.schedule.activities[dayIndex];
    return !!saved && saved !== before && saved.type === activity.type && saved.targetId === activity.targetId
      && (!activity.destinationClubId || saved.destinationClubId === activity.destinationClubId);
  };

  const handleSchedule = (activity: Activity, dayIndex: number): boolean => {
    if (!commitToSchedule(activity, dayIndex)) return false;
    playSFX("calendar-slide");
    const day = translateDayLabel(DAY_KEYS[dayIndex]);
    const club = activity.destinationClubId && gameState.clubs[activity.destinationClubId];
    const ground = useGameStore.getState().gameState?.schedule.activities[dayIndex]?.observationGround;
    const confirmation = `${ACTIVITY_DISPLAY[activity.type]?.label ?? "Activity"} scheduled for ${day}.`;
    announcePlannerReceipt(club ? `Pitch to ${club.name} confirmed for ${day}.`
      : ground ? `${confirmation} ${ground.groundName} · ${ground.pitchName}.` : confirmation);
    return true;
  };

  const chooseScheduledAudience = (dayIndex: number) => {
    const pitch = activities[dayIndex];
    if (planningLocked || isForcedRestRequired(scout.fatigue) || pitch?.type !== "writePlacementReport"
      || !pitch.targetId || pitch.destinationClubId) return;
    setSelectedActivity(pitch);
    setSelectedPendingDay(dayIndex);
    setPlacementYouthId(pitch.targetId);
    setPlacementPitchPosture(pitch.placementPitchPosture ?? "evidenceLed");
    setPlacementSupportCondition(pitch.placementSupportCondition ?? "none");
  };

  const handleUnscheduleActivity = (dayIndex: number) => {
    const activity = activities[dayIndex];
    if (!activity || planningLocked) return;
    unscheduleActivity(dayIndex);
    if (useGameStore.getState().gameState?.schedule.activities[dayIndex] !== null) return;
    playSFX("calendar-slide");
    announcePlannerReceipt(
      `${ACTIVITY_DISPLAY[activity.type]?.label ?? "Activity"} removed from ${translateDayLabel(DAY_KEYS[dayIndex])}.`,
    );
  };

  const handleApplySuggestions = () => {
    let appliedCount = 0;
    for (const suggestion of weekPreview?.suggestions ?? []) {
      if (commitToSchedule(suggestion.activity, suggestion.dayIndex)) appliedCount += 1;
    }
    if (appliedCount > 0) {
      playSFX("calendar-slide");
      announcePlannerReceipt(
        `${appliedCount} planner suggestion${appliedCount === 1 ? "" : "s"} committed to the week.`,
      );
    }
  };

  const clearSelectedActivity = () => {
    setSelectedActivity(null);
    setSelectedPendingDay(null);
    setPlacementYouthId(null);
    setHoverDay(null);
  };

  const handleSelectActivity = (activity: Activity | null) => {
    if (!activity) {
      clearSelectedActivity();
      return;
    }
    setSelectedActivity(activity);
    setSelectedPendingDay(null);
    setPlacementYouthId(null);
    setHoverDay(null);
    closeOpportunitySheet();
  };

  const openDayCount = countOpenScheduleDays(gameState.schedule);
  const activeCommission = gameState.finances?.clientFieldwork?.find(job => job.status === "active");
  const suggestedDays = scout.primarySpecialization === "youth" && openDayCount > 0 && !selectedActivity
    ? suggestYouthWeek(gameState, engineActivities, (activity, day) => canBookGroundTarget(gameState, activity, day))
    : [];
  const suggestedWork = [...new Set(suggestedDays.filter(({ activity }) => activity.type !== "rest")
    .map(({ activity }) => ACTIVITY_DISPLAY[activity.type]?.label ?? activity.description))];
  const applyYouthWeek = () => {
    const addedDays = suggestedDays.reduce((count, { activity, day }) =>
      count + (commitToSchedule(activity, day) ? activity.slots : 0), 0);
    if (addedDays > 0) {
      playSFX("calendar-slide");
      announcePlannerReceipt(`${addedDays} open ${addedDays === 1 ? "day" : "days"} planned. You can change any day before advancing.`);
    } else {
      announcePlannerReceipt("No open days could be filled automatically — pick an activity from the board below.");
    }
  };
  const weeklyIntent = WEEKLY_INTENTS.find((entry) => entry.id === weeklyStrategy.intentId);
  const handleOpenOpportunityBoard = () => {
    if (!window.matchMedia(PLANNER_DESKTOP_QUERY).matches) {
      setShowMobileOpportunitySheet(true);
      return;
    }
    opportunityBoardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Click-to-place: user clicked an empty day slot while an activity is selected
  const handleDaySlotClick = (dayIndex: number) => {
    if (!selectedActivity) return;
    if (!canScheduleAt(selectedActivity, dayIndex)) return;
    if (selectedActivity.type === "writePlacementReport" && selectedActivity.targetId && !selectedActivity.destinationClubId) {
      setSelectedPendingDay(dayIndex);
      setPlacementYouthId(selectedActivity.targetId);
      return;
    }

    if (selectedActivity.targetPool && selectedActivity.targetPool.length > 0) {
      // Defer to TargetPicker modal
      setSelectedPendingDay(dayIndex);
      return;
    }

    handleSchedule(selectedActivity, dayIndex);
    setSelectedActivity(null);
    setHoverDay(null);
  };

  // Drag-and-drop: user dropped an activity on a day slot
  const handleDaySlotDrop = (e: React.DragEvent, dayIndex: number) => {
    e.preventDefault();
    setDragOverDay(null);
    try {
      const droppedActivity: Activity = JSON.parse(
        e.dataTransfer.getData("application/json"),
      );
      if (!canScheduleAt(droppedActivity, dayIndex)) return;

      if (droppedActivity.targetPool && droppedActivity.targetPool.length > 0) {
        // Defer to TargetPicker modal
        setSelectedActivity(droppedActivity);
        setSelectedPendingDay(dayIndex);
        return;
      }

      handleSchedule(droppedActivity, dayIndex);
    } catch { /* ignore invalid drag data */ }
  };

  // Determine picker mode for the TargetPicker modal
  const CONTACT_TYPES = new Set(["networkMeeting"]);
  const OPTION_TYPES = new Set(["watchVideo"]);
  const modalPickerMode: "player" | "contact" | "option" =
    selectedActivity && CONTACT_TYPES.has(selectedActivity.type) ? "contact"
    : selectedActivity && OPTION_TYPES.has(selectedActivity.type) ? "option"
    : "player";

  return (
    <GameLayout>
      <div
        data-testid="planner-scroll-region"
        className="game-workspace planner-workspace relative min-h-full"
      >

        <div className="relative z-10">
        {/* Week Summary Overlay */}
        {lastWeekSummary && (
          <div
            ref={weekSummaryDialogRef}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="week-summary-title"
          >
            <Card
              ref={(node) => {
                if (node) node.scrollTop = 0;
              }}
              className="w-full max-w-md max-h-[85vh] overflow-y-auto"
            >
              <CardHeader className="pb-3">
                <CardTitle id="week-summary-title" className="text-sm">Week Summary</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Activity Results */}
                {lastWeekSummary.activityQualities.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">Activity Results</p>
                    <div className="space-y-2">
                      {lastWeekSummary.activityQualities.map((aq, i) => {
                        const cfg = ACTIVITY_DISPLAY[aq.activityType as ActivityType];
                        const label = cfg?.label ?? aq.activityType;
                        const tierColors: Record<string, string> = {
                          poor: "bg-red-500/15 text-red-400 border-red-500/30",
                          average: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
                          good: "bg-blue-500/15 text-blue-400 border-blue-500/30",
                          excellent: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
                          exceptional: "bg-amber-500/15 text-amber-400 border-amber-500/30",
                        };
                        const tierClass = tierColors[aq.tier] ?? tierColors.average;
                        return (
                          <div key={i} className="rounded-md border border-[#27272a] px-3 py-2">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-medium text-white">{label}</span>
                              <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-xs font-medium ${tierClass}`}>
                                {aq.tier.charAt(0).toUpperCase() + aq.tier.slice(1)}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-400 leading-snug">{aq.narrative}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {/* Stats grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">Fatigue</span>
                    <span
                      className={
                        lastWeekSummary.fatigueChange > 0
                          ? "text-red-400 font-semibold"
                          : lastWeekSummary.fatigueChange < 0
                            ? "text-emerald-400 font-semibold"
                            : "text-zinc-300 font-semibold"
                      }
                    >
                      {lastWeekSummary.fatigueChange > 0 ? "+" : ""}{lastWeekSummary.fatigueChange}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">Reputation</span>
                    <span
                      className={
                        lastWeekSummary.reputationChange > 0
                          ? "font-semibold text-emerald-400"
                          : lastWeekSummary.reputationChange < 0
                            ? "font-semibold text-red-400"
                            : "font-semibold text-zinc-300"
                      }
                    >
                      {lastWeekSummary.reputationChange > 0 ? "+" : ""}
                      {lastWeekSummary.reputationChange.toFixed(1)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">Matches</span>
                    <span className="text-white font-semibold">{lastWeekSummary.matchesAttended}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">Reports</span>
                    <span className="text-white font-semibold">{lastWeekSummary.reportsWritten}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">Meetings</span>
                    <span className="text-white font-semibold">{lastWeekSummary.meetingsHeld}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[#27272a] px-3 py-2">
                    <span className="text-zinc-500">New Messages</span>
                    <span className="text-white font-semibold">{lastWeekSummary.newMessages}</span>
                  </div>
                  {lastWeekSummary.rivalAlerts > 0 && (
                    <div className="flex items-center justify-between rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2">
                      <span className="text-amber-400">Rival Alerts</span>
                      <span className="text-amber-400 font-semibold">{lastWeekSummary.rivalAlerts}</span>
                    </div>
                  )}
                  {lastWeekSummary.playersDiscovered > 0 && (
                    <div className="flex items-center justify-between rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                      <span className="text-emerald-400">Players Discovered</span>
                      <span className="text-emerald-400 font-semibold">{lastWeekSummary.playersDiscovered}</span>
                    </div>
                  )}
                  {lastWeekSummary.observationsGenerated > 0 && (
                    <div className="flex items-center justify-between rounded-md border border-blue-500/30 bg-blue-500/5 px-3 py-2">
                      <span className="text-blue-400">New Observations</span>
                      <span className="text-blue-400 font-semibold">{lastWeekSummary.observationsGenerated}</span>
                    </div>
                  )}
                </div>
                {/* XP gains */}
                {Object.keys(lastWeekSummary.skillXpGained).length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">Skill XP</p>
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(lastWeekSummary.skillXpGained).map(([skill, xp]) => (
                        <Badge key={skill} variant="secondary" className="text-xs">
                          {t(`skills.${skill}` as Parameters<typeof t>[0])} +{xp}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {Object.keys(lastWeekSummary.attributeXpGained).length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">Attribute XP</p>
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(lastWeekSummary.attributeXpGained).map(([attr, xp]) => (
                        <Badge key={attr} variant="secondary" className="text-xs">
                          {t(`attributes.${attr}` as Parameters<typeof t>[0])} +{xp}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {/* Finance summary */}
                {lastWeekSummary.developmentLessons && lastWeekSummary.developmentLessons.length > 0 && (
                  <section aria-label="This week’s scout development">
                    <h3 className="text-sm font-semibold">This week’s lessons</h3>
                    <DevelopmentLessons lessons={lastWeekSummary.developmentLessons} gameState={gameState} />
                  </section>
                )}
                {lastWeekSummary.financeSummary && (
                  <div className="rounded-md border border-[#27272a] px-3 py-2 text-xs">
                    <p className="text-zinc-500 mb-1">Monthly Pay</p>
                    <p className="text-white">
                      <span className="text-emerald-400">+£{lastWeekSummary.financeSummary.income}</span>
                      {" income, "}
                      <span className="text-red-400">-£{lastWeekSummary.financeSummary.expenses}</span>
                      {" expenses"}
                    </p>
                  </div>
                )}
                <Button
                  ref={weekSummaryDismissRef}
                  className="w-full"
                  onClick={dismissWeekSummary}
                >
                  {pendingCelebrationTitle === "Career Promotion!"
                    ? "Continue to promotion"
                    : pendingCelebrationTitle
                      ? "Continue to milestone"
                      : "Close week summary"}
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Header */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="mb-1 text-eyebrow font-semibold uppercase tracking-[0.2em] text-[color:var(--primary)]">
              {openingShell ? "This week" : "In the diary"}
            </p>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h1 className="dossier-title">Planner</h1>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${SEASON_PHASE_CLASSES[seasonPhase]}`}
              >
                {t(`seasonPhases.${seasonPhase}`)}
              </span>
            </div>
            <p className="text-sm text-zinc-400">
              Week {currentWeek} — Season {currentSeason}
            </p>
            <p className="mt-1 max-w-2xl text-sm text-zinc-300">
              {openingShell
                ? "Choose work for your open days, or begin the week with your current plan."
                : "Spend seven finite days on the evidence, access, and recovery that matter most."}
            </p>
            {activeCommission && (
              <p className="mt-1 text-sm text-[var(--foreground)]">
                {gameState.clubs[activeCommission.clubId]?.name ?? "Your client"} expects a report by week {activeCommission.due.week},
                {" "}season {activeCommission.due.season}.
              </p>
            )}
            {workShortcut && <Button variant="ghost" size="sm" className="mt-1 min-h-11 px-0 text-[var(--primary)]"
              onClick={() => {
                const store = useGameStore.getState();
                if (workShortcut.kind === "report") store.startReport(workShortcut.playerId);
                else store.openCareerClientWork(workShortcut.offerId, workShortcut.playerId);
              }}>{workShortcut.label}</Button>}

          </div>
          <div className="w-full sm:w-auto">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {suggestedDays.length > 0 && (
                <div className="max-w-xs sm:text-right">
                  <Button type="button" variant="outline" className="min-h-11" onClick={applyYouthWeek}
                    aria-describedby="suggested-youth-week">
                    Plan my open days
                  </Button>
                  <p id="suggested-youth-week" className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {[...suggestedWork, ...(suggestedDays.some(({ activity }) => activity.type === "rest") ? ["Rest"] : [])].join(" · ")}
                  </p>
                </div>
              )}
              {!IS_YOUTH_EARLY_ACCESS && (
                <Tooltip content="Auto-fill empty days with optimal activities based on your watchlist and priorities." side="bottom">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => autoSchedule()}
                    className="min-w-0 flex-1 gap-1.5 sm:flex-none"
                  >
                    <Wand2 size={14} />
                    Auto-Schedule
                  </Button>
                </Tooltip>
              )}
            </div>
          </div>
        </div>

        {/* Abroad location indicator */}
        {abroadCountry && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-sm text-blue-300">
            <MapPin size={14} className="shrink-0" aria-hidden="true" />
            Currently in: <span className="font-semibold text-white">{abroadCountry.charAt(0).toUpperCase() + abroadCountry.slice(1)}</span> — scouting activities will target this country
          </div>
        )}

        {/* International break banner */}
        {internationalBreak && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-sm text-sky-300">
            <Info size={14} className="shrink-0" aria-hidden="true" />
            International calendar period — listed club fixtures remain scheduled
          </div>
        )}

        {/* Transfer window banner */}
        {!IS_YOUTH_EARLY_ACCESS && transferWindowActive && currentWindow && (
          <div
            className={`mb-4 rounded-md border px-4 py-2.5 text-sm ${
              isDeadlineDay
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold mb-0.5">
              <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
              {isDeadlineDay
                ? "DEADLINE DAY — Final week of transfer window!"
                : `TRANSFER WINDOW ACTIVE — W${currentWindow.openWeek}–W${currentWindow.closeWeek}`}
            </div>
            <p className="text-xs opacity-80">
              {isDeadlineDay
                ? "Assessment requests are more frequent. Don't miss any."
                : "Clubs are making signings. Check your inbox for dated assessment requests."}
            </p>
          </div>
        )}

        <div className="planner-schedule-and-opportunities">
        <div className="min-w-0">
          <PlannerWeekStrip
            dayKeys={DAY_KEYS}
            activities={activities}
            activityStartDays={activityStartDays}
            selectedActivity={selectedActivity}
            dragOverDay={dragOverDay}
            hoverDay={hoverDay}
            slotsUsed={slotsUsed}
            openDayCount={openDayCount}
            severity={severity}
            upcomingEvent={upcomingEvents[0]}
            isWeekBlank={slotsUsed === 0}
            playerNames={bookedPlayerNames}
            openingShell={openingShell}
            prelude={(
              <div className="grid gap-3 lg:hidden">
                <PlannerOpportunitySheet
                  open={showMobileOpportunitySheet}
                  activityCount={engineActivities.length}
                  selectedLabel={selectedActivity ? ACTIVITY_DISPLAY[selectedActivity.type]?.label : undefined}
                  onOpen={handleOpenOpportunityBoard}
                  onClose={closeOpportunitySheet}
                >
                  <ActivityPanel
                    compact
                    getGroundOptions={activity => otherActivityGrounds(gameState, activity)}
                    activities={engineActivities}
                    specialization={scout.primarySpecialization}
                    canScheduleAt={canScheduleAt}
                    onSchedule={handleSchedule}
                    matchBrowse={matchBrowse}
                    allLeagues={allLeagues}
                    fixtureLeagueById={fixtureLeagueById}
                    onMatchBrowseChange={setMatchBrowse}
                    prepareMatchActivity={prepareMatchActivity}
                    getMatchTravelRestriction={getMatchTravelRestriction}
                    resolveClubName={resolveClubName}
                    highlightTargetId={pendingCalendarActivity?.targetId}
                    selectedActivity={selectedActivity}
                    openDayCount={openDayCount}
                    onSelectActivity={handleSelectActivity}
                  />
                </PlannerOpportunitySheet>
              </div>
            )}
            onClearSelection={clearSelectedActivity}
            onRequestOpportunitySelection={handleOpenOpportunityBoard}
            onDaySlotClick={handleDaySlotClick}
            onUnscheduleActivity={handleUnscheduleActivity}
            planningLocked={planningLocked}
            isElapsed={dayIndex => isElapsedScheduleSlot(schedule, dayIndex)}
            onChoosePlacementAudience={isForcedRestRequired(scout.fatigue) ? undefined : chooseScheduledAudience}
            onDaySlotDrop={handleDaySlotDrop}
            onDragEnterDay={setDragOverDay}
            onDragLeaveDay={() => setDragOverDay(null)}
            onHoverDay={setHoverDay}
            canScheduleAt={canScheduleAt}
            translateDay={translateDayLabel}
            receiptMessage={plannerReceipt}
          />
          <WeekDecisionPrompt chooseAudience={chooseScheduledAudience} />
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <ContinueDecisionButton />
            <Tooltip content="Process all scheduled activities and advance to the next week." side="bottom">
              <Button
                ref={advanceWeekButtonRef}
                onClick={() => {
                  if (openDayCount > 0) {
                    setShowEmptyDayWarning(true);
                  } else {
                    playSFX("calendar-slide");
                    requestWeekAdvance();
                  }
                }}
                variant={slotsUsed === maxSlots ? "default" : "outline"}
                className="min-h-11 w-full max-w-full whitespace-normal sm:w-auto"
                data-tutorial-id="advance-week"
              >
                Advance Week
              </Button>
            </Tooltip>
          </div>
          <ReserveDeadlineEntry state={gameState} />
          <GoalkeeperMandatePanel state={gameState} />
          <TerritoryCalendarNotice onSelect={setSelectedActivity} />
          {gameState.scout.careerPath === "independent" && <details className="border-y border-zinc-800 text-sm" onToggle={e => setCoverageOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer py-3 font-medium text-zinc-100">Arrange fixture coverage{gameState.finances?.ordinaryFixtureBookings?.length ? " · " + gameState.finances.ordinaryFixtureBookings.length + " booked" : ""}</summary>
            {coverageOpen && <Suspense fallback={<p>Loading this week’s fixtures…</p>}><FixtureCoverageChoices state={gameState} /></Suspense>}
          </details>}
          <ContinentalResults state={gameState} />
          <FiledCaseReceipt />
          <Suspense fallback={null}><ReturningProspectNotice state={gameState} onSelect={handleSelectActivity} /></Suspense>
          {activeCommission?.visit && <CommissionCoverage state={gameState} job={activeCommission} />}
          <FieldworkPlanQueue />
          <CalendarWatchQuestions state={gameState} />
        </div>

        <section
          data-tutorial-id="calendar-activities"
          aria-labelledby="planner-opportunity-heading"
          className={`mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 ${openingShell ? "" : "xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]"}`}
        >
          <div ref={opportunityBoardRef} className="min-w-0 lg:space-y-3">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 id="planner-opportunity-heading" className="sr-only text-base font-semibold text-white lg:not-sr-only">
                  Available opportunities
                </h2>
                <p className="hidden text-sm leading-6 text-zinc-400 lg:block">
                  Compare live opportunities against fatigue, travel room, and your existing commitments before filling the week.
                </p>
              </div>
            </div>

            <div className="hidden lg:block">
              <ActivityPanel
                  getGroundOptions={activity => otherActivityGrounds(gameState, activity)}
                activities={engineActivities}
                specialization={scout.primarySpecialization}
                canScheduleAt={canScheduleAt}
                onSchedule={handleSchedule}
                matchBrowse={matchBrowse}
                allLeagues={allLeagues}
                fixtureLeagueById={fixtureLeagueById}
                onMatchBrowseChange={setMatchBrowse}
                prepareMatchActivity={prepareMatchActivity}
                getMatchTravelRestriction={getMatchTravelRestriction}
                resolveClubName={resolveClubName}
                highlightTargetId={pendingCalendarActivity?.targetId}
                selectedActivity={selectedActivity}
                openDayCount={openDayCount}
                onSelectActivity={handleSelectActivity}
              />
            </div>
          </div>

          {!openingShell && <div className="min-w-0 space-y-4">
            <div className="hidden lg:block">
              <PlannerWeeklyStanceCard
                strategy={weeklyStrategy}
                careerPressure={careerPressure}
              />
            </div>

            {selectedActivity ? (
              <PlannerCompareTray
                selectedActivity={selectedActivity}
                openDayCount={openDayCount}
                canScheduleAt={canScheduleAt}
                onClearSelection={clearSelectedActivity}
              />
            ) : (
              <div className="hidden lg:block">
                <PlannerCompareTray
                  selectedActivity={selectedActivity}
                  openDayCount={openDayCount}
                  canScheduleAt={canScheduleAt}
                  onClearSelection={clearSelectedActivity}
                />
              </div>
            )}

            <WeeklyStrategyPanel
              strategy={weeklyStrategy}
              onSelectIntent={setWeeklyIntent}
              onSelectPolicy={setDelegationPolicy}
            />
          </div>}
        </section>

        </div>

        {/* Week Preview Panel (F16) */}
        {(weekPreview.relevantMatches.length > 0 || weekPreview.suggestions.length > 0 || weekPreview.fatigueWarning) && (
          <div className="mb-4 rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
            <button
              onClick={() => setPreviewCollapsed(!previewCollapsed)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <div className="flex items-center gap-2">
                <Eye size={14} className="text-violet-400" aria-hidden="true" />
                <span className="text-sm font-semibold text-violet-300">Week Preview</span>
                <Badge variant="outline" className="text-xs border-violet-500/30 text-violet-400">
                  {weekPreview.totalFixtures} fixture{weekPreview.totalFixtures !== 1 ? "s" : ""}
                </Badge>
                {weekPreview.relevantMatches.length > 0 && (
                  <Badge variant="outline" className="text-xs border-emerald-500/30 text-emerald-400">
                    {weekPreview.relevantMatches.length} with targets
                  </Badge>
                )}
                {weekPreview.congestion === "heavy" && (
                  <Badge variant="outline" className="text-xs border-amber-500/30 text-amber-400">
                    Heavy schedule
                  </Badge>
                )}
              </div>
              <span className="text-xs text-zinc-500">{previewCollapsed ? "Show" : "Hide"}</span>
            </button>

            {!previewCollapsed && (
              <div className="space-y-3">
                {/* Congestion / fatigue alerts */}
                {weekPreview.fatigueWarning && (
                  <div className="flex items-center gap-2 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
                    <AlertTriangle size={12} className="shrink-0" aria-hidden="true" />
                    High fatigue ({Math.round(scout.fatigue)}%) — consider scheduling a rest day for recovery.
                  </div>
                )}
                {weekPreview.congestion === "heavy" && (
                  <div className="flex items-center gap-2 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
                    <Zap size={12} className="shrink-0" aria-hidden="true" />
                    Heavy fixture congestion ({weekPreview.totalFixtures} matches) — many scouting opportunities but watch your fatigue.
                  </div>
                )}

                {/* Relevant matches */}
                {weekPreview.relevantMatches.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                        Key Matches This Week ({weekPreview.relevantMatches.length})
                      </p>
                      {weekPreview.relevantMatches.length > 5 && (
                        <button
                          type="button"
                          onClick={() => setShowAllPreviewMatches((prev) => !prev)}
                          className="text-xs font-medium text-[var(--primary)] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                        >
                          {showAllPreviewMatches
                            ? "Show top 5"
                            : `Show all ${weekPreview.relevantMatches.length} fixtures`}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {(showAllPreviewMatches
                        ? weekPreview.relevantMatches
                        : weekPreview.relevantMatches.slice(0, 5)
                      ).map((pm) => {
                        const home = gameState.clubs[pm.homeClubId];
                        const away = gameState.clubs[pm.awayClubId];
                        const league = gameState.leagues[pm.leagueId];
                        return (
                          <div
                            key={pm.fixtureId}
                            className="flex items-center justify-between rounded-md border border-[#27272a] bg-[#0a0a0a] px-3 py-2"
                          >
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-white">
                                {home?.shortName ?? "?"} vs {away?.shortName ?? "?"}
                              </span>
                              {league && (
                                <Badge variant="outline" className="text-xs">
                                  {league.shortName}
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {pm.watchlistPlayerIds.length > 0 && (
                                <Tooltip
                                  content={`Watchlist: ${pm.watchlistPlayerIds
                                    .map((pid) => {
                                      const p = gameState.players[pid];
                                      return p ? `${p.firstName} ${p.lastName}` : pid.slice(0, 8);
                                    })
                                    .join(", ")}`}
                                  side="top"
                                >
                                  <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-xs text-emerald-400">
                                    <Target size={10} aria-hidden="true" />
                                    {pm.watchlistPlayerIds.length}
                                  </span>
                                </Tooltip>
                              )}
                              {pm.directivePlayerIds.length > 0 && (
                                <Tooltip
                                  content={`Directive targets: ${pm.directivePlayerIds
                                    .map((pid) => {
                                      const p = gameState.players[pid];
                                      return p ? `${p.firstName} ${p.lastName}` : pid.slice(0, 8);
                                    })
                                    .join(", ")}`}
                                  side="top"
                                >
                                  <span className="inline-flex items-center gap-0.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-xs text-blue-400">
                                    <Sparkles size={10} aria-hidden="true" />
                                    {pm.directivePlayerIds.length}
                                  </span>
                                </Tooltip>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Suggested schedule */}
                {weekPreview.suggestions.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                        Suggested Schedule
                      </p>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-6 px-2 text-xs"
                        onClick={handleApplySuggestions}
                      >
                        Apply All
                      </Button>
                    </div>
                    <div className="space-y-1">
                      {weekPreview.suggestions.map((s, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-md border border-[#27272a] bg-[#0a0a0a] px-3 py-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-zinc-500 uppercase w-6">
                              {DAY_KEYS[s.dayIndex] ?? `D${s.dayIndex}`}
                            </span>
                            <span className="text-xs text-white">{s.activity.description}</span>
                          </div>
                          <Tooltip content={s.reason} side="left">
                            <span className="max-w-[180px] truncate text-xs text-zinc-500">
                              {s.reason}
                            </span>
                          </Tooltip>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <details className="atelier-card mb-4 overflow-hidden">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]">
            Detailed week context
            <span className="text-xs font-medium text-[var(--muted-foreground)]">Optional drill-down</span>
          </summary>
          <div className="border-t border-[var(--border)] p-4">
        {/* Upcoming season events */}
        {upcomingEvents.length > 0 && (
          <div className="mb-4 rounded-xl border border-[var(--border)] bg-black/25 p-3">
            <div className="mb-2 flex items-start gap-1.5 text-meta font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
              <CalendarDays size={12} className="mt-1 shrink-0" aria-hidden="true" />
              Upcoming Events
            </div>
            <ul className="space-y-1">
              {upcomingEvents.map((event) => (
                <li key={event.id} className="flex flex-wrap items-center justify-between gap-x-2 text-meta [overflow-wrap:anywhere]">
                  <span className="min-w-0 text-[#dbe6dd]">{event.name}</span>
                  <span className="min-w-0 text-[var(--muted-foreground)]">
                    Week {event.startWeek}
                    {event.endWeek !== event.startWeek ? `–${event.endWeek}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Fatigue meter */}
        <div className="mb-4 rounded-xl border border-[var(--border)] bg-black/25 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-sm font-semibold text-white">Fatigue</span>
            <span
              className={
                severity === "danger"
                  ? "text-red-400 text-sm font-bold"
                  : severity === "warn"
                  ? "text-[#f4d799] text-sm font-bold"
                  : "text-[var(--primary)] text-sm font-bold"
              }
            >
              {Math.round(scout.fatigue)}%
            </span>
          </div>
          <Progress
            aria-label="Fatigue"
            value={scout.fatigue}
            max={100}
            indicatorClassName={
              severity === "danger"
                ? "bg-red-500"
                : severity === "warn"
                ? "bg-amber-500"
                : undefined
            }
          />
          {severity === "danger" && (
            <p className="mt-2 flex items-center gap-1 text-xs text-red-400">
              <AlertTriangle size={12} />
              High fatigue — accuracy will be significantly reduced. Consider resting.
            </p>
          )}
          {severity === "warn" && (
            <p className="mt-2 flex items-center gap-1 text-xs text-[#f4d799]">
              <AlertTriangle size={12} />
              Moderate fatigue — consider scheduling a rest day.
            </p>
          )}
        </div>

        {/* Slot usage */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-black/25 px-4 py-3">
          <span className="text-sm font-semibold text-[#dbe6dd]">
            Slots used: {slotsUsed} / {maxSlots}
          </span>
          <div className="flex w-36 min-w-0 max-w-full gap-[4px]" role="img" aria-label={`${slotsUsed} of ${maxSlots} days committed`}>
            {Array.from({ length: maxSlots }).map((_, i) => (
              <div
                key={i}
                className={`h-2 min-w-0 flex-1 rounded-full ${
                  i < slotsUsed
                    ? "bg-[var(--primary)] shadow-[0_0_8px_rgba(184,220,159,0.5)]"
                    : "bg-white/10"
                }`}
              />
            ))}
          </div>
        </div>

          </div>
        </details>
        </div>
      </div>
      {/* Empty-day warning dialog */}
      {showEmptyDayWarning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md">
          <div
            ref={emptyDayDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="empty-day-warning-title"
            aria-describedby="empty-day-warning-description"
            className="atelier-card-active mx-4 w-full max-w-sm p-6 shadow-2xl"
          >
            <div className="mb-3 flex items-center gap-2 text-amber-400">
              <AlertTriangle size={18} aria-hidden="true" />
              <h3 id="empty-day-warning-title" className="text-lg font-semibold">Unplanned Days</h3>
            </div>
            <p id="empty-day-warning-description" className="mb-5 text-sm text-zinc-300">
              You have{" "}
              <span className="font-semibold text-amber-400">
                {openDayCount}
              </span>{" "}
              unplanned day(s). Empty days recover a small amount of fatigue but
              scheduled activities earn XP and progress. Scheduled work will resolve and the football world will move forward. This cannot be undone. Advance anyway?
            </p>
            <div className="flex justify-end gap-3">
              <Button
                ref={emptyDayCancelRef}
                variant="outline"
                onClick={closeEmptyDayWarning}
              >
                Go Back
              </Button>
              <Button
                onClick={() => {
                  setShowEmptyDayWarning(false);
                  playSFX("calendar-slide");
                  confirmWeekAdvance();
                }}
              >
                Advance
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* Batch summary overlay */}
      {batchSummary && (
        <BatchSummary result={batchSummary} onDismiss={dismissBatchSummary} />
      )}
      {/* TargetPicker modal for click-to-place / drag-and-drop with targetPool activities */}
      {selectedActivity && selectedPendingDay != null && selectedActivity.targetPool && !placementYouthId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-sm mx-4">
            <TargetPicker
              inline
              targets={selectedActivity.targetPool}
              mode={modalPickerMode}
              onSelect={(targetId) => {
                if (selectedActivity.type === "writePlacementReport") {
                  setPlacementYouthId(targetId);
                  return;
                }
                handleSchedule(
                  { ...selectedActivity, targetId, targetPool: undefined },
                  selectedPendingDay,
                );
                setSelectedActivity(null);
                setSelectedPendingDay(null);
                setHoverDay(null);
              }}
              onClose={() => {
                setSelectedPendingDay(null);
                setPlacementYouthId(null);
              }}
            />
          </div>
        </div>
      )}
      {selectedActivity?.type === "writePlacementReport" &&
        selectedPendingDay != null &&
        placementYouthId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="placement-shortlist-heading"
              className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#2f3338] bg-[#0a0d10] p-4 shadow-2xl shadow-black/60 sm:p-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">Placement shortlist</p>
                  <h2 id="placement-shortlist-heading" className="mt-1 text-lg font-bold text-white">Choose the academy and shape the pitch</h2>
                  <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-300">
                    Compare pathway, competition coverage, mobility risk, squad room, and your access. The club receives the filed report; this choice decides how you open the conversation and what support you ask it to guarantee.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close placement shortlist"
                  onClick={() => {
                    setSelectedActivity(null);
                    setSelectedPendingDay(null);
                    setPlacementYouthId(null);
                  }}
                  className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-zinc-300">
                  Pitch posture
                  <select
                    value={placementPitchPosture}
                    onChange={(event) => setPlacementPitchPosture(event.target.value as PlacementPitchPosture)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-white"
                  >
                    <option value="evidenceLed">Lead with evidence and uncertainty</option>
                    <option value="pathwayLed">Lead with role and pathway fit</option>
                    <option value="relationshipLed">Use trust to secure the hearing</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-zinc-300">
                  Support condition
                  <select
                    value={placementSupportCondition}
                    onChange={(event) => setPlacementSupportCondition(event.target.value as PlacementSupportCondition)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-white"
                  >
                    <option value="none">No extra condition</option>
                    <option value="educationPlan">Protect the education plan</option>
                    <option value="playingPathway">Require a credible playing pathway</option>
                    <option value="familySupport">Require family and settlement support</option>
                  </select>
                </label>
                {placementSupportCondition !== "none" && <p className="text-sm text-quiet">
                  If the player signs, book a {placementSupportCondition === "playingPathway" ? "follow-up session" : "parent/coach meeting"} within six weeks.
                  The review takes one calendar slot. Keeping your word earns 1 reputation and 3 relationship with club contacts.
                  Missing it costs 2 reputation and 8 relationship.
                </p>}
              </div>

              <div className="mt-5 grid gap-3 lg:grid-cols-2">
                {placementClubShortlist.map((option) => (
                  <article key={option.club.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">{option.club.name}</h3>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {option.league?.name ?? "Competition"} · {option.coverageTier === "full" ? "Full match coverage" : option.coverageTier === "abstract" ? "Results and player records" : "Contact coverage only"}
                        </p>
                      </div>
                      <Badge variant={option.mobility?.status === "blocked" ? "destructive" : option.mobility?.status === "conditional" ? "warning" : "outline"} className="text-xs">
                        {option.mobility ? `${option.mobility.riskBand} mobility risk` : "Route unclear"}
                      </Badge>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                        <dt className="text-zinc-500">Development pathway</dt>
                        <dd className="mt-1 font-medium text-zinc-100">{option.developmentEnvironment.headline}</dd>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                        <dt className="text-zinc-500">Squad room</dt>
                        <dd className="mt-1 font-medium text-zinc-100">{Math.max(0, 40 - option.squadCount)} places before capacity</dd>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                        <dt className="text-zinc-500">Academy</dt>
                        <dd className="mt-1 font-medium text-zinc-100">{option.club.youthAcademyRating}/20</dd>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                        <dt className="text-zinc-500">Your access</dt>
                        <dd className="mt-1 font-medium text-zinc-100">{option.relationship > 0 ? `Relationship ${option.relationship}/100` : "No established club contact"}</dd>
                      </div>
                    </dl>
                    {option.mobility?.visibleReasons[0] && (
                      <p className="mt-3 text-xs leading-5 text-zinc-400">{option.mobility.visibleReasons[0]}</p>
                    )}
                    <Button
                      className="mt-4 min-h-11 w-full"
                      disabled={option.mobility?.status === "blocked"}
                      onClick={() => {
                        const confirmed = handleSchedule(
                          {
                            ...selectedActivity,
                            targetId: placementYouthId,
                            destinationClubId: option.club.id,
                            placementSourceReportId: pitchOptions?.reportByClubId[option.club.id]?.id,
                            placementPitchPosture,
                            placementSupportCondition,
                            targetPool: undefined,
                          },
                          selectedPendingDay,
                        );
                        if (!confirmed) return;
                        setSelectedActivity(null);
                        setSelectedPendingDay(null);
                        setPlacementYouthId(null);
                        setHoverDay(null);
                      }}
                    >
                      {option.mobility?.status === "blocked" ? "Resolve route first" : `Pitch ${option.club.name}`}
                    </Button>
                  </article>
                ))}
              </div>
              {placementClubShortlist.length === 0 && (
                <p className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
                  No academy currently offers a credible route for this player. Build access, gather route information, or wait for a better brief.
                </p>
              )}
            </div>
          </div>
        )}
      <WeekAdvanceConfirmDialog
        open={weekAdvancePending}
        onConfirm={confirmWeekAdvance}
        onCancel={cancelWeekAdvance}
      />
    </GameLayout>
  );
}
