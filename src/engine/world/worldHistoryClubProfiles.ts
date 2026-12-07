import type { GameState } from "@/engine/core/types";
import { readArchivedClubSeason } from "./archivedSeasonSnapshots";
import type { ClubSeasonHistory } from "./worldHistory";

type WorldHistoryState = NonNullable<GameState["worldHistory"]>;
type ArchivedClubProfile = NonNullable<WorldHistoryState["clubProfiles"]>[number];
type ArchivedDoctrineValues = NonNullable<ClubSeasonHistory["doctrineValues"]>;
type Doctrine = NonNullable<ClubSeasonHistory["recruitmentDoctrine"]>;

// Persisted column order for version 1. A future order requires its own decoder.
const DOCTRINE_V1_FIELDS = [
  "version", "archetype", "preferredSeniorAgeRange", "evidencePreference",
  "riskTolerance", "geographicReach", "adaptationTolerance", "pathwayPatience",
  "tacticalRoleRigidity", "sellingPressure", "managerInfluence", "directorInfluence", "seasonalObjective",
] as const satisfies readonly (keyof Doctrine)[];

export function readArchivedClubProfile(
  history: WorldHistoryState | undefined,
  club: ClubSeasonHistory,
): ArchivedClubProfile {
  const shared = club.profileIndex === undefined ? undefined : history?.clubProfiles?.[club.profileIndex];
  if (shared && !club.manager && !club.tacticalStyle) return shared;
  return {
    manager: club.manager ?? shared?.manager,
    tacticalStyle: club.tacticalStyle ?? shared?.tacticalStyle,
  };
}

export function readArchivedClubDoctrine(club: ClubSeasonHistory): Doctrine | undefined {
  if (club.recruitmentDoctrine) return club.recruitmentDoctrine;
  const values = club.doctrineValues;
  if (values?.[0] !== 1 || values.length !== DOCTRINE_V1_FIELDS.length) return undefined;
  return Object.fromEntries(DOCTRINE_V1_FIELDS.map((key, i) => [key, values[i]])) as Doctrine;
}

function packedDoctrine(doctrine: Doctrine): ArchivedDoctrineValues | undefined {
  // Keep nonstandard and forward-compatible records verbatim.
  if (doctrine.version !== 1 || Object.keys(doctrine).length !== DOCTRINE_V1_FIELDS.length
    || DOCTRINE_V1_FIELDS.some(key => doctrine[key] === undefined)) return undefined;
  return DOCTRINE_V1_FIELDS.map(key => doctrine[key]);
}

/** Share immutable historical facts across the retained seasons. Never consult a live club. */
export function compactArchivedClubProfiles(history: WorldHistoryState): WorldHistoryState {
  const profiles: ArchivedClubProfile[] = [];
  const byValue = new Map<string, number>();
  const remapped = new Map<number, number>();
  const intern = ({ tacticalStyle, manager }: ArchivedClubProfile): number => {
    const profile = { ...(tacticalStyle ? { tacticalStyle } : {}), ...(manager ? { manager } : {}) };
    const key = JSON.stringify(profile);
    const existing = byValue.get(key);
    if (existing !== undefined) return existing;
    const index = profiles.length;
    profiles.push(profile);
    byValue.set(key, index);
    return index;
  };

  let invalidReference = false;
  const seasons = history.seasons.map(season => ({
    ...season,
    clubs: season.clubs.map(stored => {
      const club = readArchivedClubSeason(stored);
      const old = club.profileIndex;
      if (old !== undefined && !history.clubProfiles?.[old]) {
        invalidReference = true;
        return stored;
      }
      let index: number | undefined;
      if (club.manager || club.tacticalStyle) {
        index = intern(readArchivedClubProfile(history, club));
      } else if (old !== undefined) {
        index = remapped.get(old);
        if (index === undefined) {
          index = intern(history.clubProfiles![old]);
          remapped.set(old, index);
        }
      }
      const values = club.recruitmentDoctrine && packedDoctrine(club.recruitmentDoctrine);
      if (!club.manager && !club.tacticalStyle && index === old && !values) return stored;
      const next = { ...club };
      if (index !== undefined) {
        next.profileIndex = index;
        delete next.manager;
        delete next.tacticalStyle;
      }
      if (values) {
        next.doctrineValues = values;
        delete next.recruitmentDoctrine;
      }
      return next;
    }),
  }));
  // Preserve a damaged archive for recovery. Never redirect a broken reference
  // to a different manager or tactical history while recycling indexes.
  if (invalidReference) return history;
  const result = { ...history, seasons };
  if (profiles.length) result.clubProfiles = profiles;
  else delete result.clubProfiles;
  return result;
}
