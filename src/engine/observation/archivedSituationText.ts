import type { Observation } from "../core/types/scouting";
import type { ObservationSituationSnapshot } from "./situations";

type TextFields = "reasons" | "biasWarnings";
type SituationWithoutText = Omit<ObservationSituationSnapshot, TextFields>;
export type InlineObservationSituation = SituationWithoutText &
  Partial<Pick<ObservationSituationSnapshot, TextFields>>;
export type StoredObservationSituation = (InlineObservationSituation & { archivedTextIndex?: never }) | (SituationWithoutText & {
  archivedTextIndex: number;
  reasons?: never;
  biasWarnings?: never;
});

/** Null means the property was absent. An empty array was explicitly recorded. */
type ArchivedObservationTextRow = [reasons: string[] | null, biasWarnings: string[] | null];
export type ArchivedObservationText = ArchivedObservationTextRow[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTextArray(value: unknown): value is string[] {
  return Array.isArray(value) && Array.from(value).every(item => typeof item === "string");
}

function isArchivedTextRow(value: unknown): value is ArchivedObservationTextRow {
  return Array.isArray(value) && value.length === 2 &&
    (value[0] === null || isTextArray(value[0])) && (value[1] === null || isTextArray(value[1]));
}

function isValidArchiveIndex(value: unknown, length: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < length;
}

export function isValidArchivedObservationText(
  observations: Record<string, Observation>,
  archive: unknown,
): boolean {
  if (archive !== undefined && (!Array.isArray(archive) || !Array.from(archive).every(isArchivedTextRow))) {
    return false;
  }
  const length = Array.isArray(archive) ? archive.length : 0;
  for (const observation of Object.values(observations)) {
    const situation = observation?.situation;
    if (!isRecord(situation) || !Object.hasOwn(situation, "archivedTextIndex")) continue;
    if (!isValidArchiveIndex(situation.archivedTextIndex, length) ||
      Object.hasOwn(situation, "reasons") || Object.hasOwn(situation, "biasWarnings")) return false;
  }
  return true;
}

export function readArchivedObservationSituation(
  situation: StoredObservationSituation | undefined,
  archive: ArchivedObservationText | undefined,
): InlineObservationSituation | undefined {
  if (!isRecord(situation) || !("archivedTextIndex" in situation)) return situation;
  if (!archive || !isValidArchiveIndex(situation.archivedTextIndex, archive.length)) return undefined;
  const [reasons, biasWarnings] = archive[situation.archivedTextIndex];
  const { archivedTextIndex: _archivedTextIndex, ...visible } = situation;
  return {
    ...visible,
    ...(reasons === null ? {} : { reasons: [...reasons] }),
    ...(biasWarnings === null ? {} : { biasWarnings: [...biasWarnings] }),
  };
}

export function compactArchivedObservationText(
  observations: Record<string, Observation>,
  previousArchive: ArchivedObservationText | undefined,
  oldestDetailedSeason: number,
): { observations: Record<string, Observation>; archivedObservationText?: ArchivedObservationText } {
  if (!isValidArchivedObservationText(observations, previousArchive)) {
    return { observations, archivedObservationText: previousArchive };
  }

  const archivedObservationText: ArchivedObservationText = [];
  const indexes = new Map<string, number>();
  const compacted = Object.fromEntries(Object.entries(observations).map(([id, observation]) => {
    const situation = observation?.situation;
    if (!isRecord(situation)) return [id, observation];

    let row: ArchivedObservationTextRow;
    const { archivedTextIndex, reasons, biasWarnings, ...visible } = situation;
    if (archivedTextIndex !== undefined && previousArchive) {
      row = previousArchive[archivedTextIndex];
    } else {
      if (!Number.isSafeInteger(observation.season) || observation.season < 1 ||
        observation.season >= oldestDetailedSeason) return [id, observation];
      const hasReasons = Object.hasOwn(situation, "reasons");
      const hasWarnings = Object.hasOwn(situation, "biasWarnings");
      if ((hasReasons && !isTextArray(reasons)) || (hasWarnings && !isTextArray(biasWarnings))) {
        return [id, observation];
      }
      if (!reasons?.length && !biasWarnings?.length) return [id, observation];
      row = [reasons ?? null, biasWarnings ?? null];
    }

    const key = JSON.stringify(row);
    let index = indexes.get(key);
    if (index === undefined) {
      index = archivedObservationText.length;
      indexes.set(key, index);
      archivedObservationText.push(row);
    }
    if (index === archivedTextIndex) return [id, observation];
    return [id, { ...observation, situation: { ...visible, archivedTextIndex: index } }];
  }));
  return { observations: compacted, archivedObservationText: archivedObservationText.length ? archivedObservationText : undefined };
}
