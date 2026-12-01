import { filmBodyFrame, type FilmBodyFrame } from "./filmBodyFrame";
import type { Fixture, PlayerMatchRating } from "../core/types";
import { createRNG } from "../rng";

export interface OfficialAppearance {
  playerId: string;
  side: "dark" | "light";
  shirt: number;
  entered: number;
  left: number;
  position?: string;
  bodyFrame?: FilmBodyFrame;
}
export interface OfficialFilmSheet {
  fixtureId: string;
  homeClubId: string;
  awayClubId: string;
  played: boolean;
  appearances: OfficialAppearance[];
  goals: NonNullable<Fixture["scorers"]>;
}

/** Local annotations can never change the clubs, goal log or appearance minutes recorded at the fixture. */
export function buildOfficialFilmSheet(
  fixture: Fixture,
  ratings: Record<string, PlayerMatchRating> | undefined,
  kickoffHomeIds: readonly string[],
  kickoffAwayIds: readonly string[],
  profiles?: Readonly<Record<string, { age?: number }>>,
): OfficialFilmSheet {
  const bySide = { dark: [...new Set(kickoffHomeIds)], light: [...new Set(kickoffAwayIds)] };
  const appearances: OfficialAppearance[] = [];
  if (!fixture.played) {
    for (const side of ["dark", "light"] as const)
      bySide[side].forEach((playerId, i) => {
        appearances.push({ playerId, side, shirt: i + 1, entered: 0, left: 90 });
      });
  } else {
    const entries = Object.values(ratings ?? {}).sort(
      (a, b) => Number(Boolean(b.started)) - Number(Boolean(a.started)) || a.playerId.localeCompare(b.playerId),
    );
    const shirts = { dark: 0, light: 0 };
    for (const rating of entries) {
      const record = rating as PlayerMatchRating & {
        fixtureSide?: "home" | "away";
        enteredMinute?: number;
        fixturePosition?: string;
      };
      const side =
        record.fixtureSide === "home"
          ? "dark"
          : record.fixtureSide === "away"
            ? "light"
            : bySide.dark.includes(record.playerId)
              ? "dark"
              : bySide.light.includes(record.playerId)
                ? "light"
                : undefined;
      const entered = record.started === true ? 0 : record.enteredMinute;
      if (!side || entered === undefined || record.minutesPlayed === undefined || record.minutesPlayed <= 0)
        continue;
      appearances.push({
        playerId: record.playerId,
        side,
        shirt: ++shirts[side],
        entered,
        left: Math.min(90, entered + record.minutesPlayed),
        position: record.fixturePosition,
      });
    }
  }
  return {
    fixtureId: fixture.id,
    homeClubId: fixture.homeClubId,
    awayClubId: fixture.awayClubId,
    played: fixture.played,
    appearances: appearances.map(entry => ({ ...entry, bodyFrame: filmBodyFrame(entry.playerId, profiles?.[entry.playerId]?.age) })),
    goals: [...(fixture.scorers ?? [])],
  };
}

/** Pick one non-scoring eight-second passage, strictly outside a recorded score or substitution minute. */
export function officialPassageAt(sheet: OfficialFilmSheet, phaseIndex: number, preferredMinute?: number) {
  const windows = [8, 25, 41, 54, 68, 76, 83, 88];
  let minute =
    preferredMinute ??
    (windows[Math.min(phaseIndex, windows.length - 1)] ?? 8) +
      createRNG(sheet.fixtureId + "/watch-clock/" + phaseIndex).nextInt(-1, 1);
  minute = Math.min(89, Math.max(1, Math.round(minute)));
  const transitions = new Set(sheet.goals.map((g) => g.minute));
  for (const a of sheet.appearances) {
    if (a.entered > 0) transitions.add(a.entered);
    if (a.left < 90) transitions.add(a.left);
  }
  const start = minute;
  while (transitions.has(minute)) {
    minute = minute === 89 ? 1 : minute + 1;
    if (minute === start) break;
  }
  return { minute, appearances: sheet.appearances.filter((a) => a.entered <= minute && a.left > minute) };
}
