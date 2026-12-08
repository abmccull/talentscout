"use client";

import type { ReactNode } from "react";
import type { Activity } from "@/engine/core/types";
import { X } from "lucide-react";
import { YouthPortraitWithFallback } from "@/components/game/YouthPortrait";
import { groundActivityLabel } from "@/engine/world/observationBooking";
import { ACTIVITY_DISPLAY } from "./ActivityCard";
import { PersonalVisitToggle } from "./WeekDecisionControls";

interface PlannerWeekStripProps {
  dayKeys: readonly string[];
  activities: Array<Activity | null>;
  activityStartDays: ReadonlySet<number>;
  selectedActivity: Activity | null;
  receiptMessage?: string | null;
  dragOverDay: number | null;
  hoverDay: number | null;
  slotsUsed: number;
  openDayCount: number;
  severity: "ok" | "warn" | "danger";
  upcomingEvent?: { name: string; startWeek: number };
  isWeekBlank?: boolean;
  playerNames?: Record<string, string>;
  openingShell?: boolean;
  prelude?: ReactNode;
  onClearSelection: () => void;
  onRequestOpportunitySelection?: () => void;
  onDaySlotClick: (dayIndex: number) => void;
  onUnscheduleActivity: (dayIndex: number) => void;
  planningLocked: boolean;
  isElapsed?: (dayIndex: number) => boolean;
  onChoosePlacementAudience?: (dayIndex: number) => void;
  onDaySlotDrop: (event: React.DragEvent, dayIndex: number) => void;
  onDragEnterDay: (dayIndex: number) => void;
  onDragLeaveDay: () => void;
  onHoverDay: (dayIndex: number | null) => void;
  canScheduleAt: (activity: Activity, dayIndex: number) => boolean;
  translateDay: (key: string) => string;
}

export function PlannerWeekStrip({
  dayKeys,
  activities,
  activityStartDays,
  selectedActivity,
  receiptMessage,
  dragOverDay,
  hoverDay,
  slotsUsed,
  openDayCount,
  severity,
  upcomingEvent,
  isWeekBlank = false,
  playerNames = {},
  openingShell = false,
  prelude,
  onClearSelection,
  onRequestOpportunitySelection,
  onDaySlotClick,
  onUnscheduleActivity,
  planningLocked,
  isElapsed,
  onChoosePlacementAudience,
  onDaySlotDrop,
  onDragEnterDay,
  onDragLeaveDay,
  onHoverDay,
  canScheduleAt,
  translateDay,
}: PlannerWeekStripProps) {
  const firstOpenDayIndex = activities.findIndex((activity, i) => !activity && !isElapsed?.(i));
  const previewStart = selectedActivity && hoverDay != null && canScheduleAt(selectedActivity, hoverDay)
    ? hoverDay
    : null;
  const selectedLabel = selectedActivity?.staffReferralWatch && selectedActivity.targetId
    ? selectedActivity.description : selectedActivity && ACTIVITY_DISPLAY[selectedActivity.type]?.label;
  const previewDays = new Set<number>();
  if (selectedActivity && previewStart != null) {
    for (let index = previewStart; index < previewStart + selectedActivity.slots; index++) {
      previewDays.add(index);
    }
  }

  return (
    <section
      id="planner-itinerary"
      data-tutorial-id="calendar-grid"
      aria-labelledby="itinerary-heading"
      className="relative mb-6 min-w-0 border-y border-[var(--border)] py-5 [overflow-wrap:anywhere]"
    >
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="itinerary-heading" className="text-base font-semibold text-white">
              Your seven days
            </h2>
            <span className={`rounded-full border px-2.5 py-1 text-meta font-semibold ${
              openingShell
                ? "border-[color:var(--primary)]/25 bg-[color:var(--primary)]/10 text-amber-100"
                : "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
            }`}>
              {slotsUsed}/7 days committed
            </span>
            <span className={`rounded-full border px-2.5 py-1 text-meta font-semibold ${
              severity === "danger"
                ? "border-red-400/25 bg-red-400/10 text-red-200"
                : severity === "warn"
                  ? "border-amber-400/25 bg-amber-400/10 text-amber-200"
                  : "border-sky-400/25 bg-sky-400/10 text-sky-200"
            }`}>
              {severity === "danger" ? "Fatigue under pressure" : severity === "warn" ? "Fatigue needs room" : "Condition stable"}
            </span>
          </div>
          <p className="mt-1 text-sm leading-6 text-zinc-300" aria-live="polite">
            {selectedActivity
              ? `${selectedLabel ?? "Selected activity"} selected. Choose its start day.`
              : `${openDayCount} open day${openDayCount === 1 ? "" : "s"}. Choose work below or select an open day.`}
          </p>
        </div>
        {selectedActivity && (
          <button
            type="button"
            onClick={onClearSelection}
            className="min-h-11 rounded-lg border border-white/10 px-4 text-sm font-semibold text-zinc-200 transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            Clear selection
          </button>
        )}
      </div>


      {receiptMessage && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="workspace-receipt-pulse mb-4 rounded border border-[color:var(--primary)]/25 bg-[color:var(--primary)]/[0.08] px-3 py-2 text-sm text-amber-50"
        >
          {receiptMessage}
        </div>
      )}

      <div
        className="flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:thin] xl:grid xl:grid-cols-4 2xl:grid-cols-7 xl:overflow-visible xl:pb-0"
        tabIndex={0}
        role="region"
        aria-label="Your seven days. Use left and right arrow keys to scroll."
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          event.currentTarget.scrollBy({
            left: event.key === "ArrowLeft" ? -220 : 220,
            behavior: "smooth",
          });
        }}
      >
        {dayKeys.map((dayKey, dayIndex) => {
          const activity = activities[dayIndex];
          const elapsed = isElapsed?.(dayIndex);
          const display = activity ? ACTIVITY_DISPLAY[activity.type] : null;
          const Icon = display?.icon;
          const canPlaceSelected = !!selectedActivity && canScheduleAt(selectedActivity, dayIndex);
          const canPromptSelection = !selectedActivity && !!onRequestOpportunitySelection;
          const isDropTarget = dragOverDay === dayIndex && !activity;
          const isPreviewed = previewDays.has(dayIndex);
          const isPrimaryOpportunityPrompt =
            !selectedActivity && canPromptSelection && dayIndex === firstOpenDayIndex;
          const renderExpandedEmptyState = selectedActivity ? true : isPrimaryOpportunityPrompt;
          const isPassiveBlankDay =
            isWeekBlank && !activity && !selectedActivity && !isPrimaryOpportunityPrompt;

          return (
            <div
              key={dayKey}
              className={`workspace-interactive relative min-h-11 min-w-[min(15rem,100%)] max-w-full snap-start rounded border p-3 transition sm:min-h-[120px] xl:min-h-[132px] xl:min-w-0 ${
                activity
                  ? openingShell
                    ? "border-[color:var(--primary)]/30 bg-[color:var(--primary)]/[0.08]"
                    : "border-emerald-400/25 bg-emerald-400/[0.06]"
                  : isPreviewed
                    ? "border-blue-300/45 bg-blue-400/[0.08]"
                    : canPlaceSelected || isDropTarget
                      ? "border-blue-400/35 bg-blue-400/[0.06]"
                      : isPassiveBlankDay
                        ? "border-transparent bg-transparent xl:px-2"
                        : isWeekBlank
                        ? "border-emerald-400/18 bg-emerald-400/[0.04]"
                        : "border-white/10 bg-black/25"
              }`}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                onDragEnterDay(dayIndex);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  onDragLeaveDay();
                }
              }}
              onDrop={(event) => onDaySlotDrop(event, dayIndex)}
              onMouseEnter={() => onHoverDay(dayIndex)}
              onMouseLeave={() => onHoverDay(null)}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-eyebrow font-bold uppercase tracking-[0.14em] text-quiet">
                    {translateDay(dayKey)}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    {elapsed ? "Closed to changes" : activity
                      ? "Committed"
                      : canPlaceSelected
                        ? "Available start"
                        : canPromptSelection
                          ? isWeekBlank
                            ? "Available"
                            : "Available"
                          : "Open day"}
                  </p>
                </div>
                {activity && display && (
                  <button
                    type="button"
                    disabled={planningLocked || elapsed}
                    onClick={() => onUnscheduleActivity(dayIndex)}
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                    aria-label={`Remove ${activity.observationGround ? groundActivityLabel(activity.type, activity.observationGround.setting) : display.label} from ${translateDay(dayKey)}`}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>

              {activity && display && Icon ? (
                <div className="mt-4 space-y-3">
                  <div className="flex items-start gap-2">
                    {activity.targetId ? (
                      <YouthPortraitWithFallback
                        playerId={activity.targetId}
                        size={48}
                        className="mt-0.5 shrink-0"
                        alt={playerNames[activity.targetId] ?? "Booked prospect"}
                      />
                    ) : (
                    <span className={`mt-0.5 rounded-lg border border-white/10 bg-black/30 p-2 ${display.color}`}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    )}
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold ${openingShell ? "text-[color:var(--primary)]" : display.color}`}>
                        {activity.mandateVisit ? (activity.mandateVisit.role === "keeper" ? "Goalkeeper watch" : "Winger watch") : activity.observationGround ? groundActivityLabel(activity.type, activity.observationGround.setting) : activity.targetId ? playerNames[activity.targetId] ?? display.label : display.label}
                      </p>
                      <p className="mt-1 line-clamp-3 text-xs leading-5 text-zinc-300">{activity.observationGround ? [activity.targetId ? activity.description : "", activity.mandateVisit ? "" : activity.observationGround.groundName, activity.observationGround.pitchName].filter(Boolean).join(" · ") : activity.description}</p>
                    </div>
                  </div>
                  {activity.type === "writePlacementReport" && activity.targetId && !activity.destinationClubId
                    && onChoosePlacementAudience && !planningLocked && !elapsed && (
                    <button type="button" className="min-h-11 text-sm font-semibold text-[color:var(--primary)] underline"
                      onClick={() => onChoosePlacementAudience(dayIndex)}>
                      Choose recipient club
                    </button>
                  )}
                  <p className="text-meta text-zinc-400">
                    Occupies {activity.slots} day{activity.slots === 1 ? "" : "s"}.
                  </p>
                  {!planningLocked && !elapsed && activityStartDays.has(dayIndex) && <PersonalVisitToggle activity={activity} day={dayIndex} />}
                </div>
              ) : elapsed ? <p className="mt-4 text-sm text-zinc-300">Day complete</p> : (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedActivity) {
                      onDaySlotClick(dayIndex);
                      return;
                    }
                    onRequestOpportunitySelection?.();
                  }}
                  disabled={selectedActivity ? !canPlaceSelected : !canPromptSelection}
                  aria-label={
                    selectedActivity
                      ? `Place ${selectedLabel ?? "activity"} on ${translateDay(dayKey)}`
                      : `${translateDay(dayKey)} open day — choose work`
                  }
                  data-planner-day-button="true"
                  data-day-index={dayIndex}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    const current = event.currentTarget as HTMLButtonElement;
                    const container = current.closest("[data-tutorial-id='calendar-grid']");
                    if (!container) return;
                    const buttons = Array.from(
                      container.querySelectorAll<HTMLButtonElement>("[data-planner-day-button='true']"),
                    );
                    const currentIndex = buttons.indexOf(current);
                    if (currentIndex < 0) return;
                    const delta = event.key === "ArrowRight" ? 1 : -1;
                    const next = buttons[currentIndex + delta];
                    if (!next) return;
                    event.preventDefault();
                    next.focus();
                  }}
                  className={`workspace-interactive mt-4 flex min-h-[68px] w-full flex-col items-start justify-center rounded border px-3 py-3 text-left text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                    selectedActivity
                      ? canPlaceSelected
                        ? "border-[color:var(--primary)] bg-[color:var(--primary)]/12 font-semibold text-[color:var(--primary)] hover:bg-[color:var(--primary)]/18"
                        : "border-white/10 bg-black/20 text-quiet"
                      : renderExpandedEmptyState
                        ? "border-[color:var(--primary)]/35 bg-[color:var(--primary)]/[0.08] text-white hover:bg-[color:var(--primary)]/[0.12]"
                        : isPassiveBlankDay
                          ? "border-dashed border-white/10 bg-transparent text-zinc-400 hover:border-emerald-400/25 hover:bg-emerald-400/[0.04] hover:text-zinc-200 xl:min-h-[48px] xl:rounded-lg xl:px-2"
                        : "border-white/12 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.07]"
                  }`}
                >
                  <span className={`${renderExpandedEmptyState || selectedActivity ? "text-sm" : "text-[13px]"} font-semibold`}>
                    {selectedActivity
                      ? canPlaceSelected
                        ? "Place here"
                        : "Unavailable"
                      : renderExpandedEmptyState
                        ? isWeekBlank
                          ? "Choose work"
                          : "Choose work"
                        : "Open day"}
                  </span>
                  {(selectedActivity || renderExpandedEmptyState) && (
                    <span
                      className={`mt-1 text-xs leading-5 ${
                        selectedActivity
                          ? canPlaceSelected
                            ? "text-blue-100/85"
                            : "text-quiet"
                          : "text-emerald-100/85"
                      }`}
                    >
                      {selectedActivity
                        ? canPlaceSelected
                          ? `Commit ${selectedActivity.slots} day${selectedActivity.slots === 1 ? "" : "s"} here.`
                          : "This slot is blocked by another commitment."
                        : isWeekBlank
                          ? "Observation, contacts or recovery."
                          : "Observation, contacts or recovery."}
                    </span>
                  )}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {prelude && <div className="mt-4">{prelude}</div>}

      {(upcomingEvent || severity !== "ok") && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-white/8 pt-3 text-meta">
          {upcomingEvent && (
            <span className="text-zinc-300">
              Next event: <strong className="font-semibold text-white">{upcomingEvent.name}</strong> in W{upcomingEvent.startWeek}
            </span>
          )}
          {severity !== "ok" && (
            <span className={severity === "danger" ? "text-red-300" : "text-amber-300"}>
              {severity === "danger" ? "Accuracy is at risk; protect a recovery day." : "Moderate fatigue; leave room for recovery."}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
