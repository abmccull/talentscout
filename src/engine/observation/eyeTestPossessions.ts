import type { EyeTestClip as EyeTestClipV1, EyeTestFrame } from "./legacyEyeTestFilm";
import type { PlayerPortraitState } from "../players/portraits/types";
import { resolveFilmPortraitAppearance } from "../players/portraits/portraitRuntime";
import { captureEyeTestClip as captureLegacyFilm, playEyeTestClip as playLegacyFilm } from "./legacyEyeTestFilm";
import { compileContactFilm } from "./recordContactFilm";
import { returningRunReception } from "./returningOutsideRun";
import { recordPassage } from "./recordTouchlineFilm";
import { isPlayableEyeTestClip } from "./checkTouchlineRecording";
import { officialPassageAt, type OfficialFilmSheet } from "./officialFilmSheet";
import { recordedFrame, sampleRecordedFilm, within } from "./touchlineMotion";
import { TOUCHLINE_FAMILIES } from "./touchlinePassages";
import type { EyeTestClipV2, EyeTestClipV3, PhysicalEyeTestClip, TouchlineSample } from "./touchlineFilmTypes";
import type { ObservationSession, SessionPlayer } from "./types";
import { resolveGroundBooking, type GroundSnapshot } from "../world/observationGrounds";

export { projectEyeTestPoint, pitchOrientationLabel, EYE_TEST_PATTERNS } from "./legacyEyeTestFilm";
export { TOUCHLINE_FAMILIES } from "./touchlinePassages";
export { isPlayableEyeTestClip, canRenderGroundRecipe } from "./checkTouchlineRecording";
export type { EyeTestActor, EyeTestFact, EyeTestFrame, EyeTestPattern } from "./legacyEyeTestFilm";
export type {
  EyeTestClipV2,
  EyeTestClipV3,
  PhysicalEyeTestClip,
  TouchlineSample,
  TouchlineActorPose,
  FilmEvent,
  BodyPose,
  ActionFamily,
} from "./touchlineFilmTypes";
export type EyeTestClip = EyeTestClipV1 | PhysicalEyeTestClip;

function recordNewFilm(input: Parameters<typeof recordPassage>[0], version: 2 | 3) {
  const clip = recordPassage(input, version);
  return version === 3 ? compileContactFilm(clip) : clip;
}
export interface EyeTestPossession {
  clip: EyeTestClip;
  frames: EyeTestFrame[];
}

function recognizedShirts(footage: PhysicalEyeTestClip, identified: ReadonlyMap<string, SessionPlayer>,
  newPortraits?: PlayerPortraitState): PhysicalEyeTestClip {
  // The team sheet drives the match. Only participants recognized by this scout become
  // named evidence subjects. Retained receipts keep the names that were known at the time.
  const actors = footage.actors.map((actor) => {
    const player = identified.get(actor.id);
    if (player) {
      const appearance = newPortraits && resolveFilmPortraitAppearance(newPortraits, actor.id, player.age);
      if (!actor.contextual) return appearance ? { ...actor, appearance } : actor;
      const restored = { ...actor, name: player.name, age: player.age, ...(appearance && { appearance }) };
      delete restored.contextual;
      return restored;
    }
    if (actor.contextual) return actor;
    const anonymous = {
      ...actor,
      name: (actor.side === "dark" ? "Dark" : "Light") + " shirt " + actor.shirt,
      contextual: true as const,
    };
    delete anonymous.age;
    return anonymous;
  });
  return { ...footage, actors };
}

/** Freeze actual football before the scout starts choosing lenses, angles or interpretations. */
export function recordEyeTestFilm(
  session: ObservationSession,
  ground: GroundSnapshot,
  cast?: readonly SessionPlayer[],
  previousRecordings: readonly EyeTestClip[] = [],
  official?: OfficialFilmSheet,
  version: 2 | 3 = 2,
  portraits?: PlayerPortraitState,
): ObservationSession {
  if (session.mode !== "fullObservation" || session.recordedFilm || !session.players.length) return session;
  const sourceId = session.watchSourceId ?? "session:" + session.id;
  const hasNamedBooking = session.mandateVisit || session.staffReferralWatch || session.commissionVisitId
    || session.eyeTestFollowUp || session.fieldVisitReturn;
  const openingLead = session.staffReferralWatch || session.mandateVisit || session.activityInstanceId?.startsWith("opening-discovery")
    ? session.targetPlayerId
    : version === 3 ? session.eyeTestFollowUp?.playerId ?? (session.fieldVisitReturn && session.targetPlayerId) : undefined;
  const identified = new Map(session.players.map((player) => [player.playerId, player]));
  const recordedFilm: PhysicalEyeTestClip[] = [];
  for (const [phaseIndex, phase] of session.phases.entries()) {
    const match = official && officialPassageAt(official, phaseIndex);
    const minute = match?.minute ?? phase.minute;
    const saved = previousRecordings.find(
      (clip): clip is PhysicalEyeTestClip =>
        isPlayableEyeTestClip(clip) &&
        clip.v !== 1 &&
        clip.sourceId === sourceId &&
        clip.id === sourceId + "/film/" + clip.v + "/" + (official ? "m" + minute : phaseIndex),
    );
    const footage =
      saved ??
      recordNewFilm({
        sourceId,
        ground,
        players: cast ?? session.players,
        phaseIndex,
        repeatRunAt: version === 3 && !official && session.activityInstanceId?.startsWith("opening-discovery")
          ? returningRunReception(recordedFilm) : undefined,
        minute,
        ...(match && official && { official: { sheet: official, appearances: match.appearances } }),
        openingLead,
        ...(hasNamedBooking && !official && { bookedPlayerId: session.eyeTestFollowUp?.playerId ?? session.targetPlayerId }),
        localMatch: openingLead && version === 3 && !official ? session.eyeTestFollowUp?.match ?? session.fieldVisitReturn?.match
          ?? (session.staffReferralWatch || session.mandateVisit ? (ground.playersPerSide === 11 ? "fullPitch" : "smallSided") : "opening") : undefined,
        opponentClubId: (session.eyeTestFollowUp?.opponent ?? session.fieldVisitOpponent)?.clubId,
        opponentPress: (session.eyeTestFollowUp?.opponent ?? session.fieldVisitOpponent)?.pressingIntensity,
      }, version);
    recordedFilm.push(recognizedShirts(footage, identified, !saved && version === 3 ? portraits : undefined));
  }
  return {
    ...session,
    recordedFilm,
    phases: session.phases.map((phase, i) => ({ ...phase, minute: recordedFilm[i].minute })),
  };
}

export function captureEyeTestClip(session: ObservationSession, phaseIndex: number): EyeTestClip | undefined {
  if (session.fieldAccount) return;
  if (session.recordedFilm) {
    const clip = Number.isInteger(phaseIndex) ? session.recordedFilm[phaseIndex] : undefined;
    return isPlayableEyeTestClip(clip) ? clip : undefined;
  }
  return captureLegacyFilm(session, phaseIndex);
}

/** Archive only the passages of a fixture the scout actually attended. Recorded goals are separate from the depicted build-up. */
export function recordOfficialHighlights(
  sheet: OfficialFilmSheet,
  ground: GroundSnapshot,
  cast: readonly SessionPlayer[],
  knownIds: ReadonlySet<string>,
  version: 2 | 3 = 2,
  portraits?: PlayerPortraitState,
): PhysicalEyeTestClip[] {
  if (!sheet.played || sheet.appearances.length === 0) return [];
  const identified = new Map(cast.filter((p) => knownIds.has(p.playerId)).map((p) => [p.playerId, p]));
  const goal = sheet.goals.slice().sort((a, b) => a.minute - b.minute)[0];
  const requested = [10, goal ? Math.max(1, goal.minute - 1) : 48, 78];
  const seen = new Set<number>();
  const highlights: PhysicalEyeTestClip[] = [];
  for (const [i, desired] of requested.entries()) {
    const match = officialPassageAt(sheet, i, desired);
    let clip = highlights.find((existing) => existing.minute === match.minute);
    if (!seen.has(match.minute)) {
      seen.add(match.minute);
      clip = recognizedShirts(
        recordNewFilm({
          sourceId: "fixture:" + sheet.fixtureId,
          ground,
          players: cast,
          phaseIndex: i,
          minute: match.minute,
          official: { sheet, appearances: match.appearances },
        }, version),
        identified, version === 3 ? portraits : undefined,
      );
      highlights.push(clip);
    }
    if (i === 1 && goal && clip?.officialFixture) {
      clip.officialFixture.goalContext = {
        minute: goal.minute,
        scorerId: goal.playerId,
        ...(goal.assistId && { assistId: goal.assistId }),
      };
    }
  }
  return highlights.sort((a, b) => a.minute - b.minute);
}

export function playEyeTestClip(clip: EyeTestClip): EyeTestPossession {
  if (!isPlayableEyeTestClip(clip)) return { clip, frames: [] };
  if (clip.v === 1) return playLegacyFilm(clip);
  return { clip, frames: [0, 2, 4, 6, 8].map((t) => recordedFrame(clip, t)) };
}
export function getEyeTestPossession(
  session: ObservationSession,
  phaseIndex: number,
): EyeTestPossession | undefined {
  const clip = captureEyeTestClip(session, phaseIndex);
  return clip && playEyeTestClip(clip);
}

/** The archive and live notebook share the same normalized, camera-independent witness. */
export function eyeTestFrameAt(film: EyeTestPossession, seconds: number): EyeTestFrame {
  const t = within(Number.isFinite(seconds) ? seconds : 0, 0, film.frames.at(-1)?.seconds ?? 0);
  if (film.clip.v !== 1) return recordedFrame(film.clip, t);
  return film.frames[Math.floor(t / 2)] ?? film.frames[0];
}

export function resolveEyeTestFact(
  session: ObservationSession,
  phaseIndex: number,
  frameIndex: number,
  playerId: string,
  atSeconds?: number,
) {
  if (!Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex > 4) return;
  const clip = captureEyeTestClip(session, phaseIndex);
  if (!clip || !clip.actors.some((actor) => actor.id === playerId)) return;
  if (
    atSeconds !== undefined &&
    (!Number.isFinite(atSeconds) || atSeconds < 0 || atSeconds > 8 || Math.floor(atSeconds / 2) !== frameIndex)
  )
    return;
  if (clip.v !== 1) return recordedFrame(clip, atSeconds ?? frameIndex * 2).facts[playerId];
  return playLegacyFilm(clip).frames[frameIndex].facts[playerId];
}

/** Continuous physical playback for new recordings, original five-stop interpolation for archived v1. */
export function sampleTouchlineFilm(film: EyeTestPossession, seconds: number): TouchlineSample {
  const t = within(Number.isFinite(seconds) ? seconds : 0, 0, film.frames.at(-1)?.seconds ?? 0);
  if (film.clip.v !== 1) return sampleRecordedFilm(film.clip, t);
  const i = Math.min(film.frames.length - 1, Math.floor(t / 2));
  const a = film.frames[i],
    b = film.frames[i + 1] ?? a;
  const u = b === a ? 0 : (t - a.seconds) / (b.seconds - a.seconds);
  const length = film.clip.venue === "smallSided" ? 40 : 100,
    width = film.clip.venue === "smallSided" ? 22 : 64;
  const toX = (n: number) => (n / 100 - 0.5) * length,
    toZ = (n: number) => (n / 100 - 0.5) * width;
  const mix = (x: number, y: number) => x + (y - x) * u;
  const actors: TouchlineSample["actors"] = {};
  for (const shirt of film.clip.actors) {
    const p = a.positions[shirt.id],
      q = b.positions[shirt.id];
    const dx = toX(q[0]) - toX(p[0]),
      dz = toZ(q[1]) - toZ(p[1]);
    const speed = Math.hypot(dx, dz) / 2;
    actors[shirt.id] = {
      x: toX(mix(p[0], q[0])),
      z: toZ(mix(p[1], q[1])),
      heading: speed > 0.12 ? Math.atan2(dz, dx) : shirt.side === "dark" ? 0 : Math.PI,
      headTurn: 0,
      speed,
      pose: speed > 0.15 ? "run" : "idle",
      phase: ((t * speed) / 1.55) % 1,
      foot: shirt.shirt % 2 ? "right" : "left",
    };
  }
  return {
    actors,
    ball: { x: toX(mix(a.ball[0], b.ball[0])), z: toZ(mix(a.ball[1], b.ball[1])), y: 0.11 },
    ownerId: a.ownerId,
  };
}

export function createTrainingFilm(seed: string, familyIndex: number, version?: 2): EyeTestClipV2;
export function createTrainingFilm(seed: string, familyIndex: number, version: 3): EyeTestClipV3;
export function createTrainingFilm(seed: string, familyIndex: number, version: 2 | 3): PhysicalEyeTestClip;
export function createTrainingFilm(seed: string, familyIndex: number, version: 2 | 3 = 2): PhysicalEyeTestClip {
  const ground = resolveGroundBooking({
    country: "england",
    setting: "academy",
    seed: "training-tape",
    season: 1,
    week: 1,
    day: 0,
  });
  const sourceId = "practice:" + seed + "/" + familyIndex;
  return recordNewFilm({
    sourceId,
    ground,
    players: [],
    phaseIndex: 0,
    minute: 0,
    practiceFamily:
      TOUCHLINE_FAMILIES[
        ((familyIndex % TOUCHLINE_FAMILIES.length) + TOUCHLINE_FAMILIES.length) % TOUCHLINE_FAMILIES.length
      ],
  }, version);
}

/** An incomplete passage can identify the specific person bookmarked without admitting its whole roster. */
export function fieldworkNamedPlayers(session: ObservationSession): string[] {
  if (session.fieldAccount) {
    const visits = [session.fieldAccount, ...(session.fieldPitches ?? []).map((p) => p.account)];
    return [...new Set(visits.flatMap((v) => v.witnessed.flatMap((w) => w.facts.flatMap((f) => f.subject?.playerId ? [f.subject.playerId] : []))))];
  }
  return [...new Set([
    ...(session.fieldwork?.completedPassages ?? []).flatMap((index) => captureEyeTestClip(session, index)?.actors
      .filter((actor) => !actor.contextual).map((actor) => actor.id) ?? []),
    ...(session.eyeTestMarks ?? []).filter((mark) => !mark.contextual).map((mark) => mark.playerId),
  ])];
}
