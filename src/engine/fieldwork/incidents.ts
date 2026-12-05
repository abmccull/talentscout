import type { Position, TacticalIdentity } from "../core/types";
import { createRNG } from "../rng";
import { forwards } from "./forwards";
import { directorProblems } from "./directorProblems";
import { keepersAndDefenders } from "./keepersAndDefenders";
import { midfielders } from "./midfielders";
import { localFieldworkProblems, localSystems } from "./localFootball";
import { matchupJobWeights } from "./tacticalMatchups";
import { FIELDWORK_CATALOGUE_VERSION, isFieldworkCatalogueVersion } from "./footballTypes";
import type { FieldworkIncident, FieldworkInput, FieldworkParticipant, FieldworkPhase, FieldworkProblem, FieldworkVantage } from "./footballTypes";

export type { FieldworkFormat, FieldworkIncident, FieldworkInput, FieldworkParticipant, FieldworkProblem, FieldworkTeam, FieldworkVantage } from "./footballTypes";

// Published v1 IDs and sentences are archive content. A changed incident goes in a new version.
const authored = Object.values({ ...keepersAndDefenders, ...midfielders, ...forwards });
export const FIELDWORK_BRIEFS = authored.map(entry => entry.brief);
export const FIELDWORK_PROBLEMS: readonly FieldworkProblem[] = authored.flatMap(({ brief, problems }) => {
  const additions = directorProblems[brief.briefId] ?? [];
  return [
    ...problems.map(problem => ({ ...brief, ...problem })),
    ...additions.map(problem => ({ ...brief, ...problem, introducedIn: 3 as const })),
  ];
});
const byId = new Map([...FIELDWORK_PROBLEMS, ...localFieldworkProblems].map(problem => [problem.id, problem]));
const byPosition = new Map<Position, FieldworkProblem[]>();
for (const problem of byId.values()) {
  const group = byPosition.get(problem.position) ?? [];
  group.push(problem);
  byPosition.set(problem.position, group);
}

export function getFieldworkProblem(id: string): FieldworkProblem | undefined {
  return byId.get(id);
}

export function isFieldworkIncident(value: unknown): value is FieldworkIncident {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<FieldworkIncident>;
  return record.version === 1 && typeof record.problemId === "string" && byId.has(record.problemId)
    && (record.resolution === 0 || record.resolution === 1)
    && [record.actorId, record.partnerId, record.opponentId].every(id => typeof id === "string" && id.length > 0)
    && new Set([record.actorId, record.partnerId, record.opponentId]).size === 3;
}

const emphasis: Record<TacticalIdentity, readonly FieldworkPhase[]> = {
  possessionBased: ["buildup", "progression"], highPress: ["press", "transition"], wingPlay: ["box", "progression"],
  counterAttacking: ["recovery", "transition"], directPlay: ["transition", "box", "restart"],
  balanced: [],
};

function suitableSystem(problem: FieldworkProblem, input: FieldworkInput) {
  const own = input.own?.formation;
  const other = input.opposition?.formation;
  switch (problem.system) {
    case "backThree": return !!own && /^(3|5)-/.test(own);
    case "opposingThree": return !!other && /^(3|5)-/.test(other);
    case "opposingPair": return !!other && /-2$/.test(other);
    case "twoForwards": return !!own && /-2$/.test(own);
    case "loneHolder": return own === "4-3-3" || own === "4-1-4-1";
    case "doublePivot": return own === "4-2-3-1" || own === "3-4-2-1" || own === "3-4-3";
    default: return true;
  }
}

const participantOrder = (a: FieldworkParticipant, b: FieldworkParticipant) => a.id < b.id ? -1 : Number(a.id > b.id);
const futsalShapes = ["3-1", "4-0", "2-2"];

/** Resolve from the world only. Selection of a watch, observer skill, previous visits and saved marks are absent. */
export function resolveFieldworkIncident(input: FieldworkInput): FieldworkIncident | undefined {
  const { sourceId, spell, actor, own, opposition } = input;
  if (!sourceId || !actor.id || !Number.isFinite(spell)) return;
  const catalogueVersion=input.catalogueVersion ?? FIELDWORK_CATALOGUE_VERSION;
  if (!isFieldworkCatalogueVersion(catalogueVersion)) return;
  const format = input.format ?? "eleven";
  const partners = input.partners.filter(player => player.id && player.id !== actor.id);
  const opponents = input.opponents.filter(player => player.id && player.id !== actor.id);
  if (!partners.length || !opponents.length) return;
  // A senior coach's eleven-a-side formation cannot assign a court system. Freeze
  // the booked team's own court shape across spells when it has no declared one.
  const courtShape = format === "futsal"
    ? (own?.formation && futsalShapes.includes(own.formation) ? own.formation
      : createRNG(JSON.stringify(["court-shape-v1", sourceId, [actor.id, ...partners.map(p => p.id)].sort()])).pick(futsalShapes))
    : undefined;
  const preferredJobs = matchupJobWeights(own, opposition);
  const options: { item: FieldworkProblem; weight: number }[] = [];
  for (const p of byPosition.get(actor.position) ?? []) {
    if ((p.introducedIn ?? 1) > catalogueVersion) continue;
    if (!p.formats.includes(format) || !suitableSystem(p, input)) continue;
    if (!partners.some(player => p.partners.includes(player.position))
      || !opponents.some(player => p.opponents.includes(player.position))) continue;
    const futsalShape = localSystems.get(p.briefId);
    if (futsalShape && courtShape !== futsalShape) continue;
    const roleWeight = actor.naturalRole && p.roles.includes(actor.naturalRole) ? 1.6 : 1;
    const traitWeight = actor.traits?.includes(p.trait) ? 1.4 : 1;
    const styleWeight = own?.style && emphasis[own.style].includes(p.phase) ? 1.65 : 1;
    const pressureWeight = opposition?.style === "highPress" && p.phase === "buildup" ? 1.45 : 1;
    const matchupWeight = preferredJobs.includes(p.briefId) ? 1.8 : 1;
    options.push({ item: p, weight: roleWeight * traitWeight * styleWeight * pressureWeight * matchupWeight });
  }
  if (!options.length) return;
  const rng = createRNG(JSON.stringify(["fieldwork-v1", sourceId, spell, actor.id]));
  const p = rng.pickWeighted(options);
  const partner = rng.pick(partners.filter(player => p.partners.includes(player.position)).sort(participantOrder));
  const matchingOpponents = opponents.filter(player => player.id !== partner.id && p.opponents.includes(player.position));
  if (!matchingOpponents.length) return;
  const opponent = rng.pick(matchingOpponents.sort(participantOrder));
  const skill = actor.attributes?.[p.skill] ?? 10;
  const resistance = opponent.attributes?.anticipation ?? 10;
  const support = partner.attributes?.teamwork ?? 10;
  const chance = Math.max(0.2, Math.min(0.8, 0.50 + (skill - resistance) / 34 + (support - 10) / 90));
  const completed = input.completed ?? rng.chance(Number.isFinite(chance) ? chance : 0.5);
  return { version: 1, problemId: p.id, actorId: actor.id, partnerId: partner.id,
    opponentId: opponent.id, resolution: completed ? 0 : 1 };
}

export function describeFieldworkIncident(incident: FieldworkIncident, vantage: FieldworkVantage): string {
  const problem = getFieldworkProblem(incident.problemId);
  if (!problem || incident.version !== 1) return "The original account is unavailable.";
  const result = problem.resolutions[incident.resolution];
  if (!result) return "The original account is unavailable.";
  const detail = vantage === "actor" ? result.decision : vantage === "partner" ? problem.partner
    : vantage === "opponent" ? problem.opponent : undefined;
  return [problem.opening, detail, result.consequence].filter(Boolean).join(" ");
}
