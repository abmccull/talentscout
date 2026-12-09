import { expect, it } from "vitest";
import type { GameState, Observation } from "@/engine/core/types";
import {
  compactArchivedObservationText, readArchivedObservationSituation,
  type ArchivedObservationText, type InlineObservationSituation,
} from "@/engine/observation/archivedSituationText";
import { measureSaveRetentionFootprint } from "@/engine/world/saveRetention";
import { createSaveEnvelope, serializeSaveEnvelope } from "@/lib/saveEnvelope";
import { migrateSaveRecord, migrateSaveState } from "@/lib/db";
import { packCareerTables } from "../../electron/save-career-tables";
import { ratingStateSchemaVersion } from "../../electron/save-rating-codec";
import golden from "../fixtures/saves/v5-save-record.json";

const context = {
  id: "situation-1",
  countryId: "brazil",
  tacticalFrame: "pressing",
  contextTags: ["late-showcase", "fast-transition"],
  misleadingSignalRisk: 0.3,
  culturalCalendarWindowIds: ["regional-series"],
  reasons: ["Fatigue late in the match.", "Pressão after the reset.", "Fatigue late in the match."],
} as InlineObservationSituation;

function observation(id: string, season: number, situation: InlineObservationSituation): Observation {
  return { id, season, situation, playerId: "player-1", scoutId: "scout-1", week: 2, context: "liveMatch",
    sourceSessionId: "watch-1", matchId: "fixture-7", notes: ["Check the second touch."],
    attributeReadings: [], flaggedMoments: [] };
}

const observations = {
  oldMissing: observation("oldMissing", 1, context),
  oldMissingAgain: observation("oldMissingAgain", 2, context),
  oldEmpty: observation("oldEmpty", 1, { ...context, biasWarnings: [] }),
  oldWarning: observation("oldWarning", 1, { ...context, biasWarnings: ["Senior opposition is stronger."] }),
  recent: observation("recent", 4, context),
  rawLegacy: observation("rawLegacy", 1, { ...context, reasons: null } as unknown as InlineObservationSituation),
  rawWithNoText: observation("rawWithNoText", 1, { id: "older", venueType: "school" } as InlineObservationSituation),
};

it("keeps exact archived source text, field presence and non-text evidence while omitting unreachable table rows", () => {
  const abandoned: ArchivedObservationText = [[["Unreachable"], null]];
  const packed = compactArchivedObservationText(observations, abandoned, 4);
  expect(packed.archivedObservationText).toStrictEqual([
    [context.reasons, null], [context.reasons, []], [context.reasons, ["Senior opposition is stronger."]],
  ]);
  expect(packed.observations.oldMissing.situation?.archivedTextIndex).toBe(0);
  expect(packed.observations.oldMissingAgain.situation?.archivedTextIndex).toBe(0);
  expect(packed.observations.recent).toBe(observations.recent);
  expect(packed.observations.rawLegacy).toBe(observations.rawLegacy);
  expect(packed.observations.rawWithNoText).toBe(observations.rawWithNoText);

  for (const [id, record] of Object.entries(packed.observations)) {
    expect({ ...record, situation: readArchivedObservationSituation(record.situation, packed.archivedObservationText) })
      .toStrictEqual(observations[id as keyof typeof observations]);
  }
  const withoutFirstRow = compactArchivedObservationText({ oldEmpty: packed.observations.oldEmpty },
    packed.archivedObservationText, 4);
  expect(withoutFirstRow.archivedObservationText).toStrictEqual([[context.reasons, []]]);
  expect(withoutFirstRow.observations.oldEmpty.situation?.archivedTextIndex).toBe(0);
  expect(readArchivedObservationSituation(withoutFirstRow.observations.oldEmpty.situation,
    withoutFirstRow.archivedObservationText)).toStrictEqual(observations.oldEmpty.situation);
  const repeated = compactArchivedObservationText(packed.observations, packed.archivedObservationText, 4);
  expect(JSON.stringify(repeated)).toBe(JSON.stringify(packed));

  const bytes = measureSaveRetentionFootprint(packed as GameState).collections.observations;
  expect(bytes).toBe(Buffer.byteLength(JSON.stringify(packed.observations))
    + Buffer.byteLength(JSON.stringify(packed.archivedObservationText)));
});

it("requires v8 only when the archived text is present and decodes raw and table-packed versions", () => {
  const state = migrateSaveState(golden.state);
  const legacy = { ...state, observations };
  const archive = compactArchivedObservationText(observations, undefined, 4);
  const career = { ...state, ...archive };
  const serialized = JSON.parse(serializeSaveEnvelope(createSaveEnvelope(career)));
  expect(serialized.schemaVersion).toBe(8);
  const record = migrateSaveRecord({ ...golden, ...serialized });
  expect(record.state.observations).toStrictEqual(archive.observations);
  expect(record.state.archivedObservationText).toStrictEqual(archive.archivedObservationText);

  const player = Object.values(state.players)[0];
  const players = Object.fromEntries(Array.from({ length: 30 }, (_, index) => {
    const id = `packed-player-${index}`;
    return [id, { ...player, id, fullName: "A repeated player table name" }];
  }));
  const tablePacked = packCareerTables({ ...career, players });
  expect(ratingStateSchemaVersion(tablePacked)).toBe(7);
  const fromTables = migrateSaveRecord({ ...record, state: tablePacked }).state;
  expect(fromTables.players).toStrictEqual(players);
  expect(fromTables.observations).toStrictEqual(archive.observations);
  expect(fromTables.archivedObservationText).toStrictEqual(archive.archivedObservationText);
  expect(() => migrateSaveRecord({ ...record, schemaVersion: 7, state: tablePacked })).toThrow(/version 8 envelope/);
  expect(() => migrateSaveRecord({ ...record, schemaVersion: 7 })).toThrow(/version 8 envelope/);
  expect(createSaveEnvelope(legacy).schemaVersion).toBe(6);
  expect(migrateSaveState(legacy).observations).toStrictEqual(observations);
});

it.each([
  undefined, [], [[null]], [[null, [1]]], [[["one"], null, null]],
])("rejects invalid or missing text in the save decoder for archive %j", archive => {
  const state = migrateSaveState(golden.state);
  const compacted = compactArchivedObservationText(observations, undefined, 4);
  expect(() => migrateSaveState({ ...state, ...compacted, archivedObservationText: archive }))
    .toThrow(/invalid archived observation text/);
});

it("rejects conflicting inline and archived text in the save decoder", () => {
  const state = migrateSaveState(golden.state);
  const compacted = compactArchivedObservationText(observations, undefined, 4);
  compacted.observations.oldMissing.situation = { ...compacted.observations.oldMissing.situation,
    reasons: ["Conflicting source"], archivedTextIndex: 0 } as unknown as Observation["situation"];
  expect(() => migrateSaveState({ ...state, ...compacted })).toThrow(/invalid archived observation text/);
});
