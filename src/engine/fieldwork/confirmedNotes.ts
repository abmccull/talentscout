import type { EyeTestMark, GameState, Observation, ReflectionJournalEntry } from "../core/types";
import { getInteractiveObservationContext } from "../observation/activityContext";
import { markedEvidenceCard } from "../observation/markedEvidence";
import type { FieldIdentification } from "./identificationTypes";

/** Identification supplies a name. The original visit supplies the date, source and strength of each note. */
export function fileConfirmedFieldNotes(state: GameState, entryKey: string, entry: ReflectionJournalEntry, receipt: FieldIdentification): GameState {
  const name = receipt.confirmed;
  if (!name || receipt.notesLinked || !entry.sessionId) return state;
  const context = getInteractiveObservationContext(entry.activityType);
  if (!context) return state;
  const facts = new Map(entry.fieldAccounts?.filter(fact => fact.sourceId === receipt.sourceId
    && fact.subject?.alias === receipt.alias && !fact.subject.playerId).map(fact => [fact.factId, fact]));
  const marks = (entry.eyeTestMarks ?? []).filter(mark => mark.contextual && mark.playerId === "shirt:" + receipt.alias
    && facts.get(mark.factId)?.phaseIndex === mark.phaseIndex);
  if (!marks.some(mark => mark.id === receipt.markId)) return state;

  const observedAt = { season:entry.season, week:entry.week, dayIndex:entry.watchedDayIndex };
  const attribution = name.name + " was identified by " + receipt.sourceName
    + " in season " + receipt.date.season + ", week " + receipt.date.week + ".";
  const cards = marks.map(mark => {
    const { contextual: _anonymous, ...saved } = mark;
    const namedMark: EyeTestMark = {...saved, playerId:name.playerId, description:mark.description + " " + attribution};
    const card = markedEvidenceCard({ sessionId:entry.sessionId, watchSourceId:receipt.sourceId,
      question:entry.scoutingQuestionId, contextKey:context, minute:facts.get(mark.factId)!.minute }, namedMark);
    return {...card, observedAt};
  });
  const id = "observation:" + entry.sessionId + ":" + name.playerId;
  const prior = state.observations[id];
  const ids = marks.map(mark => mark.id);
  const observation: Observation = {...(prior ?? { id, playerId:name.playerId, scoutId:state.scout.id,
    sourceSessionId:entry.sessionId, watchSourceId:receipt.sourceId, context, week:entry.week, season:entry.season,
    attributeReadings:[], flaggedMoments:[] }),
    fieldworkMarkIds:[...new Set([...(prior?.fieldworkMarkIds ?? []), ...ids])],
    eyeTestMarkIds:[...new Set([...(prior?.eyeTestMarkIds ?? []), ...ids])],
    notes:[...new Set([...(prior?.notes ?? []), ...marks.map(m => m.description), attribution])],
  };
  const updated: ReflectionJournalEntry = { ...entry,
    observationIds:[...new Set([...(entry.observationIds ?? []), id])],
    evidenceCards:[...(entry.evidenceCards ?? []).filter(card => !ids.includes(card.id)), ...cards],
    fieldIdentifications:entry.fieldIdentifications?.map(r => r === receipt ? {...r, notesLinked:true} : r),
  };
  return {...state, observations:{...state.observations,[id]:observation}, reflectionJournal:{...state.reflectionJournal,[entryKey]:updated}};
}

/** Upgrade confirmations from early fieldwork saves once; later retention may legitimately trim a filed source. */
export function restoreConfirmedFieldNotes(state: GameState): GameState {
  let linked = state;
  for (const [key, entry] of Object.entries(state.reflectionJournal ?? {})) {
    for (const receipt of entry.fieldIdentifications ?? []) {
      if (receipt.confirmed && !receipt.notesLinked) linked = fileConfirmedFieldNotes(linked, key, linked.reflectionJournal[key], receipt);
    }
  }
  return linked;
}
