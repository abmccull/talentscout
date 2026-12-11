/**
 * Season Event Effects — applies mechanical effects from active season events.
 *
 * This module is the bridge between the season calendar (informational) and
 * actual scout reputation and fatigue changes. Other serialized modifiers are
 * retained for save compatibility; they have no live simulation consumer.
 *
 * All functions are pure: they take state in and return new state out.
 * No React imports, no side effects.
 */

import type {
  GameState,
  SeasonEvent,
  SeasonEventChoice,
  SeasonEventEffect,
  Specialization,
  InboxMessage,
} from "./types";
import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { applyBalanceTransaction } from "@/engine/finance/expenses";
import { isSeasonalDecisionType, openContextualSeasonalDecision, seasonalContactIsAvailable } from "./seasonalDecisionContext";
import type { RNG } from "../rng/index";

// =============================================================================
// PUBLIC TYPES
// =============================================================================

import {
  getActiveEffectModifiers,
  getEffectiveSeasonEventEffects,
  type ActiveEffectModifiers,
} from "./seasonEventModifiers";

export type { ActiveEffectModifiers };
export { getActiveEffectModifiers };

const LIVE_PERCENT_PRECISION = 100;
const roundPct = (value: number): number => Math.round(value * LIVE_PERCENT_PRECISION);

/** Aggregate all seasonal effects that have live simulation consumers. */
export function getSupportedSeasonEventEffects(effects: readonly SeasonEventEffect[]): SeasonEventEffect[] {
  const reputation = effects
    .filter((effect) => effect.type === "reputationBonus")
    .reduce((total, effect) => total + effect.value, 0);
  const fatigue = effects
    .filter((effect) => effect.type === "fatigueModifier")
    .reduce((total, effect) => total + effect.value, 0);
  const scoutingCost = effects
    .filter((effect) => effect.type === "scoutingCostModifier")
    .reduce((total, effect) => total + effect.value, 0);
  const reveal = effects
    .filter((effect) => effect.type === "attributeRevealBonus")
    .reduce((total, effect) => total + effect.value, 0);
  const transferPrice = effects
    .filter((effect) => effect.type === "transferPriceModifier")
    .reduce((total, effect) => total + effect.value, 0);
  const youthIntake = effects
    .filter((effect) => effect.type === "youthIntake")
    .reduce((total, effect) => total + effect.value, 0);
  const availability = effects
    .filter((effect) => effect.type === "playerAvailability")
    .reduce((total, effect) => total + effect.value, 0);

  return [
    ...(reputation !== 0 ? [{ type: "reputationBonus" as const, value: reputation }] : []),
    ...(Math.round(fatigue * 10) !== 0 ? [{ type: "fatigueModifier" as const, value: fatigue }] : []),
    ...(roundPct(scoutingCost) !== 0 ? [{ type: "scoutingCostModifier" as const, value: scoutingCost }] : []),
    ...(roundPct(reveal) !== 0 ? [{ type: "attributeRevealBonus" as const, value: reveal }] : []),
    ...(roundPct(transferPrice) !== 0 ? [{ type: "transferPriceModifier" as const, value: transferPrice }] : []),
    ...(roundPct(youthIntake) !== 0 ? [{ type: "youthIntake" as const, value: youthIntake }] : []),
    ...(roundPct(availability) !== 0 ? [{ type: "playerAvailability" as const, value: availability }] : []),
  ];
}

/** Preserve authored indices; only real, non-dominated tradeoffs across live effects form a decision. */
export function getSeasonEventChoiceOptions(event: SeasonEvent) {
  const seen = new Set<string>();
  const options = (event.choices ?? []).flatMap((choice, index) => {
    const cost = choice.commitCost ?? 0;
    if (!Number.isSafeInteger(cost) || cost < 0) return [];
    const trust = choice.contactTrust;
    if (trust && (!trust.contactId || !Number.isSafeInteger(trust.delta) || Math.abs(trust.delta) > 3)) return [];
    const supported = getSupportedSeasonEventEffects(choice.effects ?? []);
    const signature = JSON.stringify([cost, trust && [trust.contactId, trust.delta], supported.map((effect) => [
      effect.type,
      effect.type === "fatigueModifier"
        ? Math.round(effect.value * 10)
        : effect.type === "reputationBonus"
          ? effect.value
          : roundPct(effect.value),
    ])]);
    if (seen.has(signature)) return [];
    seen.add(signature);
    const getVal = (type: SeasonEventEffect["type"]) =>
      supported.find((effect) => effect.type === type)?.value ?? 0;
    return [{
      choice,
      index,
      reputation: getVal("reputationBonus"),
      fatigue: Math.round(getVal("fatigueModifier") * 10),
      scoutingCost: roundPct(getVal("scoutingCostModifier")),
      reveal: roundPct(getVal("attributeRevealBonus")),
      transferPrice: roundPct(getVal("transferPriceModifier")),
      youthIntake: roundPct(getVal("youthIntake")),
      availability: roundPct(getVal("playerAvailability")),
      cost,
      trust,
    }];
  });
  const tradeoffs = options.filter((option) => !options.some((other) => {
    const sameOrNoTrust = (!other.trust || !option.trust || other.trust.contactId === option.trust.contactId)
      && (other.trust?.delta ?? 0) >= (option.trust?.delta ?? 0);
    if (!sameOrNoTrust) return false;
    // Lower cost, lower fatigue, lower scoutingCost, higher reputation/reveal/youthIntake/availability.
    // Transfer price direction depends on buyer vs seller posture, so differing transferPrice is never dominated.
    if (other.transferPrice !== option.transferPrice) return false;
    const atLeastAsGood =
      other.reputation >= option.reputation
      && other.fatigue <= option.fatigue
      && other.cost <= option.cost
      && other.scoutingCost <= option.scoutingCost
      && other.reveal >= option.reveal
      && other.youthIntake >= option.youthIntake
      && other.availability >= option.availability;
    if (!atLeastAsGood) return false;
    return other.reputation > option.reputation
      || other.fatigue < option.fatigue
      || other.cost < option.cost
      || other.scoutingCost < option.scoutingCost
      || other.reveal > option.reveal
      || other.youthIntake > option.youthIntake
      || other.availability > option.availability
      || (other.trust?.delta ?? 0) > (option.trust?.delta ?? 0);
  }));
  return tradeoffs.length > 1 ? tradeoffs.map(({ choice, index }) => ({ choice, index })) : [];
}

export function canAffordSeasonEventChoice(choice: SeasonEventChoice, balance: number | undefined): boolean {
  const cost = choice.commitCost ?? 0;
  return cost === 0 || (balance !== undefined && balance >= cost);
}

export function seasonEventChoiceBlockReason(
  state: Pick<GameState, "currentSeason" | "currentWeek" | "contacts" | "finances">,
  choice: SeasonEventChoice,
): string | undefined {
  if (!canAffordSeasonEventChoice(choice, state.finances?.balance)) return "Insufficient cash for this choice.";
  const trust = choice.contactTrust;
  if (trust && !seasonalContactIsAvailable(state, state.contacts?.[trust.contactId])) {
    return `${trust.name} is no longer available for this choice.`;
  }
}

/** Open the inbox action on the date the scout can actually act, without using the football RNG. */
export function offerSeasonEventDecisions(state: GameState): GameState {
  const active = state.seasonEvents.filter((event) => event?.decisionPrompt
    && canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization));
  if (active.length === 0) return state;
  const existing = new Set(state.inbox.map((message) => message.id));
  const contextual = new Map<string, SeasonEvent>();
  const offers = active.flatMap((event): InboxMessage[] => {
    const id = `season-decision-open:${event.id}`;
    if (existing.has(id)) return [];
    if (event.id === `se_${state.currentSeason}_${event.type}_${event.startWeek}`) {
      const prepared = openContextualSeasonalDecision(state, event);
      if (prepared !== event) contextual.set(event.id, prepared);
    }
    return [{
      id,
      type: "event",
      title: `${event.name} — Choice available`,
      body: event.decisionPrompt!,
      week: state.currentWeek,
      season: state.currentSeason,
      read: false,
      actionRequired: true,
      relatedId: event.id,
      relatedEntityType: "seasonEvent",
    }];
  });
  return offers.length ? {
    ...state,
    inbox: [...state.inbox, ...offers],
    seasonEvents: contextual.size ? state.seasonEvents.map(event => contextual.get(event.id) ?? event) : state.seasonEvents,
  } : state;
}

export function canResolveSeasonEvent(
  event: SeasonEvent,
  currentWeek: number,
  specialization?: Specialization,
): boolean {
  return !event.resolved
    && currentWeek >= event.startWeek && currentWeek <= event.endWeek
    && getSeasonEventChoiceOptions(event).length > 1
    && (!(event.relevantSpecializations?.length)
      || (specialization !== undefined && event.relevantSpecializations.includes(specialization)));
}

/** Aggregate before rounding fatigue, matching the actual combined weekly effect. */
export function getActiveSeasonEventDisplayEffects(activeEvents: SeasonEvent[]): SeasonEventEffect[] {
  return getSupportedSeasonEventEffects(activeEvents.flatMap(getEffectiveSeasonEventEffects));
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Apply season event effects to the game state. Called once per week during
 * processWeeklyTick for each active event.
 *
 * Direct instant state updates (reputationBonus, fatigueModifier) apply here;
 * scoutingCostModifier, attributeRevealBonus, transferPriceModifier, youthIntake,
 * and playerAvailability are consumed live by their respective simulation subsystems.
 */
export function applySeasonEventEffects(
  state: GameState,
  activeEvents: SeasonEvent[],
  rng: RNG,
): { state: GameState; messages: InboxMessage[] } {
  if (activeEvents.length === 0) {
    return { state, messages: [] };
  }

  const mods = getActiveEffectModifiers(activeEvents);
  const messages: InboxMessage[] = [];

  // Apply direct state modifications
  let updatedScout = { ...state.scout };

  // Reputation bonus (clamped to [0, 100])
  if (mods.reputationBonus !== 0) {
    const events = activeEvents.filter(event => getEffectiveSeasonEventEffects(event).some(effect => effect.type === "reputationBonus"));
    updatedScout = recordReputationChange(updatedScout, {
      ...careerDate(state), id: `season-events:${state.currentSeason}:${state.currentWeek}`,
      label: events.map(event => event.name).join(" · ") || "Season event",
    }, mods.reputationBonus);
  }

  // Fatigue modifier (clamped to [0, 100])
  if (mods.fatigueModifier !== 0) {
    const fatigueChange = Math.round(mods.fatigueModifier * 10);
    updatedScout = {
      ...updatedScout,
      fatigue: Math.min(
        100,
        Math.max(0, updatedScout.fatigue + fatigueChange),
      ),
    };
  }

  // Generate notification messages for events with unresolved choices
  for (const event of activeEvents) {
    if (!event.decisionPrompt && event.choices && event.choices.length > 0 && !event.resolved) {
      // Only send a message on the first week the event is active
      if (state.currentWeek === event.startWeek) {
        const choiceId = `se_choice_${rng.nextInt(100000, 999999)}`;
        const actionable = canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization);
        messages.push({
          id: choiceId,
          type: "event",
          title: actionable ? `${event.name} — Decision Required` : event.name,
          body: actionable
            ? `${event.description}. You have a decision to make regarding your scouting strategy during this period.`
            : `${event.description}. Check your planner for scheduled activities.`,
          week: state.currentWeek,
          season: state.currentSeason,
          read: false,
          actionRequired: actionable,
          relatedId: event.id,
          relatedEntityType: "seasonEvent",
        });
      }
    }
  }

  const chosen = activeEvents.flatMap((event) => {
    if (!event.decisionPrompt || !event.resolved || event.choiceSelected === undefined) return [];
    const choice = event.choices?.[event.choiceSelected];
    return choice ? [`${event.name} · ${choice.label}`] : [];
  });
  if (chosen.length) {
    const signed = (delta: number) => delta > 0 ? `+${delta}` : String(delta);
    const reputation = signed(updatedScout.reputation - state.scout.reputation);
    const fatigue = signed(updatedScout.fatigue - state.scout.fatigue);
    messages.push({
      id: `season-decision-settled:${state.currentSeason}:${state.currentWeek}`,
      type: "event",
      title: "Seasonal adjustments applied",
      body: `${chosen.join("; ")}. Week ${state.currentWeek}'s calendar applied ${reputation} reputation and ${fatigue} fatigue in total. Other work this week can also change your standing and fatigue.`,
      week: state.currentWeek,
      season: state.currentSeason,
      read: false,
      actionRequired: false,
    });
  }

  const newState: GameState = {
    ...state,
    scout: updatedScout,
  };

  return { state: newState, messages };
}

/**
 * Resolve a season event by selecting one of its choices.
 * The choice's effects replace the event's base effects for the remainder
 * of the event's active period.
 *
 * @param state       - Current game state (not mutated).
 * @param eventId     - ID of the season event to resolve.
 * @param choiceIndex - Index of the chosen option in the event's choices array.
 * @returns New game state with the event marked as resolved.
 */
export function resolveSeasonEventChoice(
  state: GameState,
  eventId: string,
  choiceIndex: number,
): GameState {
  const eventIndex = state.seasonEvents.findIndex((e) => e.id === eventId);
  if (eventIndex === -1) return state;

  const event = state.seasonEvents[eventIndex];

  // Cannot resolve if already resolved or no choices available
  if (!canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization)) return state;
  if (!event.choices || choiceIndex < 0 || choiceIndex >= event.choices.length) {
    return state;
  }
  const selected = getSeasonEventChoiceOptions(event).find((option) => option.index === choiceIndex)?.choice;
  if (!selected || seasonEventChoiceBlockReason(state, selected)) return state;

  const trust = selected.contactTrust;
  const contact = trust && state.contacts[trust.contactId];
  const trustBefore = contact ? contact.trustLevel ?? contact.relationship : 0;
  const trustAfter = trust && contact ? Math.min(100, Math.max(0, trustBefore + trust.delta)) : trustBefore;
  const trustChange = trustAfter - trustBefore;

  const updatedEvent: SeasonEvent = {
    ...event,
    resolved: true,
    choiceSelected: choiceIndex,
    ...(trust && { appliedContactTrust: trustChange }),
  };

  const updatedEvents = [...state.seasonEvents];
  updatedEvents[eventIndex] = updatedEvent;
  const cost = selected.commitCost ?? 0;
  const finances = cost && state.finances ? applyBalanceTransaction(
    state.finances, -cost, state.currentWeek, state.currentSeason, `${event.name} · ${selected.label}`, `season-decision:${event.id}`, undefined, "operatingCost",
  ) : state.finances;
  const committed = {
    ...state, seasonEvents: updatedEvents,
    ...(cost && { finances }),
    ...(contact && trustChange !== 0 && { contacts: { ...state.contacts, [contact.id]: { ...contact, trustLevel: trustAfter } } }),
  };
  if (!event.decisionPrompt) return committed;

  const decisionId = `season-event:${event.id}`;
  const nowDate = { season: state.currentSeason, week: state.currentWeek };
  const factId = `fact:${decisionId}:resolved`;
  const supportedSelectedEffects = getSupportedSeasonEventEffects(selected.effects);
  const reputationDelta = supportedSelectedEffects.find((eff) => eff.type === "reputationBonus")?.value;
  const fatigueModifier = supportedSelectedEffects.find((eff) => eff.type === "fatigueModifier")?.value;
  const fatigueDelta = fatigueModifier !== undefined ? Math.round(fatigueModifier * 10) : undefined;
  const updatedConsequenceState = state.consequenceState
    ? {
        ...state.consequenceState,
        decisions: {
          ...state.consequenceState.decisions,
          [decisionId]: {
            id: decisionId,
            source: { kind: "seasonEvent", id: event.type },
            offeredAt: { season: state.currentSeason, week: event.startWeek },
            deadlineAt: { season: state.currentSeason, week: event.endWeek },
            status: "resolved" as const,
            selectedOptionId: `choice-${choiceIndex}`,
            selectedAt: nowDate,
            resolvedAt: nowDate,
            selectionKind: "player" as const,
            visibility: "stakeholders" as const,
            stakeholders: contact ? [{ kind: "contact", id: contact.id }] : [],
            options: (event.choices ?? []).map((opt, idx) => ({
              id: `choice-${idx}`,
              label: opt.label,
              knownTradeoffs: opt.description ? [opt.description] : [],
              immediateEffects: [],
              scheduledConsequences: [],
            })),
            defaultOptionId: "choice-0",
            outcomeRoll: 0,
            consequenceIds: [],
            metadata: {
              title: event.name,
              premise: event.decisionPrompt,
              eventType: event.type,
              ...(event.decisionContext?.evidence?.playerId
                ? { playerId: event.decisionContext.evidence.playerId }
                : {}),
              ...(event.decisionContext?.evidence?.reportId
                ? { reportId: event.decisionContext.evidence.reportId }
                : {}),
            },
          },
        },
        facts: {
          ...state.consequenceState.facts,
          [factId]: {
            id: factId,
            kind: "SeasonalEventResolution",
            subject: { kind: "seasonEvent", id: event.type },
            value: {
              eventName: event.name,
              eventType: event.type,
              choiceLabel: selected.label,
              posture: selected.posture ?? null,
              cost,
              trustChange,
              ...(reputationDelta !== undefined ? { reputationDelta } : {}),
              ...(fatigueDelta !== undefined ? { fatigueDelta } : {}),
            },
            observedAt: nowDate,
            visibility: "stakeholders" as const,
            sourceDecisionId: decisionId,
          },
        },
      }
    : state.consequenceState;

  const paid = cost ? ` You paid £${cost.toLocaleString("en-GB")} on commitment.` : "";
  const relationship = trust
    ? ` ${trust.name}'s trust changed by ${trustChange > 0 ? "+" : ""}${trustChange}.` : "";
  const duration = state.currentWeek < event.endWeek ? ` through Week ${event.endWeek}` : "";
  const receipt: InboxMessage = {
    id: `season-decision-commit:${event.id}`,
    type: "event",
    title: `${event.name} — Choice recorded`,
    body: `You chose “${selected.label}”.${paid}${relationship} The selected weekly adjustments apply at the close of Week ${state.currentWeek}${duration}.`,
    week: state.currentWeek,
    season: state.currentSeason,
    read: false,
    actionRequired: false,
    relatedId: event.id,
    relatedEntityType: "seasonEvent",
  };
  return {
    ...committed,
    ...(updatedConsequenceState && { consequenceState: updatedConsequenceState }),
    ...(selected.posture && isSeasonalDecisionType(event.type) && { seasonalDecisionMemory: {
      ...state.seasonalDecisionMemory,
      [event.type]: {
        season: state.currentSeason, week: state.currentWeek, label: selected.label, posture: selected.posture,
        ...(selected.sharedEvidence && { sharedEvidence: true }),
        ...(event.decisionContext?.evidence && {
          playerId: event.decisionContext.evidence.playerId, reportId: event.decisionContext.evidence.reportId,
        }),
        ...(event.decisionContext?.contact && { contactId: event.decisionContext.contact.id }),
      },
    } }),
    inbox: [...state.inbox.map((message) =>
      message.id === `season-decision-open:${event.id}` ? { ...message, read: true, actionRequired: false } : message), receipt],
  };
}
