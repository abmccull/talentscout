"use client";

import { useId, useRef, useState } from "react";
import { formatStanding } from "@/engine/career/standingDisplay";
import {
  getSeasonEventChoiceOptions,
  getSupportedSeasonEventEffects,
  seasonEventChoiceBlockReason,
} from "@/engine/core/seasonEventEffects";
import type { SeasonEvent, SeasonEventEffect } from "@/engine/core/types";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

const pounds = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

export function seasonEffectLabel(effect: SeasonEventEffect) {
  switch (effect.type) {
    case "reputationBonus":
      return `Reputation ${effect.value > 0 ? "+" : ""}${effect.value} / week`;
    case "fatigueModifier": {
      const value = Math.round(effect.value * 10);
      return `Scout fatigue ${value > 0 ? "+" : ""}${value} / week`;
    }
    case "scoutingCostModifier": {
      const pct = Math.round(effect.value * 100);
      return `Scouting costs ${pct > 0 ? "+" : ""}${pct}%`;
    }
    case "attributeRevealBonus": {
      const pct = Math.round(effect.value * 100);
      return `Observation clarity ${pct > 0 ? "+" : ""}${pct}%`;
    }
    case "transferPriceModifier": {
      const pct = Math.round(effect.value * 100);
      return `Market fees ${pct > 0 ? "+" : ""}${pct}%`;
    }
    case "youthIntake": {
      const pct = Math.round(effect.value * 100);
      return `Youth discovery ${pct > 0 ? "+" : ""}${pct}%`;
    }
    case "playerAvailability": {
      const pct = Math.round(Math.abs(effect.value) * 100);
      return `International call-ups ${pct}%`;
    }
    default:
      return null;
  }
}

function effectSummary(effects: readonly SeasonEventEffect[]) {
  return getSupportedSeasonEventEffects(effects).map(seasonEffectLabel).join(" · ")
    || "No additional weekly effects";
}

export function SeasonDecisionReceipt({ event }: { event: SeasonEvent }) {
  const choice = event.choiceSelected !== undefined ? event.choices?.[event.choiceSelected] : undefined;
  if (!event.resolved || !choice) return null;
  return (
    <p role="status" tabIndex={-1} className="text-sm leading-relaxed text-[var(--foreground)]">
      <strong>Choice recorded: {choice.label}.</strong>
      {choice.commitCost ? ` ${pounds.format(choice.commitCost)} paid.` : ""}
      {choice.contactTrust && event.appliedContactTrust !== undefined
        ? ` ${choice.contactTrust.name}'s trust changed by ${event.appliedContactTrust > 0 ? "+" : ""}${event.appliedContactTrust}.`
        : ""}
      {" "}{effectSummary(choice.effects)}.
    </p>
  );
}

export function SeasonEventDecision({
  event,
  currentWeek,
  onChoose,
  onRecorded,
}: {
  event: SeasonEvent;
  currentWeek: number;
  onChoose: (index: number) => void;
  onRecorded?: () => void;
}) {
  const id = useId();
  const moveFocus = useRef(false);
  const [rejected, setRejected] = useState(false);
  const weekInProgress = useGameStore((state) => Boolean(state.isAdvancingWeek || state.weekSimulation
    || state.activeSession || state.activeMatch || (state.gameState && isWeekPlanningLocked(state.gameState))));
  const state = useGameStore((store) => store.gameState);
  const balance = state?.finances?.balance;
  const reputation = state?.scout.reputation;
  const fatigue = state?.scout.fatigue;
  const choices = getSeasonEventChoiceOptions(event);
  if (event.resolved) {
    return (
      <div ref={(node) => {
        if (node && moveFocus.current) {
          moveFocus.current = false;
          node.querySelector<HTMLElement>('[role="status"]')?.focus();
        }
      }}>
        <SeasonDecisionReceipt event={event} />
      </div>
    );
  }

  const showBalance = choices.some(({ choice }) => Boolean(choice.commitCost));
  const monthlyCashCosts = event.decisionContext?.monthlyCashCosts;
  const singleWeek = currentWeek === event.endWeek;
  return (
    <div className="min-w-0 space-y-3.5 break-words">
      {event.decisionPrompt && (
        <p className="text-sm font-medium leading-relaxed text-[#dbe6dd]">{event.decisionPrompt}</p>
      )}
      {event.decisionContext?.notes.length ? (
        <ul aria-label="What shapes these choices" className="space-y-1.5 rounded-xl border border-[var(--border)] bg-black/20 px-3.5 py-2.5 text-meta text-[#b5c4b8]">
          {event.decisionContext.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <p className="text-sm font-bold text-white">Choose before you advance Week {event.endWeek}.</p>
      <p className="text-meta text-[var(--muted-foreground)]">
        {singleWeek
          ? "Weekly effects apply when you finish this week."
          : `Weekly effects start when you finish this week and run through Week ${event.endWeek}.`}
        {" "}If you skip this choice, the usual calendar effect applies. {effectSummary(event.effects ?? [])}.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {reputation !== undefined && (
          <span className="atelier-pill rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            Rep {formatStanding(reputation)}
          </span>
        )}
        {fatigue !== undefined && (
          <span className="atelier-pill rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            Fatigue {Math.round(fatigue)}/100
          </span>
        )}
        {showBalance && balance !== undefined && (
          <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#f4d799]">
            Cash {pounds.format(balance)}
          </span>
        )}
        {showBalance && monthlyCashCosts !== undefined && (
          <span className="atelier-pill rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            Monthly costs {pounds.format(monthlyCashCosts)}
          </span>
        )}
      </div>
      {weekInProgress && (
        <p className="rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[#f4d799]">
          Weekly planning is locked. This choice cannot be recorded now.
        </p>
      )}
      <ul className="m-0 grid list-none gap-2.5 p-0" aria-label="Season decision choices">
        {choices.map(({ choice, index }) => {
          const detailsId = `${id}-terms-${index}`;
          const cost = choice.commitCost ?? 0;
          const blocked = state ? seasonEventChoiceBlockReason(state, choice) : undefined;
          const trust = choice.contactTrust;
          const reducesReserve = cost > 0 && balance !== undefined && monthlyCashCosts !== undefined
            && balance >= cost && balance - cost < monthlyCashCosts;
          return (
            <li key={index} className="atelier-card min-w-0 space-y-2.5 p-3.5">
              <div id={detailsId} className="space-y-1.5 text-meta text-[#b9c7bc]">
                <p className="text-sm font-medium text-[#e4eee6]">{choice.description}</p>
                <p className="text-xs font-semibold text-[var(--primary)]">{effectSummary(choice.effects)}.</p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      cost
                        ? "border border-[var(--accent)]/45 bg-[var(--accent)]/14 text-[#f5dba1]"
                        : "atelier-pill"
                    }`}
                  >
                    {cost ? `${pounds.format(cost)} paid when you choose.` : "No cash cost."}
                  </span>
                  {trust && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        trust.delta >= 0
                          ? "border border-[var(--primary)]/45 bg-[var(--primary)]/14 text-[var(--primary)]"
                          : "border border-red-400/40 bg-red-500/12 text-red-300"
                      }`}
                    >
                      {trust.name}&apos;s trust {trust.delta > 0 ? "+" : ""}{trust.delta}
                    </span>
                  )}
                </div>
                {reducesReserve && (
                  <p className="text-xs font-medium text-[#f4d799]">
                    This fee leaves less cash than one month of the costs shown above.
                  </p>
                )}
                {blocked && <p className="text-xs font-semibold text-red-300">{blocked}</p>}
              </div>
              <Button
                type="button"
                variant={blocked ? "outline" : "default"}
                aria-describedby={detailsId}
                disabled={weekInProgress || Boolean(blocked)}
                className="h-auto min-h-11 w-full justify-between whitespace-normal break-words px-4 py-2.5 text-left"
                onClick={(eventClick) => {
                  onChoose(index);
                  const selection = useGameStore.getState().gameState?.seasonEvents.find(({ id }) => id === event.id);
                  if (selection?.resolved && selection.choiceSelected === index) {
                    moveFocus.current = eventClick.detail === 0;
                    onRecorded?.();
                  } else {
                    setRejected(true);
                  }
                }}
              >
                <span>{choice.label}{cost ? ` · ${pounds.format(cost)}` : ""}</span>
              </Button>
            </li>
          );
        })}
      </ul>
      {rejected && <p role="status" className="text-sm text-red-300">This choice could not be recorded. Review the current week and terms.</p>}
    </div>
  );
}
