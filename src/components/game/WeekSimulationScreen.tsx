"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { useSettingsStore } from "@/stores/settingsStore";

import { GameLayout } from "./GameLayout";
import { CastPortrait } from "./CastPortrait";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScreenBackground } from "@/components/ui/screen-background";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import type { DayResult, GameState, ScoutSkill } from "@/engine/core/types";
import { ACTIVITY_MODE_MAP, INTERACTIVE_ACTIVITIES } from "@/engine/observation/types";
import { groundActivityLabel } from "@/engine/world/observationBooking";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { useAudio } from "@/lib/audio/useAudio";
import { DELEGATION_POLICIES } from "@/engine/core/weeklyStrategy";
import { ContinueDecisionButton, WeekDecisionPrompt } from "./calendar/WeekDecisionControls";
import { buildInteractivePlayerPool, resolveSessionTargetId, type SessionPlayerPoolEntry } from "@/engine/observation/interactivePlayerPool";
export { buildInteractivePlayerPool, resolveSessionTargetId } from "@/engine/observation/interactivePlayerPool";
import { nextWeekDecision } from "@/engine/core/weekDecisions";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const EMPTY_DAY_RESULTS: DayResult[] = [];

const ACTIVITY_LABELS: Record<string, string> = {
  attendMatch:            "Match Attendance",
  watchVideo:             "Video Analysis",
  writeReport:            "Report Writing",
  networkMeeting:         "Network Meeting",
  trainingVisit:          "Training Visit",
  placementCheck:         "Family check-in",
  study:                  "Study Session",
  rest:                   "Rest Day",
  academyVisit:           "Academy Visit",
  youthTournament:        "Youth Tournament",
  schoolMatch:            "School Match",
  grassrootsTournament:   "Grassroots Tournament",
  streetFootball:         "Street Football",
  academyTrialDay:        "Academy Trial Day",
  youthFestival:          "Youth Festival",
  followUpSession:        "Follow-Up Session",
  parentCoachMeeting:     "Parent/Coach Meeting",
  writePlacementReport:   "Placement Report",
  reserveMatch:           "Reserve Match",
  scoutingMission:        "Scouting Mission",
  oppositionAnalysis:     "Opposition Analysis",
  agentShowcase:          "Agent Showcase",
  trialMatch:             "Trial Match",
  contractNegotiation:    "Contract Negotiation",
  databaseQuery:          "Database Query",
  deepVideoAnalysis:      "Deep Video Analysis",
  statsBriefing:          "Stats Briefing",
  dataConference:         "Data Conference",
  algorithmCalibration:   "Algorithm Calibration",
  marketInefficiency:     "Market Inefficiency Scan",
  analyticsTeamMeeting:   "Analytics Team Meeting",
  travel:                 "Travel",
  internationalTravel:    "International Travel",
  agencyShowcase:         "Agency Showcase",
  freeAgentOutreach:      "Free Agent Outreach",
  loanMonitoring:         "Loan Monitoring",
  loanRecommendation:     "Loan Recommendation",
  reviewNPCReport:        "NPC Report Review",
  managerMeeting:         "Manager Meeting",
  boardPresentation:      "Board Presentation",
  assignTerritory:        "Territory Assignment",
};

// ---------------------------------------------------------------------------
// Activity → background image mapping
// ---------------------------------------------------------------------------

const FREE_DAY_BG = "/images/backgrounds/activities/free-day.png";

const ACTIVITY_BACKGROUNDS: Record<string, string> = {
  // Matches → stadium atmosphere
  attendMatch:            "/images/backgrounds/match-atmosphere.png",
  reserveMatch:           "/images/backgrounds/match-atmosphere.png",
  trialMatch:             "/images/backgrounds/match-atmosphere.png",
  // Youth scouting venues
  schoolMatch:            "/images/backgrounds/activities/school-match.png",
  grassrootsTournament:   "/images/backgrounds/activities/grassroots.png",
  streetFootball:         "/images/backgrounds/activities/street-football.png",
  youthFestival:          "/images/backgrounds/activities/youth-festival.png",
  youthTournament:        "/images/backgrounds/activities/youth-festival.png",
  // Academy
  academyVisit:           "/images/backgrounds/activities/academy.png",
  academyTrialDay:        "/images/backgrounds/activities/academy.png",
  followUpSession:        "/images/backgrounds/activities/academy.png",
  // Training
  trainingVisit:          "/images/backgrounds/activities/training.png",
  scoutingMission:        "/images/backgrounds/activities/training.png",
  // Video analysis
  watchVideo:             "/images/backgrounds/activities/video-room.png",
  deepVideoAnalysis:      "/images/backgrounds/activities/video-room.png",
  oppositionAnalysis:     "/images/backgrounds/activities/video-room.png",
  // Meetings
  networkMeeting:         "/images/backgrounds/activities/meeting.png",
  parentCoachMeeting:     "/images/backgrounds/activities/meeting.png",
  agentShowcase:          "/images/backgrounds/activities/meeting.png",
  contractNegotiation:    "/images/backgrounds/activities/meeting.png",
  // Data & analytics
  databaseQuery:          "/images/backgrounds/activities/data-room.png",
  statsBriefing:          "/images/backgrounds/activities/data-room.png",
  algorithmCalibration:   "/images/backgrounds/activities/data-room.png",
  marketInefficiency:     "/images/backgrounds/activities/data-room.png",
  analyticsTeamMeeting:   "/images/backgrounds/activities/data-room.png",
  // Conferences
  dataConference:         "/images/backgrounds/activities/conference.png",
  boardPresentation:      "/images/backgrounds/activities/conference.png",
  // Agency & management activities
  agencyShowcase:         "/images/backgrounds/activities/youth-festival.png",
  freeAgentOutreach:      "/images/backgrounds/activities/training.png",
  loanMonitoring:         "/images/backgrounds/activities/data-room.png",
  loanRecommendation:     "/images/backgrounds/activities/meeting.png",
  reviewNPCReport:        "/images/backgrounds/activities/rest.png",
  managerMeeting:         "/images/backgrounds/activities/meeting.png",
  assignTerritory:        "/images/backgrounds/activities/data-room.png",
  // Reports & study → existing desk
  writeReport:            "/images/backgrounds/reports-desk.png",
  writePlacementReport:   "/images/backgrounds/reports-desk.png",
  study:                  "/images/backgrounds/reports-desk.png",
  // Travel → existing international
  travel:                 "/images/backgrounds/international.png",
  internationalTravel:    "/images/backgrounds/international.png",
  // Rest
  rest:                   "/images/backgrounds/activities/rest.png",
};

const SKILL_SHORT_LABELS: Record<ScoutSkill, string> = {
  technicalEye:           "Tech Eye",
  physicalAssessment:     "Physical",
  psychologicalRead:      "Psych Read",
  tacticalUnderstanding:  "Tactical",
  dataLiteracy:           "Data Lit",
  playerJudgment:         "Judgment",
  potentialAssessment:    "Potential",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getActivityLabel(activityType: string | undefined): string {
  if (!activityType) return "Free Day";
  return ACTIVITY_LABELS[activityType] ?? activityType;
}

function formatFatigueChange(change: number): { text: string; className: string } {
  if (change === 0) return { text: "No fatigue change", className: "text-zinc-400" };
  if (change < 0) {
    return { text: `${change} fatigue (recovered)`, className: "text-emerald-400" };
  }
  if (change <= 5) {
    return { text: `+${change} fatigue`, className: "text-zinc-400" };
  }
  if (change <= 8) {
    return { text: `+${change} fatigue`, className: "text-amber-400" };
  }
  return { text: `+${change} fatigue`, className: "text-red-400" };
}

/** A completed personal watch supplants the delegated preview in the daily recap as well as at settlement. */
export function completedFieldDay(day: DayResult, state: GameState): DayResult {
  if (!day.activity) return day;
  const key = getInteractiveActivityCompletionKey(day.activity, day.dayIndex);
  if (!state.completedInteractiveSessions?.includes(key)) return day;
  const receipt = Object.values(state.reflectionJournal ?? {}).find(entry =>
    entry.activityInstanceId === key && entry.week === state.currentWeek && entry.season === state.currentSeason);
  if (!day.activity.identifiableYouthIds && !receipt) return day;
  const observations = Object.values(state.observations).filter(o => o.activityInstanceId === key && o.sourceSessionId
    && o.week === state.currentWeek && o.season === state.currentSeason).flatMap(observation => {
    const player = resolvePlayerEntity(state, observation.playerId)?.player;
    return player ? [{ playerId: player.id, playerName: player.firstName + " " + player.lastName,
      position: player.position, age: player.age, topAttributes: observation.notes.at(-1) ?? "Saved in your notebook." }] : [];
  });
  const loggedMarkCount = receipt?.eyeTestMarks?.length ?? 0;
  const fieldSheetSummary = day.activity.identifiableYouthIds && (observations.length
    ? "Your field sheet and personal observations are in the prospect ledger."
    : loggedMarkCount > 0
      ? `Your field sheet and ${loggedMarkCount} touchline ${loggedMarkCount === 1 ? "note" : "notes"} are saved in the prospect ledger.`
      : "Your field sheet is in the prospect ledger. You left the visit without logging a personal call.");
  return { ...day, observations, playersDiscovered: 0, narrative:
    [fieldSheetSummary, receipt?.summary].filter(Boolean).join(" ") || day.narrative };
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface TimelineDayProps {
  dayName: string;
  activityLabel: string;
  status: "past" | "current" | "future";
  dayIndex: number;
}

function TimelineDay({ dayName, activityLabel, status, dayIndex }: TimelineDayProps) {
  const shortDay = dayName.slice(0, 3);

  const containerClass =
    status === "current"
      ? "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-[var(--accent)]/60 bg-white/5 px-1 py-2  lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2.5"
      : status === "past"
        ? "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-1 py-2 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2.5"
        : "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-1 py-2 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2.5";

  const dayLabelClass =
    status === "current"
      ? "text-[11px] font-bold text-[var(--accent)] lg:w-8 lg:shrink-0 lg:text-xs"
      : status === "past"
        ? "text-[11px] font-semibold text-zinc-300 lg:w-8 lg:shrink-0 lg:text-xs"
        : "text-[11px] font-semibold text-zinc-400 lg:w-8 lg:shrink-0 lg:text-xs";

  const activityClass =
    status === "current"
      ? "hidden min-w-0 truncate text-xs font-medium text-white lg:block"
      : status === "past"
        ? "hidden min-w-0 truncate text-xs text-zinc-300 lg:block"
        : "hidden min-w-0 truncate text-xs text-zinc-400 lg:block";

  return (
    <li
      className={containerClass}
      aria-current={status === "current" ? "step" : undefined}
      aria-label={`${dayName}: ${activityLabel}. ${status === "past" ? "Completed" : status === "current" ? "Current day" : "Upcoming"}`}
    >
      {/* Day label */}
      <span className={dayLabelClass} aria-label={dayName}>
        {shortDay}
      </span>

      {/* Status indicator */}
      <span
        className="shrink-0 w-4 h-4 flex items-center justify-center"
        aria-hidden="true"
      >
        {status === "past" && (
          <span className="w-3 h-3 rounded-full bg-emerald-500 flex items-center justify-center">
            <svg
              width="8"
              height="8"
              viewBox="0 0 8 8"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M1.5 4L3 5.5L6.5 2"
                stroke="black"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        )}
        {status === "current" && (
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
        )}
        {status === "future" && (
          <span className="h-2.5 w-2.5 rounded-full border border-zinc-500 bg-zinc-800" />
        )}
      </span>

      {/* Activity label */}
      <span className={activityClass} title={activityLabel}>
        {activityLabel}
      </span>

      {/* Visually hidden index for screen readers */}
      <span className="sr-only">Day {dayIndex + 1} of 7</span>
    </li>
  );
}

interface DayCardProps {
  dayResult: DayResult;
  fieldSheet?: SessionPlayerPoolEntry[];
  /** All day results for the week — used to gather observations from earlier days of the same event. */
  allDayResults: DayResult[];
  currentDay: number;
  cashBalance?: number;
  onChooseInteraction?: (choiceId: string, focusedPlayerIds?: string[]) => void;
  onResolveTouchlineEncounter?: (optionId: string) => void;
  canLaunchInteractiveSession?: boolean;
  interactiveSessionCompleted?: boolean;
  onLaunchInteractiveSession?: () => void;
}

/** Before the approach is committed, candidates are a public attendance list.
 * The day's precomputed attribute readings are outcomes, not selection hints.
 */
export function FocusCandidateButton({ candidate, active, onSelect }: {
  candidate: DayResult["observations"][number];
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" aria-pressed={active} onClick={onSelect}
      className={`min-h-11 w-full rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 ${
        active ? "border-amber-400/60 bg-amber-400/10"
          : "border-zinc-700 bg-zinc-900 hover:border-zinc-500"
      }`}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="min-w-0 break-words text-xs font-medium text-white">{candidate.playerName}</span>
        {(candidate.age || candidate.position) && (
          <span className="text-[10px] text-zinc-300">
            {candidate.position}{candidate.age ? `, ${candidate.age}` : ""}
          </span>
        )}
      </span>
    </button>
  );
}

export function DayCard({
  dayResult,
  fieldSheet,
  allDayResults,
  currentDay,
  cashBalance,
  onChooseInteraction,
  onResolveTouchlineEncounter,
  canLaunchInteractiveSession,
  interactiveSessionCompleted,
  onLaunchInteractiveSession,
}: DayCardProps) {
  const activityLabel = dayResult.activity
    ? dayResult.activity.observationGround ? groundActivityLabel(dayResult.activity.type, dayResult.activity.observationGround.setting) : getActivityLabel(dayResult.activity.type)
    : "Free Day";

  const xpEntries = Object.entries(dayResult.xpGained) as [ScoutSkill, number][];
  const fatigue = formatFatigueChange(dayResult.fatigueChange);
  const [isSelectingFocus, setIsSelectingFocus] = useState(false);
  const [pendingFocusIds, setPendingFocusIds] = useState<string[]>([]);

  const availableFocusCandidates = useMemo(() => {
    // Collect observations from all days of the SAME event (same instanceId).
    // A 3-day tournament lets you focus on anyone seen at that tournament so far.
    const byId = new Map<string, DayResult["observations"][number]>();
    const instanceId = dayResult.activity?.instanceId;
    const present = dayResult.activity?.groundRoster;
    for (const player of fieldSheet ?? []) {
      byId.set(player.playerId, { playerId: player.playerId, playerName: player.name,
        position: player.position, topAttributes: "" });
    }

    for (let i = 0; i <= currentDay; i++) {
      const day = allDayResults[i];
      if (!day) continue;
      // Same event: matching instanceId, or same activity type on adjacent days if no instanceId
      const sameEvent = instanceId
        ? day.activity?.instanceId === instanceId
        : day.activity?.type === dayResult.activity?.type && day.activity?.type != null;
      if (!sameEvent) continue;
      for (const obs of day.observations) {
        if ((!present || present.includes(obs.playerId)) && !byId.has(obs.playerId)) byId.set(obs.playerId, obs);
      }
    }
    return [...byId.values()];
  }, [dayResult, allDayResults, currentDay, fieldSheet]);

  const maxFocusPlayers = dayResult.interaction?.maxFocusPlayers ?? 3;
  const selectedInteraction = dayResult.interaction?.options.find(
    (option) => option.id === dayResult.interaction?.selectedOptionId,
  );
  const delegatedPolicy = DELEGATION_POLICIES.find(
    (policy) => policy.id === dayResult.interaction?.delegationPolicyId,
  );
  const hasRecordedOutcome =
    dayResult.playersDiscovered > 0
    || dayResult.observations.length > 0
    || dayResult.reportsWritten.length > 0
    || dayResult.profilesGenerated > 0
    || dayResult.anomaliesFound > 0
    || xpEntries.length > 0
    || dayResult.inboxMessages.length > 0
    || dayResult.fatigueChange !== 0;
  const touchlineResolved = !dayResult.touchlineEncounter
    || Boolean(dayResult.touchlineEncounter.selectedOptionId);
  const isConsequenceResolved = touchlineResolved && (!dayResult.interaction
    || Boolean(dayResult.interaction.selectedOptionId)
    || Boolean(interactiveSessionCompleted));
  // The week preview already contains seeded outcome rolls. Narrative must
  // follow the same reveal boundary as the outcome counters below.
  const narrativeParts = isConsequenceResolved
    ? dayResult.narrative.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
    : [!touchlineResolved
        ? "A touchline moment has interrupted the day. Make your call below."
        : "Choose an approach or complete a live session to reveal this day’s result."];

  const toggleFocusCandidate = (playerId: string) => {
    setPendingFocusIds((prev) => {
      if (prev.includes(playerId)) return prev.filter((id) => id !== playerId);
      if (prev.length >= maxFocusPlayers) return prev;
      return [...prev, playerId];
    });
  };

  return (
    <Card className="min-w-0 overflow-hidden border-[var(--border)] bg-[var(--surface)]">
      <CardHeader className="border-b border-[var(--border)] pb-4" data-testid="week-journey-beat-1">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">{dayResult.dayName}</p>
            <CardTitle className="mt-1 font-editorial text-2xl text-white">{activityLabel}</CardTitle>
            {dayResult.activity?.observationGround && (
              <p className="mt-1 text-sm text-zinc-300">{dayResult.activity.observationGround.groundName} · {dayResult.activity.observationGround.pitchName}</p>
            )}
            {!dayResult.activity && <p className="mt-1 text-xs text-zinc-400">Protected recovery time</p>}
          </div>
          {dayResult.activity && (
            <Badge variant="outline" className="shrink-0 border-white/15 bg-black/20 text-xs text-zinc-200">
              {dayResult.activity.slots} slot{dayResult.activity.slots !== 1 ? "s" : ""}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5">
        <div className="space-y-5" aria-label={`${dayResult.dayName} scouting journey`}>
          <section data-testid="week-journey-beat-2" aria-label="Today’s story and decision">
            <div className="space-y-4">
              <div className="space-y-2">
                {narrativeParts.length > 0 ? (
                  narrativeParts.map((part, index) => (
                    <p
                      key={`${part.slice(0, 24)}-${index}`}
                      className={index === narrativeParts.length - 1 && selectedInteraction
                        ? "rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-sm leading-relaxed text-amber-100"
                        : "text-sm leading-relaxed text-zinc-300"}
                    >
                      {part}
                    </p>
                  ))
                ) : (
                  <p className="text-sm italic text-zinc-400">No activity was scheduled for this day.</p>
                )}
              </div>

              {dayResult.touchlineEncounter && (
                <section
                  aria-labelledby={`touchline-${dayResult.dayIndex}`}
                  data-testid="touchline-encounter-card"
                  className="rounded-lg border border-amber-400/40 bg-amber-950/20 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="outline" className="border-amber-400/40 bg-amber-400/10 text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                      Touchline Encounter
                    </Badge>
                    {dayResult.touchlineEncounter.relatedPlayerName && (
                      <span className="text-xs text-zinc-300">
                        Subject: <strong className="font-medium text-white">{dayResult.touchlineEncounter.relatedPlayerName}</strong>
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-start gap-3">
                    {(dayResult.touchlineEncounter.relatedRivalId || dayResult.touchlineEncounter.relatedContactId) && (
                      <CastPortrait
                        entityId={dayResult.touchlineEncounter.relatedRivalId ?? dayResult.touchlineEncounter.relatedContactId!}
                        name={dayResult.touchlineEncounter.relatedRivalName ?? dayResult.touchlineEncounter.relatedContactName ?? "Football Staff"}
                        role={dayResult.touchlineEncounter.relatedRivalId ? "rival" : "contact"}
                        size={44}
                      />
                    )}
                    <div className="min-w-0">
                      <h4 id={`touchline-${dayResult.dayIndex}`} className="font-editorial text-xl text-white">
                        {dayResult.touchlineEncounter.headline}
                      </h4>
                      <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">
                        {dayResult.touchlineEncounter.scene}
                      </p>
                      <p className="mt-1.5 text-xs text-amber-200/90">
                        {dayResult.touchlineEncounter.stakes}
                      </p>
                    </div>
                  </div>

                  {dayResult.touchlineEncounter.selectedOptionId ? (
                    <div className="mt-3 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2.5" role="status">
                      <p className="text-xs font-semibold text-emerald-200">Touchline call recorded</p>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-200">
                        {dayResult.touchlineEncounter.outcomeSummary}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {dayResult.touchlineEncounter.options.map((opt) => {
                        const cannotAfford = Boolean(opt.cost && cashBalance !== undefined && cashBalance < opt.cost);
                        return (
                          <Button
                            key={opt.id}
                            type="button"
                            variant="outline"
                            disabled={cannotAfford}
                            onClick={() => onResolveTouchlineEncounter?.(opt.id)}
                            className="h-auto min-h-12 w-full scroll-mb-40 justify-start whitespace-normal border-amber-400/30 bg-zinc-950/75 px-3 py-2.5 text-left hover:border-amber-300 hover:bg-amber-400/10 disabled:opacity-50 sm:scroll-mb-24 lg:scroll-mb-0"
                          >
                            <span className="block w-full min-w-0">
                              <span className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-white">{opt.label}</span>
                                {cannotAfford && (
                                  <span className="text-[11px] font-medium text-red-300">Insufficient funds</span>
                                )}
                              </span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-zinc-300">{opt.description}</span>
                              {opt.knownTradeoffs.length > 0 && (
                                <span className="mt-1.5 flex flex-wrap gap-1.5">
                                  {opt.knownTradeoffs.map((t) => (
                                    <span
                                      key={t}
                                      className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-200"
                                    >
                                      {t}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {dayResult.interaction && (
                <section aria-labelledby={`decision-${dayResult.dayIndex}`}>
                  <h4 id={`decision-${dayResult.dayIndex}`} className="font-editorial text-xl text-white">
                    Your call
                  </h4>
                  <p className="mb-3 mt-1 text-sm text-zinc-300">{dayResult.interaction.prompt}</p>
                  {dayResult.interaction.selectedOptionId ? (
                    <div className="rounded-lg border border-emerald-400/25 bg-emerald-400/[0.07] px-3 py-2.5" role="status">
                      <p className="text-xs font-semibold text-emerald-200">
                        Approach locked: {selectedInteraction?.label ?? dayResult.interaction.selectedOptionId}
                      </p>
                      {dayResult.interaction.resolutionMode === "delegated" && (
                        <p className="mt-1 text-xs font-medium text-amber-200">
                          Delegated by standing order: {delegatedPolicy?.label ?? "Desk instructions"}
                        </p>
                      )}
                      {selectedInteraction?.description && (
                        <p className="mt-1 text-xs leading-relaxed text-zinc-300">{selectedInteraction.description}</p>
                      )}
                      {dayResult.interaction.selectedOptionId === "focus" && (
                        <p className="mt-1 text-xs text-zinc-300">
                          Focus targets: {Math.max(
                            dayResult.interaction.focusedPlayerIds?.length ?? 0,
                            dayResult.interaction.focusedPlayerId ? 1 : 0,
                          )}
                        </p>
                      )}
                    </div>
                  ) : isSelectingFocus ? (
                    <div className="space-y-3 rounded-lg border border-amber-400/25 bg-zinc-950/75 p-3">
                      <p className="text-xs leading-relaxed text-zinc-300">
                        Pick 1-{maxFocusPlayers} players. Fewer targets means deeper scouting reads.
                      </p>
                      {availableFocusCandidates.length > 0 ? (
                        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                          {availableFocusCandidates.map((candidate) => {
                            const active = pendingFocusIds.includes(candidate.playerId);
                            return (
                              <FocusCandidateButton
                                key={candidate.playerId}
                                candidate={candidate}
                                active={active}
                                onSelect={() => toggleFocusCandidate(candidate.playerId)}
                              />
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-zinc-300">
                          No clear candidate yet. Confirm focus to lock onto your best available lead.
                        </p>
                      )}
                      <div className="grid grid-cols-1 gap-2 sm:flex">
                        <Button
                          size="sm"
                          className="min-h-11 scroll-mb-40 sm:scroll-mb-24 lg:scroll-mb-0"
                          onClick={() => onChooseInteraction?.("focus", pendingFocusIds)}
                          disabled={availableFocusCandidates.length > 0 && pendingFocusIds.length === 0}
                        >
                          Confirm Focus
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11 scroll-mb-40 sm:scroll-mb-24 lg:scroll-mb-0"
                          onClick={() => {
                            setIsSelectingFocus(false);
                            setPendingFocusIds([]);
                          }}
                        >
                          Back
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
                        {dayResult.interaction.options.map((option) => (
                          <Button
                            key={option.id}
                            variant="outline"
                            size="sm"
                            className="h-auto min-h-12 min-w-0 scroll-mb-40 justify-start whitespace-normal border-zinc-700 bg-zinc-950/45 px-3 py-2.5 text-left hover:border-amber-400/40 hover:bg-amber-400/[0.06] sm:scroll-mb-24 lg:scroll-mb-0"
                            onClick={() => {
                              if (option.id === "focus") {
                                if (availableFocusCandidates.length > 0) {
                                  setIsSelectingFocus(true);
                                  setPendingFocusIds((prev) =>
                                    prev.length > 0 ? prev : [availableFocusCandidates[0].playerId],
                                  );
                                  return;
                                }
                                onChooseInteraction?.("focus");
                                return;
                              }
                              onChooseInteraction?.(option.id);
                            }}
                          >
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-white">{option.label}</span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-zinc-300">{option.description}</span>
                            </span>
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-amber-200" role="status">
                        Choose today’s approach to continue one day at a time or skip to results.
                      </p>
                    </div>
                  )}
                </section>
              )}

              {(canLaunchInteractiveSession || interactiveSessionCompleted) && (
                <section className="border-l-2 border-[var(--accent)]/50 bg-white/[0.03] p-4" aria-label="Live observation session">
                  <h4 className="text-sm font-semibold text-zinc-200">Live observation</h4>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    {fieldSheet ? "Watch someone yourself or continue your scheduled coverage. Identified players stay in your prospect ledger."
                      : "Step into the session to record your own observations."}
                  </p>
                  {fieldSheet && fieldSheet.length > 0 && <details className="mt-2 text-sm text-zinc-200">
                    <summary className="min-h-11 cursor-pointer py-3">Field sheet · {fieldSheet.length} identified</summary>
                    <ul className="grid gap-1 pb-2 sm:grid-cols-2">{fieldSheet.map(player =>
                      <li key={player.playerId}>{player.name} · {player.position}</li>)}</ul>
                  </details>}
                  {interactiveSessionCompleted ? (
                    <Badge variant="outline" className="mt-2 border-emerald-500/30 text-emerald-300">
                      Session completed
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      className="mt-3 min-h-11 scroll-mb-40 sm:scroll-mb-24 lg:scroll-mb-0"
                      onClick={onLaunchInteractiveSession}
                      disabled={!canLaunchInteractiveSession}
                    >
                      Launch Live Session
                    </Button>
                  )}
                </section>
              )}
            </div>
          </section>

          <section className="border-t border-[var(--border)] pt-4" data-testid="week-journey-beat-3" aria-label="Day outcome">
            <h3 className="mb-3 font-editorial text-xl text-white">{isConsequenceResolved ? "Today’s result" : "Decision pending"}</h3>
            {isConsequenceResolved ? (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-x-5 gap-y-3 border-b border-[var(--border)] pb-4" role="group" aria-label="Day outcome summary">
                  {dayResult.playersDiscovered > 0 && (
                    <div className="min-w-20">
                      <p className="text-lg font-bold text-emerald-300">{dayResult.playersDiscovered}</p>
                      <p className="text-[11px] text-zinc-300">Discovered</p>
                    </div>
                  )}
                  {dayResult.observations.length > 0 && (
                    <div className="min-w-20">
                      <p className="text-lg font-bold text-zinc-200">{dayResult.observations.length}</p>
                      <p className="text-[11px] text-zinc-300">Observations</p>
                    </div>
                  )}
                  {dayResult.reportsWritten.length > 0 && (
                    <div className="min-w-20">
                      <p className="text-lg font-bold text-zinc-200">{dayResult.reportsWritten.length}</p>
                      <p className="text-[11px] text-zinc-300">Reports</p>
                    </div>
                  )}
                  {dayResult.profilesGenerated > 0 && (
                    <div className="min-w-20">
                      <p className="text-lg font-bold text-zinc-200">{dayResult.profilesGenerated}</p>
                      <p className="text-[11px] text-zinc-300">Profiles</p>
                    </div>
                  )}
                  {dayResult.anomaliesFound > 0 && (
                    <div className="min-w-20">
                      <p className="text-lg font-bold text-zinc-200">{dayResult.anomaliesFound}</p>
                      <p className="text-[11px] text-zinc-300">Anomalies</p>
                    </div>
                  )}
                  <div className="min-w-20">
                    <p className={`text-sm font-semibold ${fatigue.className}`}>{fatigue.text}</p>
                    <p className="text-[11px] text-zinc-300">Fatigue</p>
                  </div>
                </div>

                {!hasRecordedOutcome && (
                  <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-zinc-300">
                    Nothing shifted immediately. That protected time still keeps you fresh for later commitments.
                  </p>
                )}

              {xpEntries.length > 0 && (
                <section aria-label="Skill XP gained">
                  <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-300">Skill growth</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {xpEntries.map(([skill, xp]) => (
                      <span key={skill} className="inline-flex items-center rounded-md border border-blue-400/20 bg-blue-400/[0.08] px-2 py-1 text-xs font-medium text-blue-300">
                        {SKILL_SHORT_LABELS[skill] ?? skill} +{xp}
                      </span>
                    ))}
                  </div>
                </section>
              )}

              {dayResult.inboxMessages.length > 0 && (
                <section aria-label="Messages received">
                  <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-300">New messages</h4>
                  <div className="space-y-2">
                    {dayResult.inboxMessages.map((msg) => (
                      <div key={msg.id} className="min-w-0 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2.5">
                        <p className="break-words text-xs font-medium text-white">{msg.title}</p>
                        <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-zinc-300">{msg.body}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {dayResult.observations.length > 0 && (
                <section aria-label="Players observed">
                  <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-300">Evidence gathered</h4>
                  <div className="space-y-2">
                    {dayResult.observations.map((obs) => (
                      <div key={obs.playerId} className="grid min-w-0 gap-1 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2.5 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] sm:items-center sm:gap-3">
                        <span className="min-w-0 break-words text-xs font-medium text-white">{obs.playerName}</span>
                        <span className="min-w-0 break-words text-xs text-zinc-300 sm:text-right">{obs.topAttributes}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              </div>
            ) : (
              <div
                className="rounded-lg border border-dashed border-amber-400/35 bg-amber-400/[0.05] px-4 py-4"
                data-testid="unresolved-day-consequence"
              >
                <p className="text-sm font-medium text-amber-100">
                  This day&apos;s consequences are still unresolved.
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                  {canLaunchInteractiveSession
                    ? "Choose your approach or complete the live observation before the evidence, fatigue, and skill growth are revealed."
                    : "Choose your approach before the evidence, fatigue, and skill growth are revealed."}
                </p>
              </div>
            )}
          </section>
        </div>
      </CardContent>
    </Card>
  );
}

function FreeDayCard({ dayName }: { dayName: string }) {
  return (
    <Card className="h-full bg-zinc-900 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-xl">{dayName}</CardTitle>
        <p className="mt-0.5 text-sm text-zinc-400">Free Day</p>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-zinc-400">No activity scheduled for this day.</p>
        <p className="mt-2 text-xs text-zinc-400">
          Use free days to recover fatigue naturally.
        </p>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

export function WeekSimulationScreen() {
  const reducedMotionSetting = useSettingsStore((s) => s.reducedMotion);
  return <MotionConfig reducedMotion={reducedMotionSetting ? "always" : "user"}>
    <WeekSimulation reducedMotionSetting={reducedMotionSetting} />
  </MotionConfig>;
}

function WeekSimulation({ reducedMotionSetting }: { reducedMotionSetting: boolean }) {
  const weekSimulation = useGameStore((s) => s.weekSimulation);
  const gameState = useGameStore((s) => s.gameState);
  const advanceDay = useGameStore((s) => s.advanceDay);
  const chooseSimulationInteraction = useGameStore((s) => s.chooseSimulationInteraction);
  const resolveTouchlineEncounter = useGameStore((s) => s.resolveTouchlineEncounter);
  const fastForwardWeek = useGameStore((s) => s.fastForwardWeek);
  const isAdvancingWeek = useGameStore((s) => s.isAdvancingWeek);
  const weeklyTransactionError = useGameStore((s) => s.weeklyTransactionError);
  const startObservationSession = useGameStore((s) => s.startObservationSession);
  const setScreen = useGameStore((s) => s.setScreen);
  const { playSFX } = useAudio();
  const systemReducedMotion = useReducedMotion();
  const autoPlayWeekSimulation = useSettingsStore((s) => s.autoPlayWeekSimulation);
  const autoRunRoutineDays = useSettingsStore((s) => s.autoRunRoutineDays);
  const setSetting = useSettingsStore((s) => s.setSetting);
  const shouldReduceMotion = Boolean(systemReducedMotion) || reducedMotionSetting;

  // All hooks must be called before any early return
  const currentDay = weekSimulation?.currentDay ?? 0;
  const dayResults = weekSimulation?.dayResults ?? EMPTY_DAY_RESULTS;

  const currentDayResult = useMemo(() => {
    const day = dayResults[currentDay];
    return day && gameState ? completedFieldDay(day, gameState) : day;
  }, [dayResults, currentDay, gameState]);
  const isLastDay = currentDay >= dayResults.length - 1;
  const isComplete = currentDay >= 7;
  const activeDecision = gameState ? nextWeekDecision(gameState, currentDay, currentDayResult) : undefined;
  const pausedDecision = Boolean(
    activeDecision
    && activeDecision.kind !== "touchline"
    && gameState?.schedule.decisionProgress?.pauseId === activeDecision.id,
  );
  const interactivePlayerPool = useMemo(
    () => buildInteractivePlayerPool(currentDayResult, gameState),
    [currentDayResult, gameState],
  );
  const interactiveActivitySupported = !!currentDayResult?.activity
    && currentDayResult.activity.type !== "attendMatch"
    && INTERACTIVE_ACTIVITIES.has(currentDayResult.activity.type);
  const currentActivityInstanceKey = currentDayResult?.activity
    ? getInteractiveActivityCompletionKey(currentDayResult.activity, currentDayResult.dayIndex)
    : undefined;
  const completedInteractiveSet = useMemo(
    () => new Set(gameState?.completedInteractiveSessions ?? []),
    [gameState?.completedInteractiveSessions],
  );
  const interactiveSessionCompleted = !!currentActivityInstanceKey
    && completedInteractiveSet.has(currentActivityInstanceKey);
  const activityMode = currentDayResult?.activity?.eyeTestFollowUp || currentDayResult?.activity?.fieldVisitReturn || currentDayResult?.activity?.commissionVisitId
    || currentDayResult?.activity?.mandateVisit || currentDayResult?.activity?.staffReferralWatch ? "fullObservation"
    : currentDayResult?.activity && ACTIVITY_MODE_MAP[currentDayResult.activity.type];
  const canLaunchInteractiveSession = interactiveActivitySupported
    && (interactivePlayerPool.length > 0 || Boolean(activityMode && activityMode !== "fullObservation"))
    && !interactiveSessionCompleted;
  const touchlinePending = Boolean(
    currentDayResult?.touchlineEncounter
    && !currentDayResult.touchlineEncounter.selectedOptionId,
  );
  // If the interactive session is already completed, the decision is optional
  const interactionPending = touchlinePending || (!!currentDayResult?.interaction
    && !currentDayResult.interaction.selectedOptionId
    && !interactiveSessionCompleted);
  const journeyStatus = weeklyTransactionError
    ? `The week could not be completed. ${weeklyTransactionError}`
    : isAdvancingWeek
    ? "The football world is being simulated. Your completed week is committing now."
    : isComplete
    ? "Week complete. All seven days have resolved."
    : touchlinePending
      ? `Viewing ${currentDayResult?.dayName ?? DAY_NAMES[currentDay]}, day ${currentDay + 1} of 7. Touchline encounter requires your decision.`
    : interactionPending
      ? `Viewing ${currentDayResult?.dayName ?? DAY_NAMES[currentDay]}, day ${currentDay + 1} of 7. Decision required before consequences are revealed.`
      : `Viewing ${currentDayResult?.dayName ?? DAY_NAMES[currentDay]}, day ${currentDay + 1} of 7. Consequences revealed.`;

  const launchInteractiveSession = () => {
    if (!currentDayResult?.activity || !canLaunchInteractiveSession) return;
    playSFX("click");
    const targetPlayerId = resolveSessionTargetId(currentDayResult, interactivePlayerPool, gameState);
    startObservationSession(
      currentDayResult.activity.type,
      interactivePlayerPool,
      targetPlayerId,
      {
        activityInstanceId: getInteractiveActivityCompletionKey(
          currentDayResult.activity,
          currentDayResult.dayIndex,
        ),
        returnScreen: "weekSimulation",
        contactId: currentDayResult.activity.targetId
          && gameState?.contacts[currentDayResult.activity.targetId]
            ? currentDayResult.activity.targetId
            : undefined,
      },
    );
  };

  const chooseInteractionWithFeedback = (choiceId: string, focusedPlayerIds?: string[]) => {
    playSFX("click");
    chooseSimulationInteraction(choiceId, focusedPlayerIds);
  };

  const resolveTouchlineWithFeedback = (optionId: string) => {
    playSFX("click");
    resolveTouchlineEncounter(optionId);
  };

  const advanceDayWithFeedback = useCallback(() => {
    playSFX("calendar-slide");
    advanceDay();
  }, [advanceDay, playSFX]);

  useEffect(() => {
    if (!autoPlayWeekSimulation || shouldReduceMotion) return;
    if (pausedDecision || interactionPending || isComplete || isAdvancingWeek || canLaunchInteractiveSession) {
      return;
    }
    const timeoutId = window.setTimeout(advanceDayWithFeedback, 1400);
    return () => window.clearTimeout(timeoutId);
  }, [
    advanceDayWithFeedback,
    autoPlayWeekSimulation,
    shouldReduceMotion,
    interactionPending,
    pausedDecision,
    isComplete,
    isAdvancingWeek,
    canLaunchInteractiveSession,
    currentDay,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "auto" });
    document.getElementById("game-main")?.scrollTo({ top: 0, behavior: "auto" });
  }, [currentDay, isComplete]);

  const fastForwardWithFeedback = () => {
    playSFX("page-turn");
    fastForwardWeek();
  };

  const currentBg = currentDayResult?.activity?.type
    ? ACTIVITY_BACKGROUNDS[currentDayResult.activity.type] ?? FREE_DAY_BG
    : FREE_DAY_BG;

  if (!weekSimulation) return null;

  return (
    <GameLayout>
      <div
        data-testid="week-journey-screen"
        data-reduced-motion={shouldReduceMotion ? "true" : "false"}
        className="relative min-h-[calc(100dvh-7.5rem)] min-w-0 overflow-x-clip bg-[var(--background)] px-4 pb-0 pt-5 sm:px-6 sm:pb-0 sm:pt-6 lg:h-screen lg:min-h-0 lg:overflow-hidden lg:p-6"
      >
        <ScreenBackground src={currentBg} opacity={0.4} />
        <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-7xl flex-col lg:h-full">
          <header className="mb-4 flex shrink-0 flex-col gap-3 border-b border-[var(--border)] pb-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-editorial text-2xl text-white sm:text-3xl">Week in Progress</h1>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={autoRunRoutineDays}
                onClick={() => setSetting("autoRunRoutineDays", !autoRunRoutineDays)}
                className={`min-h-9 border text-xs ${
                  autoRunRoutineDays
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                    : "border-zinc-700 bg-zinc-950/60 text-zinc-300 hover:border-zinc-500"
                }`}
                title="Automatically resolve routine daily approach prompts via your standing order and stop only for live visits or touchline encounters"
              >
                Auto-run routine days: {autoRunRoutineDays ? "On" : "Off"}
              </Button>
            </div>
            <div className="w-full sm:max-w-xs">
              <p className="mb-2 text-xs text-zinc-400">{isComplete ? "All seven days complete" : "Day " + Math.max(1, Math.min(7, currentDay + 1)) + " of 7"}</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Weekly journey progress" aria-valuemin={0} aria-valuemax={7} aria-valuenow={isComplete ? 7 : Math.max(1, Math.min(7, currentDay + 1))} aria-valuetext={isComplete ? "All 7 days complete" : `Viewing day ${Math.max(1, Math.min(7, currentDay + 1))} of 7`}>
                <div data-testid="weekly-progress-fill" data-reduced-motion={shouldReduceMotion ? "true" : "false"} className="h-full bg-[var(--accent)] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: (isComplete ? 100 : (Math.max(1, Math.min(7, currentDay + 1)) / 7) * 100) + "%" }} />
              </div>
            </div>
          </header>

          <p
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="week-journey-status"
          >
            {journeyStatus}
          </p>

          <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 lg:min-h-0 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-6">
            <aside className="min-w-0" aria-label="Weekly timeline" data-testid="week-timeline">
              <p className="sr-only">Seven-day route</p>
              <ol className="grid min-w-0 grid-cols-7 gap-1 lg:block lg:space-y-1.5" aria-label="Day-by-day progress">
                {DAY_NAMES.map((dayName, i) => {
                  const dayResult = dayResults[i];
                  const activityLabel = dayResult
                    ? dayResult.activity?.observationGround ? groundActivityLabel(dayResult.activity.type, dayResult.activity.observationGround.setting) : getActivityLabel(dayResult.activity?.type)
                    : "Free Day";

                  let status: "past" | "current" | "future";
                  if (isComplete || i < currentDay) {
                    status = "past";
                  } else if (i === currentDay) {
                    status = "current";
                  } else {
                    status = "future";
                  }

                  return (
                    <TimelineDay
                      key={dayName}
                      dayName={dayName}
                      activityLabel={activityLabel}
                      status={status}
                      dayIndex={i}
                    />
                  );
                })}
              </ol>
            </aside>

            <section
              className="min-w-0 overflow-visible pb-2 lg:overflow-y-auto lg:pb-0 lg:pr-1"
              aria-labelledby="current-day-journey-heading"
              data-testid="current-day-journey"
            >
              <h2 id="current-day-journey-heading" className="sr-only">Current day details</h2>
              <WeekDecisionPrompt watch={canLaunchInteractiveSession ? launchInteractiveSession : undefined} />
              {/* The current day's choices must mount as soon as the simulation advances. */}
              {!pausedDecision &&
              <>
                {weeklyTransactionError ? (
                  <Card className="flex min-h-64 flex-col items-center justify-center border-red-400/30 bg-zinc-900/90 p-8 text-center shadow-2xl">
                    <p className="text-xl font-bold text-white">The week could not be completed</p>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-300">
                      Your pre-week state is still intact. Retry when you are ready.
                    </p>
                  </Card>
                ) : isAdvancingWeek ? (
                  <Card className="flex min-h-64 flex-col items-center justify-center border-emerald-400/20 bg-zinc-900/90 p-8 text-center shadow-2xl">
                    <div
                      className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-300 border-r-transparent motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    <p className="mt-5 text-xl font-bold text-white">Simulating the football world</p>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-300">
                      Resolving matches, careers, relationships, finances, and the consequences of your choices.
                    </p>
                  </Card>
                ) : isComplete ? (
                  <motion.div
                    key="complete"
                    initial={shouldReduceMotion ? false : { opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: shouldReduceMotion ? 0 : 0.2 }}
                  >
                    <Card className="flex flex-col items-center justify-center border-emerald-400/20 bg-zinc-900/90 p-8 text-center shadow-2xl sm:p-10">
                      <p className="text-xl font-bold text-white">Week Complete</p>
                      <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-300">
                        All seven commitments have resolved. Review the new world state and decide what deserves your attention next.
                      </p>
                    </Card>
                  </motion.div>
                ) : (
                  <motion.div
                    key={currentDay}
                    initial={shouldReduceMotion ? false : { opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: shouldReduceMotion ? 0 : 0.2 }}
                    className="min-w-0"
                  >
                    {currentDayResult ? (
                      <DayCard
                        dayResult={currentDayResult}
                        fieldSheet={currentDayResult.activity?.identifiableYouthIds ? interactivePlayerPool : undefined}
                        allDayResults={dayResults}
                        currentDay={currentDay}
                        cashBalance={gameState?.finances?.balance}
                        onChooseInteraction={chooseInteractionWithFeedback}
                        onResolveTouchlineEncounter={resolveTouchlineWithFeedback}
                        canLaunchInteractiveSession={canLaunchInteractiveSession}
                        interactiveSessionCompleted={interactiveSessionCompleted}
                        onLaunchInteractiveSession={launchInteractiveSession}
                      />
                    ) : (
                      <FreeDayCard dayName={DAY_NAMES[currentDay] ?? "Day"} />
                    )}
                  </motion.div>
                )}
              </>}
            </section>
          </div>

          <footer className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-4 flex shrink-0 flex-col gap-2 border-t border-[var(--border)] bg-[#0f1712] px-4 py-2.5 shadow-[0_-12px_28px_rgba(0,0,0,0.65)] sm:-mx-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3 md:bottom-0 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:shadow-none">
            <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:max-w-full sm:flex-wrap sm:items-center">
              {!isComplete && <ContinueDecisionButton className="col-span-2 w-full sm:col-span-1 sm:w-auto" />}
              {isComplete ? (
                <Button
                  size="lg"
                  className="col-span-2 min-h-11 w-full bg-[color:var(--primary)] text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary)]/90 sm:w-auto"
                  onClick={weeklyTransactionError ? fastForwardWithFeedback : () => setScreen("calendar")}
                  disabled={isAdvancingWeek}
                >
                  {weeklyTransactionError ? "Retry Week" : "View Calendar"}
                </Button>
              ) : isLastDay ? (
                <Button
                  size="lg"
                  className="col-span-2 min-h-11 w-full bg-[color:var(--primary)] text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary)]/90 sm:w-auto"
                  onClick={advanceDayWithFeedback}
                  title="Complete the week and process results"
                  disabled={interactionPending || isAdvancingWeek}
                >
                  {isAdvancingWeek ? "Simulating…" : "Complete Week"}
                </Button>
              ) : (
                <>
                  <Button
                    size="lg"
                    className="min-h-11 w-full bg-[color:var(--primary)] px-3 text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary)]/90 sm:w-auto sm:px-6"
                    onClick={advanceDayWithFeedback}
                    title="Advance to next day"
                    disabled={interactionPending || isAdvancingWeek}
                  >
                    Next Day
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    className="min-h-11 w-full border-zinc-600 bg-black/25 px-3 sm:w-auto sm:px-6"
                    onClick={fastForwardWithFeedback}
                    title="Skip remaining days and complete the week"
                    disabled={interactionPending || isAdvancingWeek}
                  >
                    Skip to Results
                  </Button>
                </>
              )}
            </div>
            {!isComplete && interactionPending && (
              <p className="text-[11px] leading-snug text-zinc-300 sm:max-w-xs sm:text-right sm:text-xs">
                {touchlinePending
                  ? "Resolve the touchline encounter before moving on."
                  : "Choose today’s approach to continue one day at a time."}
              </p>
            )}
          </footer>
        </div>
      </div>
    </GameLayout>
  );
}
