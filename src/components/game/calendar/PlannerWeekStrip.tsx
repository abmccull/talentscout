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
      className="atelier-card relative mb-6 min-w-0 p-4 sm:p-5 [overflow-wrap:anywhere]"
    >
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="itinerary-heading" className="text-base font-extrabold tracking-tight text-white">
              Your Seven Days
            </h2>
            <span className="inline-flex items-center rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/12 px-2.5 py-0.5 text-xs font-bold text-[var(--primary)] tabular-nums">
              {slotsUsed}/7 DAYS
            </span>
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.06em] ${
              severity === "danger"
                ? "border-rose-400/45 bg-rose-500/18 text-rose-200"
                : severity === "warn"
                  ? "border-[var(--accent)]/45 bg-[var(--accent)]/18 text-[#f0d39a]"
                  : "border-[var(--accent)]/45 bg-[var(--accent)] text-[#1a150b]"
            }`}>
              {severity === "danger" ? "High Fatigue" : severity === "warn" ? "Pace Yourself" : "Fresh"}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-[var(--muted-foreground)]" aria-live="polite">
            {selectedActivity
              ? `${selectedLabel ?? "Selected activity"} selected — tap an available day below.`
              : `${openDayCount} open day${openDayCount === 1 ? "" : "s"}. Tap a day or pick work below.`}
          </p>
        </div>
        {selectedActivity && (
          <button
            type="button"
            onClick={onClearSelection}
            className="atelier-pill min-h-10 px-4 text-xs font-bold transition hover:border-[var(--primary)]/50 hover:text-white"
          >
            Clear selection
          </button>
        )}
      </div>

      {/* Compact 7-day visual pill bar (M T W T F S S) with glowing event dots */}
      <div className="mb-4 grid grid-cols-7 gap-1.5" aria-hidden="true">
        {dayKeys.map((dayKey, idx) => {
          const act = activities[idx];
          const dayInitial = translateDay(dayKey).slice(0, 1).toUpperCase();
          const isHighlight = Boolean(act) || previewDays.has(idx);
          return (
            <div
              key={`mini-${dayKey}`}
              className={`flex flex-col items-center justify-center rounded-xl border py-2 transition ${
                act
                  ? "border-[var(--primary)]/70 bg-[rgba(34,58,41,0.75)] text-white shadow-[0_0_16px_rgba(184,220,159,0.2)]"
                  : isHighlight
                    ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 text-[#f0d39a]"
                    : "border-[var(--border)] bg-[rgba(14,22,17,0.75)] text-[#7f9184]"
              }`}
            >
              <span className="text-xs font-extrabold">{dayInitial}</span>
              <span
                className={`mt-1 h-1.5 w-1.5 rounded-full ${
                  act
                    ? act.observationGround
                      ? "bg-[var(--accent)] shadow-[0_0_8px_rgba(224,190,124,0.9)]"
                      : "bg-[var(--primary)] shadow-[0_0_8px_rgba(184,220,159,0.9)]"
                    : "bg-white/10"
                }`}
              />
            </div>
          );
        })}
      </div>

      {receiptMessage && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="workspace-receipt-pulse mb-4 rounded-xl border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-3.5 py-2 text-xs font-semibold text-[#e6f3dc]"
        >
          {receiptMessage}
        </div>
      )}

      <div
        className="flex snap-x gap-2.5 overflow-x-auto pb-1.5 [scrollbar-width:thin] xl:grid xl:grid-cols-4 2xl:grid-cols-7 xl:overflow-visible xl:pb-0"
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
              className={`workspace-interactive relative min-h-11 min-w-[min(15rem,82vw)] max-w-full snap-start rounded-2xl border p-3.5 transition sm:min-h-[124px] xl:min-h-[136px] xl:min-w-0 ${
                activity
                  ? openingShell
                    ? "border-[var(--primary)]/65 bg-[linear-gradient(155deg,rgba(35,58,42,0.72)_0%,rgba(19,30,23,0.9)_100%)] shadow-[0_0_18px_rgba(184,220,159,0.16)]"
                    : "border-[var(--primary)]/50 bg-[rgba(26,45,32,0.72)] shadow-[0_0_14px_rgba(184,220,159,0.12)]"
                  : isPreviewed
                    ? "border-[var(--accent)]/60 bg-[var(--accent)]/12"
                    : canPlaceSelected || isDropTarget
                      ? "border-[var(--primary)]/55 bg-[var(--primary)]/10"
                      : isPassiveBlankDay
                        ? "border-dashed border-[var(--border)] bg-black/15 xl:px-2.5"
                        : isWeekBlank
                          ? "border-[var(--border-strong)] bg-[rgba(18,28,22,0.72)]"
                          : "border-[var(--border)] bg-[rgba(15,23,18,0.72)]"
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
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent)]">
                    {translateDay(dayKey)}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {elapsed ? "Complete" : activity
                      ? "Booked"
                      : canPlaceSelected
                        ? "Tap to book"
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
