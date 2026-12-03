import { EYE_TEST_PATTERNS, type EyeTestClip as ArchivedClip } from "./legacyEyeTestFilm";
import { validateBallSegments } from "./ballPhysicsV3";
import { validateLooseBallRuns } from "./looseBallRuns";
import type { PhysicalEyeTestClip } from "./touchlineFilmTypes";
import { TOUCHLINE_FAMILIES } from "./touchlinePassages";
import type { GroundSnapshot } from "../world/observationGroundTypes";

/** Future scenery can still use the archived field diagram and transcript. */
export function canRenderGroundRecipe(ground: unknown): ground is GroundSnapshot {
  if (
    !object(ground) ||
    ground.version !== 1 ||
    typeof ground.layout !== "string" ||
    typeof ground.landmark !== "string"
  )
    return false;
  const supported = (key: string, values: readonly string[]) => values.some((value) => value === ground[key]);
  const dimensions = ["lengthM", "widthM", "goalWidthM", "goalHeightM"].every((key) => {
    const value = ground[key];
    return typeof value === "number" && value > 0 && Number.isFinite(value);
  });
  return (
    dimensions &&
    supported("palette", ["brick", "slate", "ochre", "terracotta", "teal", "concrete", "timber", "sand"]) &&
    supported("landmarkKind", [
      "arches",
      "bridge",
      "tower",
      "sheds",
      "trees",
      "flats",
      "ridge",
      "courtyard",
      "pavilion",
      "cranes",
      "steps",
      "louvres",
    ]) &&
    supported("surface", ["grass", "artificial", "concrete", "asphalt", "clay", "wood", "resin"]) &&
    supported("enclosure", ["open", "mesh", "boards", "walled", "hall"]) &&
    supported("stand", ["none", "rail", "terrace", "covered", "gallery"])
  );
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function point(value: unknown) {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
}

const recordedTakes: Record<string, readonly string[]> = {
  pass: ["push", "disguised", "driven", "cutback"], shoot: ["shot"], receive: ["cushion", "acrossBody", "protect", "heavy"],
  dribble: ["carry"], save: ["catch", "parry", "miss", "drop"], throw: ["throw"], header: ["header"], collect: ["pickup"],
};

function validHeaderTake(value: unknown) {
  return object(value) && typeof value.bearing === "number" && Number.isFinite(value.bearing) &&
    Math.abs(value.bearing) <= Math.PI && (value.side === "left" || value.side === "right");
}

function validContactTimeline(value: unknown, ids: ReadonlySet<string>, events: Record<string, unknown>[]) {
  if (!Array.isArray(value) || !value.length) return false;
  // Physical testimony must correspond to the same contact that the rig plays.
  const pending = new Map<string, string>();
  const headers = new Map<string, unknown>();
  for (const event of events) {
    const motion = event.capture === "pickup" ? "collect" : event.kind === "kick" ? (event.capture === "shoot" ? "shoot" : "pass")
      : event.kind === "dive" || event.kind === "catch" ? "save"
      : event.kind === "receive" || event.kind === "header" || event.kind === "throw" ? event.kind : undefined;
    if (motion) pending.set(JSON.stringify([event.actorId, event.at]), motion);
    if (event.header !== undefined) headers.set(JSON.stringify([event.actorId, event.at]), event.header);
  }
  let previousAt = -1;
  const lastRecovery = new Map<string, number>();
  for (const c of value) {
    if (!object(c) || typeof c.actorId !== "string" || !ids.has(c.actorId) ||
        typeof c.motion !== "string" || !Object.hasOwn(recordedTakes, c.motion) ||
        typeof c.take !== "string" || !recordedTakes[c.motion].includes(c.take) ||
        (c.foot !== "right" && c.foot !== "left") || c.supportFoot !== (c.foot === "right" ? "left" : "right") ||
        !["head", "glove", "hand", "instep", "inside", "toe"].some(surface => surface === c.surface) ||
        !["release", "control", "loose", "catch", "parry", "miss"].some(outcome => outcome === c.outcome) ||
        !Number.isFinite(c.heading) || typeof c.approachSpeed !== "number" || !Number.isFinite(c.approachSpeed) || c.approachSpeed < 0) return false;
    if (c.motion === "collect" && (c.surface !== "hand" || c.outcome !== "control")) return false;
    const header = headers.get(JSON.stringify([c.actorId, c.at]));
    if (header !== undefined || c.header !== undefined) {
      if (c.motion !== "header" || c.surface !== "head" || c.outcome !== "release" ||
          !object(header) || !object(c.header) || header.bearing !== c.header.bearing || header.side !== c.header.side)
        return false;
    }
    const times = [c.plantAt, c.backswingAt, c.at, c.followThroughAt, c.recoveryAt];
    if (!times.every((t): t is number => typeof t === "number" && Number.isFinite(t) && t >= 0 && t <= 8)) return false;
    if (times.some((t, i) => i > 0 && t < times[i - 1]) || times[2] < previousAt ||
        times[0] < (lastRecovery.get(c.actorId) ?? 0)) return false;
    if (c.motion !== "dribble") {
      const key = JSON.stringify([c.actorId, c.at]);
      if (pending.get(key) !== c.motion) return false;
      pending.delete(key);
    }
    previousAt = times[2];
    lastRecovery.set(c.actorId, times[4]);
  }
  return pending.size === 0;
}

function appearanceIndex(value: unknown, count: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < count;
}

/** Decide whether this decoder can faithfully reconstruct a saved recording before exposing a replay control. */
export function isPlayableEyeTestClip(value: unknown): value is ArchivedClip | PhysicalEyeTestClip {
  if (!object(value) || typeof value.id !== "string" || !Array.isArray(value.actors) || !value.actors.length)
    return false;
  const actors = value.actors;
  if (
    !actors.every(
      (a) =>
        object(a) &&
        typeof a.id === "string" &&
        typeof a.name === "string" &&
        typeof a.position === "string" &&
        Number.isFinite(a.shirt) &&
        (value.v !== 3 || a.appearance === undefined || (
          object(a.appearance) && Object.keys(a.appearance).length === 3 &&
          appearanceIndex(a.appearance.skin, 6) && appearanceIndex(a.appearance.hair, 4) && appearanceIndex(a.appearance.cut, 5)
        )) &&
        (a.side === "light" || a.side === "dark"),
    )
  )
    return false;
  const ids = new Set(actors.map((a) => a.id));
  if (ids.size !== actors.length) return false;
  if (value.observationRevision !== undefined &&
      (value.v !== 3 || value.performanceRevision !== 2 || value.observationRevision !== 3)) return false;
  if (value.watchRevision !== undefined && (value.observationRevision !== 3 || value.watchRevision !== 1)) return false;
  if (value.sidelineRevision !== undefined && (value.watchRevision !== 1 || value.sidelineRevision !== 1)) return false;
  if (value.v === 1) {
    if (
      !EYE_TEST_PATTERNS.some((p) => p === value.pattern) ||
      !actors.every(
        (a) =>
          Number.isFinite(a.stride) &&
          (a.role === undefined || ["passer", "runner", "outlet", "marker", "cover"].includes(a.role)),
      )
    )
      return false;
    const response = value.response;
    if (
      response &&
      (!object(response) ||
        !["original", "runner", "outlet", "intercepted", "held", "keeper"].some((end) => end === response.ending))
    )
      return false;
    if (
      object(response) &&
      response.ending !== "original" &&
      !["passer", "runner", "outlet", "marker"].every((role) => actors.some((a) => a.role === role))
    )
      return false;
    return true;
  }
  if (
    (value.v !== 2 && value.v !== 3) ||
    !TOUCHLINE_FAMILIES.some((f) => f === value.family) ||
    !object(value.ground) ||
    !object(value.tracks)
  )
    return false;
  const tracks = value.tracks;
  if (value.groundCarries !== undefined && (!Array.isArray(value.groundCarries) || !value.groundCarries.every(
    carry => object(carry) && ids.has(carry.actorId) && (carry.timedContacts === undefined || carry.timedContacts === true) && Array.isArray(carry.touches) &&
      carry.touches.length >= 2 && carry.touches.every((touch, index, all) =>
        object(touch) && typeof touch.at === "number" && Number.isFinite(touch.at) && touch.at >= 0 && touch.at <= 8 &&
        (index === 0 || touch.at > all[index - 1].at) && point(touch.point))
  ))) return false;
  if (
    !(
      typeof value.ground.lengthM === "number" &&
      Number.isFinite(value.ground.lengthM) &&
      value.ground.lengthM > 0 &&
      typeof value.ground.widthM === "number" &&
      Number.isFinite(value.ground.widthM) &&
      value.ground.widthM > 0 &&
      Number.isFinite(value.initialBallHeight) &&
      ids.has(value.firstOwner)
    )
  )
    return false;
  if (
    !actors.every((a) => {
      const track = tracks[a.id];
      return Array.isArray(track) && (track.length === 5 || track.length === 9 ||
        (value.v === 3 && value.performanceRevision === 2 && track.length === 81)) && track.every(point);
    })
  )
    return false;
  if (
    !Array.isArray(value.events) ||
    !value.events.every(
      (e) =>
        object(e) &&
        (e.lookAtId === undefined || ids.has(e.lookAtId)) &&
        ids.has(e.actorId) &&
        typeof e.at === "number" && Number.isFinite(e.at) && e.at >= 0 && e.at <= 8 &&
        typeof e.span === "number" && Number.isFinite(e.span) && e.span > 0 &&
        (e.facing === undefined || Number.isFinite(e.facing)) &&
          (e.header === undefined || (value.watchRevision === 1 && !value.officialFixture && e.kind === "header" &&
            validHeaderTake(e.header))) &&
        (e.capture === undefined || ["shoot", "save", "saveAttempt"].some(kind => kind === e.capture) ||
          (e.capture==="pickup" && value.performanceRevision===2 && e.kind==="catch" && object(value.restart) &&
            value.restart.kind==="throwIn" && value.restart.takerId===e.actorId && value.restart.readyAt===e.at)) &&
        (e.reachSide === undefined || e.reachSide === "left" || e.reachSide === "right") &&
        Array.isArray(e.classifications) &&
        typeof e.description === "string",
    )
  )
    return false;
  if (
    !Array.isArray(value.ballTravel) ||
    !value.ballTravel.every(
      (j) =>
        object(j) &&
        (j.intendedToId === undefined || ids.has(j.intendedToId)) &&
        (j.aimPoint === undefined || point(j.aimPoint)) &&
        (j.unopposed === undefined || (object(j.unopposed) && point(j.unopposed.to) && typeof j.unopposed.end === "number"
          && Number.isFinite(j.unopposed.end) && typeof j.end === "number" && j.unopposed.end >= j.end)) &&
        (j.settleTime === undefined || (typeof j.settleTime === "number" && j.settleTime > 0 && j.settleTime <= 1.1)) &&
        ids.has(j.fromId) &&
        (j.toId === undefined || ids.has(j.toId)) &&
        point(j.from) &&
        point(j.to) &&
        [j.start, j.end, j.startHeight, j.endHeight, j.lift, j.drag].every(Number.isFinite),
    )
  )
    return false;
  if (value.v === 3 && (
    (value.sideConvention !== undefined && value.sideConvention !== "anatomical") ||
    (value.looseBallRuns !== undefined && !validateLooseBallRuns(value.looseBallRuns, ids as Set<string>)) ||
    value.duration !== 8 || typeof value.sourceId !== "string" || !Array.isArray(value.groundCarries) ||
    !validContactTimeline(value.contacts, ids, value.events) || !validateBallSegments(value.ballSegments, ids)
  )) return false;
  const restart = value.restart;
  const reception = value.pressureReception;
  if (reception !== undefined) {
    const [firstPass, release] = value.ballTravel;
    if (value.family !== "receiveUnderPressure" || !object(reception) ||
        !["turn", "protect", "heavy"].some(outcome => outcome === reception.outcome) ||
        !ids.has(reception.receiverId) || !ids.has(reception.markerId) ||
        actors.find(player => player.id === reception.receiverId)?.side === actors.find(player => player.id === reception.markerId)?.side ||
        !firstPass || reception.at !== firstPass.end || firstPass.toId !== reception.receiverId ||
        !release || release.fromId !== reception.receiverId) return false;
    if (reception.outcome === "heavy" && (release.start !== firstPass.end || (release.toId !== reception.markerId &&
        !(value.v === 3 && value.performanceRevision === 2 && release.toId === undefined && release.landing === "free")))) return false;
    if (reception.outcome === "protect" && release.toId !== firstPass.fromId) return false;
  }
  if (!restart) return true;
  if (!object(restart) || !point(restart.spot) || !ids.has(restart.takerId) ||
      ![restart.outAt,restart.readyAt,restart.takenAt].every(Number.isFinite)) return false;
  // Saved landmarks without a recorded rollout use their original restart sampler.
  if (restart.rollEndsAt===undefined) return true;
  const {outAt,rollEndsAt,readyAt,takenAt}=restart;
  if (typeof outAt!=="number" || typeof rollEndsAt!=="number" || typeof readyAt!=="number" || typeof takenAt!=="number" ||
      !(0<=outAt && outAt<=rollEndsAt && rollEndsAt<=readyAt && readyAt<takenAt && takenAt<=8)) return false;
  if (value.v!==3) return true;
  if (!Array.isArray(value.ballSegments)) return false;
  const window=value.ballSegments.filter((s)=>s.start>=outAt && s.start<takenAt);
  if (!window.length || window[0].start!==outAt || window.at(-1).end!==takenAt ||
      !window.some(s=>s.start===readyAt && s.ownerId===restart.takerId)) return false;
  return window.every((s,i)=>(!i || window[i-1].end===s.start) &&
    (restart.kind!=="throwIn" || s.start<readyAt || (s.ownerId===restart.takerId && s.event==="hold")));
}
