import { describe, expect, it } from "vitest";
import {
  createTrainingFilm,
  isPlayableEyeTestClip,
  playEyeTestClip,
  sampleTouchlineFilm,
} from "@/engine/observation/eyeTestPossessions";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { resolveKeeperRead } from "@/engine/observation/keeperRead";
import { sampleBallSegments } from "@/engine/observation/ballPhysicsV3";
import type { BallSegmentV3, EyeTestClipV2 } from "@/engine/observation/touchlineFilmTypes";

function cross() {
  for (let n = 0; n < 100; n++) {
    const clip = createTrainingFilm("keeper-follow-through-" + n, 6);
    if (clip.ballTravel.some((j) => j.landing === "hands" && j.lift > 0.5))
      return { ...clip, performanceRevision: 2 as const };
  }
  throw new Error("Missing test cross");
}
const velocityAt = (segment: BallSegmentV3, t: number) =>
  segment.v.map((v, i) => v + segment.a[i] * (t - segment.start));

describe("revision-two goalkeeper delivery", () => {
  it("keeps older performances and low or one-handed saves on their recorded stance", () => {
    const original = cross();
    for (const height of [.53, .96]) {
      const source = structuredClone(original);
      source.ballTravel.find(path => path.landing === "hands")!.endHeight = height;
      for (const outcome of ["catch", "parry", "drop", "miss"] as const) {
        const film = compileContactFilm(source, outcome);
        expect(film.keeperStanceRevision).toBe(height === .96 && outcome === "catch" ? 1 : undefined);
        const old = { ...film };
        delete old.keeperStanceRevision;
        expect(isPlayableEyeTestClip(old)).toBe(true);
        const timeline = playEyeTestClip(film), archived = playEyeTestClip(old);
        const at = film.contacts.find(c => c.motion === "save")!.at;
        for (const t of [at+.4, at, at-.32]) {
          expect(sampleTouchlineFilm(timeline,t)).toEqual(sampleTouchlineFilm(archived,t));
        }
      }
    }
  });

  it("resolves observable low-cross variety at neutral skill", () => {
    const films = Array.from({ length: 40 }, (_, i) => createTrainingFilm("neutral-cross-" + i, 10, 3));
    const outcomes = new Set(
      films.flatMap((c) => c.contacts.filter((x) => x.motion === "save").map((x) => x.take)),
    );
    expect(outcomes).toEqual(new Set(["catch", "parry", "drop"]));
    const deliveries = films.flatMap((c) => c.ballTravel.filter((b) => b.intendedToId && b.endHeight > 0.2));
    expect(new Set(deliveries.map((b) => b.endHeight)).size).toBeGreaterThan(4);
  });
  it("credits a throw-in pickup to the outfield taker from the ground through release", () => {
    let clip: ReturnType<typeof compileContactFilm> | undefined;
    for (let i = 0; i < 90 && !clip; i++) {
      const f = createTrainingFilm("collect-at-line-" + i, 7, 3);
      if (f.restart?.kind === "throwIn") clip = f;
    }
    if (!clip?.restart) throw Error("Missing throw-in");
    const { takerId, readyAt, takenAt } = clip.restart;
    expect(isPlayableEyeTestClip(clip)).toBe(true);
    expect(clip.contacts.find((c) => c.actorId === takerId && c.at === readyAt)).toMatchObject({
      motion: "collect",
      surface: "hand",
      outcome: "control",
    });
    const watch = playEyeTestClip(clip);
    expect(sampleTouchlineFilm(watch, readyAt - 0.001).ownerId).toBeUndefined();
    for (const t of [readyAt, readyAt + 0.1, takenAt - 0.001])
      expect(sampleTouchlineFilm(watch, t).ownerId).toBe(takerId);
    expect(sampleTouchlineFilm(watch, takenAt).ownerId).toBeUndefined();
  });
  it("records the 027d loose-ball restart all the way from the stripe to the overhead throw", () => {
    const clip = createTrainingFilm("8e56bd9c0ba7", 7, 3);
    expect(isPlayableEyeTestClip(clip)).toBe(true);
    const restart = clip.restart!;
    expect(restart.kind).toBe("throwIn");
    expect(restart.outAt).toBeLessThan(restart.rollEndsAt!);
    const line = clip.ballSegments.find((s) => s.start === restart.outAt)!;
    expect(Math.abs(line.p[2])).toBeCloseTo(clip.ground.widthM / 2 + 0.11, 3);
    const waits = clip.ballSegments.filter((s) => s.start >= restart.outAt && s.start <= restart.takenAt);
    expect(waits.map((s) => s.event)).toEqual(["touchline", "rest", "hold", "hold", "throw"]);
    for (const [index, segment] of clip.ballSegments.entries()) {
      if (!index) continue;
      const before = clip.ballSegments[index - 1],
        dt = before.end - before.start;
      expect(segment.start).toBe(before.end);
      const atEnd = before.p.map((p, i) => p + before.v[i] * dt + 0.5 * before.a[i] * dt * dt);
      expect(Math.hypot(...segment.p.map((p, i) => p - atEnd[i]))).toBeLessThan(0.001);
    }
    for (let i = Math.ceil(restart.readyAt * 240); i < restart.takenAt * 240; i++) {
      expect(sampleBallSegments(clip.ballSegments, i / 240)?.ownerId).toBe(restart.takerId);
    }
    const missing = { ...clip, ballSegments: clip.ballSegments.filter((s) => s.start !== restart.readyAt) };
    expect(isPlayableEyeTestClip(missing)).toBe(false);
    expect(isPlayableEyeTestClip({ ...clip, restart: { ...restart, readyAt: restart.takenAt + 0.1 } })).toBe(
      false,
    );
  });
  it("preserves one incoming flight across four glove outcomes and eases possession into a secure hold", () => {
    const source = cross(),
      catchClip = compileContactFilm(source, "catch");
    const at = catchClip.contacts.find((c) => c.motion === "save")!.at;
    const incoming = catchClip.ballSegments.filter((s) => s.start < at);
    for (const outcome of ["catch", "parry", "miss", "drop"] as const) {
      const clip = compileContactFilm(source, outcome),
        contact = clip.contacts.find((c) => c.motion === "save")!;
      expect(isPlayableEyeTestClip(JSON.parse(JSON.stringify(clip)))).toBe(true);
      expect(contact.take).toBe(outcome);
      expect(clip.ballSegments.filter((s) => s.start < at)).toEqual(incoming);
      expect(sampleBallSegments(clip.ballSegments, at - 1e-5)?.ownerId).toBeUndefined();
      expect(sampleBallSegments(clip.ballSegments, at)?.ownerId).toBe(
        outcome === "catch" ? contact.actorId : undefined,
      );
      const next = clip.ballSegments.find((s) => s.start === at)!;
      if (outcome === "miss") {
        expect(next.event).toBe("flight");
        next.v.forEach((v, i) => expect(v).toBeCloseTo(velocityAt(incoming.at(-1)!, at)[i], 4));
      }
      if (outcome === "catch") {
        const settled = clip.ballSegments.find((s) => s.start === next.end)!;
        expect(next.event).toBe("hold");
        expect(Math.hypot(...next.a)).toBeGreaterThan(1);
        velocityAt(next, next.end).forEach((v, i) => expect(v).toBeCloseTo(settled.v[i], 4));
      }
    }
  });
  it("responds to the real time to reach a cross and retains the official source", () => {
    const c = cross(),
      j = c.ballTravel.find((b) => b.landing === "hands")!,
      id = j.toId!;
    const skill = { agility: 14, anticipation: 16, handling: 17, decisionMaking: 16 };
    resolveKeeperRead(c, skill);
    const event = c.events.find((e) => e.at === j.end && e.actorId === id)!;
    expect(event.handling).toBe("catch");
    c.tracks[id] = [
      [40, 25],
      [40, 25],
      [40, 25],
      [40, 25],
      [40, 25],
    ];
    resolveKeeperRead(c, skill);
    expect(event.handling).toBe("miss");
    j.aimPoint = [j.to[0] + 0.65, j.to[1]];
    const missed = compileContactFilm(c);
    expect(missed.ballTravel.find((b) => b.start === j.start)!.to).toEqual(j.to);
    const fixture: EyeTestClipV2 = {
      ...c,
      officialFixture: {
        id: "played",
        homeClubId: "home",
        awayClubId: "away",
        minute: 2,
        basis: "matchSheet",
      },
    };
    const snapshot = JSON.stringify(fixture);
    resolveKeeperRead(fixture, { agility: 20, anticipation: 20, handling: 20, decisionMaking: 20 });
    expect(JSON.stringify(fixture)).toBe(snapshot);
  });
  it("saves distinct out-of-play restart routes and live-board pursuit", () => {
    let raw: EyeTestClipV2 | undefined;
    for (let i = 0; i < 128; i++) {
      const c = createTrainingFilm("goal-line-" + i, 8);
      if (c.ballTravel.at(-1)?.landing === "free") {
        raw = c;
        break;
      }
    }
    if (!raw) throw new Error("Missing outside shot");
    const flight = raw.ballTravel.at(-1)!;
    const boot: typeof flight = {
      ...flight,
      from: [10, 4],
      to: [14.9, 4],
      end: flight.start + 0.3,
      startHeight: 0.11,
      endHeight: 0.11,
      lift: 0,
    };
    const src = {
      ...raw,
      performanceRevision: 2 as const,
      ballTravel: [...raw.ballTravel.slice(0, -1), boot],
      ground: { ...raw.ground, lengthM: 30, widthM: 17, goalWidthM: 3, goalHeightM: 2 },
    };
    for (const enclosure of ["open", "hall", "boards"] as const) {
      const clip = compileContactFilm({
        ...src,
        ground: { ...src.ground, enclosure, boundary: enclosure === "boards" ? "boards" : "touchline" },
      });
      const runs = clip.looseBallRuns!;
      expect(runs).toHaveLength(3);
      expect(new Set(runs.map((r) => r.actorId)).size).toBe(3);
      expect(runs.every((r) => r.start < r.turn && r.turn < r.end && r.end <= 8)).toBe(true);
      expect(runs.map((r) => r.action)).toEqual(
        enclosure === "boards" ? ["pursue", "pursue", "cover"] : ["retrieve", "reset", "offer"],
      );
      expect(isPlayableEyeTestClip({ ...clip, looseBallRuns: [{ ...runs[0], turn: runs[0].start }] })).toBe(
        false,
      );
    }
  });
});
