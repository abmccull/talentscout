import { describe, expect, it } from "vitest";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { playEyeTestClip, sampleTouchlineFilm } from "@/engine/observation/eyeTestPossessions";
import { pressureReceptionSupport, recordPressureShapeReaction } from "@/engine/observation/pressureReceptionSupport";
import { trackPosition } from "@/engine/observation/touchlineMotion";
import type { EyeTestClipV2, GroundPoint, RunTrack } from "@/engine/observation/touchlineFilmTypes";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import type { GroundSetting } from "@/engine/world/observationGroundTypes";

const lead = {
  playerId: "nine", name: "Player Nine", clubId: "harbour", position: "ST",
  isFocused: false, focusedPhases: [], focusHistory: [], receivingCraft: 12,
};
const roles = ["passer", "outlet", "cover"] as const;
const settings: GroundSetting[] = ["academy", "tournament", "training", "street", "park", "grassroots", "futsal"];

function opening(setting: GroundSetting, seed: number) {
  const ground = resolveGroundBooking({ setting, country: "england", subRegionName: "London",
    seed: "support-reading", season: 1, week: 1, day: 1 });
  return recordPassage({
    sourceId: "first-watch-" + seed, openingLead: lead.playerId, minute: 4,
    players: [lead], phaseIndex: 0, ground,
  });
}

describe("off-ball reactions in the pressure reception", () => {
  it("gives the supporting shirts the same approach while the first pass is in flight", () => {
    const reference = pressureReceptionSupport(0);
    for (const variant of [1, 2]) {
      const other = pressureReceptionSupport(variant);
      for (const role of roles) {
        for (let frame = 0; frame <= 60; frame++) {
          expect(trackPosition(other.tracks[role], frame / 30)).toEqual(trackPosition(reference.tracks[role], frame / 30));
        }
      }
    }
  });

  it.each(settings)("shows a continued run, a checked run and a recovery run on the %s pitch", (setting) => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 80 && seen.size < 3; seed++) {
      const clip = opening(setting, seed);
      const decision = clip.pressureReception!;
      expect(clip.ballTravel[0].toId).toBe(lead.playerId);
      expect(clip.ballTravel[0].end).toBe(decision.at);
      if (seen.has(decision.outcome)) continue;
      seen.add(decision.outcome);
      const film = playEyeTestClip(clip);
      const saved = playEyeTestClip(JSON.parse(JSON.stringify(clip)));
      const attack = clip.attackingSide === "dark" ? 1 : -1;
      const wide = clip.actors.find(actor => actor.role === "outlet")!;
      const cover = clip.actors.find(actor => actor.role === "cover")!;
      const passer = clip.actors.find(actor => actor.role === "passer")!;
      const points = (t: number) => sampleTouchlineFilm(film, t).actors;
      const along = (id: string, start: number, end: number) => attack * (points(end)[id].x - points(start)[id].x);
      const across = (id: string, start: number, end: number) => Math.abs(points(end)[id].z - points(start)[id].z);
      expect(decision.at).toBeLessThan(3);
      expect(points(3.68)).toEqual(sampleTouchlineFilm(saved, 3.68).actors);
      if (decision.outcome === "turn") {
        expect(along(wide.id, 3, 4)).toBeGreaterThan(2);
        expect(along(cover.id, 3, 4)).toBeGreaterThan(1.5);
        expect(clip.ballTravel[1].toId).toBe(wide.id);
      } else if (decision.outcome === "protect") {
        expect(Math.abs(along(wide.id, 3, 4))).toBeLessThan(0.5);
        expect(across(wide.id, 3, 4)).toBeGreaterThan(0.45);
        expect(along(wide.id, 4, 6)).toBeGreaterThan(2);
        expect(along(cover.id, 3, 4)).toBeLessThan(-0.35);
        expect(clip.ballTravel[1].toId).toBe(passer.id);
      } else {
        expect(along(wide.id, 3, 4)).toBeLessThan(-1.1);
        expect(along(cover.id, 5, 7)).toBeLessThan(-3.3);
        expect(along(passer.id, 4, 6)).toBeLessThan(-2);
        expect(clip.ballTravel.some(leg => leg.fromId === decision.markerId && leg.toId === cover.id)).toBe(true);
      }
      for (const shirt of [wide, cover]) {
        const run = clip.events.find(event => event.actorId === shirt.id && event.kind === "run");
        expect(run?.at).toBeGreaterThan(decision.at);
        expect(run?.classifications).toContain("offBallMovement");
      }
    }
    expect(seen.size).toBe(3);
  });

  it.each(settings)("keeps spare shirts clear of both bodies through the first touch at %s", setting => {
    let closest = Infinity;
    for (let seed = 0; seed < 60; seed++) {
      const clip = opening(setting, seed);
      const touch = clip.pressureReception!;
      const duel = [clip.tracks[touch.receiverId], clip.tracks[touch.markerId]];
      const extras = clip.actors.filter(actor => !actor.role && actor.position !== "GK");
      for (let tick = -30; tick <= 51; tick++) {
        const t = touch.at + tick / 60;
        const bodies = duel.map(track => trackPosition(track, t));
        for (const extra of extras) {
          const [x, z] = trackPosition(clip.tracks[extra.id], t);
          for (const [otherX, otherZ] of bodies) closest = Math.min(closest, Math.hypot(x - otherX, z - otherZ));
        }
      }
    }
    expect(closest).toBeGreaterThan(1);
  });

  it("reacts from the actual ball arrival with the adjacent shirts and keeps the far line in place", () => {
    const clip = opening("academy", 3);
    const arrival = clip.ballTravel[0];
    const original = clip.tracks[lead.playerId];
    clip.actors = clip.actors.filter(actor => actor.role || actor.position === "GK");
    const stationary = (offset: number): RunTrack => {
      const p: GroundPoint = [arrival.to[0] + offset, arrival.to[1]];
      return [p, p, p, p, p];
    };
    const shirts = { nearHome: stationary(7), nearAway: stationary(-8), farSide: stationary(19) };
    for (const [id, track] of Object.entries(shirts)) {
      clip.actors.push({
        id, name: id, shirt: 19, position: "CM", side: id === "nearAway" ? "light" : "dark", stride: 0,
      });
      clip.tracks[id] = track;
    }
    recordPressureShapeReaction(clip);
    for (const id of ["nearHome", "nearAway"] as const) {
      const measured = clip.tracks[id];
      for (let at = 0; at <= arrival.end; at += 0.05) {
        expect(trackPosition(measured, at)).toEqual(trackPosition(shirts[id], at));
      }
      expect(measured.at(-1)).not.toEqual(shirts[id].at(-1));
    }
    expect(clip.tracks.farSide).toBe(shirts.farSide);
    expect(clip.tracks[lead.playerId]).toBe(original);
  });

  it("leaves an archived recording with no pressure direction alone", () => {
    const legacy: EyeTestClipV2 = opening("academy", 0);
    delete legacy.pressureReception;
    const before = structuredClone(legacy);
    recordPressureShapeReaction(legacy);
    expect(legacy).toEqual(before);
  });
});
