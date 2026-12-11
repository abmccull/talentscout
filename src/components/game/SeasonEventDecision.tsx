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
    <div className="min-w-0 space-y-3 break-words">
      {event.decisionPrompt && <p className="text-sm leading-relaxed">{event.decisionPrompt}</p>}
      {event.decisionContext?.notes.length ? (
        <ul aria-label="What shapes these choices" className="space-y-1 text-meta text-quiet">
          {event.decisionContext.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <p className="text-sm font-semibold">Choose before you advance Week {event.endWeek}.</p>
      <p className="text-meta text-quiet">
        {singleWeek
          ? "Weekly effects apply when you finish this week."
          : `Weekly effects start when you finish this week and run through Week ${event.endWeek}.`}
        {" "}If you skip this choice, the usual calendar effect applies. {effectSummary(event.effects ?? [])}.
      </p>
      <p className="text-meta text-quiet flex flex-wrap gap-x-3 gap-y-1">
        {reputation !== undefined && <span>Reputation {formatStanding(reputation)}</span>}
        {fatigue !== undefined && <span>Fatigue {Math.round(fatigue)}/100</span>}
        {showBalance && balance !== undefined && <span>Cash {pounds.format(balance)}</span>}
        {showBalance && monthlyCashCosts !== undefined && <span>Monthly costs at opening {pounds.format(monthlyCashCosts)}</span>}
      </p>
      {weekInProgress && <p className="text-sm">Weekly planning is locked. This choice cannot be recorded now.</p>}
      <ul className="m-0 grid list-none gap-2 p-0" aria-label="Season decision choices">
        {choices.map(({ choice, index }) => {
          const detailsId = `${id}-terms-${index}`;
          const cost = choice.commitCost ?? 0;
          const blocked = state ? seasonEventChoiceBlockReason(state, choice) : undefined;
          const trust = choice.contactTrust;
          const reducesReserve = cost > 0 && balance !== undefined && monthlyCashCosts !== undefined
            && balance >= cost && balance - cost < monthlyCashCosts;
          return (
            <li key={index} className="min-w-0 space-y-2 border-t border-[var(--border)] py-2">
              <div id={detailsId} className="text-meta text-quiet space-y-1">
                <p>{choice.description}</p>
                <p>{effectSummary(choice.effects)}.</p>
                <p>{cost ? `${pounds.format(cost)} paid when you choose.` : "No cash cost."}</p>
                {reducesReserve && <p>This fee leaves less cash than one month of the costs shown above.</p>}
                {trust && <p>{trust.name}&apos;s trust can change by {trust.delta > 0 ? "+" : ""}{trust.delta} when you choose.</p>}
                {blocked && <p>{blocked}</p>}
              </div>
              <Button
                type="button"
                variant="outline"
                aria-describedby={detailsId}
                disabled={weekInProgress || Boolean(blocked)}
                className="h-auto min-h-11 w-full justify-start whitespace-normal break-words px-3 py-2 text-left"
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
                {choice.label}{cost ? ` · ${pounds.format(cost)}` : ""}
              </Button>
            </li>
          );
        })}
      </ul>
      {rejected && <p role="status" className="text-sm">This choice could not be recorded. Review the current week and terms.</p>}
    </div>
  );
}
