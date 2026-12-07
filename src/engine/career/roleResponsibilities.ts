import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { createConsequenceEngineState } from "@/engine/consequences";
import type { WorldFact } from "@/engine/consequences/types";
import type { AgencyEmployee, ClientRelationship, GameDate, GameState, InboxMessage, ObservationContext } from "@/engine/core/types";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { getScoutingSourceKey } from "@/engine/scout/abilityProjection";
import { professionalDeliveries } from "./professionalDeliveries";
import { deriveCareerRolePackage, type CareerRolePackage } from "./rolePackages";

const FIELD_CONTEXTS = new Set<ObservationContext>([
  "liveMatch", "trainingGround", "academyVisit", "youthTournament", "schoolMatch", "grassrootsTournament",
  "streetFootball", "academyTrialDay", "youthFestival", "reserveMatch", "trialMatch", "followUpSession",
]);

interface RoleWorkSummary {
  fieldVisits: string[];
  discoveryCount: number;
  relationships: string[];
  deliveries: ReturnType<typeof professionalDeliveries>;
  leadership: { worked: string[]; delivered: string[]; missed: string[] };
  staffReviews: Map<string, string>;
}

interface RoleResolution {
  title: string;
  body: string;
  outcome: "success" | "warning";
  reputationDelta?: number;
  clubTrustDelta?: number;
  specializationDelta?: number;
  clientDelta?: number;
  employeeMoraleDelta?: number;
  affectedClientClubId?: string;
  affectedEmployeeId?: string;
  tags: string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function summarizeWeek(beforeWeek: GameState, state: GameState, rolePackage: CareerRolePackage): RoleWorkSummary {
  const week = careerDate(beforeWeek);
  const thisWeek = (date?: GameDate) => date?.season === week.season && date.week === week.week;
  const sameEmployer = state.scout.careerPath === "club" && Boolean(state.scout.currentClubId)
    && state.scout.currentClubId === beforeWeek.scout.currentClubId;
  const fieldVisits = new Set<string>();
  const relationships: string[] = [];
  if (hasTrack(rolePackage, "territory")) {
    for (const observation of Object.values(state.observations ?? {})) {
      if (observation.scoutId === state.scout.id && FIELD_CONTEXTS.has(observation.context) && thisWeek(observation)) {
        fieldVisits.add(getScoutingSourceKey(observation) ?? observation.id);
      }
    }
    for (const contact of Object.values(state.contacts ?? {})) {
      const met = contact.interactionHistory?.some(entry => entry.type === "meeting" && thisWeek(entry.occurredAt));
      if (met) relationships.push(contact.id);
    }
  }
  const discoveryCount = fieldVisits.size;
  if (hasTrack(rolePackage, "territory")) {
    for (const entry of Object.values(state.reflectionJournal ?? {})) {
      if (thisWeek(entry) && (entry.fieldAccounts?.length || entry.attendedPassages?.length)) {
        fieldVisits.add(entry.watchSourceId ?? entry.sessionId);
      }
    }
  }

  const leadership: RoleWorkSummary["leadership"] = { worked: [], delivered: [], missed: [] };
  if (sameEmployer && hasTrack(rolePackage, "leadership")) {
    for (const responsibility of Object.values(state.leadershipPortfolio?.responsibilities ?? {})) {
      if (responsibility.clubId && responsibility.clubId !== state.scout.currentClubId) continue;
      if ((responsibility.choice === "own" || responsibility.choice === "delegate")
        && thisWeek({ season: responsibility.choiceSeason ?? -1, week: responsibility.choiceWeek ?? -1 })) {
        leadership.worked.push(responsibility.id);
      }
      if (thisWeek({ season: responsibility.resolvedSeason ?? -1, week: responsibility.resolvedWeek ?? -1 })) {
        if (responsibility.status === "succeeded") leadership.delivered.push(responsibility.id);
        if (responsibility.status === "failed") leadership.missed.push(responsibility.id);
      }
      if ((responsibility.status === "open" || responsibility.status === "deferred")
        && gameDateOrdinal({ season: responsibility.dueSeason, week: responsibility.dueWeek }) <= gameDateOrdinal(week)) {
        leadership.missed.push(responsibility.id);
      }
    }
  }

  const staffReviews = new Map<string, string>();
  if (hasTrack(rolePackage, "staff")) {
    for (const product of state.finances?.staffWorkProducts ?? []) {
      if (product.reviewerId === state.scout.id
        && thisWeek({ season: product.reviewedSeason ?? -1, week: product.reviewedWeek ?? -1 })) {
        staffReviews.set(product.employeeId, product.id);
      }
    }
  }
  const deliveries = hasTrack(rolePackage, "business") ? professionalDeliveries(state, state.finances, thisWeek) : [];
  return { fieldVisits: [...fieldVisits], discoveryCount, relationships, deliveries, leadership, staffReviews };
}

function weakestActiveClient(
  clientRelationships: readonly ClientRelationship[] | undefined,
): ClientRelationship | undefined {
  return (clientRelationships ?? [])
    .filter((client) => client.status === "active" || client.status === "cooling")
    .slice()
    .sort((left, right) =>
      left.satisfaction - right.satisfaction
      || left.tenureWeeks - right.tenureWeeks
      || left.clubId.localeCompare(right.clubId)
    )[0];
}

function lowestMoraleEmployee(
  employees: readonly AgencyEmployee[] | undefined,
): AgencyEmployee | undefined {
  return (employees ?? [])
    .slice()
    .sort((left, right) => left.morale - right.morale || left.id.localeCompare(right.id))[0];
}

function hasTrack(rolePackage: CareerRolePackage, track: CareerRolePackage["responsibilities"][number]["track"]): boolean {
  return rolePackage.responsibilities.some((responsibility) => responsibility.track === track);
}

function evaluateClubRole(
  rolePackage: CareerRolePackage,
  work: RoleWorkSummary,
): RoleResolution | undefined {
  if (work.leadership.delivered.length > 0) {
    return {
      title: "Leadership work changed outcomes",
      body: "A scouting responsibility you owned or delegated reached a successful outcome for your club.",
      outcome: "success",
      clubTrustDelta: 1,
      specializationDelta: 1,
      reputationDelta: rolePackage.stage === "executive" ? 1 : 0,
      tags: ["career-role", "leadership", "delivered"],
    };
  }
  if (work.leadership.missed.length > 0) {
    return {
      title: "A leadership responsibility was missed",
      body: "A department responsibility reached its deadline without a successful outcome.",
      outcome: "warning",
      reputationDelta: -1,
      clubTrustDelta: -1,
      tags: ["career-role", "leadership", "missed"],
    };
  }
  if (hasTrack(rolePackage, "territory") && work.leadership.worked.length === 0) {
    if (work.fieldVisits.length === 0) {
      return {
        title: "Territory lane went stale",
        body: "Your remit includes owning a scouting lane. This week produced no new firsthand coverage.",
        outcome: "warning",
        clubTrustDelta: -1,
        tags: ["career-role", "territory", "stale"],
      };
    }
    if (work.discoveryCount > 0 && (work.relationships.length > 0 || work.fieldVisits.length > 1)) {
      return {
        title: "Territory ownership paid off",
        body: "You recorded firsthand evidence and supported it with a substantive contact meeting or another visit.",
        outcome: "success",
        clubTrustDelta: work.relationships.length > 0 ? 1 : 0,
        specializationDelta: 1,
        tags: ["career-role", "territory", "edge"],
      };
    }
  }
  return undefined;
}

function evaluateIndependentRole(
  state: GameState,
  rolePackage: CareerRolePackage,
  work: RoleWorkSummary,
  week: GameDate,
): RoleResolution | undefined {
  const finances = state.finances;
  if (!finances) return undefined;
  const lowestEmployee = lowestMoraleEmployee(finances.employees);
  if (hasTrack(rolePackage, "staff") && lowestEmployee && lowestEmployee.morale < 45
    && !work.staffReviews.has(lowestEmployee.id)) {
    return {
      title: "Staff quality debt is accumulating",
      body: `${lowestEmployee.name} needed a review this week. Ignoring fragile morale makes future staff work less reliable.`,
      outcome: "warning",
      reputationDelta: -1,
      employeeMoraleDelta: -4,
      affectedEmployeeId: lowestEmployee.id,
      tags: ["career-role", "staff", "quality-debt"],
    };
  }
  const deliveredClubs = new Set(work.deliveries.map(delivery => delivery.clubId));
  const deliveredClient = weakestActiveClient(finances.clientRelationships?.filter(client => deliveredClubs.has(client.clubId)));
  if (hasTrack(rolePackage, "business") && deliveredClient) {
    return {
      title: "The practice earned trust this week",
      body: `You delivered work to ${state.clubs[deliveredClient.clubId]?.name ?? "the client on the receipt"}.`,
      outcome: "success",
      reputationDelta: 1,
      clientDelta: 3,
      affectedClientClubId: deliveredClient.clubId,
      tags: ["career-role", "business", "trust-built"],
    };
  }
  if (lowestEmployee && work.staffReviews.has(lowestEmployee.id)) {
    return {
      title: "Agency review supported a colleague",
      body: `You reviewed ${lowestEmployee.name}'s work and gave the colleague direct attention.`,
      outcome: "success",
      specializationDelta: 1,
      employeeMoraleDelta: 3,
      affectedEmployeeId: lowestEmployee.id,
      tags: ["career-role", "staff", "reviewed"],
    };
  }
  if (hasTrack(rolePackage, "business") && finances.balance < 4_000 && work.deliveries.length === 0) {
    const missed = (finances.clientFieldwork ?? []).find(job => job.status === "expired"
      && job.closed?.season === week.season && job.closed.week === week.week);
    return {
      title: "Runway pressure dictated the week",
      body: "Cash runway was already thin and the practice did not deliver any work this week.",
      outcome: "warning",
      reputationDelta: -1,
      clientDelta: missed ? -4 : undefined,
      affectedClientClubId: missed?.clubId,
      tags: ["career-role", "business", "runway"],
    };
  }
  return undefined;
}

function createRoleFact(
  id: string,
  state: GameState,
  rolePackage: CareerRolePackage,
  resolution: RoleResolution,
  work: RoleWorkSummary,
): WorldFact {
  return {
    id,
    kind: "careerRoleWeek",
    subject: { kind: "scout", id: state.scout.id },
    observedAt: { week: state.currentWeek, season: state.currentSeason },
    visibility: "stakeholders",
    value: {
      path: rolePackage.path,
      stage: rolePackage.stage,
      tier: rolePackage.tier,
      outcome: resolution.outcome,
      title: resolution.title,
      activityMix: {
        territory: work.fieldVisits.length,
        discovery: work.discoveryCount,
        relationships: work.relationships.length,
        delivery: work.deliveries.length,
        leadership: work.leadership.delivered.length,
        staff: work.staffReviews.size,
      },
      deltas: {
        reputation: resolution.reputationDelta ?? 0,
        clubTrust: resolution.clubTrustDelta ?? 0,
        specializationReputation: resolution.specializationDelta ?? 0,
        clientSatisfaction: resolution.clientDelta ?? 0,
        employeeMorale: resolution.employeeMoraleDelta ?? 0,
      },
    },
    metadata: {
      path: rolePackage.path,
      stage: rolePackage.stage,
      tags: resolution.tags,
      affectedClientClubId: resolution.affectedClientClubId ?? null,
      affectedEmployeeId: resolution.affectedEmployeeId ?? null,
      sourceIds: [...work.fieldVisits, ...work.relationships, ...work.deliveries.map(delivery => delivery.sourceId),
        ...work.leadership.worked, ...work.leadership.delivered, ...work.leadership.missed, ...work.staffReviews.values()],
    },
  };
}

function applyClientDelta(
  clients: readonly ClientRelationship[] | undefined,
  clubId: string | undefined,
  delta: number | undefined,
  state: GameState,
): ClientRelationship[] | undefined {
  if (!clients || !clubId || !delta) return clients ? clients.map((client) => ({ ...client })) : clients;
  return clients.map((client) =>
    client.clubId === clubId
      ? {
          ...client,
          satisfaction: clamp(client.satisfaction + delta, 0, 100),
          lastInteractionWeek: state.currentWeek,
          lastInteractionSeason: state.currentSeason,
        }
      : { ...client }
  );
}

function applyEmployeeMoraleDelta(
  employees: readonly AgencyEmployee[] | undefined,
  employeeId: string | undefined,
  delta: number | undefined,
): AgencyEmployee[] | undefined {
  if (!employees || !employeeId || !delta) return employees ? employees.map((employee) => ({ ...employee })) : employees;
  return employees.map((employee) =>
    employee.id === employeeId
      ? { ...employee, morale: clamp(employee.morale + delta, 0, 100) }
      : { ...employee }
  );
}

export function processWeeklyRoleResponsibilities(input: {
  beforeWeek: GameState;
  state: GameState;
}): GameState {
  const rolePackage = deriveCareerRolePackage({
    scout: input.state.scout,
    finances: input.state.finances,
    club: input.state.scout.currentClubId
      ? input.state.clubs?.[input.state.scout.currentClubId]
      : undefined,
    leadershipPortfolio: input.state.leadershipPortfolio,
  });
  if (rolePackage.tier < 3) return input.state;

  const consequenceState = input.state.consequenceState ?? createConsequenceEngineState();
  const factId = `fact:career-role:s${input.beforeWeek.currentSeason}w${input.beforeWeek.currentWeek}`;
  if (consequenceState.facts[factId]) {
    return input.state.consequenceState ? input.state : { ...input.state, consequenceState };
  }

  const work = summarizeWeek(input.beforeWeek, input.state, rolePackage);
  const resolution = input.state.scout.careerPath === "independent"
    ? evaluateIndependentRole(input.state, rolePackage, work, careerDate(input.beforeWeek))
    : evaluateClubRole(rolePackage, work);
  if (!resolution) return input.state.consequenceState ? input.state : { ...input.state, consequenceState };

  const fact = createRoleFact(factId, input.state, rolePackage, resolution, work);
  const inboxMessage: InboxMessage = {
    id: `inbox:${factId}`,
    week: input.state.currentWeek,
    season: input.state.currentSeason,
    type: resolution.outcome === "success" ? "feedback" : "warning",
    title: resolution.title,
    body: resolution.body,
    read: false,
    actionRequired: false,
    relatedId: input.state.scout.id,
    relatedEntityType: "narrative",
  };

  const scout = {
    ...recordReputationChange(input.state.scout, { ...careerDate(input.state), id: factId,
      label: resolution.title,
    }, resolution.reputationDelta ?? 0),
    clubTrust: clamp(
      input.state.scout.clubTrust + (resolution.clubTrustDelta ?? 0),
      0,
      100,
    ),
    specializationReputation: clamp(
      input.state.scout.specializationReputation + (resolution.specializationDelta ?? 0),
      0,
      100,
    ),
  };

  return {
    ...input.state,
    scout,
    finances: input.state.finances
      ? {
          ...input.state.finances,
          clientRelationships: applyClientDelta(
            input.state.finances.clientRelationships,
            resolution.affectedClientClubId,
            resolution.clientDelta,
            input.state,
          ) ?? input.state.finances.clientRelationships,
          employees: applyEmployeeMoraleDelta(
            input.state.finances.employees,
            resolution.affectedEmployeeId,
            resolution.employeeMoraleDelta,
          ) ?? input.state.finances.employees,
        }
      : input.state.finances,
    consequenceState: {
      ...consequenceState,
      facts: {
        ...consequenceState.facts,
        [fact.id]: fact,
      },
    },
    inbox: input.state.inbox.some((message) => message.id === inboxMessage.id)
      ? input.state.inbox
      : [...input.state.inbox, inboxMessage],
  };
}
