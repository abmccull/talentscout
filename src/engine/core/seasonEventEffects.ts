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

/**
 * Aggregated modifiers from all currently active season events.
 * Only reputationBonus and fatigueModifier currently affect simulation.
 * Remaining fields retain the compatibility query shape, not implemented buffs.
 */
export interface ActiveEffectModifiers {
  /** Multiplicative modifier on transfer prices (e.g., 0.3 = +30%). */
  transferPriceModifier: number;
  /** Multiplicative modifier on scouting costs (e.g., -0.4 = -40%). */
  scoutingCostModifier: number;
  /** Additive modifier on weekly fatigue change (positive = more fatigue). */
  fatigueModifier: number;
  /** Flat reputation bonus applied this week. */
  reputationBonus: number;
  /** Multiplicative modifier on youth intake quality. */
  youthIntakeModifier: number;
  /** Fraction of players unavailable (e.g., 0.15 = 15% unavailable). */
  playerAvailabilityReduction: number;
  /** Multiplicative modifier on injury risk (e.g., 0.2 = +20%). */
  injuryRiskModifier: number;
  /** Multiplicative bonus on attribute reveal quality. */
  attributeRevealBonus: number;
}

// =============================================================================
// EFFECT AGGREGATION
// =============================================================================

/**
 * Create a zero-value modifiers object (no effects active).
 */
function emptyModifiers(): ActiveEffectModifiers {
  return {
    transferPriceModifier: 0,
    scoutingCostModifier: 0,
    fatigueModifier: 0,
    reputationBonus: 0,
    youthIntakeModifier: 0,
    playerAvailabilityReduction: 0,
    injuryRiskModifier: 0,
    attributeRevealBonus: 0,
  };
}

/**
 * Accumulate a single effect into the modifiers aggregate.
 */
function accumulateEffect(
  mods: ActiveEffectModifiers,
  effect: SeasonEventEffect,
): ActiveEffectModifiers {
  const result = { ...mods };

  switch (effect.type) {
    case "transferPriceModifier":
      result.transferPriceModifier += effect.value;
      break;
    case "scoutingCostModifier":
      result.scoutingCostModifier += effect.value;
      break;
    case "fatigueModifier":
      result.fatigueModifier += effect.value;
      break;
    case "reputationBonus":
      result.reputationBonus += effect.value;
      break;
    case "youthIntake":
      result.youthIntakeModifier += effect.value;
      break;
    case "playerAvailability":
      // value is negative (reduction), flip to positive for the reduction field
      result.playerAvailabilityReduction += Math.abs(effect.value);
      break;
    case "injuryRiskModifier":
      result.injuryRiskModifier += effect.value;
      break;
    case "attributeRevealBonus":
      result.attributeRevealBonus += effect.value;
      break;
  }

  return result;
}

/**
 * Get the effective effects for a season event, considering whether a choice
 * has been made. If the event has been resolved with a choice, use that
 * choice's effects; otherwise use the event's base effects.
 */
function getEffectiveEffects(event: SeasonEvent): SeasonEventEffect[] {
  if (
    event.resolved &&
    event.choiceSelected !== undefined &&
    event.choices &&
    event.choices[event.choiceSelected]
  ) {
    return event.choices[event.choiceSelected].effects;
  }
  return event.effects ?? [];
}

/** Aggregate only effects that actually reach scout state at the weekly tick. */
export function getSupportedSeasonEventEffects(effects: readonly SeasonEventEffect[]): SeasonEventEffect[] {
  const reputation = effects.filter((effect) => effect.type === "reputationBonus")
    .reduce((total, effect) => total + effect.value, 0);
  const fatigue = effects.filter((effect) => effect.type === "fatigueModifier")
    .reduce((total, effect) => total + effect.value, 0);
  return [
    ...(reputation !== 0 ? [{ type: "reputationBonus" as const, value: reputation }] : []),
    ...(Math.round(fatigue * 10) !== 0 ? [{ type: "fatigueModifier" as const, value: fatigue }] : []),
  ];
}

/** Preserve authored indices; only real, non-dominated tradeoffs form a decision. */
export function getSeasonEventChoiceOptions(event: SeasonEvent) {
  const seen = new Set<string>();
  const options = (event.choices ?? []).flatMap((choice, index) => {
    const cost = choice.commitCost ?? 0;
    if (!Number.isSafeInteger(cost) || cost < 0) return [];
    const trust = choice.contactTrust;
    if (trust && (!trust.contactId || !Number.isSafeInteger(trust.delta) || Math.abs(trust.delta) > 3)) return [];
    const supported = getSupportedSeasonEventEffects(choice.effects ?? []);
    const signature = JSON.stringify([cost, trust && [trust.contactId, trust.delta], supported.map((effect) => [effect.type,
      effect.type === "fatigueModifier" ? Math.round(effect.value * 10) : effect.value])]);
    if (seen.has(signature)) return [];
    seen.add(signature);
    const reputation = supported.find((effect) => effect.type === "reputationBonus")?.value ?? 0;
    const fatigue = Math.round((supported.find((effect) => effect.type === "fatigueModifier")?.value ?? 0) * 10);
    return [{ choice, index, reputation, fatigue, cost, trust }];
  });
  const tradeoffs = options.filter((option) => !options.some((other) =>
    (!other.trust || !option.trust || other.trust.contactId === option.trust.contactId)
    && (other.trust?.delta ?? 0) >= (option.trust?.delta ?? 0)
    &&
    other.reputation >= option.reputation && other.fatigue <= option.fatigue && other.cost <= option.cost
    && (other.reputation > option.reputation || other.fatigue < option.fatigue || other.cost < option.cost
      || (other.trust?.delta ?? 0) > (option.trust?.delta ?? 0))));
  // Do not auto-select the winner of a decorative choice. The event's existing
  // base effects continue, and previously resolved selections remain untouched.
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
  return getSupportedSeasonEventEffects(activeEvents.flatMap(getEffectiveEffects));
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Compute the aggregated effect modifiers from all currently active season
 * events. This is a read-only query — it does not modify state.
 *
 * @param activeEvents - Events that are currently active this week.
 * @returns Aggregated modifiers for use by other systems.
 */
export function getActiveEffectModifiers(
  activeEvents: SeasonEvent[],
): ActiveEffectModifiers {
  let mods = emptyModifiers();

  for (const event of activeEvents) {
    const effects = getEffectiveEffects(event);
    for (const effect of effects) {
      mods = accumulateEffect(mods, effect);
    }
  }

  return mods;
}

/**
 * Apply season event effects to the game state. Called once per week during
 * processWeeklyTick for each active event.
 *
 * This applies the "instant" effects that modify state directly:
 * - reputationBonus: added to scout reputation
 * - fatigueModifier: adjusts scout fatigue
 *
 * Other serialized modifier types currently have no gameplay consumer and are
 * intentionally excluded from player-facing effects and decision eligibility.
 *
 * @param state        - Current game state (not mutated).
 * @param activeEvents - Events active this week.
 * @param rng          - Seeded PRNG.
 * @returns New game state with direct effects applied, plus any inbox messages.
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
    const events = activeEvents.filter(event => getEffectiveEffects(event).some(effect => effect.type === "reputationBonus"));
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
