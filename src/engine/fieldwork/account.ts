import type { EvidenceClassificationId, EyeTestMark, Player, PlayerMatchRating, Position } from "../core/types";
import type { GroundSnapshot } from "../world/observationGroundTypes";
import { witnessedGround } from "./witnessedGround";
import type { ObservationSession } from "../observation/types";
import { createRNG } from "../rng";
import { FIELDWORK_CATALOGUE_VERSION, isFieldworkCatalogueVersion, type FieldworkCatalogueVersion } from "./footballTypes";
import {
  describeFieldworkIncident,
  getFieldworkProblem,
  resolveFieldworkIncident,
  type FieldworkIncident,
  type FieldworkTeam,
} from "./incidents";
import { chooseFieldworkCandidate } from "./history";

import { openingFieldArea, fieldAreaLabels, type FieldArea } from "./areas";

export interface FieldVisitPlayer {
  id: string;
  position: Position;
  name?: string;
  clubId?: string;
  team?: FieldworkTeam;
  profile?: Pick<Player, "attributes" | "naturalRole"> & { traits?: Player["playerTraits"] };
}
export interface FieldShirt {
  alias: number;
  side: "Home" | "Away";
  shirt: number;
  label: string;
  playerId?: string;
}
export interface WitnessedFieldAccount {
  sourceId: string;
  phaseIndex: number;
  minute: number;
  factId: string;
  text: string;
  subject?: { alias: number; label: string; playerId?: string };
  others?: { alias: number; label: string; part?: "Main action" | "Supporting player" | "Opponent" }[];
  problemId?: string;
  vantage?: "actor" | "partner" | "opponent" | "wide";
}
export interface FieldReading {
  comparedPrediction?: EyeTestMark["comparedPrediction"];
  reaction: EyeTestMark["reaction"];
  interpretation: EvidenceClassificationId;
  taggedAttribute?: import("../core/types").PlayerAttribute;
  clipOutcome?: 0 | 1;
  clipTestedAttribute?: import("../core/types").PlayerAttribute;
  clipSummary?: string;
  witnessedArea?: FieldArea;
  note: string;
  nextTest: string;
}
export interface FieldVisitAccount {
  version: 1;
  catalogueVersion?: FieldworkCatalogueVersion;
  sourceId: string;
  fieldIdentityIndex?: Record<string, string>;
  source?: { country: string; publishedSheet?: string };
  participants: FieldShirt[];
  spells: { minute: number; incidents: FieldworkIncident[]; times?: number[] }[];
  witnessed: { phaseIndex: number; focus: number | null; area?: FieldArea; facts: WitnessedFieldAccount[] }[];
  nextFocus: number | null;
  nextArea?: FieldArea;
}
const slots: Position[] = ["GK", "RB", "CB", "CB", "LB", "CDM", "CM", "CM", "RW", "LW", "ST"];

export function buildFieldVisit(input: {
  sourceId: string;
  catalogueVersion?: FieldworkCatalogueVersion;
  roster: FieldVisitPlayer[];
  periods: number[];
  ground?: GroundSnapshot;
  fixture?: { homeClubId: string; awayClubId: string };
  awayClubId?:string;
  ratings?: Record<string, PlayerMatchRating>;
  publishedSheet?: string;
}): FieldVisitAccount {
  const { sourceId, ground, fixture } = input;
  const catalogueVersion = ground
    ? ground.fieldworkCatalogueVersion ?? 1
    : input.catalogueVersion ?? FIELDWORK_CATALOGUE_VERSION;
  const rng = createRNG(sourceId + "/field-account/1");
  const size = ground?.playersPerSide ?? 11;
  const roster = [...new Map(input.roster.map((p) => [p.id, p])).values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const local = rng
    .shuffle(roster)
    .sort((a, b) => Number(b.position === "GK") - Number(a.position === "GK"))
    .slice(0, size * 2);
  const ordered = fixture ? roster : local;
  const sides: FieldVisitPlayer[][] = [[], []];
  for (const [index, player] of ordered.entries()) {
    if (fixture) {
      const rating = input.ratings?.[player.id];
      const side =
        rating?.fixtureSide ??
        (player.clubId === fixture.homeClubId
          ? "home"
          : player.clubId === fixture.awayClubId
            ? "away"
            : undefined);
      if (side) sides[side === "home" ? 0 : 1].push(player);
    } else if (input.awayClubId) {
      const side = sides[player.clubId === input.awayClubId ? 1 : 0];
      if (side.length < size) side.push(player);
    } else sides[index % 2].push(player);
  }
  // A booked local game can have a few identifiable entrants. Fill the remaining legal places with
  // source-local bibs. They have no underlying career player or contact to discover.
  if (!fixture && roster.length)
    for (const [side, players] of sides.entries()) {
      for (let i = players.length; i < size; i++) {
        const position =
          !players.some((p) => p.position === "GK") && ground?.setting !== "street"
            ? "GK"
            : slots[1 + ((i + side) % (slots.length - 1))];
        players.push({ id: `bib:${sourceId}:${side}:${i}`, position });
      }
    }
  const participants: FieldShirt[] = [];
  const aliases = new Map<string, string>();
  const identityIndex: Record<string, string> = {};
  for (const [side, team] of sides.entries())
    for (const [index, p] of team.entries()) {
      const alias = participants.length + 1;
      const shirt = index + 1;
      const sideLabel = side === 0 ? "Home" : "Away";
      participants.push({
        alias,
        side: sideLabel,
        shirt,
        label: p.name ? `${p.name} · ${sideLabel} ${shirt}` : `${sideLabel} ${shirt}`,
        ...(p.name ? { playerId: p.id } : {}),
      });
      aliases.set(p.id, String(alias));
      if (!p.name && roster.some((real) => real.id === p.id)) identityIndex[String(alias)] = p.id;
    }
  function forSave(i: FieldworkIncident): FieldworkIncident | undefined {
    const actorId = aliases.get(i.actorId),
      partnerId = aliases.get(i.partnerId),
      opponentId = aliases.get(i.opponentId);
    return actorId && partnerId && opponentId ? { ...i, actorId, partnerId, opponentId } : undefined;
  }
  const format =
    ground?.setting === "street"
      ? "informal"
      : size === 5 && ground?.ball === "lowBounce" && ground.boundary === "touchline"
        ? "futsal"
        : size < 11
          ? "smallSided"
          : "eleven";
  const teamContext=sides.map((players,index):FieldworkTeam|undefined=>{
    if(format==="futsal") return {formation:createRNG(sourceId+"/court-system/"+index).pick(["3-1","4-0","2-2"])};
    if(format!=="eleven") return;
    const registered=players.filter(p=>!p.id.startsWith("bib:"));
    const first=registered[0];
    return first?.clubId && registered.every(p=>p.clubId===first.clubId) ? first.team : undefined;
  });
  const asParticipant = (entry: FieldVisitPlayer) => ({
    id: entry.id,
    position: entry.position,
    ...entry.profile,
  });
  const eligible = rng.shuffle(local.filter(player => aliases.has(player.id)));
  const periods = input.periods.length ? input.periods : [1];
  const spells = periods.map((minute, index) => {
    const incidents: FieldworkIncident[] = [];
    const times: number[] = [];
    const representedActors = new Set<string>();
    const pushIncident = (saved: FieldworkIncident | undefined, incidentMinute?: number) => {
      if (!saved) return;
      incidents.push(saved);
      representedActors.add(saved.actorId);
      if (incidentMinute !== undefined) times.push(incidentMinute);
    };
    if (fixture) {
      const start = index === 0 ? 0 : periods[index - 1];
      const end = index === periods.length - 1 ? 90 : minute;
      for (const rating of Object.values(input.ratings ?? {})) {
        const passage = rating.fieldworkPassage ?? rating.rolePassage;
        if (!passage?.fieldwork || passage.minute <= start || passage.minute > end) continue;
        pushIncident(forSave(passage.fieldwork), passage.minute);
      }
      for (let eligibleIdx = 0; eligibleIdx < eligible.length; eligibleIdx += 1) {
        const p = eligible[eligibleIdx]!;
        const actorAlias = aliases.get(p.id);
        if (!actorAlias || representedActors.has(actorAlias)) continue;
        if (periods.length >= 4 && (index + eligibleIdx) % 6 === 5) continue;
        const side = sides[0].includes(p) ? 0 : 1;
        const extra = resolveFieldworkIncident({
          sourceId,
          spell: 1000 + index * 32 + eligibleIdx,
          actor: asParticipant(p),
          partners: sides[side].filter((q) => q.id !== p.id).map(asParticipant),
          opponents: sides[1 - side].map(asParticipant),
          own: teamContext[side],
          opposition: teamContext[1 - side],
          format,
          catalogueVersion,
        });
        pushIncident(extra && forSave(extra), minute);
      }
    } else {
      // These ordered incidents belong to the game before the scout decides where to look.
      // Different actors in a spell are successive plays, never alternate versions of the same event.
      for (let j = 0; j < Math.min(3, eligible.length); j++) {
        const p = eligible[(index * 2 + j) % eligible.length];
        const side = sides[0].includes(p) ? 0 : 1;
        const i = resolveFieldworkIncident({
          sourceId,
          spell: index * 3 + j,
          actor: asParticipant(p),
          partners: sides[side].filter((q) => q.id !== p.id).map(asParticipant),
          opponents: sides[1 - side].map(asParticipant),
          own: teamContext[side],
          opposition: teamContext[1-side],
          format,
          catalogueVersion,
        });
        pushIncident(i && forSave(i));
      }
      // Guarantee rostered players (including Goalkeepers) appear in 5 of 6 spells
      // so locking onto a target doesn't yield empty passages, while keeping spells
      // independent of display names and roster input order.
      for (let eligibleIdx = 0; eligibleIdx < eligible.length; eligibleIdx += 1) {
        const p = eligible[eligibleIdx]!;
        const actorAlias = aliases.get(p.id);
        if (!actorAlias || representedActors.has(actorAlias)) continue;
        if (periods.length >= 4 && (index + eligibleIdx) % 6 === 5) continue;
        const side = sides[0].includes(p) ? 0 : 1;
        const extra = resolveFieldworkIncident({
          sourceId,
          spell: index * 32 + eligibleIdx + 3,
          actor: asParticipant(p),
          partners: sides[side].filter((q) => q.id !== p.id).map(asParticipant),
          opponents: sides[1 - side].map(asParticipant),
          own: teamContext[side],
          opposition: teamContext[1 - side],
          format,
          catalogueVersion,
        });
        pushIncident(extra && forSave(extra));
      }
    }
    return { minute, incidents, ...(times.length ? { times } : {}) };
  });
  return {
    version: 1,
    ...(!fixture && { catalogueVersion }),
    sourceId,
    participants,
    spells,
    witnessed: [],
    nextFocus: null,
    ...(Object.keys(identityIndex).length ? { fieldIdentityIndex: identityIndex } : {}),
    ...(ground
      ? {
          source: {
            country: ground.country,
            ...(input.publishedSheet ? { publishedSheet: input.publishedSheet } : {}),
          },
        }
      : {}),
  };
}

export function revealFieldVisit(session: ObservationSession, recent: readonly string[] = []): ObservationSession {
  const visit = session.fieldAccount;
  const index = session.currentPhaseIndex;
  if (!visit || session.state !== "active" || visit.witnessed.some((w) => w.phaseIndex === index)) return session;
  const spell = visit.spells[index];
  if (!spell) return session;
  const focus = visit.nextFocus;
  const laterCatalogue=visit.catalogueVersion!==undefined && !isFieldworkCatalogueVersion(visit.catalogueVersion);
  const matched = spell.incidents.filter(
    (i) => (!laterCatalogue || getFieldworkProblem(i.problemId)) && (visit.nextArea ? openingFieldArea(i.problemId) === visit.nextArea
      : focus === null || [i.actorId, i.partnerId, i.opponentId].includes(String(focus))),
  );
  const namedAliases = new Set(
    visit.participants.filter((p) => Boolean(p.playerId)).map((p) => String(p.alias)),
  );
  const eligible = (() => {
    if (focus !== null) {
      const direct = matched.filter((i) => i.actorId === String(focus));
      return direct.length > 0 ? direct : matched;
    }
    if (!visit.nextArea && namedAliases.size > 0) {
      const namedIncidents = matched.filter((i) => namedAliases.has(i.actorId));
      if (namedIncidents.length > 0) return namedIncidents;
    }
    return matched;
  })();
  const witnessedProblemIds = visit.witnessed.flatMap((window) =>
    window.facts.flatMap((f) => (f.problemId ? [f.problemId] : [])),
  );
  const i =
    eligible[
      chooseFieldworkCandidate(
        eligible.map((row) => row.problemId),
        recent,
        witnessedProblemIds,
      )
    ];
  const sourceId = visit.sourceId;
  const key = `field:${sourceId}:${index}`;
  let fact: WitnessedFieldAccount = {
    sourceId,
    phaseIndex: index,
    minute: spell.minute,
    factId: key + ":quiet",
    text:
      laterCatalogue ? "This passage was booked in a newer version. Its original play is unavailable here."
      : visit.nextArea ? "You watched the " + fieldAreaLabels[visit.nextArea].toLowerCase() + ". No clear individual action was visible there."
      : focus === null
        ? "No clear individual action was visible in this spell."
        : "From this position there was no clear passage involving the shirt you followed.",
  };
  if (i) {
    const vantage =
      focus === null
        ? "wide"
        : String(focus) === i.actorId
          ? "actor"
          : String(focus) === i.partnerId
            ? "partner"
            : "opponent";
    const subject = visit.participants.find((p) => p.alias === (focus ?? Number(i.actorId)));
    if (subject) {
      const others = [i.actorId, i.partnerId, i.opponentId]
        .map((id) => visit.participants.find((p) => String(p.alias) === id))
        .filter((p): p is FieldShirt => Boolean(p && p.alias !== subject.alias));
      fact = {
        ...fact,
        minute: spell.times?.[spell.incidents.indexOf(i)] ?? spell.minute,
        vantage,
        problemId: i.problemId,
        factId: `${key}:${i.actorId}:${i.problemId}:${vantage}`,
        subject: { alias: subject.alias, label: subject.label, playerId: subject.playerId },
        others: others.map((p) => ({
          alias: p.alias, label: p.label, part: String(p.alias) === i.actorId ? "Main action"
            : String(p.alias) === i.partnerId ? "Supporting player" : "Opponent",
        })),
        text: describeFieldworkIncident(i, vantage),
      };
    }
  }
  return {
    ...session,
    fieldAccount: { ...visit, witnessed: [...visit.witnessed, { phaseIndex: index, focus, ...(visit.nextArea && {area:visit.nextArea}), facts: [fact] }] },
    fieldwork: {
      ...session.fieldwork,
      completedPassages: [...new Set([...(session.fieldwork?.completedPassages ?? []), index])],
    },
  };
}
/** Only a close personal account describes an individual decision; wides establish the sequence. */
export function interpretationsForFieldFact(fact: WitnessedFieldAccount): EvidenceClassificationId[] {
  const problem = fact.problemId && getFieldworkProblem(fact.problemId);
  if (!problem || !fact.subject || !fact.vantage || fact.vantage === "wide") return [];
  if (fact.vantage === "partner" || fact.vantage === "opponent") return ["offBallMovement"];
  const domains: EvidenceClassificationId[] = ["decisionMaking"];
  if (problem.questions.includes("receivingPressure") || problem.phase === "press")
    domains.push("pressureResponse");
  if (
    problem.questions.includes("firstTouch") ||
    ["passing", "dribbling", "finishing", "firstTouch", "handling", "heading", "crossing"].includes(problem.skill)
  )
    domains.push("technicalExecution");
  if (["offTheBall", "marking", "positioning", "anticipation"].includes(problem.skill))
    domains.push("offBallMovement");
  if (["pace", "agility", "jumping", "strength", "balance", "acceleration"].includes(problem.skill))
    domains.push("physicalExecution");
  return domains;
}
export function witnessedFact(session: ObservationSession, factId: string): WitnessedFieldAccount | undefined {
  if (!session.fieldAccount) return;
  for (const account of [session.fieldAccount, ...(session.fieldPitches ?? []).map((p) => p.account)]) {
    for (const window of account.witnessed) {
      const found = window.facts.find((f) => f.factId === factId);
      if (found) return found;
    }
  }
}

export function fileFieldFact(session: ObservationSession, factId: string): ObservationSession {
  const account = session.fieldAccount;
  if (!account || session.state !== "active") return session;
  const fact = account.witnessed
    .find((w) => w.phaseIndex === session.currentPhaseIndex)
    ?.facts.find((f) => f.factId === factId);
  if (!fact?.subject || session.eyeTestMarks?.some((m) => m.factId === factId)) return session;
  const subject = fact.subject;
  const area = openingFieldArea(fact.problemId);
  const mark: EyeTestMark = {
    id: "note:" + factId,
    clipId: `field:${fact.sourceId}:${fact.phaseIndex}`,
    phaseIndex: fact.phaseIndex,
    frameIndex: 0,
    witnessedMinute: fact.minute,
    ...(session.observationGround && { witnessedGround: witnessedGround(session.observationGround) }),
    ...(area && { witnessedArea: area }),
    playerId: subject.playerId ?? "shirt:" + subject.alias,
    ...(!subject.playerId ? { contextual: true as const } : {}),
    factId,
    description: subject.label + " — " + fact.text,
    interpretation: "noConclusion",
    confidence: "tentative",
    reaction: "needs_more_data",
    supported: interpretationsForFieldFact(fact),
    nextTest: "",
  };
  return { ...session, eyeTestMarks: [...(session.eyeTestMarks ?? []), mark] };
}
