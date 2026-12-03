import { createRNG } from "@/engine/rng";
import type { BallSegmentV3, EyeTestClipV2, GroundPoint, RecordedContact } from "@/engine/observation/touchlineFilmTypes";
import { trackPosition } from "@/engine/observation/touchlineMotion";
import type { GroundSetting, GroundSnapshot } from "@/engine/world/observationGroundTypes";

import { academyBench, isFerryCommunityField, isIsarbogenBowl, standSeat, placeBookedWitness, type SidelineRole } from "./sidelinePlaces";

export type { SidelineRole } from "./sidelinePlaces";
export type SidelineGesture = "watch" | "film" | "applaud" | "point";

interface GestureCue {
  gesture: Exclude<SidelineGesture, "watch">;
  start: number;
  duration: number;
  target?: GroundPoint;
}

export interface SidelineActor {
  id: string;
  role: SidelineRole;
  hasPhone: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seatTop?: number;
  riserZ?: number;
  leaning?: boolean;
  idleOffset: number;
  idleDuration: number;
  cue?: GestureCue;
}

// Slot positions are fractions of pitch half-length, measured along the far touchline.
// A real ground keeps its technical area and viewing spots when the camera changes passage.
type Slot = readonly [role: SidelineRole, along: number, phone?: boolean];
const places: Record<GroundSetting, readonly Slot[]> = {
  training: [["coach", -0.12], ["assistant", 0.25], ["substitute", 0.51]],
  academy: [["coach", -0.19], ["parent", 0.13, true], ["substitute", 0.56]],
  tournament: [["coach", -0.09], ["parent", -0.41, true], ["supporter", 0.38], ["supporter", 0.66]],
  grassroots: [["supporter", 0.07], ["coach", -0.21], ["parent", 0.47, true]],
  park: [["parent", 0.09, true], ["supporter", -0.26]],
  street: [["onlooker", -0.12, true], ["onlooker", 0.24]],
  futsal: [["coach", -0.27], ["supporter", 0.16], ["substitute", 0.49]],
};
const staff = (role: SidelineRole) => role === "coach" || role === "assistant" || role === "substitute";

function position(ground: GroundSnapshot, role: SidelineRole, x: number) {
  const edge = -ground.widthM / 2;
  if (ground.indoor) {
    if (ground.layout === "futsal-balcony" && !staff(role)) {
      // Feet on the deck behind the gallery rail, not on the court below.
      return { x, y: 2.86, z: edge - 1.72 };
    }
    return { x, y: 0, z: edge - (staff(role) ? 0.95 : 1.55) };
  }
  if (staff(role)) return { x, y: 0, z: edge - 1.35 };
  // Fans stand on the audience side of the perimeter and in front of stands and dugouts.
  // The festival corridor has tents directly behind its rail; its public slots clear the tent ends.
  const setback = ground.stand === "rail" ? 3.98 : ground.enclosure === "open" ? 2.15 : 2.85;
  return { x, y: 0, z: edge - setback };
}

type WitnessedFilm = Omit<EyeTestClipV2, "v"> & { v: 2 | 3; ballSegments?: BallSegmentV3[]; contacts?: RecordedContact[] };

function witnessedSave(clip: WitnessedFilm) {
  return clip.ballTravel.find(pass => {
    if (pass.landing !== "hands") return false;
    const keeper = clip.actors.find(actor => actor.id === pass.toId);
    const source = clip.actors.find(actor => actor.id === pass.fromId);
    return keeper?.position === "GK" && source && source.side !== keeper.side
      && clip.events.some(event => event.actorId === keeper.id && Math.abs(event.at - pass.end) < 0.04
        && event.kind === "dive" && event.capture !== "saveAttempt");
  });
}

function witnessedRun(clip: WitnessedFilm, team: "dark" | "light" | undefined) {
  for (const event of clip.events) {
    if (event.kind !== "run" && event.kind !== "open") continue;
    if (team && !clip.actors.some(actor => actor.id === event.actorId && actor.side === team)) continue;
    const track = clip.tracks[event.actorId];
    if (!track) continue;
    const journey = clip.ballTravel.findLast(pass => pass.start <= event.at);
    if (!journey && clip.firstOwner === event.actorId) continue;
    if (journey && journey.end <= event.at && journey.toId === event.actorId) continue;
    const now = trackPosition(track, event.at);
    const earlier = trackPosition(track, Math.max(0, event.at - 0.85));
    const dx = now[0] - earlier[0], dz = now[1] - earlier[1];
    if (Math.hypot(dx, dz) < 0.68) continue;
    // Point along the displacement already visible. The receiver of a future pass is immaterial.
    const target: GroundPoint = [now[0] + dx, now[1] + dz];
    return { at: event.at, target };
  }
}

/** A presentation-only cast. The saved film, observations and scoring never depend on it. */
export function directSideline(clip: WitnessedFilm): SidelineActor[] {
  const { ground } = clip;
  const venue = ground.groundId + "/" + ground.pitchId;
  const slots = places[ground.setting] ?? [];
  const ball = clip.tracks[clip.firstOwner][0];
  const directed = clip.v === 3 && clip.watchRevision === 1;
  const ferry = directed && isFerryCommunityField(ground);
  const isar = directed && isIsarbogenBowl(ground);
  const save = witnessedSave(clip);
  const saved = directed && !clip.contacts?.some(contact => contact.motion === "save" && contact.take === "catch"
    && contact.outcome === "catch" && contact.actorId === save?.toId && Math.abs(contact.at - save.end) < .04)
    ? undefined : save;
  const rebound = clip.performanceRevision === 2 && clip.ballSegments?.find(segment => segment.event === "wall" || segment.event === "board"
    || segment.event === "post" || segment.event === "crossbar");
  // During a shared exercise the coach can direct either bib. A team coach watches one side all match.
  const coachingSide = createRNG(venue + "/staff-side").pick(["dark", "light"] as const);
  const run = witnessedRun(clip, ground.setting === "training" ? undefined : coachingSide);
  let publicPlaces = Math.max(0, ground.crowd);
  const actors: SidelineActor[] = [];
  for (const [index, [role, along, hasPhone = false]] of slots.entries()) {
    if (!staff(role)) {
      if (publicPlaces <= 0) continue;
      publicPlaces--;
    }
    const id = venue + "/sideline/" + index + "/" + role;
    const site = createRNG(id);
    const timing = createRNG(id + "/" + clip.id);
    const ordinary = position(ground, role, along * ground.lengthM / 2 + site.nextFloat(-0.55, 0.55));
    let place: typeof ordinary & { seatTop?: number; leaning?: boolean } = ordinary;
    if (isar) {
      const bench = academyBench(ground, true);
      if (role === "substitute") place = { ...bench, x: bench.x + 1.34, z: bench.z + .10, leaning: true };
      if (role === "coach") place = { ...ordinary, x: bench.x + 3.63 };
      if (role === "parent") place = standSeat(ground, 22, 0);
    } else if (ferry) {
      if (role === "supporter") place = { ...standSeat(ground, 17, 0), leaning: true };
      if (role === "parent") place = standSeat(ground, 18, 0);
    } else if (directed && clip.sidelineRevision === 1) {
      place = placeBookedWitness(ground, role, index, ordinary, actors);
    }
    const { x, z } = place;
    let cue: GestureCue | undefined;
    if (hasPhone && !ferry) {
      // A parent records on their own clock, including in a passage where nothing happens.
      cue = { gesture: "film", start: timing.nextFloat(0.2, 0.9), duration: timing.nextFloat(5.4, 6.8) };
    } else if (role === "coach" && run && !ferry) {
      cue = { gesture: "point", start: run.at + timing.nextFloat(0.18, 0.45), duration: 1.7,
        target: run.target };
    } else if (rebound && role === "substitute") {
      cue = { gesture: "point", start: rebound.start + timing.nextFloat(.22, .42),
        duration: 1.35, target: [rebound.p[0], rebound.p[2]] };
    } else if (saved && role !== "coach" && role !== "assistant" && (!ferry || role === "supporter")) {
      const festival = ground.setting === "tournament";
      cue = { gesture: "applaud", start: saved.end + timing.nextFloat(0.24, 0.77),
        duration: timing.nextFloat(1.35, festival ? 2.1 : 1.75), target: saved.to };
    }
    // Leave enough time to release the gesture and settle before the passage ends.
    if (directed && cue && cue.start + cue.duration > 7.8) cue = undefined;
    actors.push({ id, role, hasPhone, ...place, yaw: place.seatTop !== undefined ? 0 : Math.atan2(ball[0] - x, ball[1] - z),
      idleOffset: site.next(), idleDuration: site.nextFloat(5.2, 7.4), cue });
  }
  return actors;
}

export function sampleSidelineActor(actor: SidelineActor, seconds: number, ball?: { x: number; z: number }) {
  const t = Math.max(0, Math.min(8, Number.isFinite(seconds) ? seconds : 0));
  // Triangle sampling returns through the actual take and has identical poses at the loop seam.
  const watchPhase = 1 - Math.abs(2 * ((actor.idleOffset + t / actor.idleDuration) % 1) - 1);
  const yaw = ball ? Math.atan2(ball.x - actor.x, ball.z - actor.z) : actor.yaw;
  const cue = actor.cue;
  if (!cue || t <= cue.start || t >= cue.start + cue.duration) {
    return { gesture: "watch" as const, phase: watchPhase, watchPhase, weight: 0, yaw };
  }
  const phase = (t - cue.start) / cue.duration;
  const edge = Math.min(1, (t - cue.start) / 0.32, (cue.start + cue.duration - t) / 0.32);
  // Blend only the approach and release. Both palm contacts need the complete captured pose.
  const weight = edge * edge * (3 - 2 * edge);
  const targetYaw = cue.target ? Math.atan2(cue.target[0] - actor.x, cue.target[1] - actor.z) : yaw;
  const turn = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  return { gesture: cue.gesture, phase, watchPhase, weight, yaw: yaw + turn * weight };
}
