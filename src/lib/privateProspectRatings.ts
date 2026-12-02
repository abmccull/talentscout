import type { GameState } from "@/engine/core/types";
import { ATTRIBUTE_DOMAINS } from "@/engine/core/types";
import { ROLE_DEFINITIONS } from "@/engine/players/roles";
import { getResolvedPlayerIds, getResolvedContactIntel, knownScoutingIds, resolvePlayerEntity } from "./playerResolution";
import type { PrivateProspectRating, PrivateRatingInput, PrivateRatingSource } from "@/types/privateProspectRating";
import { isPrivateStarLevel } from "@/types/privateProspectRating";
import { WEEKDAY_NAMES } from "@/engine/core/gameDate";

export interface PrivateRatingSourceOption extends PrivateRatingSource {
  key: string;
  canRate: boolean;
  excerpt?: string;
}

export function privateRatingSources(state: GameState, playerId: string): PrivateRatingSourceOption[] {
  const entity = resolvePlayerEntity(state, playerId);
  if (!entity) return [];
  const aliases = new Set(getResolvedPlayerIds(state, playerId));
  const options: PrivateRatingSourceOption[] = [];
  function add(kind: PrivateRatingSource["kind"], id: string, label: string, canRate = true, excerpt?: string) {
    options.push({ kind, id, label, key: kind + ":" + id, canRate, excerpt });
  }
  const recent = Object.values(state.observations).filter(obs => aliases.has(obs.playerId) && obs.scoutId === state.scout.id)
    .sort((a, b) => b.season - a.season || b.week - a.week);
  for (const obs of recent) {
    const place = obs.context.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    const method = obs.eyeTestMarkIds?.length ? "My marked film" : "Scouting observation";
    const ranges = obs.attributeReadings.filter(r => ATTRIBUTE_DOMAINS[r.attribute] !== "hidden").slice(0, 3).map(r => {
      const attr = r.attribute.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      return `${attr}: ${r.rangeLow ?? r.perceivedValue}–${r.rangeHigh ?? r.perceivedValue}/20`;
    });
    const read = [obs.notes?.at(-1), ranges.join(" · ")].filter(Boolean).join(" ");
    const label = [method, place, `S${obs.season} W${obs.week}`, ranges[0]].filter(Boolean).join(" · ");
    add("observation", obs.id, label,
      Boolean(read || obs.eyeTestMarkIds?.length || obs.abilityReading), read);
  }
  for (const work of state.finances?.staffWorkProducts ?? []) {
    if (aliases.has(work.playerId)) add("staff", work.id, `${work.employeeName} · staff report · S${work.createdSeason} W${work.createdWeek}`,
      work.signals.length > 0, work.signals.map(signal => signal.statement).slice(0, 2).join(" "));
  }
  for (const intel of getResolvedContactIntel(state, playerId)) {
    const id = JSON.stringify([intel.sourceContactId ?? "", intel.attribute, intel.hint, intel.recordedSeason, intel.recordedWeek]);
    add("contact", id, (intel.sourceName ?? "Contact") + " · " + (intel.evidenceClaim?.statement ?? intel.hint));
  }
  for (const report of Object.values(state.reports)) {
    if (aliases.has(report.playerId) && report.scoutId === state.scout.id)
      add("report", report.id, [`My filed report · S${report.submittedSeason} W${report.submittedWeek}`,
        report.revision && "revision " + report.revision].filter(Boolean).join(" · "));
  }
  for (const visit of Object.values(state.fieldVisitRosters ?? {})) {
    if (visit.playerIds.includes(entity.playerId)) add("teamSheet", visit.id,
      `${visit.groundName} · team sheet · S${visit.season} W${visit.week} · ${WEEKDAY_NAMES[visit.day]}`, false);
  }
  // Two independent readings can describe exactly the same thing. Keep both source IDs selectable.
  const byLabel = new Map<string, PrivateRatingSourceOption[]>();
  for (const option of options) {
    const group = byLabel.get(option.label);
    if (group) group.push(option);
    else byLabel.set(option.label, [option]);
  }
  for (const group of byLabel.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.key.localeCompare(b.key)).forEach((item, index) => {
      item.label += " · entry " + (index + 1);
    });
  }
  return options;
}

export function recordPrivateRating(state: GameState, id: string, input: PrivateRatingInput): GameState | null {
  const entity = resolvePlayerEntity(state, id);
  if (!entity || entity.isRetired || !input || typeof input.reason !== "string") return null;
  const known = knownScoutingIds(state);
  if (!known.has(entity.playerId) && !known.has(entity.unsignedYouth?.id ?? "")) return null;
  const option = privateRatingSources(state, id).find(source => source.key === input.sourceKey);
  const reason = input.reason.trim();
  if (!option || !reason || reason.length > 500 || !["low", "medium", "high"].includes(input.confidence)
    || (input.decision !== "hold" && input.decision !== "rate")) return null;
  if (input.decision === "rate" && (!option.canRate || !isPrivateStarLevel(input.current) || !isPrivateStarLevel(input.potential)
    || !ROLE_DEFINITIONS.some(def => def.role === input.role && def.positions.includes(entity.player.position)))) return null;
  const history = state.privateProspectRatings?.[entity.playerId] ?? [];
  const last = history.at(-1);
  const grade = input.decision === "rate" ? { current: input.current, potential: input.potential, role: input.role } : {};
  if (last && last.decision === input.decision && last.reason === reason && last.confidence === input.confidence
    && last.source.kind === option.kind && last.source.id === option.id && last.scoutId === state.scout.id
    && last.current === grade.current && last.potential === grade.potential && last.role === grade.role) return state;
  const next: PrivateProspectRating = {
    revision: (last?.revision ?? 0) + 1, season: state.currentSeason, week: state.currentWeek, scoutId: state.scout.id,
    decision: input.decision, confidence: input.confidence, reason, ...grade,
    source: { kind: option.kind, id: option.id, label: option.label },
  };
  return { ...state, privateProspectRatings: { ...state.privateProspectRatings, [entity.playerId]: [...history, next] } };
}
