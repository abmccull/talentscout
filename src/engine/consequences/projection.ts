import { careerDate, reconcileReputation } from "../career/reputationJournal";
import type { Contact, GameState, Scout } from "@/engine/core/types";
import type {
  ConsequenceCondition,
  ConsequenceEffect,
  ConsequenceEngineState,
} from "./types";

export type ScoutConsequenceMetricKey =
  | "scout:reputation"
  | "scout:fatigue"
  | "scout:clubTrust"
  | "scout:specializationReputation"
  | "scout:persuasion";

export type ContactConsequenceMetricName = "relationship" | "trust" | "loyalty" | "reliability";
export type ContactConsequenceMetricKey =
  `contact:${string}:${ContactConsequenceMetricName}`;
export type EmployeeConsequenceMetricKey = `employee:${string}:morale`;
export type RivalConsequenceMetricKey = `rival:${string}:aggressiveness`;
export type KnownConsequenceMetricKey =
  | ScoutConsequenceMetricKey
  | ContactConsequenceMetricKey
  | EmployeeConsequenceMetricKey
  | RivalConsequenceMetricKey;

const SCOUT_METRICS: Record<
  Exclude<ScoutConsequenceMetricKey, "scout:persuasion">,
  keyof Pick<Scout, "reputation" | "fatigue" | "clubTrust" | "specializationReputation">
> = {
  "scout:reputation": "reputation",
  "scout:fatigue": "fatigue",
  "scout:clubTrust": "clubTrust",
  "scout:specializationReputation": "specializationReputation",
};

type ProjectedScoutMetricKey = keyof typeof SCOUT_METRICS;

interface ContactMetricTarget {
  contactId: string;
  metric: ContactConsequenceMetricName;
}

function employeeMetricTarget(metricKey: string): string | undefined {
  return /^employee:(.+):morale$/.exec(metricKey)?.[1];
}

function rivalMetricTarget(metricKey: string): string | undefined {
  return /^rival:(.+):aggressiveness$/.exec(metricKey)?.[1];
}

function contactMetricTarget(metricKey: string): ContactMetricTarget | undefined {
  const match = /^contact:(.+):(relationship|trust|loyalty|reliability)$/.exec(metricKey);
  if (!match) return undefined;
  return {
    contactId: match[1],
    metric: match[2] as ContactConsequenceMetricName,
  };
}

function isScoutMetricKey(metricKey: string): metricKey is ScoutConsequenceMetricKey {
  return metricKey === "scout:persuasion"
    || Object.prototype.hasOwnProperty.call(SCOUT_METRICS, metricKey);
}

function isProjectedScoutMetricKey(metricKey: string): metricKey is ProjectedScoutMetricKey {
  return Object.prototype.hasOwnProperty.call(SCOUT_METRICS, metricKey);
}

function boundedMetric(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function boundedReputation(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 1_000) / 1_000;
}

function boundedAttribute(value: number): number {
  return Math.round(Math.min(20, Math.max(1, value)));
}

function authoritativeContactMetric(
  contact: Contact,
  metric: ContactConsequenceMetricName,
): number {
  switch (metric) {
    case "relationship":
      return contact.relationship;
    case "trust":
      return contact.trustLevel ?? contact.relationship;
    case "loyalty":
      return contact.loyalty ?? 50;
    case "reliability":
      return contact.reliability;
  }
}

function metricKeysInEffect(effect: ConsequenceEffect): string[] {
  return effect.type === "adjustMetric" ? [effect.metricKey] : [];
}

function metricKeysInCondition(condition: ConsequenceCondition): string[] {
  return condition.type === "metricAtLeast" || condition.type === "metricAtMost"
    ? [condition.metricKey]
    : [];
}

/**
 * Include metrics already present in the projection plus those referenced by
 * pending work. The latter is important for delayed effects which were
 * scheduled without first seeding a metric value.
 */
function referencedMetricKeys(state: ConsequenceEngineState): Set<string> {
  const keys = new Set(Object.keys(state.metrics));
  for (const decision of Object.values(state.decisions)) {
    if (decision.status !== "offered") continue;
    for (const option of decision.options) {
      for (const effect of option.immediateEffects) {
        for (const key of metricKeysInEffect(effect)) keys.add(key);
      }
      for (const consequence of option.scheduledConsequences) {
        for (const effect of consequence.effects) {
          for (const key of metricKeysInEffect(effect)) keys.add(key);
        }
      }
    }
  }
  for (const consequence of Object.values(state.consequences)) {
    if (consequence.status !== "pending") continue;
    for (const effect of consequence.effects) {
      for (const key of metricKeysInEffect(effect)) keys.add(key);
    }
    for (const condition of consequence.conditions) {
      for (const key of metricKeysInCondition(condition)) keys.add(key);
    }
  }
  return keys;
}

/**
 * Rebase known domain metrics on the current authoritative GameState before a
 * due consequence is processed. Unknown engine-local metrics remain intact.
 */
export function synchronizeConsequenceMetrics(
  gameState: GameState,
  consequenceState: ConsequenceEngineState = gameState.consequenceState,
): ConsequenceEngineState {
  let changed = false;
  const metrics = { ...consequenceState.metrics };

  for (const metricKey of referencedMetricKeys(consequenceState)) {
    let authoritativeValue: number | undefined;
    if (metricKey === "scout:persuasion") {
      authoritativeValue = gameState.scout.attributes?.persuasion ?? 10;
    } else if (isProjectedScoutMetricKey(metricKey)) {
      authoritativeValue = gameState.scout[SCOUT_METRICS[metricKey]];
    } else {
      const target = contactMetricTarget(metricKey);
      const contact = target ? gameState.contacts[target.contactId] : undefined;
      if (target && contact) {
        authoritativeValue = authoritativeContactMetric(contact, target.metric);
      } else {
        const employeeId = employeeMetricTarget(metricKey);
        const employee = employeeId
          ? gameState.finances?.employees.find((candidate) => candidate.id === employeeId)
          : undefined;
        const rivalId = rivalMetricTarget(metricKey);
        const rival = rivalId ? gameState.rivalScouts[rivalId] : undefined;
        if (employee) authoritativeValue = employee.morale;
        if (rival) authoritativeValue = rival.aggressiveness * 100;
      }
    }
    if (authoritativeValue === undefined || metrics[metricKey] === authoritativeValue) {
      continue;
    }
    metrics[metricKey] = authoritativeValue;
    changed = true;
  }

  return changed ? { ...consequenceState, metrics } : consequenceState;
}

/**
 * Apply the normalized consequence metric projection to real gameplay state.
 * Only explicitly typed keys are allowed to mutate GameState.
 */
export function projectConsequenceMetrics(
  gameState: GameState,
  consequenceState: ConsequenceEngineState,
  appliedIds: readonly string[] = [],
  sourceRecords = consequenceState,
): GameState {
  let scout = gameState.scout;
  let contacts = gameState.contacts;
  let finances = gameState.finances;
  let rivalScouts = gameState.rivalScouts;

  for (const [metricKey, rawValue] of Object.entries(consequenceState.metrics)) {
    if (!Number.isFinite(rawValue)) continue;
    const value = metricKey === "scout:reputation"
      ? boundedReputation(rawValue)
      : metricKey === "scout:persuasion"
        ? boundedAttribute(rawValue)
      : boundedMetric(rawValue);
    if (metricKey === "scout:persuasion") {
      const nextAttributes = {
        ...(scout.attributes ?? {} as Partial<Scout["attributes"]>),
        persuasion: value,
      } as Scout["attributes"];
      if (scout.attributes?.persuasion !== value) {
        scout = { ...scout, attributes: nextAttributes };
      }
      continue;
    }
    if (isProjectedScoutMetricKey(metricKey)) {
      const field = SCOUT_METRICS[metricKey];
      if (scout[field] !== value) {
        if (field === "reputation") {
          const reasons = new Set<string>();
          for (const id of appliedIds) {
            const effect = sourceRecords.consequences[id];
            if (!effect?.effects.some(item => item.type === "adjustMetric" && item.metricKey === metricKey)) continue;
            const decision = sourceRecords.decisions[effect.decisionId];
            const option = decision?.options.find(item => item.id === decision.selectedOptionId);
            if (option) reasons.add(option.label);
          }
          scout = reconcileReputation({ ...scout, reputation: value }, careerDate(gameState),
            [...reasons].join(" · ") || "Outcome of a scouting decision", scout.reputation);
        } else {
          scout = { ...scout, [field]: value };
        }
      }
      continue;
    }

    const target = contactMetricTarget(metricKey);
    if (target) {
      const contact = contacts[target.contactId];
      if (!contact) continue;
      const field: "relationship" | "trustLevel" | "loyalty" | "reliability" = target.metric === "trust"
        ? "trustLevel"
        : target.metric;
      const relationship = target.metric === "relationship" ? value : contact.relationship;
      if (contact[field] === value && contact.dormant === (relationship <= 20)) continue;
      const updatedContact: Contact = {
        ...contact,
        [field]: value,
        dormant: relationship <= 20,
      };
      if (contacts === gameState.contacts) contacts = { ...contacts };
      contacts[target.contactId] = updatedContact;
      continue;
    }

    const employeeId = employeeMetricTarget(metricKey);
    if (employeeId && finances) {
      const employeeIndex = finances.employees.findIndex((employee) => employee.id === employeeId);
      if (employeeIndex < 0 || finances.employees[employeeIndex]?.morale === value) continue;
      const employees = [...finances.employees];
      employees[employeeIndex] = { ...employees[employeeIndex], morale: value };
      finances = { ...finances, employees };
      continue;
    }

    const rivalId = rivalMetricTarget(metricKey);
    const rival = rivalId ? rivalScouts[rivalId] : undefined;
    if (rivalId && rival) {
      const aggressiveness = value / 100;
      if (rival.aggressiveness === aggressiveness) continue;
      if (rivalScouts === gameState.rivalScouts) rivalScouts = { ...rivalScouts };
      rivalScouts[rivalId] = { ...rival, aggressiveness };
    }
  }

  if (
    consequenceState === gameState.consequenceState
    && scout === gameState.scout
    && contacts === gameState.contacts
    && finances === gameState.finances
    && rivalScouts === gameState.rivalScouts
  ) return gameState;

  return {
    ...gameState,
    consequenceState,
    scout,
    contacts,
    finances,
    rivalScouts,
  };
}
