"use client";

import { useEffect, useRef, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { canResolveSeasonEvent, getActiveSeasonEventDisplayEffects } from "@/engine/core/seasonEventEffects";
import { cycleDialogTab } from "@/lib/a11y/dialogFocus";
import { Button } from "@/components/ui/button";
import { SeasonDecisionReceipt, SeasonEventDecision, seasonEffectLabel } from "./SeasonEventDecision";
import type {
  SeasonEvent,
  SeasonEventType,
  SeasonEventEffect,
} from "@/engine/core/types";
import {
  getSeasonSegmentWidthPercent,
  getSeasonTimelineLabelWeeks,
  getSeasonWeekProgressPercent,
} from "@/engine/core/seasonEvents";

// =============================================================================
// CONSTANTS
// =============================================================================

/** Tailwind background colour classes for each event type. */
const EVENT_TYPE_COLORS: Record<SeasonEventType, string> = {
  preSeasonTournament: "bg-amber-500",
  summerTransferWindow: "bg-emerald-500",
  winterTransferWindow: "bg-emerald-500",
  internationalBreak: "bg-blue-500",
  youthCup: "bg-pink-500",
  endOfSeasonReview: "bg-purple-500",
  transferDeadlineDrama: "bg-red-500",
  midSeasonFormCheck: "bg-cyan-500",
  injuryCrisisPeriod: "bg-orange-500",
  januaryWindowFrenzy: "bg-teal-500",
  springRevival: "bg-lime-500",
  titleRacePressure: "bg-yellow-500",
  seasonAwardsBuildUp: "bg-indigo-500",
  earlySeasonAssessment: "bg-sky-500",
  domesticCupRounds: "bg-rose-500",
  fixtureCongestion: "bg-orange-400",
  midSeasonReview: "bg-violet-500",
  relegationBattle: "bg-red-600",
  europeanQuarterFinals: "bg-blue-600",
};

/** Tailwind text colour classes for event labels (matching their bar colour). */
const EVENT_TYPE_TEXT_COLORS: Record<SeasonEventType, string> = {
  preSeasonTournament: "text-amber-400",
  summerTransferWindow: "text-emerald-400",
  winterTransferWindow: "text-emerald-400",
  internationalBreak: "text-blue-400",
  youthCup: "text-pink-400",
  endOfSeasonReview: "text-purple-400",
  transferDeadlineDrama: "text-red-400",
  midSeasonFormCheck: "text-cyan-400",
  injuryCrisisPeriod: "text-orange-400",
  januaryWindowFrenzy: "text-teal-400",
  springRevival: "text-lime-400",
  titleRacePressure: "text-yellow-400",
  seasonAwardsBuildUp: "text-indigo-400",
  earlySeasonAssessment: "text-sky-400",
  domesticCupRounds: "text-rose-400",
  fixtureCongestion: "text-orange-300",
  midSeasonReview: "text-violet-400",
  relegationBattle: "text-red-400",
  europeanQuarterFinals: "text-blue-400",
};

// =============================================================================
// PROPS
// =============================================================================

interface SeasonTimelineProps {
  seasonEvents: SeasonEvent[];
  currentWeek: number;
  seasonLength: number;
  decisionsOnly?: boolean;
  onResolveEvent?: (eventId: string, choiceIndex: number) => void;
}

// =============================================================================
// SUB-COMPONENTS
// =============================================================================

/** Compact badge showing a single effect. */
function EffectBadge({ effect }: { effect: SeasonEventEffect }) {
  const label = seasonEffectLabel(effect);
  if (!label) return null;

  return (
    <span className="text-meta inline-flex items-center rounded border border-[var(--border)] px-2 py-1 text-[var(--foreground)]">
      {label}
    </span>
  );
}

/** Modal overlay for choosing a season event option. */
function ChoiceModal({
  event,
  currentWeek,
  onChoose,
  onClose,
  onRecorded,
}: {
  event: SeasonEvent;
  currentWeek: number;
  onChoose: (choiceIndex: number) => void;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const defer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    defer.current?.focus();
    return () => panel.close();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="season-choice-title"
      aria-describedby="season-choice-timing"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      onKeyDown={(e) => cycleDialogTab(e.nativeEvent, e.currentTarget)}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--foreground)] backdrop:bg-black/70"
    >
      <div className="space-y-3 p-3 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 id="season-choice-title" className="break-words text-lg font-semibold">{event.name}</h3>
            <p id="season-choice-timing" className="text-meta text-quiet">Season decision · Week {currentWeek}</p>
          </div>
          <Button ref={defer} type="button" variant="outline" onClick={close} className="h-auto min-h-11 whitespace-normal px-2 py-1">
            Decide later
          </Button>
        </div>
        <SeasonEventDecision event={event} currentWeek={currentWeek} onChoose={onChoose} onRecorded={() => {
          dialog.current?.close();
          onRecorded();
        }} />
      </div>
    </dialog>
  );
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function SeasonTimeline({
  seasonEvents,
  currentWeek,
  seasonLength,
  decisionsOnly = false,
  onResolveEvent,
}: SeasonTimelineProps) {
  const [choiceEventId, setChoiceEventId] = useState<string | null>(null);
  const specialization = useGameStore((state) => state.gameState?.scout.primarySpecialization);
  const choiceEvent = seasonEvents.find((event) => event.id === choiceEventId);
  const liveDecisions = seasonEvents.filter((event) => event.resolved
    ? event.choiceSelected !== undefined && Boolean(event.choices?.[event.choiceSelected])
      && (!decisionsOnly || currentWeek <= event.endWeek)
    : canResolveSeasonEvent(event, currentWeek, specialization));
  const activeEffects = getActiveSeasonEventDisplayEffects(seasonEvents.filter((event) =>
    event.startWeek <= currentWeek && currentWeek <= event.endWeek));

  if (seasonEvents.length === 0 || (decisionsOnly && liveDecisions.length === 0)) return null;

  const currentWeekPercent = getSeasonWeekProgressPercent(currentWeek, seasonLength);
  const labelWeeks = getSeasonTimelineLabelWeeks(seasonLength);

  return (
    <section aria-label={decisionsOnly ? "Season decisions" : "Season timeline"} className="mb-6">
      <div className="rounded-lg border border-[#27272a] bg-[#141414] p-4">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          {decisionsOnly ? "Season decisions" : `Season Calendar — Week ${currentWeek} of ${seasonLength}`}
        </h2>

        {liveDecisions.length > 0 && onResolveEvent && (
          <div className={decisionsOnly ? "space-y-3" : "mb-4 space-y-3 border-b border-[var(--border)] pb-4"}>
            {liveDecisions.map((event) => (
              <div key={event.id} id={`season-decision-${event.id}`} className="min-w-0 space-y-1.5 break-words">
                <h3 className="text-sm font-semibold">{event.name}</h3>
                {event.resolved ? <SeasonDecisionReceipt event={event} /> : (
                  <>
                    <p className="text-meta text-quiet">Decision before you advance Week {event.endWeek}.</p>
                    <Button
                      type="button"
                      variant="outline"
                      aria-haspopup="dialog"
                      aria-label={`Choose how to handle ${event.name}`}
                      onClick={() => setChoiceEventId(event.id)}
                      className="h-auto min-h-11 max-w-full whitespace-normal break-words px-3 py-2 text-left"
                    >
                      Review choices
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {!decisionsOnly && <>
        {/* Timeline bar */}
        <div className="relative">
          {/* Background track */}
          <div
            className="relative h-4 w-full overflow-hidden rounded-full bg-zinc-800"
            role="img"
            aria-label={`Season timeline showing week ${currentWeek} of ${seasonLength}. ${seasonEvents
              .map((event) => `${event.name}, weeks ${event.startWeek} to ${event.endWeek}`)
              .join("; ")}`}
          >
            {/* Event segments */}
            {seasonEvents.map((event) => {
              const leftPercent = getSeasonWeekProgressPercent(
                event.startWeek,
                seasonLength,
              );
              const widthPercent = getSeasonSegmentWidthPercent(
                event.startWeek,
                event.endWeek,
                seasonLength,
              );
              const colorClass = EVENT_TYPE_COLORS[event.type];

              return (
                <div
                  key={event.id}
                  title={`${event.name} (Weeks ${event.startWeek}--${event.endWeek})`}
                  className={`absolute top-0 h-full opacity-80 ${colorClass}`}
                  style={{
                    left: `${leftPercent}%`,
                    width: `${widthPercent}%`,
                  }}
                />
              );
            })}

            {/* Current week indicator */}
            <div
              aria-hidden="true"
              className="absolute top-0 h-full w-0.5 bg-white shadow-[0_0_4px_rgba(255,255,255,0.6)]"
              style={{ left: `${currentWeekPercent}%` }}
            />
          </div>

          {/* Week number labels: start, mid, end */}
          <div className="mt-1 flex justify-between text-[10px] text-zinc-400" aria-hidden="true">
            {labelWeeks.map((week) => <span key={week}>W{week}</span>)}
          </div>
        </div>

        {/* Event legend */}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {seasonEvents.map((event) => {
            const isActive = event.startWeek <= currentWeek && currentWeek <= event.endWeek;
            const isUpcoming = event.startWeek > currentWeek;
            const textColorClass = EVENT_TYPE_TEXT_COLORS[event.type];
            const dotColorClass = EVENT_TYPE_COLORS[event.type];

            return (
              <div
                key={event.id}
                className="flex items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${dotColorClass}`}
                />
                <span className={`text-[11px] font-medium ${isActive ? textColorClass : "text-zinc-400"}`}>
                  {event.name}
                  {isActive && (
                    <span className="ml-1 text-[10px] font-normal text-zinc-400">
                      (active)
                    </span>
                  )}
                  {isUpcoming && (
                    <span className="ml-1 text-[10px] font-normal text-zinc-400">
                      wk {event.startWeek}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Active effect badges */}
        {activeEffects.length > 0 && (
          <div className="mt-3 border-t border-zinc-800 pt-2">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Active Effects
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeEffects.map((effect) => <EffectBadge key={effect.type} effect={effect} />)}
            </div>
          </div>
        )}
        </>}
      </div>

      {/* Choice modal */}
      {choiceEvent && onResolveEvent && (
        <ChoiceModal
          event={choiceEvent}
          currentWeek={currentWeek}
          onChoose={(choiceIndex) => onResolveEvent(choiceEvent.id, choiceIndex)}
          onClose={() => setChoiceEventId(null)}
          onRecorded={() => {
            setChoiceEventId(null);
            window.requestAnimationFrame(() => {
              document.getElementById(`season-decision-${choiceEvent.id}`)?.querySelector<HTMLElement>('[role="status"]')?.focus();
            });
          }}
        />
      )}
    </section>
  );
}
