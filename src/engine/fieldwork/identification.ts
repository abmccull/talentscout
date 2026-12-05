import { fileConfirmedFieldNotes } from "./confirmedNotes";
import type { GameDate, GameState, ReflectionJournalEntry } from "../core/types";
import { normalizeCountryKey } from "@/lib/country";
import { getResolvedPlayerIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { isContactAccessSuspended } from "../network/contacts";

export interface FieldIdentification {
  sourceId: string;
  alias: number;
  markId: string;
  source: string;
  sourceName: string;
  date: GameDate;
  notesLinked?: true;
  confirmed?: { playerId: string; name: string };
}

function markedShirt(entry: ReflectionJournalEntry, markId: string) {
  const mark = entry.eyeTestMarks?.find(m => m.id === markId && m.contextual && m.factId);
  if (!mark) return;
  const fact = entry.fieldAccounts?.find(f => f.factId === mark.factId && f.phaseIndex === mark.phaseIndex);
  if (!fact?.subject || fact.subject.playerId || mark.playerId !== "shirt:" + fact.subject.alias) return;
  return { fact, alias: fact.subject.alias, sourceId: fact.sourceId };
}

/** Public choices must be identical whether a contact privately knows the answer or not. */
export function fieldIdentitySources(state: GameState, entry: ReflectionJournalEntry, markId: string) {
  const shirt = markedShirt(entry, markId);
  if (!shirt) return [];
  const replies = entry.fieldIdentifications?.filter(r => r.sourceId === shirt.sourceId && r.alias === shirt.alias) ?? [];
  if (replies.some(r => r.confirmed)) return [];
  const origin = entry.fieldSources?.[shirt.sourceId];
  if (!origin) return [];
  const used = new Set(replies.map(r => r.source));
  const options: { id: string; label: string }[] = [];
  if (origin.publishedSheet && !used.has("sheet")) options.push({ id: "sheet", label: origin.publishedSheet });
  const today = { week: state.currentWeek, season: state.currentSeason };
  const hasAsked = entry.fieldIdentifications?.some(r => r.source !== "sheet" && r.date.week === today.week && r.date.season === today.season);
  if (!hasAsked) {
    const country = normalizeCountryKey(origin.country);
    const contacts = Object.values(state.contacts ?? {}).filter(c => country && c.country && normalizeCountryKey(c.country) === country
      && !c.dormant && c.relationship > 0 && !isContactAccessSuspended(c, today) && !used.has(c.id));
    for (const c of contacts.sort((a,b) => b.relationship - a.relationship || a.name.localeCompare(b.name))) {
      options.push({ id: c.id, label: c.name });
    }
  }
  return options;
}

export function identifyFieldShirt(state: GameState, entryId: string, markId: string, source: string): GameState {
  const entry = state.reflectionJournal?.[entryId];
  if (!entry) return state;
  const shirt = markedShirt(entry, markId);
  const selected = fieldIdentitySources(state, entry, markId).find(o => o.id === source);
  if (!shirt || !selected) return state;
  const bound = entry.fieldIdentityIndex?.[shirt.sourceId + "#" + shirt.alias];
  const person = bound ? resolvePlayerEntity(state, bound) : undefined;
  const contact = source !== "sheet" ? state.contacts[source] : undefined;
  const canConfirm = person && (source === "sheet" || getResolvedPlayerIds(state, person.playerId)
    .some(id => contact?.knownPlayerIds.includes(id)));
  const confirmed = canConfirm && person ? { playerId: person.playerId, name: person.player.firstName + " " + person.player.lastName } : undefined;
  const reply: FieldIdentification = { sourceId: shirt.sourceId, alias: shirt.alias, markId, source, sourceName: selected.label,
    date: { week: state.currentWeek, season: state.currentSeason }, ...(confirmed && { confirmed }) };
  const updated = { ...entry, fieldIdentifications: [...(entry.fieldIdentifications ?? []), reply] };
  if (confirmed) {
    updated.fieldworkRoster = [...new Set([...(entry.fieldworkRoster ?? []), confirmed.playerId])];
    updated.playerIds = [...new Set([...(entry.playerIds ?? []), confirmed.playerId])];
  }
  const next = { ...state, reflectionJournal: { ...state.reflectionJournal, [entryId]: updated } };
  return confirmed ? fileConfirmedFieldNotes(next, updated, reply) : next;
}
