import { describe, expect, it } from "vitest";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { isPlayableEyeTestClip } from "@/engine/observation/checkTouchlineRecording";
import { trackPosition } from "@/engine/observation/touchlineMotion";
import type { SessionPlayer } from "@/engine/observation/types";

const venue = resolveGroundBooking({ setting: "grassroots", country: "england", seed: "brow-field", season: 1, week: 1 });
function record(seed: number, passing = 15, preferred?: { id: string; foot: "left" | "right" }) {
  const players: SessionPlayer[] = ["home", "away"].flatMap(team =>
    Array.from({ length: venue.playersPerSide }, (_, i) => ({
      playerId: team + i, name: team + i, clubId: team,
      position: (["GK","CB","RB","LB","CM","CDM","CAM","ST","LW","RW","CB"] as const)[i],
      isFocused: false, focusedPhases: [], focusHistory: [],
      ...(preferred?.id === team + i && { playingFoot: preferred.foot }),
      footballSkills: { passing, firstTouch: 10, anticipation: 10, decisionMaking: 10,
        finishing: 10, marking: 10, tackling: 10, agility: 10 },
    })),
  );
  return compileContactFilm(recordPassage({ sourceId: "brow-field/" + seed, practiceFamily: "aerialDuel",
    phaseIndex: 0, minute: 1, ground: venue, players }, 3));
}

describe("recorded glancing headers", () => {
  it("keeps a registered alternate outlet's receiving and passing foot when the header changes the intended target", () => {
    for (let i = 0; i < 32; i++) {
      const original = record(i);
      const id = original.ballTravel[1]?.toId;
      if (!id || original.actors.find(actor => actor.id === id)?.role || !original.ballTravel[2]) continue;
      for (const foot of ["right", "left"] as const) {
        const film = record(i, 15, { id, foot });
        expect(film.ballTravel[1].toId).toBe(id);
        const touches = film.contacts.filter(c => c.actorId === id && (c.motion === "receive" || c.motion === "pass"));
        expect(touches.map(c => c.motion)).toEqual(["receive", "pass"]);
        expect(touches.map(c => c.foot)).toEqual([foot, foot]);
        expect(film.contactFeet?.[id]).toBe(foot);
      }
      return;
    }
    throw Error("Expected a registered teammate outside the original cast to play the redirected header");
  });

  it("records the same reachable brow for the feed and redirect and separates the ball from the moving head", () => {
    const sides = new Set();
    for (let i = 0; i < 32; i++) {
      const clip = record(i);
      expect(isPlayableEyeTestClip(JSON.parse(JSON.stringify(clip)))).toBe(true);
      const contact = clip.contacts.find(c => c.motion === "header")!;
      expect(contact.header).toBeDefined();
      const [service, redirected, continuation] = clip.ballTravel;
      const take = contact.header!;
      sides.add(take.side);
      expect(clip.events.find(e => e.kind === "header")?.header).toEqual(take);
      expect(service.to).toEqual(redirected.from);
      expect(service.endHeight).toBe(redirected.startHeight);
      expect([service.end, redirected.start]).toEqual([contact.at, contact.at]);
      if (continuation) expect(continuation.fromId).toBe(redirected.toId);
      const root = clip.tracks[contact.actorId], centre = trackPosition(root, contact.at);
      expect(Math.hypot(service.to[0] - centre[0], service.to[1] - centre[1])).toBeLessThan(.24);
      const prev = trackPosition(root, contact.at - .05), next = trackPosition(root, contact.at + .05);
      const vx = 10 * (next[0] - prev[0]), vz = 10 * (next[1] - prev[1]);
      const normalSpeed = (v: readonly number[]) => (v[0] - vx) * Math.cos(take.bearing) +
        (v[2] - vz) * Math.sin(take.bearing) + v[1] * .22;
      const arriving = clip.ballSegments.find(s => s.end === contact.at)!;
      const leaving = clip.ballSegments.find(s => s.start === contact.at)!;
      const dt = arriving.end - arriving.start;
      expect(normalSpeed(arriving.v.map((v,j) => v + arriving.a[j] * dt))).toBeLessThan(-1);
      expect(normalSpeed(leaving.v)).toBeGreaterThan(1);
    }
    expect(sides.size).toBe(2);
  });

  it("carries an overhit cross past the missed reach without recording a contact or changing ownership", () => {
    for (let i = 0; i < 64; i++) {
      const clip = record(i, 1);
      const path = clip.ballTravel[0];
      if (path.landing !== "free" || !path.aimPoint) continue;
      expect(isPlayableEyeTestClip(clip)).toBe(true);
      expect(path.toId).toBeUndefined();
      expect(clip.contacts.some(c => c.motion === "header")).toBe(false);
      expect(clip.ballTravel).toHaveLength(1);
      expect(clip.ballSegments.some(s => s.start < path.end && s.end > path.end)).toBe(true);
      expect(Math.hypot(path.to[0] - path.aimPoint[0], path.to[1] - path.aimPoint[1])).toBeGreaterThan(1);
      return;
    }
    throw Error("Expected a wide delivery beyond the receiver's adjustment");
  });

  it("preserves archived takes and rejects conflicting or unsupported new directions", () => {
    const clip = record(0), saved = JSON.parse(JSON.stringify(clip));
    const event = saved.events.find((e: {kind: string}) => e.kind === "header");
    const contact = saved.contacts.find((e: {motion: string}) => e.motion === "header");
    contact.header.bearing += .08;
    expect(isPlayableEyeTestClip(saved)).toBe(false);
    contact.header = { ...event.header, bearing: 999 };
    event.header = contact.header;
    expect(isPlayableEyeTestClip(saved)).toBe(false);
    delete contact.header;
    delete event.header;
    delete saved.sidelineRevision;
    delete saved.watchRevision;
    expect(isPlayableEyeTestClip(saved)).toBe(true);
  });
});
